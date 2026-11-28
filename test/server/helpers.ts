/* Shared test helpers: databases (PGlite in memory, and real PostgreSQL when
   TEST_DATABASE_URL is set), fake commands and a loose view of the Store for kinds the
   core areas have not declared. */
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import { defineCommand, type CommandDef, type Query, type Store } from '../../src/core/kernel.js';
import { CommandError } from '../../src/core/kernel.js';
import type { Rules } from '../../src/core/types.js';
import type { AppConfig } from '../../src/server/contracts.js';
import { createDb, type PlatformDb } from '../../src/server/db/index.js';
import { migrate } from '../../src/server/db/migrate.js';

export const FIXED_NOW = new Date('2026-11-20T04:30:00.000Z'); // 10:00 India time
export const TEST_KEY = randomBytes(32).toString('base64');
export const FAST_SCRYPT = { N: 2 ** 10, r: 8, p: 1, keyLen: 32 };

/** the store for record kinds the core has not declared yet */
export interface LooseStore {
  get(kind: string, id: string): Promise<any>;
  list(kind: string, q?: Query): Promise<any[]>;
  put(kind: string, id: string, doc: unknown): Promise<void>;
  remove(kind: string, id: string): Promise<void>;
}
export const loose = (s: Store | unknown) => s as LooseStore;

export interface Engine { name: string; open(): Promise<PlatformDb>; }

const pgUrl = process.env.TEST_DATABASE_URL;

/** PGlite always; real PostgreSQL as well when TEST_DATABASE_URL names a server we may create databases on */
export const engines: Engine[] = [
  { name: 'pglite', open: async () => { const db = await createDb({ dataDir: ':memory:' }); await migrate(db); return db; } },
  ...(pgUrl ? [{
    name: 'postgres',
    open: async () => {
      const admin = await createDb({ databaseUrl: pgUrl, dataDir: '' });
      const name = 't_' + randomBytes(6).toString('hex');
      await admin.query(`CREATE DATABASE ${name}`);
      await admin.close();
      const u = new URL(pgUrl); u.pathname = '/' + name;
      const db = await createDb({ databaseUrl: u.toString(), dataDir: '' });
      await migrate(db);
      return db;
    },
  }] : []),
];

export function testConfig(over: Partial<AppConfig> = {}): AppConfig {
  return {
    env: 'test', port: 8080, publicUrl: 'http://localhost:8080', dataDir: ':memory:', dataKey: TEST_KEY, demo: false, logLevel: 'error',
    voice: { mode: 'simulated', maxConcurrentCalls: 1, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false },
    messaging: { whatsapp: 'log', sms: 'log' },
    payments: { provider: 'manual' },
    retention: { transcriptDays: 365, recordingDays: 180, personalAudioDays: 30 },
    ...over,
  };
}

/* ---------- fake commands ---------- */
export const noteCmd = defineCommand({
  name: 'test.note',
  summary: 'Add a note to a policy',
  allow: 'any',
  schema: z.object({ policyNo: z.string().min(1), text: z.string().min(1).max(200) }),
  async run(ctx, a) {
    const n = await ctx.store.nextId('note');
    await loose(ctx.store).put('note', 'N' + n, { id: 'N' + n, policyNo: a.policyNo, text: a.text, by: ctx.actor.name });
    ctx.audit('note', `${ctx.actor.name} added a note.`, a.policyNo);
    return { id: 'N' + n };
  },
});

export const callCmd = defineCommand({
  name: 'test.call',
  summary: 'Start a call and send a message',
  allow: ['admin', 'desk'],
  schema: z.object({ policyNo: z.string() }),
  async run(ctx, a) {
    const n = await ctx.store.nextId('call');
    await loose(ctx.store).put('call', 'C' + n, { id: 'C' + n, policyNo: a.policyNo });
    ctx.audit('call', `${ctx.actor.name} asked Ria to call.`, a.policyNo);
    ctx.effect({ type: 'start_call', policyNo: a.policyNo, callId: 'C' + n, reason: 'manual' });
    ctx.effect({ type: 'send_message', channel: 'whatsapp', policyNo: a.policyNo, template: 'renewal_reminder', lang: 'en', vars: { name: 'Ravi' }, reason: 'manual' });
    return { callId: 'C' + n };
  },
});

/** writes, audits and records an effect, then fails */
export const failingCmd = defineCommand({
  name: 'test.fail',
  summary: 'Fails after doing everything',
  allow: 'any',
  schema: z.object({ policyNo: z.string(), as: z.enum(['command', 'system']).default('command') }),
  async run(ctx, a) {
    await ctx.store.nextId('note');
    await loose(ctx.store).put('note', 'X1', { id: 'X1', policyNo: a.policyNo });
    ctx.audit('note', 'should never be seen', a.policyNo);
    ctx.effect({ type: 'start_call', policyNo: a.policyNo, callId: 'X', reason: 'manual' });
    if (a.as === 'command') throw new CommandError('conflict', 'This policy was changed by someone else. Reload and try again.');
    throw new Error('database detail that must not reach the client: relation "x" does not exist for 9876543210');
  },
});

export const scheduleCmd = defineCommand({
  name: 'test.schedule',
  summary: 'Plan a call, or cancel planned calls',
  allow: ['admin'],
  schema: z.object({ policyNo: z.string(), at: z.string().optional(), cancelFirst: z.boolean().default(false) }),
  async run(ctx, a) {
    if (a.cancelFirst) ctx.effect({ type: 'cancel_scheduled', policyNo: a.policyNo, reason: 'do not call' });
    if (a.at) ctx.effect({ type: 'schedule_call', policyNo: a.policyNo, at: a.at, reason: 'callback' });
    ctx.audit('schedule', 'Planned.', a.policyNo);
    return { ok: true };
  },
});

/** a result that carries numbers and must never be sent as is */
export const leakyCmd = defineCommand({
  name: 'test.leaky',
  summary: 'Returns secrets',
  allow: 'any',
  schema: z.object({}),
  async run() {
    return { count: 1, secrets: [{ policyNo: 'P1', phoneE164: '+919876543210' }], nested: { secrets: 'x', note: 'call 98765 43210 today' } };
  },
});

/** the import as the Data owner's command would answer */
export const importCmd = defineCommand({
  name: 'import.load',
  summary: 'Import a customer list',
  allow: ['admin'],
  schema: z.object({ csvText: z.string(), fileName: z.string() }),
  async run(ctx, a) {
    const lines = a.csvText.trim().split(/\r?\n/).slice(1);
    const secrets: { policyNo: string; phoneE164: string }[] = [];
    const bad: string[] = [];
    for (const l of lines) {
      const [policyNo, name, phone] = l.split(',');
      if (!policyNo || !/^\d{10}$/.test(phone ?? '')) { bad.push(l); continue; }
      await loose(ctx.store).put('policy', policyNo, { no: policyNo, name, phoneMasked: phone!.slice(0, 2) + 'XXX XX' + phone!.slice(-3), agent: 'Priya' });
      secrets.push({ policyNo, phoneE164: '+91' + phone });
    }
    ctx.audit('import', `${ctx.actor.name} imported ${secrets.length} policies from ${a.fileName}.`);
    return {
      imported: secrets.length, rejected: bad.length, secrets,
      rejectsCsv: bad.length ? 'policy_no,name,phone,reason\n' + bad.map((b) => b + ',phone number is not 10 digits').join('\n') : '',
    };
  },
});

export const testCommands: CommandDef<any, any>[] = [noteCmd, callCmd, failingCmd, scheduleCmd, leakyCmd, importCmd];
/** a stand-in rules document; the platform stores whatever shape the core defines */
export const testRules = (): Rules => ({ callingHours: { from: '10:00', to: '19:00' } }) as unknown as Rules;
