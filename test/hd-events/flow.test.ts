/* The facts, at the places where they become true: the list import, the call outcome, the
   payment confirmation, an opt-out, a hand-off to a person. Each test runs the product as
   test/ops does (no network, simulated calls) with HD_EVENTS on, then lets the sender deliver
   to the stand-in collector, which checks every event against the contract.

   Sample data only: tenant demo-motors, made-up customers and numbers. */
import { afterEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/core/kernel.js';
import type { RouteDef } from '../../src/server/contracts.js';
import { keyFor, uuidV5, EVENT_ID_NAMESPACE } from '../../src/server/hd-events/contract.js';
import type { HttpIn, HttpOut } from '../../src/voice/contracts.js';
import { ADMIN, DESK, FakePayments, hmacHex, importList, POSP, type World } from '../ops/helpers.js';
import { deliver, hdWorld, SETTINGS, type HdWorld } from './helpers.js';

const open: HdWorld[] = [];
afterEach(async () => { while (open.length) await open.pop()!.close(); });
async function make(...a: Parameters<typeof hdWorld>): Promise<HdWorld> { const h = await hdWorld(...a); open.push(h); return h; }

const pk = (policyNo: string): string => keyFor(SETTINGS.hashSecret, policyNo);
const RZP = { keyId: 'rzp_test_sample', keySecret: 'throwaway-key-secret', webhookSecret: 'throwaway-hook-secret' };

async function post(w: World, path: string, o: { raw?: string; body?: unknown; headers?: Record<string, string>; actor?: Actor }): Promise<HttpOut> {
  const r: RouteDef | undefined = w.ops.routes.find((x) => x.method === 'POST' && x.path === path);
  if (!r) throw new Error('no route ' + path);
  const raw = o.raw ?? (typeof o.body === 'string' ? o.body : JSON.stringify(o.body ?? ''));
  const req: HttpIn & { actor?: Actor } = { method: 'POST', path, query: {}, headers: o.headers ?? {}, body: o.body, rawBody: raw, ...(o.actor ? { actor: o.actor } : {}) };
  return r.handler(req);
}

/** one sample customer on the list who agrees on the call and is sent a payment link */
async function agreed(h: HdWorld, no: string, phone: string, expiresInDays = 5): Promise<{ linkId: string; amount: number; callId: string }> {
  await importList(h.w, [{ no, name: 'Sample Customer ' + no.slice(-1), phone, expiresInDays }]);
  await h.w.ops.scheduler.runOnce();
  const p = await h.w.store.get('policy', no);
  if (!p?.link) throw new Error('no payment link was opened');
  const [call] = await h.w.store.list('call', { where: { policyNo: no } });
  return { linkId: p.link.id, amount: p.link.amount, callId: call!.id };
}

function paidEvent(linkId: string, amount: number, payId: string): string {
  return JSON.stringify({ entity: 'event', event: 'payment_link.paid', payload: {
    payment_link: { entity: { id: 'plink_sample', reference_id: linkId, amount: amount * 100, amount_paid: amount * 100, status: 'paid' } },
    payment: { entity: { id: payId, amount: amount * 100, method: 'upi', status: 'captured', created_at: 1763613600 } },
  } });
}

describe('a demo run', () => {
  it('produces the expected events in order: assigned for the sample list, then contacted and case.finished per call, then completed on payment', async () => {
    const h = await make({ config: { demo: true } });
    expect(h.w.ops.demo.seeded).toBe(true);
    const policies = await h.w.store.list('policy');
    expect(policies).toHaveLength(12);
    // the sample list is placed in its group before anybody is called
    expect((await h.rows()).map((r) => r.event_name)).toEqual(Array(12).fill('renewal.assigned'));
    await deliver(h);
    expect(h.collector.names()).toEqual(Array(12).fill('renewal.assigned'));
    expect(new Set(h.collector.events.map((e) => e.data.policy_key))).toEqual(new Set(policies.map((p) => pk(p.no))));
    for (const e of h.collector.events) expect(e.data).toMatchObject({ group: 'ria', assignment_rule_version: 'golden-v1:p0' });

    // the planner calls; every simulated customer here confirms who they are and agrees
    for (let i = 0; i < 6; i++) { await h.w.ops.scheduler.runOnce(); h.clock.advance(60_000); }
    const calls = (await h.w.store.list('call')).sort((a, b) => Number(a.id.replace(/\D/g, '')) - Number(b.id.replace(/\D/g, '')));
    expect(calls.length).toBeGreaterThan(0);
    expect(calls.every((c) => c.outcome === 'renewal_agreed')).toBe(true);
    await deliver(h);
    expect(h.collector.names().slice(12)).toEqual(calls.flatMap(() => ['renewal.contacted', 'case.finished']));
    const after = h.collector.events.slice(12);
    calls.forEach((c, i) => {
      expect(after[2 * i]!.data).toEqual({ policy_key: pk(c.policyNo), channel: 'voice' });
      expect(after[2 * i + 1]!.data).toMatchObject({ case_key: keyFor(SETTINGS.hashSecret, c.id), case_type: 'renewal_call', outcome: 'done', person_involved: false, corrected: false });
    });

    // the insurer's record confirms the first customer's payment
    const first = (await h.w.store.get('policy', calls[0]!.policyNo))!;
    const csv = 'policy_no,amount,reference,paid_on\n' + first.no + ',' + first.link!.amount + ',SAMPLE-REF-1,2026-11-20';
    expect((await post(h.w, '/api/payments/confirmations', { body: csv, actor: ADMIN })).status).toBe(200);
    await deliver(h);
    const last = h.collector.events.at(-1)!;
    expect(last.event_name).toBe('renewal.completed');
    expect(last.data).toMatchObject({ policy_key: pk(first.no), closed_by: 'voice', basis: 'paid', payment_confirmed_by: 'insurer', person_involved: false, total_premium_inr: first.link!.amount });
    // the journey of that policy, in the order the collector received it
    expect(h.collector.events.filter((e) => e.data.policy_key === pk(first.no)).map((e) => e.event_name)).toEqual(['renewal.assigned', 'renewal.contacted', 'renewal.completed']);
    expect((await h.rows()).every((r) => r.status === 'delivered')).toBe(true);

    // a second start of the same demo loads nothing and assigns nothing again
    const before = (await h.rows()).length;
    await h.w.ops.scheduler.runOnce();
    expect((await h.rows()).length).toBe(before);
  });
});

describe('a call that ends in a payment', () => {
  it('confirmed by the gateway gives renewal.completed with closed_by voice, once', async () => {
    const h = await make({ config: { payments: { provider: 'razorpay', razorpay: RZP } }, overrides: { payments: new FakePayments() } });
    const { linkId, amount, callId } = await agreed(h, 'DM-T-0001', '9000000001');
    await deliver(h);
    expect(h.collector.names()).toEqual(['renewal.assigned', 'renewal.contacted', 'case.finished']);
    expect(h.collector.events[0]!.data).toEqual({ policy_key: pk('DM-T-0001'), end_date: '2026-11-25', group: 'ria', assignment_rule_version: 'golden-v1:p0' });
    expect(h.collector.events[2]!.data.case_key).toBe(keyFor(SETTINGS.hashSecret, callId));

    h.clock.advance(3 * 3600_000);
    const raw = paidEvent(linkId, amount, 'pay_SAMPLE1');
    const sig = { 'x-razorpay-signature': hmacHex(RZP.webhookSecret, raw) };
    expect((await post(h.w, '/hooks/razorpay', { raw, headers: { ...sig, 'x-razorpay-event-id': 'evt_1' } })).status).toBe(200);
    await deliver(h);
    const done = h.collector.named('renewal.completed');
    expect(done).toHaveLength(1);
    expect(done[0]!.data).toEqual({
      policy_key: pk('DM-T-0001'), closed_by: 'voice', completed_at: done[0]!.data.completed_at, basis: 'paid',
      person_involved: false, total_premium_inr: amount, payment_confirmed_by: 'gateway',
    });
    expect(done[0]).toMatchObject({ tenant_id: 'demo-motors', product: 'ria-voice', schema_version: '1.0', occurred_at: '2026-11-20T13:00:00+05:30' });
    // the id is the one anyone can work out from the fact: namespace, product, tenant, event name, policy key and end date
    expect(done[0]!.event_id).toBe(uuidV5(EVENT_ID_NAMESPACE, ['ria-voice', 'demo-motors', 'renewal.completed', pk('DM-T-0001') + '|2026-11-25'].join('|')));

    // the gateway sends the same payment again, under the same and under a new event id: nothing new is stored or sent
    for (const id of ['evt_1', 'evt_2']) expect((await post(h.w, '/hooks/razorpay', { raw, headers: { ...sig, 'x-razorpay-event-id': id } })).status).toBe(200);
    await deliver(h);
    expect(h.collector.named('renewal.completed')).toHaveLength(1);
    expect((await h.rows()).filter((r) => r.event_name === 'renewal.completed')).toHaveLength(1);
    // a renewed policy is not closed by anything that happens later
    await h.w.runner.run('dnc.add', { policyNo: 'DM-T-0001' }, DESK);
    await deliver(h);
    expect(h.collector.named('renewal.closed')).toEqual([]);
  });

  it('recorded only by a member of staff gives no renewal.completed; the insurer\'s record then gives one, with a person involved', async () => {
    const h = await make();
    const { amount } = await agreed(h, 'DM-T-0002', '9000000002', 1);
    const [lead] = await h.w.store.list('lead', { where: { policyNo: 'DM-T-0002' } });
    await h.w.runner.run('payments.record', { leadId: lead!.id, ref: 'SAMPLE-REF-2', method: 'UPI' }, DESK);
    await deliver(h);
    expect((await h.w.store.get('policy', 'DM-T-0002'))!.status).toBe('Renewed');
    expect(h.collector.named('renewal.completed')).toEqual([]);

    h.clock.set('2026-11-24T11:00:00+05:30');
    const csv = 'policy_no,amount,reference,paid_on\nDM-T-0002,' + amount + ',SAMPLE-REF-2,2026-11-23';
    const r = await post(h.w, '/api/payments/confirmations', { body: csv, actor: ADMIN });
    expect(JSON.parse(r.body!).result).toMatchObject({ confirmed: 1 });
    await deliver(h);
    const done = h.collector.named('renewal.completed');
    expect(done).toHaveLength(1);
    // paid two days after the end date (21 November), as the insurer's record says
    expect(done[0]!.data).toEqual({
      policy_key: pk('DM-T-0002'), closed_by: 'voice', completed_at: '2026-11-23T12:00:00+05:30', basis: 'paid',
      person_involved: true, total_premium_inr: amount, days_after_end_date: 2, payment_confirmed_by: 'insurer',
    });
    expect(done[0]!.occurred_at).toBe('2026-11-24T11:00:00+05:30');
  });
});

describe('a journey that ends with no renewal', () => {
  it('the customer opts out on the call: renewal.closed with opted_out, and the case is rejected', async () => {
    const h = await make({ customer: () => ({ kind: 'scripted', replies: ['me', 'go', 'dnc'] }) });
    await importList(h.w, [{ no: 'DM-T-0003', name: 'Sample Customer Three', phone: '9000000003', expiresInDays: 5 }]);
    await h.w.ops.scheduler.runOnce();
    expect((await h.w.store.get('policy', 'DM-T-0003'))!.dnc).toBe(true);
    await deliver(h);
    expect(h.collector.names()).toEqual(['renewal.assigned', 'renewal.contacted', 'case.finished', 'renewal.closed']);
    expect(h.collector.named('renewal.closed')[0]!.data).toEqual({ policy_key: pk('DM-T-0003'), reason: 'opted_out' });
    expect(h.collector.named('case.finished')[0]!.data).toMatchObject({ outcome: 'rejected', person_involved: false });
  });

  it('a member of staff puts the customer on the do-not-call list: renewal.closed with opted_out, once', async () => {
    const h = await make();
    await importList(h.w, [{ no: 'DM-T-0004', name: 'Sample Customer Four', phone: '9000000004', expiresInDays: 25 }]);
    await h.w.runner.run('dnc.add', { policyNo: 'DM-T-0004' }, DESK);
    await deliver(h);
    expect(h.collector.names()).toEqual(['renewal.assigned', 'renewal.closed']);
    expect(h.collector.events[1]!.data).toEqual({ policy_key: pk('DM-T-0004'), reason: 'opted_out' });
    // taken off the list and put on it again in the same renewal: the same fact, the same id, stored once
    await h.w.runner.run('dnc.undo', { policyNo: 'DM-T-0004', reason: 'The customer asked to be called again' }, ADMIN);
    await h.w.runner.run('dnc.add', { policyNo: 'DM-T-0004' }, DESK);
    await deliver(h);
    expect(h.collector.named('renewal.closed')).toHaveLength(1);
    expect((await h.rows()).map((r) => r.event_name)).toEqual(['renewal.assigned', 'renewal.closed']);
  });

  it('a hand-off to a person: renewal.closed with handed_to_person, a case with a person involved, and case.person_action when the person takes over', async () => {
    const h = await make({ customer: () => ({ kind: 'scripted', replies: ['me', 'human'] }) });
    await importList(h.w, [{ no: 'DM-T-0005', name: 'Sample Customer Five', phone: '9000000005', expiresInDays: 5 }]);
    await h.w.ops.scheduler.runOnce();
    const [call] = await h.w.store.list('call', { where: { policyNo: 'DM-T-0005' } });
    expect(call!.outcome).toBe('transferred_to_human');
    await deliver(h);
    expect(h.collector.names()).toEqual(['renewal.assigned', 'renewal.contacted', 'case.finished', 'renewal.closed']);
    const caseKey = keyFor(SETTINGS.hashSecret, call!.id);
    expect(h.collector.named('case.finished')[0]!.data).toMatchObject({ case_key: caseKey, case_type: 'renewal_call', outcome: 'done', person_involved: true, corrected: false });
    expect(h.collector.named('renewal.closed')[0]!.data).toEqual({ policy_key: pk('DM-T-0005'), reason: 'handed_to_person' });
    // raising the handover is not yet a person's action
    expect(h.collector.named('case.person_action')).toEqual([]);

    h.clock.advance(20_000);
    const [handover] = await h.w.store.list('handover', { where: { policyNo: 'DM-T-0005' } });
    await h.w.runner.run('handover.accept', { id: handover!.id }, DESK);
    await deliver(h);
    const action = h.collector.named('case.person_action');
    expect(action).toHaveLength(1);
    expect(action[0]!.data).toEqual({ case_key: caseKey, action: 'takeover', actor_role: 'operations' });
    expect(action[0]!.occurred_at).toBe('2026-11-20T10:00:20+05:30');
  });

  it('the dealer\'s own advisor taking the handover is reported with the shared role dealer', async () => {
    const h = await make({ customer: () => ({ kind: 'scripted', replies: ['me', 'human'] }) });
    await importList(h.w, [{ no: 'DM-T-0006', name: 'Sample Customer Six', phone: '9000000006', expiresInDays: 5, agent: POSP.name }]);
    await h.w.ops.scheduler.runOnce();
    const [handover] = await h.w.store.list('handover', { where: { policyNo: 'DM-T-0006' } });
    await h.w.runner.run('handover.accept', { id: handover!.id }, POSP);
    await deliver(h);
    expect(h.collector.named('case.person_action').map((e) => e.data.actor_role)).toEqual(['dealer']);
  });

  it('sold, renewed elsewhere, not interested and a wrong person each close the journey with their own reason', async () => {
    const scripts: Record<string, [string[], string, string | null]> = {
      'DM-T-0011': [['me', 'go', 'sold', 'yes'], 'sold', 'closed'],
      'DM-T-0012': [['me', 'go', 'elsewhere', 'skip', 'expsame'], 'renewed_elsewhere', 'closed'],
      'DM-T-0013': [['me', 'go', 'notint'], 'not_interested', 'rejected'],
      // nobody who owns the policy was reached: no case
      'DM-T-0014': [['wrongnum'], 'wrong_person', null],
    };
    const h = await make({ customer: (req) => ({ kind: 'scripted', replies: scripts[req.policyNo]![0] }) });
    await importList(h.w, Object.keys(scripts).map((no, i) => ({ no, name: 'Sample Customer ' + (11 + i), phone: '90000000' + (11 + i), expiresInDays: 5 })));
    for (let i = 0; i < 8; i++) { await h.w.ops.scheduler.runOnce(); h.clock.advance(60_000); }
    await deliver(h);
    for (const [no, [, reason, outcome]] of Object.entries(scripts)) {
      const mine = h.collector.events.filter((e) => e.data.policy_key === pk(no));
      expect(mine.map((e) => e.event_name)).toEqual(['renewal.assigned', 'renewal.contacted', 'renewal.closed']);
      expect(mine[2]!.data.reason).toBe(reason);
      const [call] = await h.w.store.list('call', { where: { policyNo: no } });
      const cases = h.collector.named('case.finished').filter((e) => e.data.case_key === keyFor(SETTINGS.hashSecret, call!.id));
      expect(cases.map((e) => e.data.outcome)).toEqual(outcome ? [outcome] : []);
    }
  });

  it('a person marks the lead lost: the reason they gave, when it is one a journey can end with', async () => {
    const h = await make({ customer: () => ({ kind: 'scripted', replies: ['me', 'go', 'later'] }) });
    await importList(h.w, [
      { no: 'DM-T-0021', name: 'Sample Customer Twenty-one', phone: '9000000021', expiresInDays: 5 },
      { no: 'DM-T-0022', name: 'Sample Customer Twenty-two', phone: '9000000022', expiresInDays: 5 },
    ]);
    for (let i = 0; i < 4; i++) { await h.w.ops.scheduler.runOnce(); h.clock.advance(60_000); }
    const lead = async (no: string) => (await h.w.store.list('lead', { where: { policyNo: no } }))[0]!;
    await h.w.runner.run('leads.markLost', { leadId: (await lead('DM-T-0021')).id, reason: 'Renewed with another broker or insurer' }, DESK);
    await h.w.runner.run('leads.markLost', { leadId: (await lead('DM-T-0022')).id, reason: 'Could not reach the customer' }, DESK);
    await deliver(h);
    expect(h.collector.named('renewal.closed').map((e) => [e.data.policy_key, e.data.reason])).toEqual([[pk('DM-T-0021'), 'renewed_elsewhere']]);
  });

  it('a call nobody answers states nothing: no contact, no case, no ending', async () => {
    const h = await make({ customer: () => ({ kind: 'scripted', replies: ['voicemail'] }) });
    await importList(h.w, [{ no: 'DM-T-0007', name: 'Sample Customer Seven', phone: '9000000007', expiresInDays: 5 }]);
    await h.w.ops.scheduler.runOnce();
    expect((await h.w.store.list('call', { where: { policyNo: 'DM-T-0007' } })).map((c) => c.outcome)).toEqual(['no_answer_voicemail']);
    await deliver(h);
    expect(h.collector.names()).toEqual(['renewal.assigned']);
  });
});

describe('the list import', () => {
  it('assigns each policy once: loading the same list again stores nothing new, a new end date is a new renewal', async () => {
    const h = await make();
    const row = { no: 'DM-T-0031', name: 'Sample Customer Thirty-one', phone: '9000000031', expiresInDays: 5 };
    await importList(h.w, [row]);
    await importList(h.w, [row]);
    expect((await h.rows()).map((r) => r.event_name)).toEqual(['renewal.assigned']);
    await importList(h.w, [{ ...row, expiresInDays: 20 }]);
    await deliver(h);
    expect(h.collector.named('renewal.assigned').map((e) => e.data.end_date)).toEqual(['2026-11-25', '2026-12-10']);
    expect(new Set(h.collector.events.map((e) => e.event_id)).size).toBe(2);
  });

  it('with a comparison group, says which group each policy is in, and assigns again only policies nobody has reached', async () => {
    const h = await make();
    const rows = Array.from({ length: 40 }, (_, i) => ({ no: 'DM-G-' + String(i + 1).padStart(4, '0'), name: 'Sample Customer G' + (i + 1), phone: '90000001' + String(i + 1).padStart(2, '0'), expiresInDays: 25 }));
    await importList(h.w, rows.slice(0, 1));
    await h.w.runner.run('calls.start', { policyNo: rows[0]!.no }, DESK);
    await h.w.ops.scheduler.runOnce();
    await h.w.runner.run('pilot.setComparisonGroup', { pct: 50 }, ADMIN);
    await importList(h.w, rows.slice(1));
    await deliver(h);
    const policies = await h.w.store.list('policy');
    const held = policies.filter((p) => p.holdout).map((p) => p.no);
    expect(held.length).toBeGreaterThan(5);
    expect(held.length).toBeLessThan(35);
    const assigned = h.collector.named('renewal.assigned');
    // the policy Ria already reached keeps the assignment it was contacted under
    expect(assigned.filter((e) => e.data.policy_key === pk(rows[0]!.no)).map((e) => [e.data.group, e.data.assignment_rule_version])).toEqual([['ria', 'golden-v1:p0']]);
    for (const p of policies.filter((x) => x.no !== rows[0]!.no)) {
      expect(assigned.filter((e) => e.data.policy_key === pk(p.no)).map((e) => [e.data.group, e.data.assignment_rule_version])).toEqual([[p.holdout ? 'holdout' : 'ria', 'golden-v1:p50']]);
    }
    // back to no comparison group: the policies that change sides are assigned again, the others are not
    await h.w.runner.run('pilot.setComparisonGroup', { pct: 0 }, ADMIN);
    await deliver(h);
    const again = h.collector.named('renewal.assigned').filter((e) => e.data.assignment_rule_version === 'golden-v1:p0' && e.data.policy_key !== pk(rows[0]!.no));
    expect(again.map((e) => e.data.policy_key).sort()).toEqual(held.filter((no) => no !== rows[0]!.no).map(pk).sort());
    expect(again.every((e) => e.data.group === 'ria')).toBe(true);
  });
});

describe('what never leaves', () => {
  it('no name, phone number, registration, policy number or call text is in any stored or sent event', async () => {
    const h = await make({ customer: () => ({ kind: 'scripted', replies: ['me', 'human'] }) });
    await importList(h.w, [{ no: 'DM-T-0041', name: 'Sample Customer Forty-one', phone: '9000000041', expiresInDays: 5 }]);
    await h.w.ops.scheduler.runOnce();
    const [handover] = await h.w.store.list('handover', { where: { policyNo: 'DM-T-0041' } });
    await h.w.runner.run('handover.accept', { id: handover!.id }, DESK);
    await deliver(h);
    const [call] = await h.w.store.list('call', { where: { policyNo: 'DM-T-0041' } });
    const everything = JSON.stringify(await h.rows()) + JSON.stringify(h.collector.requests) + JSON.stringify(h.logs);
    for (const personal of ['DM-T-0041', 'DMT0041', 'Sample Customer', 'Forty-one', '9000000041', '90000', 'TN 10 AB', '0041', DESK.name, 'Sedan', 'Insurer A', handover!.id]) {
      expect(everything).not.toContain(personal);
    }
    expect(JSON.stringify(h.collector.events)).not.toContain('"' + call!.id + '"');
    // only the fields of the contract, whatever the call record holds
    const allowed = new Set(['policy_key', 'end_date', 'group', 'assignment_rule_version', 'channel', 'reason', 'case_key', 'case_type', 'finished_at', 'outcome', 'person_involved', 'corrected', 'started_at', 'action', 'actor_role']);
    for (const e of h.collector.events) for (const k of Object.keys(e.data)) expect(allowed.has(k)).toBe(true);
  });
});
