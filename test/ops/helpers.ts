/* A whole server without HTTP or network for the operations tests: PGlite in memory, the
   platform's runner with the core's commands, a fixed clock that only moves when told, fake
   messaging and payment providers, and the simulator (or a voice runtime that holds calls). */
import { createHmac } from 'node:crypto';
import { commands } from '../../src/core/commands.js';
import type { Actor, CallReport, CallRequest, VoiceRuntime } from '../../src/core/kernel.js';
import { defaultRules } from '../../src/core/types.js';
import { istIso } from '../../src/core/time.js';
import type { SimCustomer } from '../../src/voice/index.js';
import { createBus } from '../../src/server/bus.js';
import type { AppConfig, Bus, MessagingProvider, OutboundMessage, PaymentProvider, ServerEvent } from '../../src/server/contracts.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgJobQueue } from '../../src/server/db/jobs.js';
import { PgStore } from '../../src/server/db/store.js';
import type { OutcomeSink } from '../../src/server/hd-events/outbox.js';
import { createRunner, type PlatformRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import { createOperationsWith, type OpsHandle, type OpsOverrides } from '../../src/server/wiring/index.js';
import { engines, FAST_SCRYPT, FIXED_NOW, TEST_KEY, testConfig } from '../server/helpers.js';

export { FIXED_NOW };
export const ADMIN: Actor = { id: 'u-admin', name: 'Lalitha Sekar', role: 'admin' };
export const DESK: Actor = { id: 'u-desk', name: 'Deepa Rani', role: 'desk' };
export const POSP: Actor = { id: 'u-posp', name: 'Arun Kumar Pandian', role: 'posp' };
export const LINK_BASE = 'https://pay.broker.example/r/';

export class FakeClock {
  constructor(public t: number) {}
  now = (): Date => new Date(this.t);
  advance(ms: number): void { this.t += ms; }
  set(d: Date | string): void { this.t = new Date(d).getTime(); }
}

/** records what it was asked to send; fails when told to */
export class FakeMessaging implements MessagingProvider {
  readonly name = 'fake';
  sent: OutboundMessage[] = [];
  attempts = 0;
  fail: Error | null = null;
  constructor(readonly channel: 'whatsapp' | 'sms') {}
  async send(m: OutboundMessage): Promise<{ providerId: string }> {
    this.attempts++;
    if (this.fail) throw this.fail;
    this.sent.push(m);
    return { providerId: 'wamid.fake-' + this.sent.length };
  }
}

export class FakePayments implements PaymentProvider {
  readonly name = 'fake-pay';
  made: string[] = [];
  async createLink(a: { linkId: string }): Promise<{ url: string; providerRef: string }> {
    this.made.push(a.linkId);
    return { url: 'https://rzp.example/i/' + a.linkId.length + 'x' + this.made.length, providerRef: 'plink_' + this.made.length };
  }
}

/** a voice runtime that keeps each call open until the test ends it */
export class HoldingVoice implements VoiceRuntime {
  readonly name = 'holding';
  started: CallRequest[] = [];
  private live = new Map<string, CallRequest>();
  private cb: ((r: CallReport) => Promise<void>) | null = null;
  constructor(private clock: FakeClock) {}
  onFinished(cb: (r: CallReport) => Promise<void>): void { this.cb = cb; }
  onEvent(): void { /* no live events */ }
  active(): number { return this.live.size; }
  async start(req: CallRequest): Promise<void> { this.started.push(req); this.live.set(req.callId, req); }
  async stop(callId: string): Promise<void> { await this.finish(callId); }
  async finish(callId: string, status: CallReport['status'] = 'no_answer'): Promise<void> {
    const req = this.live.get(callId);
    if (!req) return;
    this.live.delete(callId);
    const at = istIso(this.clock.t);
    await this.cb?.({ callId, policyNo: req.policyNo, status, startedAt: at, endedAt: at, durationSec: 0, langsUsed: [], transcript: [], usage: { telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 } });
  }
}

export interface World {
  db: PlatformDb;
  bus: Bus;
  clock: FakeClock;
  runner: PlatformRunner;
  jobs: PgJobQueue;
  ops: OpsHandle;
  wa: FakeMessaging;
  sms: FakeMessaging;
  events: ServerEvent[];
  logs: { level: string; obj: unknown; msg?: string }[];
  store: PgStore;
  customers: CallRequest[];
  close(): Promise<void>;
}

export interface WorldOptions {
  now?: Date;
  customer?: (req: CallRequest) => SimCustomer;
  config?: Partial<AppConfig>;
  overrides?: OpsOverrides;
  db?: PlatformDb;
  /** a clock made by the test, when something built before the world must share it */
  clock?: FakeClock;
  /** where the runner stores outcome facts (the outcome events tests); absent, as with HD_EVENTS=off */
  outcomes?: OutcomeSink;
  runner?: PlatformRunner;
  /** wraps the runner given to the operations (to make it fail on purpose) */
  wrapRunner?: (r: PlatformRunner) => PlatformRunner;
}

export async function world(o: WorldOptions = {}): Promise<World> {
  const db = o.db ?? await engines[0]!.open();
  const clock = o.clock ?? new FakeClock((o.now ?? FIXED_NOW).getTime());
  const bus = createBus();
  const events: ServerEvent[] = [];
  bus.subscribe((e) => events.push(e));
  const runner = o.runner ?? createRunner({ db, commands, bus, now: clock.now, defaultRules, ...(o.outcomes ? { outcomes: o.outcomes } : {}) });
  const jobs = new PgJobQueue(db);
  const vault = createVault(db, TEST_KEY);
  const logs: World['logs'] = [];
  const at = (level: string) => (obj: object | string, msg?: string) => { logs.push({ level, obj, msg }); };
  const log = { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
  const wa = new FakeMessaging('whatsapp');
  const sms = new FakeMessaging('sms');
  const customers: CallRequest[] = [];
  const config = testConfig({ payments: { provider: 'manual', linkBase: LINK_BASE }, ...o.config });
  const ops = await createOperationsWith({ config, db, runner: o.wrapRunner ? o.wrapRunner(runner) : runner, jobs, vault, bus, log, now: clock.now }, {
    messaging: { whatsapp: wa, sms },
    simulator: {
      pace: 'instant',
      customerFor: (req) => { customers.push(req); return o.customer?.(req) ?? { kind: 'scripted', replies: ['me', 'go', 'renew', 'wa'] }; },
      clock: { now: () => clock.t, setTimeout: (fn, ms) => setTimeout(fn, ms) as unknown as number, clearTimeout: (id) => clearTimeout(id as unknown as ReturnType<typeof setTimeout>) },
    },
    scrypt: FAST_SCRYPT,
    stopTimeoutMs: 2000,
    ...o.overrides,
  });
  return {
    db, bus, clock, runner, jobs, ops, wa, sms, events, logs, store: new PgStore(db), customers,
    async close() { await ops.stop(); if (!o.db) await db.close(); },
  };
}

const ROW_HEAD = 'policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call,consent_whatsapp';

export interface ListRow { no: string; name: string; phone: string; expiresInDays: number; agent?: string; dnc?: boolean; wa?: boolean; lang?: string }

/** a renewal list, loaded through the core's import command; the numbers go to the phone vault */
export async function importList(w: World, rows: ListRow[]): Promise<void> {
  const base = Date.parse(istIso(w.clock.t).slice(0, 10) + 'T00:00:00+05:30');
  const lines = rows.map((r) => [
    r.no, r.name, r.phone, r.lang ?? 'English', 'Sedan 1.5L Diesel', 'TN 10 AB ' + r.no.slice(-4), 'Insurer A',
    istIso(base + r.expiresInDays * 86_400_000).slice(0, 10), '15000', '16000', '20', r.agent ?? 'Deepa Rani', r.dnc ? 'Y' : 'N', r.wa === false ? 'n' : 'y',
  ].join(','));
  const res = await w.runner.run('import.load', { csvText: [ROW_HEAD, ...lines].join('\n'), fileName: 'renewals.csv' }, ADMIN) as { ok: boolean; error?: string; secrets?: { policyNo: string; phoneE164: string }[] };
  if (!res.ok) throw new Error('import failed: ' + res.error);
  const vault = createVault(w.db, TEST_KEY);
  for (const s of res.secrets ?? []) await vault.put(s.policyNo, s.phoneE164);
}

export async function jobRows(db: PlatformDb): Promise<{ id: string; effect_type: string | null; kind: string; status: string; attempts: number; policy_no: string | null; last_error: string | null }[]> {
  return (await db.query<{ id: string; effect_type: string | null; kind: string; status: string; attempts: number; policy_no: string | null; last_error: string | null }>(
    'SELECT id::text AS id, effect_type, kind, status, attempts, policy_no, last_error FROM jobs ORDER BY id')).rows;
}

export const hmacHex = (secret: string, body: string): string => createHmac('sha256', secret).update(body, 'utf8').digest('hex');

/** IST time on the fixed test day */
export const ist = (hm: string): Date => new Date('2026-11-20T' + hm + ':00+05:30');
