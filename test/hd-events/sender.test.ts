/* Delivery: what the sender does with each answer of the collector, and that a collector
   which is down, slow or refusing never fails or delays a call. */
import { afterEach, describe, expect, it } from 'vitest';
import { SYSTEM } from '../../src/core/kernel.js';
import type { OutcomeFact } from '../../src/core/types.outcomes.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { createHdEvents, type HdEvents, type SenderOptions } from '../../src/server/hd-events/index.js';
import { GIVE_UP_AFTER_MS, problemFields, RETRY_WAITS_SEC, retryWaitSec, verdictFor } from '../../src/server/hd-events/sender.js';
import { engines } from '../server/helpers.js';
import { DESK, FakeClock, FIXED_NOW, importList } from '../ops/helpers.js';
import { StandInCollector, type Behaviour } from './collector.js';
import { chooseShare, deliver, hdWorld, outboxRows, SETTINGS, type HdWorld, type Log } from './helpers.js';

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { while (closers.length) await closers.pop()!(); });

interface Bare { db: PlatformDb; clock: FakeClock; hd: HdEvents; collector: StandInCollector; logs: Log[] }
/** the outbox and the sender on their own: no calls, no world */
async function bare(sender: SenderOptions = {}, url = SETTINGS.url, useCollectorFetch = true): Promise<Bare> {
  const db = await engines[0]!.open();
  const clock = new FakeClock(FIXED_NOW.getTime());
  const collector = new StandInCollector(SETTINGS.key, SETTINGS.tenant);
  const logs: Log[] = [];
  const at = (level: string) => (obj: object | string, msg?: string) => { logs.push({ level, obj, msg }); };
  const hd = createHdEvents({
    settings: { ...SETTINGS, url }, db, now: clock.now, log: { debug: at('debug'), info: at('info'), warn: at('warn'), error: at('error') },
    sender: { ...(useCollectorFetch ? { fetch: collector.fetch } : {}), ...sender },
  });
  closers.push(async () => { await hd.sender.stop(); await db.close(); });
  return { db, clock, hd, collector, logs };
}
const fact = (n: number): OutcomeFact => ({ event: 'renewal.contacted', policyNo: 'DM-S-' + String(n).padStart(4, '0'), endDate: '2026-11-25', at: '2026-11-20T10:00:00+05:30' });
const state = async (db: PlatformDb) => (await outboxRows(db)).map((r) => [r.status, r.attempts, r.last_code]);

describe('what each answer means', () => {
  it('201 and 200 are delivered; 409, 422 and 403 are never tried again; everything else is tried later', () => {
    expect([201, 200].map(verdictFor)).toEqual(['delivered', 'delivered']);
    expect([409, 422, 403].map(verdictFor)).toEqual(['failed', 'failed', 'failed']);
    expect([401, 500, 502, 503, 504, 429, 404, 301, 307, 400].map(verdictFor)).toEqual(Array(10).fill('later'));
  });

  it('the wait grows from 30 seconds to an hour and stays there', () => {
    expect(RETRY_WAITS_SEC).toEqual([30, 60, 120, 300, 600, 1200, 2400, 3600]);
    expect([0, 1, 2, 7, 8, 50].map(retryWaitSec)).toEqual([30, 60, 120, 3600, 3600, 3600]);
    for (let i = 1; i < RETRY_WAITS_SEC.length; i++) expect(RETRY_WAITS_SEC[i]!).toBeGreaterThan(RETRY_WAITS_SEC[i - 1]!);
    expect(GIVE_UP_AFTER_MS).toBe(7 * 24 * 3600 * 1000);
  });

  it('from a 422 answer only field names are kept, never a value or a sentence', () => {
    expect(problemFields(JSON.stringify({ error: 'invalid_event', problems: [{ field: 'data.policy_key', problem: 'must be 64 hex characters, got DM-T-0001' }, { field: 'occurred_at', problem: 'x' }] }))).toEqual(['data.policy_key', 'occurred_at']);
    expect(problemFields(JSON.stringify({ errors: { 'data.reason': ['not allowed'], tenant_id: 'bad' } }))).toEqual(['data.reason', 'tenant_id']);
    expect(problemFields(JSON.stringify({ problems: ['data.channel', 'a whole sentence about the customer Sample Customer One'] }))).toEqual(['data.channel']);
    // the real collector's answer (hd_collector/api.py and events.py): one line per problem, the field before the first ":"
    expect(problemFields('{"error":"invalid_event","problems":["data.policy_key: does not match the schema (pattern)"]}')).toEqual(['data.policy_key']);
    expect(problemFields(JSON.stringify({ error: 'invalid_event', problems: [
      'data.end_date: not a real date', 'data: unknown field(s) not allowed: name, phone', '(event): event_id is required',
      'the customer Sample Customer One: on 9000000001', 'data.reason: does not match the schema (enum)',
    ] }))).toEqual(['data.end_date', 'data', 'data.reason']);
    expect(problemFields('<html>Bad gateway</html>')).toEqual([]);
    expect(problemFields('')).toEqual([]);
  });
});

describe('the sender', () => {
  it('posts each event once to <address>/v1/events with the credential, oldest first, and marks it delivered', async () => {
    const b = await bare();
    await b.hd.outbox.record(b.db, [fact(1), fact(2), fact(3)]);
    b.clock.advance(4000);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 3, failed: 0, waiting: 0 });
    expect(b.collector.requests.map((r) => [r.url, r.method, r.authorization, r.contentType, r.redirect, r.status])).toEqual(
      Array(3).fill(['https://collector.halleydesk.example/v1/events', 'POST', 'Bearer ' + SETTINGS.key, 'application/json', 'manual', 201]));
    const rows = await outboxRows(b.db);
    expect(rows.map((r) => [r.status, r.attempts, r.last_code, r.last_error])).toEqual(Array(3).fill(['delivered', 0, 201, null]));
    expect(rows.map((r) => r.delivered_at?.getTime())).toEqual(Array(3).fill(FIXED_NOW.getTime() + 4000));
    // what was sent is exactly what was stored, in the order it was stored
    expect(b.collector.requests.map((r) => r.body)).toEqual(rows.map((r) => r.body));
    expect(b.collector.events.map((e) => e.event_id)).toEqual(rows.map((r) => r.event_id));
    // nothing is sent twice
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 0 });
    expect(b.collector.requests).toHaveLength(3);
  });

  it('treats 200 (the collector already has this event) as delivered', async () => {
    const b = await bare();
    await b.hd.outbox.record(b.db, [fact(1)]);
    const [row] = await outboxRows(b.db);
    // the collector got it, but this product never heard the answer
    expect(b.collector.receive('Bearer ' + SETTINGS.key, row!.body).status).toBe(201);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 1, failed: 0, waiting: 0 });
    expect(await state(b.db)).toEqual([['delivered', 0, 200]]);
    expect(b.collector.events).toHaveLength(1);
  });

  it.each([
    [409, 'the collector already holds an event with this id and other content'],
    [422, 'the collector found the event malformed: data.channel'],
    [403, 'the collector refused this event for this credential or tenant'],
  ])('marks an event failed on %i and never sends it again', async (status, note) => {
    const b = await bare();
    await b.hd.outbox.record(b.db, [fact(1), fact(2)]);
    b.collector.behaviour = { status, body: JSON.stringify({ error: 'x', problems: [{ field: 'data.channel', problem: 'not allowed' }] }) };
    // a refused event does not hold up the one behind it
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 2, waiting: 0 });
    const rows = await outboxRows(b.db);
    expect(rows.map((r) => [r.status, r.attempts, r.last_code])).toEqual(Array(2).fill(['failed', 0, status]));
    expect(rows[0]!.last_error).toBe(note);
    b.collector.behaviour = 'check';
    b.clock.advance(8 * 24 * 3600_000);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 0 });
    expect(b.collector.requests).toHaveLength(2);
    expect((await outboxRows(b.db)).map((r) => r.status)).toEqual(['failed', 'failed']);
  });

  it.each([
    ['401', { status: 401 } as Behaviour, 401, 'the collector did not accept the credential (HD_EVENTS_KEY)'],
    ['500', { status: 500, body: 'Internal error' } as Behaviour, 500, 'the collector answered 500'],
    ['503', { status: 503 } as Behaviour, 503, 'the collector answered 503'],
    ['no connection', 'down' as Behaviour, null, 'the collector could not be reached (ECONNREFUSED)'],
    ['no answer in time', 'hang' as Behaviour, null, 'no answer within 0.2 seconds'],
  ])('keeps an event for another try on %s, and delivers it once the collector is well again', async (_name, behaviour, code, note) => {
    const b = await bare({ timeoutMs: 200 });
    await b.hd.outbox.record(b.db, [fact(1), fact(2), fact(3)]);
    b.collector.behaviour = behaviour;
    // the first failure ends the pass: one request, not one per waiting event
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 1 });
    expect(b.collector.requests).toHaveLength(1);
    let rows = await outboxRows(b.db);
    expect(rows.map((r) => [r.status, r.attempts, r.last_code])).toEqual([['pending', 1, code], ['pending', 0, null], ['pending', 0, null]]);
    expect(rows[0]!.last_error).toBe(note);
    expect(rows[0]!.next_try_at.getTime()).toBe(FIXED_NOW.getTime() + 30_000);

    // well again: the events behind it go at once, the one that waited goes when its wait is over
    b.collector.behaviour = 'check';
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 2, failed: 0, waiting: 0 });
    b.clock.advance(29_000);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 0 });
    b.clock.advance(1_000);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 1, failed: 0, waiting: 0 });
    rows = await outboxRows(b.db);
    expect(rows.map((r) => [r.status, r.attempts, r.last_code, r.last_error])).toEqual([['delivered', 1, 201, null], ['delivered', 0, 201, null], ['delivered', 0, 201, null]]);
    expect(b.collector.events).toHaveLength(3);
  });

  it('waits longer after each failed try, up to an hour, and gives up after 7 days, keeping the row marked failed', async () => {
    const b = await bare();
    await b.hd.outbox.record(b.db, [fact(1)]);
    b.collector.behaviour = { status: 500 };
    const waits: number[] = [];
    let tries = 0;
    for (;;) {
      const r = await b.hd.sender.runOnce();
      tries++;
      const [row] = await outboxRows(b.db);
      if (r.failed) break;
      expect(r).toEqual({ delivered: 0, failed: 0, waiting: 1 });
      const wait = row!.next_try_at.getTime() - b.clock.t;
      waits.push(wait / 1000);
      // not before its time
      b.clock.advance(wait - 1);
      expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 0 });
      b.clock.advance(1);
      if (tries > 400) throw new Error('the sender never gave up');
    }
    expect(waits.slice(0, 9)).toEqual([30, 60, 120, 300, 600, 1200, 2400, 3600, 3600]);
    expect(waits.slice(8).every((w) => w === 3600)).toBe(true);
    const [row] = await outboxRows(b.db);
    expect([row!.status, row!.last_code, row!.last_error]).toEqual(['failed', 500, 'not delivered in 7 days; last: the collector answered 500']);
    expect(b.clock.t - row!.created_at.getTime()).toBeGreaterThanOrEqual(GIVE_UP_AFTER_MS);
    expect(b.clock.t - row!.created_at.getTime()).toBeLessThan(GIVE_UP_AFTER_MS + 3600_000);
    expect(b.collector.requests).toHaveLength(tries);
    // the row stays, and is not sent again even when the collector is back
    b.collector.behaviour = 'check';
    b.clock.advance(24 * 3600_000);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 0 });
    expect((await outboxRows(b.db)).map((r) => r.status)).toEqual(['failed']);
    expect(b.logs.filter((l) => l.level === 'error').map((l) => l.msg)).toEqual(['outcome event given up after 7 days: the collector answered 500']);
  });

  it('takes up an event again when the sender that had it stopped without reporting', async () => {
    const b = await bare({ staleMs: 120_000 });
    await b.hd.outbox.record(b.db, [fact(1)]);
    expect((await b.hd.outbox.claim(b.db, 120_000))?.eventName).toBe('renewal.contacted');
    expect(await state(b.db)).toEqual([['sending', 0, null]]);
    // another sender does not take it while it is held
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 0 });
    b.clock.advance(121_000);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 1, failed: 0, waiting: 0 });
    expect(b.collector.events).toHaveLength(1);
  });

  it('logs the event name, its id and the answer code: never an event body or the credential', async () => {
    // one event per pass, so each answer below meets the next event in turn
    const b = await bare({ timeoutMs: 100, maxPerPass: 1 });
    await b.hd.outbox.record(b.db, [fact(1), fact(2), fact(3), fact(4), fact(5)]);
    const rows = await outboxRows(b.db);
    const answers: Behaviour[] = ['check', { status: 422, body: JSON.stringify({ problems: [{ field: 'data.channel', problem: 'the value voice for policy DM-S-0002 is not allowed' }] }) }, { status: 409 }, { status: 500, body: 'echo: ' + rows[3]!.body }, 'down', 'hang', { status: 401 }];
    for (const a of answers) { b.collector.behaviour = a; await b.hd.sender.runOnce(); b.clock.advance(3700_000); }
    expect(b.logs.map((l) => [l.level, l.obj])).toEqual([
      ['info', { event: 'renewal.contacted', id: rows[0]!.event_id, code: 201 }],
      ['error', { event: 'renewal.contacted', id: rows[1]!.event_id, code: 422, fields: ['data.channel'] }],
      ['error', { event: 'renewal.contacted', id: rows[2]!.event_id, code: 409 }],
      ['warn', { event: 'renewal.contacted', id: rows[3]!.event_id, code: 500, attempt: 1, inSec: 30 }],
      ['warn', { event: 'renewal.contacted', id: rows[3]!.event_id, code: null, attempt: 2, inSec: 60 }],
      ['warn', { event: 'renewal.contacted', id: rows[3]!.event_id, code: null, attempt: 3, inSec: 120 }],
      ['warn', { event: 'renewal.contacted', id: rows[3]!.event_id, code: 401, attempt: 4, inSec: 300 }],
    ]);
    const everything = JSON.stringify(b.logs) + JSON.stringify((await outboxRows(b.db)).map((r) => r.last_error));
    for (const secret of [SETTINGS.key, SETTINGS.hashSecret, 'Bearer', 'policy_key', 'DM-S-', 'echo', 'is not allowed']) expect(everything).not.toContain(secret);
    for (const r of rows) expect(everything).not.toContain(JSON.parse(r.body).data.policy_key);
  });

  it('started, it looks at the outbox on its own, soon after a command stored an event', async () => {
    const h = await hdWorld({ sender: { intervalMs: 60_000 } });
    closers.push(() => h.close());
    h.hd.sender.start();
    // the first look, shortly after the start, finds nothing
    await new Promise((r) => setTimeout(r, 350));
    expect(h.collector.requests).toEqual([]);
    // the share is chosen first, so the import reports the policy's group at once
    await chooseShare(h.w, 0);
    await importList(h.w, [{ no: 'DM-S-0101', name: 'Sample Customer One', phone: '9000000101', expiresInDays: 5 }]);
    // nothing is sent inside the command: the look comes a moment later, on the sender's own timer
    expect(h.collector.requests).toEqual([]);
    for (let i = 0; i < 40 && h.collector.events.length < 1; i++) await new Promise((r) => setTimeout(r, 50));
    expect(h.collector.names()).toEqual(['renewal.assigned']);
    await h.hd.sender.stop();
    // stopped, it sends nothing more
    await h.w.runner.run('dnc.add', { policyNo: 'DM-S-0101' }, DESK);
    await new Promise((r) => setTimeout(r, 400));
    expect(h.collector.names()).toEqual(['renewal.assigned']);
    expect((await h.rows()).map((r) => r.status)).toEqual(['delivered', 'pending']);
  });
});

describe('a call is never failed or delayed by the collector', () => {
  const cases: [string, Behaviour, string, number | null][] = [
    ['down', 'down', 'pending', null],
    ['slow', 'hang', 'pending', null],
    ['answering 401', { status: 401 }, 'pending', 401],
    ['answering 409', { status: 409 }, 'failed', 409],
    ['answering 422', { status: 422, body: '{"problems":[{"field":"data.group"}]}' }, 'failed', 422],
    ['answering 500', { status: 500 }, 'pending', 500],
  ];
  it.each(cases)('collector %s: the call runs to its usual end, and the outbox row ends in the right state', async (_name, behaviour, status, code) => {
    const h: HdWorld = await hdWorld({ sender: { timeoutMs: 1500 } });
    closers.push(() => h.close());
    h.collector.behaviour = behaviour;
    // the share is chosen first, so the import stores the policy's renewal.assigned for the sender to be busy with
    await chooseShare(h.w, 0);
    await importList(h.w, [{ no: 'DM-S-0201', name: 'Sample Customer Two', phone: '9000000201', expiresInDays: 5 }]);

    // a delivery is in progress while the call is made
    let settled = false;
    const pass = h.hd.sender.runOnce().finally(() => { settled = true; });
    await new Promise((r) => setTimeout(r, 30));
    expect(h.collector.requests).toHaveLength(1);
    const started = Date.now();
    await h.w.ops.scheduler.runOnce();
    const took = Date.now() - started;

    // the call, its report, the lead and the payment link message are all as with a healthy collector
    const [call] = await h.w.store.list('call', { where: { policyNo: 'DM-S-0201' } });
    expect([call!.outcome, call!.status, call!.connected]).toEqual(['renewal_agreed', 'completed', true]);
    expect((await h.w.store.list('lead', { where: { policyNo: 'DM-S-0201' } })).map((l) => l.temp)).toEqual(['hot']);
    expect(h.w.wa.sent.map((m) => m.template)).toEqual(['payment']);
    expect(h.w.logs.filter((l) => l.level === 'error')).toEqual([]);
    if (behaviour === 'hang') {
      // the collector has still not answered: the call did not wait for it
      expect(settled).toBe(false);
      expect(took).toBeLessThan(1400);
    }
    // the call's own events were stored with it, whatever the collector does
    expect((await h.rows()).map((r) => r.event_name)).toEqual(['renewal.assigned', 'renewal.contacted', 'case.finished']);

    await pass;
    const first = (await h.rows())[0]!;
    expect([first.status, first.last_code]).toEqual([status, code]);
    expect(first.attempts).toBe(status === 'pending' ? 1 : 0);
    expect(h.collector.events).toEqual([]);

    // the collector is well again: what may be tried again is delivered, what was refused stays failed
    h.collector.behaviour = 'check';
    h.clock.advance(31_000);
    await deliver(h);
    expect((await h.rows()).map((r) => r.status)).toEqual([status === 'failed' ? 'failed' : 'delivered', 'delivered', 'delivered']);
  });

  it('a payment confirmation from the gateway is answered while the collector hangs', async () => {
    const h: HdWorld = await hdWorld({ sender: { timeoutMs: 1500 } });
    closers.push(() => h.close());
    await importList(h.w, [{ no: 'DM-S-0301', name: 'Sample Customer Three', phone: '9000000301', expiresInDays: 5 }]);
    await h.w.ops.scheduler.runOnce();
    await deliver(h);
    h.collector.behaviour = 'hang';
    const link = (await h.w.store.get('policy', 'DM-S-0301'))!.link!;
    const started = Date.now();
    const res = await h.w.runner.run('payments.confirm', { linkId: link.id, source: 'gateway', ref: 'pay_SAMPLE3', amount: link.amount }, SYSTEM) as { status: string };
    expect(res.status).toBe('confirmed');
    const pass = h.hd.sender.runOnce();
    await h.w.runner.run('leads.addNote', { leadId: (await h.w.store.list('lead'))[0]!.id, text: 'Thanked the customer.' }, DESK);
    expect(Date.now() - started).toBeLessThan(1400);
    await pass;
    const row = (await h.rows()).at(-1)!;
    expect([row.event_name, row.status, row.attempts, row.last_error]).toEqual(['renewal.completed', 'pending', 1, 'no answer within 1.5 seconds']);
  });
});

describe('over real HTTP on this machine', () => {
  it('Node\'s own fetch delivers to the stand-in, which checks the event', async () => {
    const collector = new StandInCollector(SETTINGS.key, SETTINGS.tenant);
    const server = await collector.listen();
    closers.push(() => server.close());
    const b = await bare({}, server.url, false);
    await b.hd.outbox.record(b.db, [fact(1), { event: 'renewal.closed', policyNo: 'DM-S-0001', endDate: '2026-11-25', at: '2026-11-20T10:05:00+05:30', reason: 'opted_out' }]);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 2, failed: 0, waiting: 0 });
    expect(collector.requests.map((r) => [r.method, r.url, r.authorization, r.contentType, r.status])).toEqual(Array(2).fill(['POST', '/v1/events', 'Bearer ' + SETTINGS.key, 'application/json', 201]));
    expect(collector.names()).toEqual(['renewal.contacted', 'renewal.closed']);
  });

  it('a wrong credential is answered 401 and the event waits', async () => {
    const collector = new StandInCollector('another-throwaway-credential-for-tests-0009', SETTINGS.tenant);
    const server = await collector.listen();
    closers.push(() => server.close());
    const b = await bare({}, server.url, false);
    await b.hd.outbox.record(b.db, [fact(1)]);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 1 });
    expect(await state(b.db)).toEqual([['pending', 1, 401]]);
  });

  it('does not follow a redirect: the event and the credential go nowhere else, and the event waits', async () => {
    const elsewhere = new StandInCollector(SETTINGS.key, SETTINGS.tenant);
    const other = await elsewhere.listen();
    closers.push(() => other.close());
    const collector = new StandInCollector(SETTINGS.key, SETTINGS.tenant);
    collector.behaviour = { status: 307, headers: { location: other.url + '/v1/events' } };
    const server = await collector.listen();
    closers.push(() => server.close());
    const b = await bare({}, server.url, false);
    await b.hd.outbox.record(b.db, [fact(1)]);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 1 });
    expect(collector.requests).toHaveLength(1);
    expect(elsewhere.requests).toEqual([]);
    expect(await state(b.db)).toEqual([['pending', 1, 307]]);
  });

  it('a collector that never answers is given up on after the time-out, and one that is not there is tried again later', async () => {
    const collector = new StandInCollector(SETTINGS.key, SETTINGS.tenant);
    collector.behaviour = 'hang';
    const server = await collector.listen();
    const b = await bare({ timeoutMs: 250 }, server.url, false);
    await b.hd.outbox.record(b.db, [fact(1)]);
    const started = Date.now();
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 1 });
    expect(Date.now() - started).toBeLessThan(2000);
    let [row] = await outboxRows(b.db);
    expect([row!.status, row!.attempts, row!.last_code, row!.last_error]).toEqual(['pending', 1, null, 'no answer within 0.3 seconds']);

    // the collector goes away altogether
    await server.close();
    b.clock.advance(30_000);
    expect(await b.hd.sender.runOnce()).toEqual({ delivered: 0, failed: 0, waiting: 1 });
    [row] = await outboxRows(b.db);
    expect([row!.status, row!.attempts, row!.last_code]).toEqual(['pending', 2, null]);
    expect(row!.last_error).toMatch(/^the collector could not be reached( \(ECONNREFUSED\))?$/);
    expect(row!.next_try_at.getTime() - b.clock.t).toBe(60_000);
  });
});
