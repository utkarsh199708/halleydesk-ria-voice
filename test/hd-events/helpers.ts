/* For the outcome events tests: the test world of test/ops with HD_EVENTS on, wired as
   src/server/main.ts wires it (the runner stores facts in the outbox, a sender delivers them),
   and the stand-in collector in place of the network. Every value here is made up for the
   tests: the tenant is the sample tenant demo-motors and the two secrets are throwaway text. */
import type { AppConfig } from '../../src/server/contracts.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { createHdEvents, type HdEvents, type HdEventsSettings, type SenderOptions } from '../../src/server/hd-events/index.js';
import { engines } from '../server/helpers.js';
import { ADMIN, FakeClock, FIXED_NOW, world, type World, type WorldOptions } from '../ops/helpers.js';
import { StandInCollector } from './collector.js';

export const SETTINGS: HdEventsSettings = {
  url: 'https://collector.halleydesk.example',
  key: 'throwaway-collector-credential-for-tests-0001',
  tenant: 'demo-motors',
  hashSecret: 'throwaway-hash-secret-for-tests-only-0002',
};

export type Log = { level: string; obj: unknown; msg?: string };

export interface HdWorld {
  w: World;
  db: PlatformDb;
  clock: FakeClock;
  hd: HdEvents;
  collector: StandInCollector;
  /** what the outcome events code logged */
  logs: Log[];
  rows(): Promise<OutboxRow[]>;
  close(): Promise<void>;
}

export interface OutboxRow {
  event_id: string; event_name: string; body: string; status: string; attempts: number;
  next_try_at: Date; created_at: Date; last_code: number | null; last_error: string | null; delivered_at: Date | null;
}

export async function outboxRows(db: PlatformDb): Promise<OutboxRow[]> {
  const { rows } = await db.query<Record<string, unknown>>(
    'SELECT event_id::text AS event_id, event_name, body, status, attempts, next_try_at, created_at, last_code, last_error, delivered_at FROM hd_events_outbox ORDER BY seq');
  const date = (v: unknown): Date => (v instanceof Date ? v : new Date(String(v)));
  return rows.map((r) => ({
    event_id: String(r.event_id), event_name: String(r.event_name), body: String(r.body), status: String(r.status), attempts: Number(r.attempts),
    next_try_at: date(r.next_try_at), created_at: date(r.created_at), last_code: r.last_code === null ? null : Number(r.last_code),
    last_error: r.last_error === null ? null : String(r.last_error), delivered_at: r.delivered_at === null ? null : date(r.delivered_at),
  }));
}

export interface HdWorldOptions extends Omit<WorldOptions, 'db' | 'clock' | 'outcomes' | 'runner'> {
  sender?: SenderOptions;
  settings?: Partial<HdEventsSettings>;
  /** a database the test opened (to start the product again on it); the test closes it */
  db?: PlatformDb;
}

/** a world with outcome events on; the sender runs only when the test calls hd.sender.runOnce() or starts it */
export async function hdWorld(o: HdWorldOptions = {}): Promise<HdWorld> {
  const db = o.db ?? await engines[0]!.open();
  const clock = new FakeClock((o.now ?? FIXED_NOW).getTime());
  const settings = { ...SETTINGS, ...o.settings };
  const collector = new StandInCollector(SETTINGS.key, SETTINGS.tenant);
  const logs: Log[] = [];
  const at = (level: string) => (obj: object | string, msg?: string) => { logs.push({ level, obj, msg }); };
  const log = { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') };
  const hd = createHdEvents({ settings, db, log, now: clock.now, sender: { fetch: collector.fetch, ...o.sender } });
  const { sender: _s, settings: _t, db: _d, config, ...rest } = o;
  const w = await world({ ...rest, db, clock, outcomes: hd.outbox, config: { ...config, hdEvents: settings } as Partial<AppConfig> });
  // as in main.ts: a command that stored an event is followed by a look at the outbox
  w.bus.subscribe((e) => { if (e.type === 'changed') hd.sender.wake(); });
  return {
    w, db, clock, hd, collector, logs,
    rows: () => outboxRows(db),
    async close() { await hd.sender.stop(); await w.close(); if (!o.db) await db.close(); },
  };
}

/** an administrator chooses the comparison group's share (0% is a choice too): from then on every renewal loaded,
    and every one still waiting, is reported in its group (src/core/calls/holdout.ts) */
export async function chooseShare(w: World, pct: number): Promise<void> {
  await w.runner.run('pilot.setComparisonGroup', { pct }, ADMIN);
}

/** send until nothing more is due now */
export async function deliver(h: HdWorld): Promise<void> {
  for (let i = 0; i < 20; i++) {
    const r = await h.hd.sender.runOnce();
    if (r.delivered + r.failed === 0) return;
  }
}
