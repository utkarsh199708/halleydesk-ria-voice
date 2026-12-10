import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RIA, type CallReport, type Effect } from '../kernel.js';
import { makeCtx } from '../testing/ctx.js';
import { MemoryStore } from '../testing/memory-store.js';
import type { Policy } from '../types.js';
import type { CallStart } from '../types.calls.js';
import { applyReport } from './outcomes.js';
import { canMessage, noCallReason } from './eligibility.js';
import { planNext } from './cadence.js';
import { sendTemplate } from './messages.js';
import { pastCall, policy, QUOTES, report, result, slot } from './testkit.js';

const raised: Array<{ policyNo: string; leadId: string; callId: string }> = [];
vi.mock('../people/handover.js', () => ({
  raiseHandover: vi.fn(async (ctx: { store: MemoryStore }, a: { policyNo: string; leadId: string; callId: string }) => {
    raised.push(a);
    await ctx.store.put('handover', 'H1', { id: 'H1', leadId: a.leadId, policyNo: a.policyNo, callId: a.callId, name: 'Priya Devi', target: 'Deepa Rani', owner: 'Vasanth Raj',
      backup: 'Kowsalya Ravi', raisedAt: '', wait: 60, expiresAt: '', status: 'waiting', by: null, doneAt: null });
    return { id: 'H1', target: 'Deepa Rani' };
  }),
}));
vi.mock('../people/routing.js', () => ({ transferTarget: vi.fn(async () => 'Vasanth Raj') }));

const NO = 'HD-MOT-2026-00102';
const AT = '2026-11-02T11:00:00+05:30';
const now = new Date('2026-11-02T11:00:05+05:30');
const tomorrow11 = slot('2026-11-03T11:00:00+05:30', 'Tomorrow, 11:00 AM');

async function setup(over: Partial<Policy> = {}, more: { calls?: ReturnType<typeof pastCall>[] } = {}) {
  const store = new MemoryStore({ docs: { policy: { [NO]: policy(over) }, call: Object.fromEntries((more.calls ?? []).map(c => [c.id, c])) } });
  const t = makeCtx({ now, store, actor: RIA });
  return { ...t, store };
}
async function started(store: MemoryStore, callId: string, by = 'Lalitha Sekar'): Promise<void> {
  const s: CallStart = { id: callId, policyNo: NO, at: AT, by, byRole: 'desk', reason: 'manual', lang: 'ta', attempt: 1, state: 'dialling' };
  await store.put('callStart', callId, s);
}
const types = (e: Effect[]) => e.map(x => x.type);
const messages = (e: Effect[]) => e.filter((x): x is Extract<Effect, { type: 'send_message' }> => x.type === 'send_message');

beforeEach(() => { raised.length = 0; });

describe('calls.applyReport: each outcome', () => {
  it('renewal agreed: link, payment message, lead, call record and the Activity entry in the demo words', async () => {
    const { ctx, store, effects, audits } = await setup();
    const rep = report(NO, AT, { result: result('renewal_agreed', { agreedPremium: 16600, agreedInsurer: 'B', channel: 'whatsapp' }) });
    await started(store, rep.callId);
    const out = await applyReport(ctx, rep);
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('Link sent');
    expect(p.closed).toBe('Payment link sent');
    expect(p.link).toMatchObject({ id: 'PL-000001', amount: 16600, ins: 'B', status: 'open', channel: 'whatsapp', by: 'Ria', sentAt: '2026-11-02T11:00:05+05:30' });
    const l = (await store.get('lead', out.leadId!))!;
    expect(l).toMatchObject({ id: 'L1', temp: 'hot', outcome: 'renewal_agreed', premium: 16600, badge: 'Payment link sent today, 11:00 AM',
      summary: 'Confirmed identity. Agreed to renew with Insurer B at ₹16,600, NCB 20% retained. Payment link sent by WhatsApp. No card or OTP taken on the call.',
      next: 'Payment reminder message after 24 hours. Hand to Vasanth Raj if unpaid 3 days before expiry.' });
    const c = (await store.get('call', rep.callId))!;
    expect(c).toMatchObject({ at: AT, dur: '0:05', secs: 5, lang: 'ta', outcome: 'renewal_agreed', linkId: 'PL-000001', payStatus: 'open', connected: true, startedBy: 'Lalitha Sekar', usage: rep.usage });
    expect(c.messages.map(m => [m.kind, m.channel])).toEqual([['payment', 'whatsapp']]);
    expect(types(effects)).toEqual(['create_payment_link', 'send_message']);
    expect(messages(effects)[0]).toMatchObject({ template: 'payment', lang: 'ta', vars: expect.objectContaining({ link_id: 'PL-000001', premium: '16,600' }) });
    expect(audits.map(a => a.text)).toEqual(['Called Priya Devi in Tamil, 0:05. Renewal agreed. Started by Lalitha Sekar.']);
    expect(out.next).toMatchObject({ kind: 'message', template: 'reminder' });
  });

  it('another quote chosen: the link is for the chosen quote', async () => {
    const { ctx, store } = await setup();
    await applyReport(ctx, report(NO, AT, { result: result('alternative_quote_chosen', { quote: QUOTES[0], agreedPremium: 15770, agreedInsurer: 'A', channel: 'whatsapp' }) }));
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('Link sent (alt quote)');
    expect(p.agreed?.id).toBe('Q1');
    expect(p.link).toMatchObject({ amount: 15770, ins: 'A' });
    const l = (await store.list('lead'))[0];
    expect(l.summary).toBe('Said the renewal premium of ₹16,600 was high. Heard two other quotes and chose option 1 (Insurer A, ₹15,770). Payment link sent by WhatsApp.');
    expect(l.premium).toBe(15770);
  });

  it('callback requested: confirmation, the callback scheduled at its slot', async () => {
    const { ctx, store, effects } = await setup();
    await applyReport(ctx, report(NO, AT, { result: result('callback_requested', { slot: tomorrow11 }) }));
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('Callback booked');
    expect(p.callbackAt).toEqual(tomorrow11);
    const l = (await store.list('lead'))[0];
    expect(l).toMatchObject({ temp: 'warm', badge: 'Callback booked tomorrow, 11:00 AM', summary: 'Was busy when Ria called. Callback booked tomorrow, 11:00 AM. Confirmation sent by WhatsApp.',
      next: 'Ria calls back tomorrow, 11:00 AM, with one retry 30 minutes later.' });
    expect(messages(effects).map(m => m.template)).toEqual(['callback']);
    expect(effects).toContainEqual({ type: 'schedule_call', policyNo: NO, at: '2026-11-03T11:00:00+05:30', reason: 'callback' });
  });

  it('callback with quote details asked for: the quotes go first', async () => {
    const { ctx, effects } = await setup();
    await applyReport(ctx, report(NO, AT, { result: result('callback_requested', { slot: tomorrow11, objection: true, detailsRequested: true }) }));
    expect(messages(effects).map(m => m.template)).toEqual(['quotes', 'callback']);
  });

  it('advisor to follow up: with your team, a task for the owner, no more calls', async () => {
    const { ctx, store, effects } = await setup();
    await applyReport(ctx, report(NO, AT, { result: result('human_followup_needed', { slot: tomorrow11, discountAsked: true }) }));
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('With an advisor');
    expect(p.closed).toBe('Paused: with your team');
    expect(noCallReason(p, ctx.rules, now, 1)?.word).toBe('With your team');
    const l = (await store.list('lead'))[0];
    expect(l.summary).toBe('Said the price was high and asked for a discount after hearing two other quotes. Ria did not offer a discount or any figure outside the call data. Advisor callback booked tomorrow, 11:00 AM.');
    expect(l.next).toBe('Vasanth Raj calls tomorrow, 11:00 AM.');
    expect(effects.find(e => e.type === 'notify')).toMatchObject({ to: 'Vasanth Raj', kind: 'task' });
    expect(effects).toContainEqual(expect.objectContaining({ type: 'cancel_scheduled', policyNo: NO }));
  });

  it('transferred to a person: the handover is raised, the lead waits for someone to accept', async () => {
    const { ctx, store, audits } = await setup();
    const rep = report(NO, AT, { result: result('transferred_to_human', { humanAsked: true, handover: 'asked' }) });
    await started(store, rep.callId);
    await applyReport(ctx, rep);
    expect(raised).toEqual([{ policyNo: NO, leadId: 'L1', callId: rep.callId }]);
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('Transferred to a person');
    const l = (await store.get('lead', 'L1'))!;
    expect(l.handoverTo).toBe('Deepa Rani');
    expect(l.handler).toBeNull();
    expect(l.summary).toBe('Asked to speak to a person. Handover offered to Deepa Rani with the identity check, policy details and what was said so far.');
    expect(l.next).toBe('Deepa Rani to accept the handover within 60 seconds; if nobody does, it becomes an urgent task for Kowsalya Ravi. Ria makes no more calls unless asked.');
    expect((await store.get('call', rep.callId))!.handoverTo).toBe('Deepa Rani');
    expect(audits.map(a => a.text)).toEqual(['Called Priya Devi in Tamil, 0:05. Transferred to a person. Handover raised for Deepa Rani. Started by Lalitha Sekar.']);
  });

  it('closing outcomes stop the cycle with their status words', async () => {
    const cases: Array<[Parameters<typeof result>[0], Partial<Parameters<typeof result>[1]>, string, string, string]> = [
      ['already_renewed_elsewhere', { elseIns: 'Insurer C', elseExp: '2027-11-20' }, 'Renewed elsewhere', 'closed', 'Already renewed with Insurer C. New policy ends around 20 Nov 2027. Records updated and reminders stopped for this cycle.'],
      ['vehicle_sold', { newVehicle: true }, 'Vehicle sold', 'closed', 'Customer has sold the sedan (TN 09 CE 2291). Reminders stopped. Wants a call about insurance for a new vehicle.'],
      ['not_interested', {}, 'Not interested', 'cold', 'Declined the renewal. Ria closed the call politely and did not ask again.'],
      ['wrong_person', { identityConfirmed: false }, 'Wrong number', 'closed', 'The number does not belong to Priya Devi. No policy details shared. Number marked for correction.'],
      ['person_unavailable', { identityConfirmed: false, slot: tomorrow11 }, 'Retry scheduled', 'warm', 'A family member answered. No policy details shared. Asked Ria to call tomorrow, 11:00 AM.'],
    ];
    for (const [o, over, status, temp, summary] of cases) {
      const { ctx, store, effects } = await setup();
      await applyReport(ctx, report(NO, AT, { result: result(o, over) }));
      const p = (await store.get('policy', NO))!;
      const l = (await store.list('lead'))[0];
      expect([o, p.status, l.temp, l.summary]).toEqual([o, status, temp, summary]);
      if (o !== 'person_unavailable') expect(planNext(p, l, await store.list('call'), ctx.rules, now)).toBeNull();
      else expect(effects).toContainEqual({ type: 'schedule_call', policyNo: NO, at: '2026-11-03T11:00:00+05:30', reason: 'callback' });
      if (o === 'wrong_person' || o === 'vehicle_sold') expect(effects.some(e => e.type === 'notify' && e.kind === 'task')).toBe(true);
    }
  });
});

describe('calls.applyReport: calls without an answer', () => {
  it('no answer: the outcome, the retry, no message until the last attempt', async () => {
    const { ctx, store, effects } = await setup();
    await applyReport(ctx, report(NO, AT, { status: 'no_answer', durationSec: 30 }));
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('No answer');
    const c = (await store.list('call'))[0];
    expect(c).toMatchObject({ outcome: 'no_answer_voicemail', connected: false, summary: 'No answer.', next: 'Ria tries again: up to 3 attempts per reminder, at least 3 hours apart.' });
    expect(messages(effects)).toEqual([]);
    expect(effects).toContainEqual({ type: 'schedule_call', policyNo: NO, at: '2026-11-02T14:00:00+05:30', reason: 'retry' });
  });

  it('the third unanswered attempt at a reminder sends the missed-call message', async () => {
    const calls = [pastCall(NO, '2026-11-02T05:00:00+05:30', 'no_answer_voicemail'), pastCall(NO, '2026-11-02T08:00:00+05:30', 'no_answer_voicemail')];
    const { ctx, effects, store } = await setup({ status: 'No answer' }, { calls });
    await applyReport(ctx, report(NO, AT, { status: 'voicemail', durationSec: 24 }));
    expect(messages(effects).map(m => m.template)).toEqual(['missed']);
    const c = (await store.get('call', (await store.list('call')).find(x => x.at === AT)!.id))!;
    expect(c.summary).toBe('No answer, voicemail reached. Ria left a short message with no policy details. Missed-call message sent by WhatsApp.');
    expect(effects).toContainEqual({ type: 'schedule_call', policyNo: NO, at: '2026-11-17T10:00:00+05:30', reason: 'cadence' });
  });

  it('busy counts as no answer; a call that never connected is a dropped call', async () => {
    const a = await setup();
    await applyReport(a.ctx, report(NO, AT, { status: 'busy', durationSec: 0 }));
    expect((await a.store.list('call'))[0]).toMatchObject({ outcome: 'no_answer_voicemail', summary: 'Line busy, no answer.' });
    const b = await setup();
    await applyReport(b.ctx, report(NO, AT, { status: 'failed', durationSec: 0, failure: 'carrier said 9876543210 unreachable' }));
    const c = (await b.store.list('call'))[0];
    expect(c).toMatchObject({ outcome: 'call_failed', connected: false, summary: 'The call did not connect. No message sent. Ria tries again at the next attempt.' });
    expect(c.failure).not.toContain('9876543210');
    expect((await b.store.get('policy', NO))!.status).toBe('Call dropped');
  });

  it('the customer hanging up names the stage, sends nothing', async () => {
    const { ctx, store, effects } = await setup();
    await applyReport(ctx, report(NO, AT, { result: result('call_failed', { stage: 'RENEWAL_OFFER', hungUp: true }) }));
    expect((await store.list('call'))[0].summary).toBe('The customer ended the call at the "renewal offer" stage. No message sent. Ria tries again at the next attempt.');
    expect(messages(effects)).toEqual([]);
  });

  it('an unanswered promised callback keeps the callback for its one retry', async () => {
    const cb = slot('2026-11-02T11:00:00+05:30', 'Today, 11:00 AM', 0);
    const { ctx, store, effects } = await setup({ status: 'Callback booked', callbackAt: cb, leadId: 'L1' });
    await store.put('lead', 'L1', { id: 'L1', policyNo: NO, name: 'Priya Devi', vehicle: '', reg: '', agent: 'Vasanth Raj', lang: 'ta', outcome: 'callback_requested', temp: 'warm',
      premium: 16600, ins: 'B', paid: false, at: '', badge: 'Callback booked today, 11:00 AM', summary: 's', next: 'n', link: null });
    await applyReport(ctx, report(NO, AT, { status: 'no_answer' }));
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('Callback booked');
    expect(p.callbackAt).toEqual(cb);
    expect(effects).toContainEqual({ type: 'schedule_call', policyNo: NO, at: '2026-11-02T11:30:00+05:30', reason: 'callback' });
    expect((await store.list('call'))[0].summary).toBe('No answer. The lead is unchanged: the promised callback is tried once more 30 minutes later.');
  });

  it('a report applied twice changes nothing the second time', async () => {
    const { ctx, store } = await setup();
    const rep = report(NO, AT, { result: result('renewal_agreed', { channel: 'whatsapp' }) });
    await applyReport(ctx, rep);
    const again = await applyReport(ctx, rep);
    expect(again.already).toBe(true);
    expect((await store.get('policy', NO))!.links).toHaveLength(1);
  });
});

describe('do not call requested on a call', () => {
  it('stops calls and messages from then on, on every channel', async () => {
    const { ctx, store, effects, audits } = await setup();
    const rep = report(NO, AT, { result: result('do_not_call_requested', { doNotCall: true }) });
    await applyReport(ctx, rep);
    const p = (await store.get('policy', NO))!;
    expect(p).toMatchObject({ dnc: true, status: 'Do not call', closed: 'Do-not-call requested', dncCallId: rep.callId,
      dncReason: 'Customer asked not to be contacted, during the AI call on 2 Nov. No calls or messages from Ria or the team, on any channel; Vasanth Raj renews only if the customer gets in touch.' });
    expect(p.consent?.whatsapp?.state).toBe('n');
    expect(p.consent?.sms?.state).toBe('n');
    expect(store.dump('consentChange')).toHaveLength(1);
    expect(messages(effects)).toEqual([]);
    expect(effects).toContainEqual(expect.objectContaining({ type: 'cancel_scheduled', policyNo: NO }));
    expect(effects).toContainEqual(expect.objectContaining({ type: 'notify', kind: 'task', to: 'Vasanth Raj' }));
    expect(audits.map(a => a.action)).toEqual(['call', 'dnc']);
    expect(audits[1].text).toBe('Priya Devi was added to the do-not-call list during the call.');
    /* from now on */
    const calls = await store.list('call');
    expect(noCallReason(p, ctx.rules, now, calls)?.code).toBe('dnc');
    expect(planNext(p, (await store.list('lead'))[0], calls, ctx.rules, new Date('2026-11-17T10:00:00+05:30'))).toBeNull();
    expect(canMessage(p, 'whatsapp') || canMessage(p, 'sms')).toBe(false);
    expect((await sendTemplate(ctx, p, 'missed', { reason: 'test' })).sent).toBeNull();
  });

  it('is honoured even when the call ended another way', async () => {
    const { ctx, store, effects } = await setup();
    await applyReport(ctx, report(NO, AT, { result: result('not_interested', { doNotCall: true }) }));
    const p = (await store.get('policy', NO))!;
    expect(p.dnc).toBe(true);
    expect(p.status).toBe('Do not call');
    expect(messages(effects)).toEqual([]);
  });
});

describe('refused channels and the one open link', () => {
  it('a refused channel is never used: the link goes by the other one', async () => {
    const { ctx, store, effects } = await setup({ consent: { whatsapp: { state: 'n', source: 'Customer asked on a call' } } });
    await applyReport(ctx, report(NO, AT, { result: result('renewal_agreed', { channel: 'whatsapp' }) }));
    expect(messages(effects).map(m => m.channel)).toEqual(['sms']);
    expect((await store.get('policy', NO))!.link?.channel).toBe('sms');
    expect((await store.list('lead'))[0].summary).toContain('Payment link sent by SMS.');
  });

  it('with every channel refused nothing is sent, the summary says so and the owner gets a task', async () => {
    const { ctx, store, effects } = await setup({ wa: false, consent: { whatsapp: { state: 'n', source: 'x' }, sms: { state: 'n', source: 'x' } } });
    await applyReport(ctx, report(NO, AT, { result: result('renewal_agreed', { channel: 'whatsapp' }) }));
    expect(messages(effects)).toEqual([]);
    expect((await store.list('lead'))[0].summary).toContain('No payment link sent: the customer allows neither WhatsApp nor SMS.');
    expect(effects).toContainEqual(expect.objectContaining({ type: 'notify', kind: 'task', text: expect.stringContaining('Share payment link PL-000001') }));
  });

  it('a second agreement replaces the open link; a closing answer withdraws it', async () => {
    const { ctx, store, audits } = await setup();
    await applyReport(ctx, report(NO, AT, { result: result('renewal_agreed', { channel: 'whatsapp' }) }));
    await applyReport(ctx, report(NO, '2026-11-02T15:00:00+05:30', { result: result('alternative_quote_chosen', { quote: QUOTES[1], channel: 'whatsapp' }) }));
    let p = (await store.get('policy', NO))!;
    expect(p.links.map(k => [k.id, k.status])).toEqual([['PL-000001', 'replaced'], ['PL-000002', 'open']]);
    expect(p.links.filter(k => k.status === 'open')).toHaveLength(1);
    expect(p.link?.id).toBe('PL-000002');
    expect(audits.some(a => a.action === 'link' && a.text === 'Payment link PL-000001 (₹16,600) replaced by PL-000002 (₹14,770) for Priya Devi')).toBe(true);
    expect((await store.list('lead'))[0].summary).toContain('Payment link PL-000001 (₹16,600, sent 2 Nov 2026, 11:00 AM IST) replaced by this one. It can no longer be paid.');
    await applyReport(ctx, report(NO, '2026-11-03T15:00:00+05:30', { result: result('already_renewed_elsewhere') }));
    p = (await store.get('policy', NO))!;
    expect(p.links.map(k => k.status)).toEqual(['replaced', 'expired']);
    expect(p.agreed).toBeNull();
    expect(p.status).toBe('Renewed elsewhere');
  });

  it('a call on a paid renewal leaves the lead as it is', async () => {
    const { ctx, store } = await setup({ status: 'Renewed', leadId: 'L1' });
    await store.put('lead', 'L1', { id: 'L1', policyNo: NO, name: 'Priya Devi', vehicle: '', reg: '', agent: 'Vasanth Raj', lang: 'ta', outcome: 'paid', temp: 'closed',
      premium: 16600, ins: 'B', paid: true, at: '', badge: 'Paid', summary: 'Paid.', next: 'Nothing more.', link: null });
    const out = await applyReport(ctx, report(NO, AT, { result: result('renewal_agreed', { channel: 'whatsapp' }) }));
    expect(out.kept).toBe(true);
    expect((await store.get('lead', 'L1'))!.summary).toBe('Paid.');
    expect((await store.get('policy', NO))!.links).toEqual([]);
  });
});

describe('the report crosses a boundary', () => {
  it('is validated before anything is changed', async () => {
    const { applyReportCommand } = await import('./outcomes.js');
    const bad = { ...report(NO, AT), durationSec: -1 } as CallReport;
    expect(applyReportCommand.schema.safeParse(bad).success).toBe(false);
    expect(applyReportCommand.schema.safeParse(report(NO, AT, { result: result('renewal_agreed') })).success).toBe(true);
    expect(applyReportCommand.allow).toEqual([]);
  });
});

describe('a call a member of staff stopped', () => {
  async function stopping(store: MemoryStore, callId: string) {
    await started(store, callId);
    const s = (await store.get('callStart', callId))!;
    await store.put('callStart', callId, { ...s, state: 'stopping', stoppedBy: 'Kowsalya Ravi' });
  }
  it('before it was answered (the native runtime reports a failed dial) is stopped by that person, not dropped', async () => {
    const t = await setup();
    const r = report(NO, AT, { status: 'failed', failure: 'Stopped before the call was answered.' });
    await stopping(t.store, r.callId);
    expect((await applyReport(t.ctx, r)).outcome).toBe('stopped_by_team');
    const c = (await t.store.get('call', r.callId))!;
    expect(c.summary).toBe('Kowsalya Ravi stopped the call from the Live call screen before it was answered. No message sent. Ria tries again at the next attempt.');
    expect(t.audits.map(a => a.text)).toEqual(['Kowsalya Ravi stopped the AI call to Priya Devi from the Live call screen, after 0:05. Started by Lalitha Sekar.']);
  });
  it('while it was talking (the script heard a hang-up) keeps the stage and says who stopped it', async () => {
    const t = await setup();
    const r = report(NO, AT, { result: result('call_failed', { stage: 'RENEWAL_OFFER', hungUp: true }), transcript: [{ t: 'note', kind: 'warn', text: 'Customer hung up. No message sent.' }] });
    await stopping(t.store, r.callId);
    await applyReport(t.ctx, r);
    const c = (await t.store.get('call', r.callId))!;
    expect(c.outcome).toBe('stopped_by_team');
    expect(c.result?.hungUp).toBe(false);
    expect(c.summary).toMatch(/^Kowsalya Ravi stopped the call from the Live call screen at the "renewal offer" stage\./);
    expect(c.log.map(x => x.text)).toEqual(['Stopped by Kowsalya Ravi from the Live call screen. No message sent.']);
    expect(t.effects.some(e => e.type === 'send_message')).toBe(false);
  });
  it('an outcome reached before the stop stands', async () => {
    const t = await setup();
    const r = report(NO, AT, { result: result('callback_requested', { slot: tomorrow11 }) });
    await stopping(t.store, r.callId);
    expect((await applyReport(t.ctx, r)).outcome).toBe('callback_requested');
  });
});

describe('a support call a prompted agent resolved', () => {
  it('records the call and changes nothing about the renewal: no lead, the policy keeps its status, no message, no task, no handover', async () => {
    const { ctx, store, effects, audits } = await setup({ status: 'Reminder sent' });
    const rep = report(NO, AT, { result: result('support_resolved', { identityConfirmed: false }) });
    await started(store, rep.callId);
    const out = await applyReport(ctx, rep);
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('Reminder sent');
    expect(p.leadId).toBeNull();
    expect(p.closed).toBeNull();
    expect(p.callbackAt).toBeNull();
    expect(out.leadId).toBeNull();
    expect(await store.list('lead')).toEqual([]);
    // the renewal reminders go on as planned (a schedule_call may be there); nothing is sent and nobody is told
    expect(effects.filter(e => e.type !== 'schedule_call')).toEqual([]);
    expect(raised).toEqual([]);
    const c = (await store.get('call', rep.callId))!;
    expect(c).toMatchObject({ outcome: 'support_resolved', connected: true, messages: [] });
    expect(c.summary).toBe('Ria answered what the customer called about. No message sent and no task made.');
    expect(c.next).toBe('Nothing to do. The renewal reminders go on as planned.');
    expect(audits.length).toBeGreaterThan(0);
  });

  it('leaves an open lead as it was and adds the call to its history', async () => {
    const { ctx, store } = await setup();
    const first = report(NO, AT, { result: result('callback_requested', { slot: tomorrow11 }) });
    await started(store, first.callId);
    const { leadId } = await applyReport(ctx, first);
    const before = (await store.get('lead', leadId!))!;
    const statusBefore = (await store.get('policy', NO))!.status;
    const second = report(NO, '2026-11-02T11:30:00+05:30', { result: result('support_resolved') });
    await started(store, second.callId);
    await applyReport(ctx, second);
    const after = (await store.get('lead', leadId!))!;
    expect(after).toMatchObject({ outcome: before.outcome, temp: before.temp, summary: before.summary, next: before.next });
    expect(after.history!.at(-1)).toMatchObject({ outcome: 'support_resolved' });
    expect((await store.get('policy', NO))!.status).toBe(statusBefore);
    expect((await store.get('call', second.callId))!.summary).toMatch(/The lead is unchanged: a support call does not change the renewal\.$/);
  });

  it('neither uses up nor ends a renewal reminder', () => {
    const p = policy({ expiry: '2026-11-17' });
    const support = pastCall(NO, '2026-11-02T10:00:00+05:30', 'support_resolved');
    const withSupport = planNext(p, null, [support], (makeCtx({ now }).ctx).rules, now);
    const without = planNext(p, null, [], (makeCtx({ now }).ctx).rules, now);
    expect(withSupport).toEqual(without);
  });
});
