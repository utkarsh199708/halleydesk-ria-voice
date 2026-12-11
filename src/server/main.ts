/* Start the server: configuration, database, phone vault, runner, sign-in, the calling and
   messaging parts (when installed), then the HTTP API. Stops in order on SIGTERM. */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Rules } from '../core/types.js';
import { createAuth } from './auth/index.js';
import { createHdSessions } from './auth/hd-session.js';
import { createHdSso } from './auth/hd-sso.js';
import { createBus } from './bus.js';
import { ConfigError, loadConfigWithNotes } from './config.js';
import type { CreateOperations, Operations, ServerDeps } from './contracts.js';
import { createDb } from './db/index.js';
import { PgJobQueue } from './db/jobs.js';
import { migrate } from './db/migrate.js';
import { createHdEvents } from './hd-events/index.js';
import { createApp } from './http/app.js';
import type { StatusPart } from './http/context.js';
import { createLogger } from './http/logger.js';
import { createRunner } from './runner.js';
import { checkVaultKey, createVault } from './vault.js';
import { ensureRules } from './wiring/rules.js';
import { createSecrets } from './secrets.js';
import { seedAgents } from './demo/agents.js';
import { SARVAM_STT_DEFAULT_MODEL } from '../voice/providers/sarvam/stt.js';
import { agentEnvOf, stateWithAgentEnv } from './state/index.js';

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const firstExisting = (paths: string[]) => paths.find((p) => existsSync(p));

/* The Operations owner's module may not be in this build yet; the server then runs without
   calls and messages and says so. If the module is there but fails to load, start fails. */
async function loadOperations(): Promise<CreateOperations | undefined> {
  if (!firstExisting([here('./wiring/index.ts'), here('./wiring/index.js')])) return undefined;
  const spec = './wiring/index.js';
  const mod = (await import(spec)) as { createOperations?: CreateOperations };
  if (typeof mod.createOperations !== 'function') throw new Error('src/server/wiring/index.ts does not export createOperations');
  return mod.createOperations;
}

async function main(): Promise<void> {
  let loaded;
  try {
    loaded = loadConfigWithNotes(process.env);
  } catch (err) {
    if (err instanceof ConfigError) { process.stderr.write(err.message + '\n'); process.exit(1); }
    throw err;
  }
  const { config, notes } = loaded;
  const log = createLogger(config.logLevel);
  process.on('unhandledRejection', (err) => { log.error({ err }, 'a background task failed without being handled'); });
  for (const n of notes) log.info(n);

  const now = () => new Date();
  const db = await createDb(config);
  const applied = await migrate(db);
  if (applied.length) log.info({ applied }, 'database schema updated');

  const keyState = await checkVaultKey(db, config.dataKey!, { replaceIfDifferent: config.demo && !process.env.DATA_KEY });
  if (keyState === 'replaced') log.warn('Demo mode: phone numbers stored with the previous run\'s key could not be read and were removed.');
  const vault = createVault(db, config.dataKey!);
  const bus = createBus((err) => log.error({ err }, 'a live-update listener failed'));

  const compose = await import('./compose.js');
  const defaultRules: () => Rules = compose.startingRules(config.demo);
  /* the first start of a real deployment saves its rules with script approval required: nobody is dialled until a
     script is approved on the Script and consent screen */
  const first = await ensureRules(db, config.demo);
  if (first.state === 'created') log.info('First start: the rules were saved with script approval required. Ria dials nobody until an administrator approves a script on the Script and consent screen.');
  const v = config.voice;
  const browserDemo = config.demo && v.mode === 'native' && v.carrier === 'livekit' && (v.livekit?.mode ?? 'browser') === 'browser';
  /* outcome events for the Halley Desk dashboard: built only with HD_EVENTS=on */
  const hdEvents = config.hdEvents ? createHdEvents({ settings: config.hdEvents, db, log, now }) : undefined;
  const runner = createRunner({
    db, commands: compose.commands, bus, now, defaultRules, secrets: createSecrets(config.dataKey!),
    ...(browserDemo ? { browserDemo } : {}), ...(hdEvents ? { outcomes: hdEvents.outbox } : {}),
  });
  /* the sample agents (and in demo mode the sample API connection), when there is no agent yet */
  const sampleVoice = { tts: { model: v.ttsModel, speaker: v.ttsSpeaker, pace: v.ttsPace }, sttModel: SARVAM_STT_DEFAULT_MODEL };
  if (await seedAgents(db, { demo: config.demo, now: now(), defaultRules, voice: sampleVoice })) log.info('Added the sample agents "Motor renewals" (published, the default for renewal calls) and "Customer support" (a draft).');
  /* the Halley Desk shared sign-in, only when HD_SSO=on; nothing is asked of the identity service until someone signs in */
  const hdSso = loaded.hdSso ? createHdSso(loaded.hdSso) : undefined;
  const auth = createAuth({ db, now, record: runner.record, ...(loaded.hdSso ? { shared: { only: loaded.hdSso.only } } : {}) });
  const hd = hdSso ? createHdSessions({
    db, sso: hdSso, auth, now, record: runner.record, log,
    nameOnTeam: async (name) => (await runner.read((store) => store.list('teamMember'))).some((m) => m.active && m.name.trim().toLowerCase() === name.trim().toLowerCase()),
  }) : undefined;

  const admin = await auth.ensureAdmin(config.bootstrapAdmin);
  if (admin.created && admin.generatedPassword) {
    log.warn({ email: admin.email }, `First administrator created. Password, shown only this once: ${admin.generatedPassword} . Sign in and choose a new one.`);
  } else if (admin.created && config.demo && config.demoKeepPasswords) {
    // a demo server that is wiped and started fresh on a schedule: the password from the settings stays
    await db.query('UPDATE users SET must_change_password = false WHERE email = $1', [admin.email]);
    log.info({ email: admin.email }, 'First administrator created with the password from BOOTSTRAP_ADMIN_PASSWORD; it stays as it is (DEMO_KEEP_PASSWORDS).');
  } else if (admin.created) {
    log.info({ email: admin.email }, 'First administrator created with the password from BOOTSTRAP_ADMIN_PASSWORD; a new one must be chosen at first sign-in.');
  } else if (!admin.adminExists) {
    log.warn('No administrator account exists. Set BOOTSTRAP_ADMIN_EMAIL, or run: npx tsx tools/admin.ts create-admin --email <address> --name <name>');
  }

  const jobs = new PgJobQueue(db);
  const deps: ServerDeps = { config, db, runner, jobs, vault, bus, log, now };
  const createOperations = await loadOperations();
  let ops: Operations | undefined;
  if (createOperations) ops = await createOperations(deps);
  else log.warn('Calls and messages are not connected: the operations module (src/server/wiring) is not in this build. The screens and the API work; nothing is dialled or sent.');

  const status = (): StatusPart[] => ops?.status() ?? [
    { part: 'Calls and messages', ok: false, detail: 'not connected: the operations module is not in this build' },
  ];
  for (const s of status()) log.info({ part: s.part, ok: s.ok }, s.detail);

  let closing = false;
  const app = await createApp({
    config, db, runner, vault, bus, auth, ...(hd ? { hd } : {}),
    composition: { commands: compose.commands, exportsByName: compose.exportsByName, buildClientState: stateWithAgentEnv(agentEnvOf(config)), buildClientDelta: compose.buildClientDelta, mayAct: compose.mayAct },
    routes: ops?.routes, voiceHttp: ops?.voiceHttp, status, now, logger: log,
    trustProxy: loaded.trustProxy,
    webRoot: firstExisting([here('../web/dist'), here('../../src/web/dist')]),
    isClosing: () => closing,
  });
  await app.listen({ port: config.port, host: loaded.host });
  ops?.start();
  if (hdEvents) {
    hdEvents.sender.start();
    // a command that stored an event is followed by a look at the outbox, after its commit
    bus.subscribe((e) => { if (e.type === 'changed') hdEvents.sender.wake(); });
  }
  log.info({ port: config.port, publicUrl: config.publicUrl, demo: config.demo }, 'server started');

  const shutdown = async (signal: string) => {
    if (closing) { log.warn('second stop signal: stopping now'); process.exit(1); }
    closing = true;
    log.info({ signal }, 'stopping: no new work is taken; calls in progress are allowed to finish');
    const limit = new Promise<void>((r) => setTimeout(() => { log.warn('calls did not finish within 2 minutes; stopping anyway'); r(); }, 120_000).unref());
    try { if (ops) await Promise.race([ops.stop(), limit]); } catch (err) { log.error({ err }, 'operations did not stop cleanly'); }
    try { await hdEvents?.sender.stop(); } catch (err) { log.error({ err }, 'the outcome events sender did not stop cleanly'); }
    try { await app.close(); } catch (err) { log.error({ err }, 'the HTTP server did not close cleanly'); }
    try { await db.close(); } catch (err) { log.error({ err }, 'the database did not close cleanly'); }
    log.info('stopped');
    process.exit(0);
  };
  process.on('SIGTERM', () => { void shutdown('SIGTERM'); });
  process.on('SIGINT', () => { void shutdown('SIGINT'); });
}

main().catch((err) => {
  // the logger may not exist yet; the message names the problem without personal data
  const m = err instanceof Error ? err.stack ?? err.message
    // the built-in database stops with an exit status object, not an Error (for example when DATA_DIR is not empty and has no database in it)
    : err && typeof err === 'object' && 'message' in err ? String((err as { message: unknown }).message) + (process.env.DATABASE_URL ? '' : ' (the built-in database in DATA_DIR could not be opened: DATA_DIR must be empty or hold a database made by this server)')
      : String(err);
  process.stderr.write('The server could not start: ' + m + '\n');
  process.exit(1);
});
