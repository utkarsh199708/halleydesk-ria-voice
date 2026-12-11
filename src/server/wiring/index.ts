/* createOperations: the part that makes the product run by itself. Built from configuration:
   the voice runtime (simulated or native), the messaging and payment providers, the scheduler
   loop, the webhooks and Live call routes, demo seeding, and the status lines.

   src/server/main.ts imports this module and calls createOperations(deps). */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { RIA, SYSTEM, type CallReport, type VoiceRuntime } from '../../core/kernel.js';
import { insurerName } from '../../core/langs/index.js';
import { callingPausedReason } from '../../core/calls/eligibility.js';
import { istIso } from '../../core/time.js';
import type { SimulatedVoiceRuntime } from '../../voice/index.js';
import type { VoiceHttp } from '../../voice/contracts.js';
import type { ScryptParams } from '../auth/passwords.js';
import type { CreateOperations, MessagingProvider, Operations, PaymentProvider, ServerDeps } from '../contracts.js';
import type { PlatformDb } from '../db/index.js';
import { PgStore } from '../db/store.js';
import { seedDemo } from '../demo/index.js';
import { startingRules } from '../compose.js';
import type { FetchFn } from '../providers/http.js';
import { ProviderError } from '../providers/http.js';
import { buildMessaging } from '../providers/messaging/index.js';
import { buildPayments } from '../providers/payments/index.js';
import { createRunner } from '../runner.js';
import { opsCommands } from '../scheduler/commands.js';
import { CallTracker, type OpsContext } from '../scheduler/context.js';
import { Scheduler, type LoopOptions } from '../scheduler/loop.js';
import { ChangeGuard } from '../scheduler/guards.js';
import { errorLine } from '../scheduler/retry.js';
import { languageStatus, syncTeam } from '../scheduler/ticks.js';
import { maskPhoneNumbers, scrubPhones } from '../vault.js';
import { operationRoutes } from '../webhooks/index.js';
import { dynamicStatus, staticStatus } from './status.js';
import { LiveQualify } from './live-qualify.js';
import { PostCallSummaries, summaryModelFor, type LeadFacts } from '../summary/index.js';
import type { ChatModel } from '../../voice/contracts.js';
import { buildNative, buildSimulator, type SimulatorOptions } from './voice.js';
import { sideEvent } from '../http/call-events.js';
import { livekitRoutes, voiceCallSettings, voiceSettingsRoute } from '../http/livekit-routes.js';
import type { RouteDef } from '../contracts.js';
import { browserCallsOnly } from '../scheduler/effects.js';
import { createIntegrations, type IntegrationOptions, type Integrations } from '../integrations/index.js';

/** what tests (and tools) may put in place of the configured parts */
export interface OpsOverrides {
  messaging?: { whatsapp?: MessagingProvider; sms?: MessagingProvider };
  payments?: PaymentProvider;
  /** fetch for the messaging and payment providers */
  fetch?: FetchFn;
  /** a ready voice runtime; `native: true` makes the scheduler treat it as real calls */
  voice?: { runtime: VoiceRuntime; native?: boolean; http?: VoiceHttp };
  simulator?: SimulatorOptions;
  loop?: LoopOptions;
  scrypt?: ScryptParams;
  /** longest wait in stop() for calls in progress (default 100 seconds; main gives 120 in all) */
  stopTimeoutMs?: number;
  /** RR-313: the post-call summary model (null: none); default from configuration */
  summaryModel?: ChatModel | null;
  /** API connections: fetch, resolver, key opener and retry wait in place of the real ones */
  integrations?: Pick<IntegrationOptions, 'fetchImpl' | 'resolveHost' | 'openSecret' | 'sleep'>;
}

export interface OpsHandle extends Operations {
  scheduler: Scheduler;
  ctx: OpsContext;
  guard: ChangeGuard;
  simulator?: SimulatedVoiceRuntime;
  /** API connections: the tool runner for prompted agents, call-start inputs, after-call results */
  integrations: Integrations;
  demo: { seeded: boolean; password?: string; accounts: { email: string; name: string; role: string }[] };
}

/** a failed call is a failed call whatever its result says; the error text never holds a number */
function cleanReport(r: CallReport): CallReport {
  const out: CallReport = { ...r };
  if (out.status === 'failed') delete out.result;
  if (out.failure) out.failure = maskPhoneNumbers(out.failure).slice(0, 2000);
  // a customer may read a number out on the call; the transcript is kept as a record
  if (Array.isArray(out.transcript)) out.transcript = scrubPhones(out.transcript);
  return out;
}

export async function createOperationsWith(deps: ServerDeps, o: OpsOverrides = {}): Promise<OpsHandle> {
  const { config, log, bus, jobs, vault, now } = deps;
  const db = deps.db as PlatformDb;
  const ops = createRunner({ db, commands: opsCommands, bus, now, defaultRules: startingRules(config.demo), ...(config.demo && browserCallsOnly(config) ? { browserDemo: true } : {}) });
  const calls = new CallTracker();

  /* providers: demo mode writes messages to the log and uses the manual link, whatever is set */
  const messaging = buildMessaging(config, log, o.fetch ? { fetch: o.fetch } : {});
  if (o.messaging?.whatsapp) messaging.whatsapp = o.messaging.whatsapp;
  if (o.messaging?.sms) messaging.sms = o.messaging.sms;
  const payments = o.payments ?? buildPayments(config, o.fetch ? { fetch: o.fetch } : {});

  const integrations = await createIntegrations({
    config, log, now, read: (fn) => deps.runner.read((s) => fn(s)),
    record: async (text) => { await ops.record(SYSTEM, 'integration', text); },
    ...o.integrations,
  });

  /* voice */
  let runtime: VoiceRuntime;
  let simulator: SimulatedVoiceRuntime | undefined;
  let voiceHttp: VoiceHttp | undefined;
  let closeVoice: (() => Promise<void>) | undefined;
  let native = false;
  let browserRoutes: RouteDef[] = [voiceSettingsRoute(null)];
  let voiceChecks: ReturnType<typeof buildNative>['checks'] = [];
  if (o.voice) {
    runtime = o.voice.runtime; native = !!o.voice.native; voiceHttp = o.voice.http;
  } else if (config.voice.mode === 'simulated' || (config.demo && !(config.voice.carrier === 'livekit' && config.voice.livekit?.mode === 'browser'))) {
    /* demo mode dials nobody: it runs the simulator, except for LiveKit browser calls, which connect a person's own browser */
    simulator = buildSimulator(config, log, calls, o.simulator);
    runtime = simulator;
  } else {
    const built = buildNative(config, log, {
      // prompted agents read their API connections when a call starts
      loadConnections: (ids) => deps.runner.read(async (s) => (await Promise.all(ids.map((id) => s.get('connection', id)))).filter((c) => !!c)),
      openSecret: integrations.openSecret,
      toolRunner: integrations.tools,
      connectionFetch: integrations.guardedFetch,
      /* RR-308: the reply time of each turn on the side channel; stage stamps only, no words */
      onTurnLatency: (r) => {
        bus.publish(sideEvent(r.callId, calls.policyOf(r.callId) ?? '', 'turn_latency', { turn: r.turn, stages: r.t }));
      },
    });
    runtime = built.runtime; voiceHttp = built.http; voiceChecks = built.checks; native = true;
    closeVoice = () => built.native!.close();
    const settings = voiceCallSettings(config.voice);
    if (built.livekit && settings) browserRoutes = livekitRoutes({ calls: built.livekit, read: (fn) => deps.runner.read((s) => fn(s)), settings, log });
  }


  let stopping = false;
  const unapplied = new Map<string, CallReport>();

  async function applyReport(r: CallReport): Promise<void> {
    await deps.runner.run('calls.applyReport', cleanReport(r), RIA);
  }

  /* never lose a report: applied now, else kept as a job, else kept on disk and in memory */
  async function report(r: CallReport): Promise<void> {
    const work = (async () => {
      try {
        await applyReport(r);
        /* agent builder: after-call results to the agent's API connection, once the record is saved; not awaited
           here (it may wait 5 s to try again), but stop() waits for it with the calls */
        const sending = integrations.afterCall(r);
        calls.applying.add(sending);
        void sending.finally(() => calls.applying.delete(sending));
      } catch (err) {
        log.error({ callId: r.callId, policyNo: r.policyNo, err: errorLine(err) }, 'the result of a call could not be recorded; it is kept and tried again');
        try {
          await jobs.enqueue({ kind: 'report', report: cleanReport(r), by: RIA },
            { runAt: new Date(now().getTime() + 30_000), key: 'apply_report:' + r.callId });
        } catch (err2) {
          unapplied.set(r.callId, cleanReport(r));
          log.error({ callId: r.callId, err: errorLine(err2) }, 'the call result could not be queued either; it is kept in memory and on disk');
          if (config.dataDir !== ':memory:') {
            try {
              const dir = join(config.dataDir, 'unapplied-reports');
              await mkdir(dir, { recursive: true });
              await writeFile(join(dir, r.callId.replace(/[^\w.-]/g, '_') + '.json'), JSON.stringify(cleanReport(r)));
            } catch { /* logged above; memory still holds it */ }
          }
        }
      } finally {
        calls.remove(r.callId);
      }
    })();
    calls.applying.add(work);
    try { await work; } finally { calls.applying.delete(work); }
  }

  async function linkAddress(linkId: string, policyNo: string): Promise<string> {
    const store = new PgStore(db);
    const have = await store.get('paymentLinkAddress', linkId);
    if (have) return have.url;
    const info = await deps.runner.read(async (s, rules) => {
      const p = await s.get('policy', policyNo);
      const link = p ? (p.links ?? []).find((l) => l.id === linkId) ?? (p.link?.id === linkId ? p.link : undefined) : undefined;
      return p && link ? { name: p.name, amount: link.amount, insurer: insurerName(rules, link.ins) } : undefined;
    });
    if (!info) throw new ProviderError('Payment links', 'policy ' + policyNo + ' has no payment link ' + linkId, false);
    // the providers make the same address for the same link id, so two workers cannot make two links
    const made = await payments.createLink({ linkId, policyNo, amount: info.amount, insurer: info.insurer, customerName: info.name });
    await store.put('paymentLinkAddress', linkId, { id: linkId, policyNo, url: made.url, provider: payments.name, providerRef: made.providerRef ?? null, at: istIso(now()) });
    return made.url;
  }

  const ctx: OpsContext = {
    config, db, runner: deps.runner, ops, jobs, vault, bus, log, now, voice: runtime, ...(simulator ? { simulator } : {}), native,
    messaging, payments, calls, report, applyReport, linkAddress, stopping: () => stopping, unknownInbound: { whatsapp: 0 }, integrations,
  };

  /* RR-294: live slots and lead score for the Live call screen */
  const liveQualify = new LiveQualify({
    publish: (ev) => bus.publish(ev), policyNoOf: (id) => calls.policyOf(id), now,
    load: (no) => deps.runner.read(async (s, rules) => ({ policy: (await s.get('policy', no)) ?? null, rules })),
  });
  /* RR-313: the post-call summary follows each call's side-channel events and is made once the outcome is saved */
  const postCall = new PostCallSummaries({
    bus, log, now, store: new PgStore(db),
    model: o.summaryModel !== undefined ? o.summaryModel : summaryModelFor(config, log),
    readLead: (policyNo) => deps.runner.read(async (s): Promise<LeadFacts | undefined> => {
      const [p, leads] = await Promise.all([s.get('policy', policyNo), s.list('lead', { where: { policyNo } })]);
      if (!p) return undefined;
      const l = (leads[0] ?? {}) as unknown as Record<string, unknown>;
      const text = (k: string) => (typeof l[k] === 'string' && l[k] ? { [k]: l[k] as string } : {});
      return { name: p.name, ...text('business'), ...text('city'), ...text('category'), ...text('source'), ...(typeof l.score === 'number' ? { score: l.score } : {}) };
    }),
  });
  const unwatchCalls = bus.subscribe((e) => postCall.observe(e));
  runtime.onFinished(async (r) => { await report(r); await postCall.finish(cleanReport(r)); });
  runtime.onEvent((e) => {
    if (e.type === 'answered') calls.markAnswered(e.callId);
    bus.publish({ type: 'call', callId: e.callId, policyNo: calls.policyOf(e.callId) ?? '', event: e.type, data: scrubPhones(e.data) });
    void liveQualify.onEvent(e).catch((err) => log.warn({ callId: e.callId, err: errorLine(err) }, 'live qualification failed'));
  });

  /* demo data, then a team member record for every account */
  let demo: OpsHandle['demo'] = { seeded: false, accounts: [] };
  if (config.demo) {
    demo = await seedDemo({ ...deps, ops }, o.scrypt ? { scrypt: o.scrypt } : {});
    if (demo.seeded && demo.password) {
      log.warn({ accounts: demo.accounts.map((a) => a.email) }, 'Demo accounts for the sample team were created. Their password, shown only this once: ' + demo.password);
    } else if (demo.seeded && demo.accounts.length) {
      log.info({ accounts: demo.accounts.map((a) => a.email) }, 'Demo accounts for the sample team were created with the password from DEMO_TEAM_PASSWORD.');
    }
  }
  try { await syncTeam(ctx); } catch (err) { log.error({ err: errorLine(err) }, 'team member records for accounts could not be checked at start'); }

  const scheduler = new Scheduler(ctx, o.loop);
  /* after any change: hang up ringing calls of customers who may no longer be called, and spread a do-not-call
     request to the other policies on the same number */
  const guard = new ChangeGuard(ctx);
  const unwatch = bus.subscribe((e) => { if (e.type === 'changed') guard.kick(); });
  try { scheduler.state.languages = await languageStatus(ctx); } catch (err) { log.warn({ err: errorLine(err) }, 'the languages could not be checked at start'); }
  try { scheduler.state.callingPaused = await deps.runner.read(async (_s, rules) => callingPausedReason(rules)?.explain ?? null); } catch (err) { log.warn({ err: errorLine(err) }, 'the pause of all calling could not be checked at start'); }
  const fixed = staticStatus(config, voiceChecks, messaging, payments);
  const routes = operationRoutes(ctx);

  return {
    voice: runtime,
    ...(voiceHttp ? { voiceHttp } : {}),
    routes: [...routes.routes, ...browserRoutes],
    scheduler, ctx, guard, ...(simulator ? { simulator } : {}), integrations, demo,
    start() { scheduler.start(); },
    async stop() {
      stopping = true;
      unwatch();
      unwatchCalls();
      await guard.close();
      await scheduler.stop();
      routes.close();
      const limit = o.stopTimeoutMs ?? 100_000;
      const deadline = Date.now() + limit;
      // a call a person is playing would wait for them: it is hung up
      if (simulator) for (const id of playedIds(simulator)) { try { await simulator.stop(id); } catch { /* ended meanwhile */ } }
      const voiceClosed = closeVoice ? closeVoice() : Promise.resolve();
      while (Date.now() < deadline && (runtime.active() > 0 || calls.applying.size > 0)) await new Promise((r) => setTimeout(r, 100));
      await Promise.race([voiceClosed, new Promise((r) => setTimeout(r, Math.max(0, deadline - Date.now())))]);
      if (runtime.active() > 0) log.warn({ active: runtime.active() }, 'calls were still in progress when the server stopped');
      for (const r of unapplied.values()) {
        try { await applyReport(r); unapplied.delete(r.callId); } catch { /* kept on disk */ }
      }
    },
    status() {
      return [...fixed, ...dynamicStatus(scheduler.state)];
    },
  };

  /** calls a person is playing in the simulator */
  function playedIds(sim: SimulatedVoiceRuntime): string[] {
    return calls.ids().filter((id) => !!sim.manual(id));
  }
}

export const createOperations: CreateOperations = (deps) => createOperationsWith(deps);
