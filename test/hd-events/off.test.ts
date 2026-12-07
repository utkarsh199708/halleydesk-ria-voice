/* HD_EVENTS=off, the default: nothing is built, stored or sent, and the product does exactly
   what it does with the setting on, minus the events. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { defineCommand, type Ctx } from '../../src/core/kernel.js';
import { defaultRules, type Policy } from '../../src/core/types.js';
import { inComparisonGroup } from '../../src/core/calls/holdout.js';
import { createBus } from '../../src/server/bus.js';
import { createRunner } from '../../src/server/runner.js';
import { HdOutbox } from '../../src/server/hd-events/outbox.js';
import { engines } from '../server/helpers.js';
import { ADMIN, DESK, FIXED_NOW, importList, world, type World } from '../ops/helpers.js';
import { deliver, hdWorld, outboxRows, SETTINGS, type HdWorld } from './helpers.js';

const closers: (() => Promise<void>)[] = [];
afterEach(async () => { vi.restoreAllMocks(); while (closers.length) await closers.pop()!(); });

/** one customer agrees and pays, one opts out, one asks for a person who then takes over */
async function journey(w: World): Promise<void> {
  await importList(w, [
    { no: 'DM-T-0051', name: 'Sample Customer Fifty-one', phone: '9000000051', expiresInDays: 5 },
    { no: 'DM-T-0052', name: 'Sample Customer Fifty-two', phone: '9000000052', expiresInDays: 6 },
    { no: 'DM-T-0053', name: 'Sample Customer Fifty-three', phone: '9000000053', expiresInDays: 7 },
  ]);
  let accepted = false;
  for (let i = 0; i < 8; i++) {
    await w.ops.scheduler.runOnce();
    // a handover waits a minute for its person: it is taken as soon as it is raised
    const [handover] = await w.store.list('handover', { where: { policyNo: 'DM-T-0053' } });
    if (handover && !accepted) { await w.runner.run('handover.accept', { id: handover.id }, DESK); accepted = true; }
    w.clock.advance(60_000);
  }
  expect(accepted).toBe(true);
  const paid = (await w.store.get('policy', 'DM-T-0051'))!;
  const route = w.ops.routes.find((r) => r.method === 'POST' && r.path === '/api/payments/confirmations')!;
  const csv = 'policy_no,amount,reference,paid_on\nDM-T-0051,' + paid.link!.amount + ',SAMPLE-REF-51,2026-11-20';
  const out = await route.handler({ method: 'POST', path: route.path, query: {}, headers: {}, body: csv, rawBody: csv, actor: ADMIN } as never);
  expect(out.status).toBe(200);
}
const customer = (req: { policyNo: string }) => ({
  kind: 'scripted' as const,
  replies: req.policyNo === 'DM-T-0052' ? ['me', 'go', 'dnc'] : req.policyNo === 'DM-T-0053' ? ['me', 'human'] : ['me', 'go', 'renew', 'wa'],
});

/** What the product did, without the parts that are random on every run (link tokens) and without the one field
    kept for outcome events only: the group each renewal was reported in (Policy.assignment). */
async function record(w: World): Promise<unknown> {
  const strip = (v: unknown): unknown => JSON.parse(JSON.stringify(v, (k, x) => (k === 'token' || k === 'url' || k === 'payment_link' || (typeof x === 'string' && /https?:\/\//.test(x)) ? '(varies)' : x)));
  return strip({
    policies: (await w.store.list('policy')).map(({ assignment: _a, ...p }: Policy) => p),
    leads: await w.store.list('lead'),
    calls: (await w.store.list('call')).map((c) => [c.id, c.policyNo, c.outcome, c.status, c.connected, c.handler]),
    handovers: await w.store.list('handover'),
    activity: (await w.store.listAudit({})).map((a) => [a.who, a.action, a.text, a.policyNo]),
    messages: w.wa.sent.map((m) => [m.to, m.template]),
    jobs: (await w.db.query<{ kind: string; effect_type: string | null; status: string }>('SELECT kind, effect_type, status FROM jobs ORDER BY id')).rows,
  });
}

describe('HD_EVENTS=off', () => {
  it('stores no event and makes no network call through a whole journey', async () => {
    const fetched = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('no network call may be made'); });
    const w = await world({ customer });
    closers.push(() => w.close());
    await journey(w);
    expect((await w.store.get('policy', 'DM-T-0051'))!.status).toBe('Renewed');
    expect((await w.store.get('policy', 'DM-T-0052'))!.dnc).toBe(true);
    expect(await outboxRows(w.db)).toEqual([]);
    expect(fetched).not.toHaveBeenCalled();
  });

  it('the same journey with the setting on leaves the same policies, leads, calls, activity, messages and jobs', async () => {
    const off = await world({ customer });
    closers.push(() => off.close());
    await journey(off);

    const on: HdWorld = await hdWorld({ customer });
    closers.push(() => on.close());
    await journey(on.w);
    await deliver(on);
    expect(on.collector.events.length).toBeGreaterThan(8);
    expect(on.collector.named('renewal.completed')).toHaveLength(1);

    expect(await record(on.w)).toEqual(await record(off));
    // with the setting off nothing is kept for the events; on, each policy called is reported in Ria's group
    expect((await off.store.list('policy')).map((p) => p.assignment)).toEqual([undefined, undefined, undefined]);
    expect((await on.w.store.list('policy')).map((p) => p.assignment?.group)).toEqual(['ria', 'ria', 'ria']);
  });

  it('the comparison group works as before: every policy follows each new share, and nothing is kept for the events', async () => {
    const w = await world();
    closers.push(() => w.close());
    const rows = Array.from({ length: 20 }, (_, i) => ({ no: 'DM-G-' + String(i + 1).padStart(4, '0'), name: 'Sample Customer G' + (i + 1), phone: '90000001' + String(i + 1).padStart(2, '0'), expiresInDays: 5 }));
    await importList(w, rows);
    for (const pct of [50, 10, 0, 30]) {
      await w.runner.run('pilot.setComparisonGroup', { pct }, ADMIN);
      const policies = await w.store.list('policy');
      expect(policies.map((p) => [p.no, p.holdout]), pct + '%').toEqual(rows.map((r) => [r.no, inComparisonGroup(r.no, pct)]));
      expect(policies.every((p) => p.assignment === undefined)).toBe(true);
    }
    expect((await w.store.rules()).holdoutSetAt).toBeUndefined();
    // Ria calls by the share of the day: the scheduler runs until three passes in a row start no new call
    let calls = -1;
    for (let i = 0, still = 0; i < 60 && still < 3; i++) {
      await w.ops.scheduler.runOnce();
      w.clock.advance(60_000);
      const n = (await w.store.list('call')).length;
      still = n === calls ? still + 1 : 0;
      calls = n;
    }
    expect([...new Set((await w.store.list('call')).map((c) => c.policyNo))].sort()).toEqual(rows.map((r) => r.no).filter((no) => !inComparisonGroup(no, 30)));
    expect(await outboxRows(w.db)).toEqual([]);
  });
});

describe('the command runner', () => {
  const stated: unknown[] = [];
  const probe = defineCommand({
    name: 'test.states',
    summary: 'States an outcome fact when it is given the means',
    allow: 'any',
    schema: z.object({ fail: z.boolean().optional() }),
    async run(ctx: Ctx, a) {
      stated.push(typeof ctx.outcome);
      ctx.outcome?.({ event: 'renewal.contacted', policyNo: 'DM-T-0061', endDate: '2026-11-25', at: '2026-11-20T10:00:00+05:30' });
      ctx.audit('note', 'A test command ran.');
      if (a.fail) throw new Error('the change could not be saved');
      return { ok: true };
    },
  });
  const now = (): Date => FIXED_NOW;

  it('gives a command no way to state a fact when there is nowhere to store it', async () => {
    const db = await engines[0]!.open();
    closers.push(() => db.close());
    stated.length = 0;
    const runner = createRunner({ db, commands: [probe], bus: createBus(), now, defaultRules });
    await runner.run('test.states', {}, ADMIN);
    expect(stated).toEqual(['undefined']);
    expect(await outboxRows(db)).toEqual([]);
  });

  it('stores a fact with the change it belongs to: saved together, undone together', async () => {
    const db = await engines[0]!.open();
    closers.push(() => db.close());
    stated.length = 0;
    const logs: unknown[] = [];
    const outbox = new HdOutbox(SETTINGS, { error: (o) => { logs.push(o); } }, now);
    const runner = createRunner({ db, commands: [probe], bus: createBus(), now, defaultRules, outcomes: outbox });
    await expect(runner.run('test.states', { fail: true }, ADMIN)).rejects.toThrow('the change could not be saved');
    expect(await outboxRows(db)).toEqual([]);
    await runner.run('test.states', {}, ADMIN);
    await runner.run('test.states', {}, ADMIN);
    expect(stated).toEqual(['function', 'function', 'function']);
    // the same fact twice: one row
    const rows = await outboxRows(db);
    expect(rows.map((r) => [r.event_name, r.status, r.attempts])).toEqual([['renewal.contacted', 'pending', 0]]);
    expect(rows[0]!.next_try_at.getTime()).toBe(FIXED_NOW.getTime());
    expect(logs).toEqual([]);
  });

  it('a fact that cannot be stored never fails the change: the change is saved and the problem is logged', async () => {
    const db = await engines[0]!.open();
    closers.push(() => db.close());
    const logs: { obj: unknown; msg?: string }[] = [];
    const outbox = new HdOutbox(SETTINGS, { error: (obj, msg) => { logs.push({ obj, msg }); } }, now);
    const runner = createRunner({ db, commands: [probe], bus: createBus(), now, defaultRules, outcomes: outbox });
    await db.exec('ALTER TABLE hd_events_outbox RENAME TO hd_events_outbox_away');
    expect(await runner.run('test.states', {}, ADMIN)).toEqual({ ok: true });
    const { rows } = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM audit_log WHERE text = 'A test command ran.'");
    expect(Number(rows[0]!.n)).toBe(1);
    expect(logs).toHaveLength(1);
    expect(logs[0]!.msg).toMatch(/^outcome events could not be stored; the change they belong to is saved without them$/);
    // what is logged is a count and the database's reason, never an event
    expect(JSON.stringify(logs)).not.toContain('policy_key');
    await db.exec('ALTER TABLE hd_events_outbox_away RENAME TO hd_events_outbox');

    // a fact that is not a valid event is skipped, named by its field, and the others are stored
    const n = await outbox.record(db, [
      { event: 'renewal.assigned', policyNo: 'DM-T-0062', endDate: 'next year', at: '2026-11-20T10:00:00+05:30', group: 'ria', ruleVersion: 'golden-v1:p0' },
      { event: 'renewal.contacted', policyNo: 'DM-T-0062', endDate: '2026-11-25', at: '2026-11-20T10:00:00+05:30' },
    ]);
    expect(n).toBe(1);
    expect(logs[1]).toEqual({ obj: { event: 'renewal.assigned', why: 'end_date is not a calendar date' }, msg: 'an outcome event could not be built and was not stored' });
  });
});
