import { describe, expect, it } from 'vitest';
import { defaultRules, type CallRecord, type Policy, type Rules } from '../types.js';
import { istDate, istMins } from '../time.js';
import { planNext, timeline, type PlannedAction } from './cadence.js';
import { lead, pastCall, policy, slot } from './testkit.js';

const rules = defaultRules();
const T = (s: string): Date => new Date(s + '+05:30');
const NO = 'HD-MOT-2026-00102';
const na = (at: string): CallRecord => pastCall(NO, at + '+05:30', 'no_answer_voicemail');

function plan(p: Policy, calls: CallRecord[], now: string, r: Rules = rules): PlannedAction | null {
  return planNext(p, null, calls, r, T(now));
}

describe('planNext: reminders and retries', () => {
  it('plans the first reminder call 30 days before expiry, at the opening of calling hours', () => {
    expect(plan(policy(), [], '2026-11-01T12:00:00')).toMatchObject({
      kind: 'call', at: '2026-11-02T10:00:00+05:30', callReason: 'first', attempt: 1, milestone: 30, reason: 'Reminder 30 days before expiry: attempt 1 of 3.',
    });
  });

  it('retries at least the gap apart, up to the attempts per reminder, then sends the missed-call message', () => {
    const p = policy();
    expect(plan(p, [na('2026-11-02T10:00:00')], '2026-11-02T10:01:00')).toMatchObject({
      kind: 'call', at: '2026-11-02T13:00:00+05:30', callReason: 'retry', attempt: 2, reason: 'Reminder 30 days before expiry: attempt 2 of 3, at least 3 hours after the last one.',
    });
    const three = [na('2026-11-02T10:00:00'), na('2026-11-02T13:00:00'), na('2026-11-02T16:00:00')];
    expect(plan(p, three.slice(0, 2), '2026-11-02T13:01:00')).toMatchObject({ at: '2026-11-02T16:00:00+05:30', attempt: 3 });
    expect(plan(p, three, '2026-11-02T16:01:00')).toMatchObject({
      kind: 'message', template: 'missed', channel: 'whatsapp', at: '2026-11-02T16:01:00+05:30',
      reason: 'No answer after 3 attempts at the reminder 30 days before expiry: missed-call message.',
    });
    three[2].messages = [{ kind: 'missed', channel: 'whatsapp', text: '', at: '2026-11-02T16:01:00+05:30', link: null, policy: NO }];
    expect(plan(p, three, '2026-11-02T16:02:00')).toMatchObject({ kind: 'call', at: '2026-11-17T10:00:00+05:30', milestone: 15, attempt: 1 });
  });

  it('moves a retry that would fall after hours to the next opening', () => {
    expect(plan(policy(), [na('2026-11-17T17:30:00')], '2026-11-17T17:31:00')).toMatchObject({ at: '2026-11-18T10:00:00+05:30', attempt: 2 });
  });

  it('never plans outside 9 AM to 9 PM India time, whatever the rules say', () => {
    const wide = { ...rules, callingWindow: { start: '06:00', end: '23:00', utcOffsetMin: 330 } };
    expect(plan(policy(), [], '2026-11-02T05:00:00', wide)?.at).toBe('2026-11-02T09:00:00+05:30');
    expect(plan(policy(), [na('2026-11-02T19:00:00')], '2026-11-02T19:01:00', wide)?.at).toBe('2026-11-03T09:00:00+05:30');
  });

  it('skips a reminder whose date is before the policy came onto the list', () => {
    const p = policy({ addedAt: '2026-11-10T15:00:00+05:30' });
    expect(plan(p, [], '2026-11-10T15:00:00')).toMatchObject({ at: '2026-11-17T10:00:00+05:30', milestone: 15 });
    const items = timeline(p, rules, T('2026-11-20T12:00:00'), []);
    expect(items.find(i => i.tag === 'T-30')).toMatchObject({ st: 'skipped', note: 'Skipped: the policy came in after this date' });
  });

  it('gives a policy that came in with under 7 days left one attempt, then nothing', () => {
    const p = policy({ addedAt: '2026-11-28', urgent: true });
    expect(plan(p, [], '2026-11-28T09:00:00')).toMatchObject({
      kind: 'call', at: '2026-11-28T10:00:00+05:30', milestone: null, attempt: 1,
      reason: 'Under 7 days left when the policy came in: one AI attempt, then Vasanth Raj follows up.',
    });
    const after = [pastCall(NO, '2026-11-28T10:00:00+05:30', 'call_failed')];
    expect(plan(p, after, '2026-11-28T10:05:00')).toBeNull();
  });

  it('stops at the call limit, at expiry, and for closed, paused, do-not-call and comparison-group policies', () => {
    const nine = Array.from({ length: 9 }, (_, i) => na('2026-11-0' + (1 + (i % 3)) + 'T1' + i + ':00:00'));
    /* the follow-up of the last attempt still goes; no tenth call does */
    expect(plan(policy(), nine, '2026-11-17T09:00:00')).toMatchObject({ kind: 'message', template: 'missed' });
    nine[8].messages = [{ kind: 'missed', channel: 'whatsapp', text: '', at: nine[8].at, link: null, policy: NO }];
    expect(plan(policy(), nine, '2026-11-17T09:00:00')).toBeNull();
    expect(plan(policy(), [], '2026-12-03T10:00:00')).toBeNull();
    expect(plan(policy({ status: 'Not interested', closed: 'Not interested (this cycle)' }), [], '2026-11-17T09:00:00')).toBeNull();
    expect(plan(policy({ status: 'Renewed elsewhere' }), [], '2026-11-17T09:00:00')).toBeNull();
    expect(plan(policy({ paused: { by: 'Deepa Rani', at: '2026-11-01T10:00:00+05:30' } }), [], '2026-11-17T09:00:00')).toBeNull();
    expect(plan(policy({ dnc: true, status: 'Do not call' }), [], '2026-11-17T09:00:00')).toBeNull();
    expect(plan(policy({ status: 'With an advisor' }), [], '2026-11-17T09:00:00')).toBeNull();
    expect(plan(policy(), [], '2026-11-17T09:00:00', { ...rules, holdoutPct: 100 })).toBeNull();
    expect(planNext(policy(), lead({ handler: 'Deepa Rani' }), [], rules, T('2026-11-17T09:00:00'))).toBeNull();
  });
});

describe('planNext: callbacks', () => {
  const cb = slot('2026-11-18T11:00:00+05:30', 'Tomorrow, 11:00 AM');
  const p = policy({ status: 'Callback booked', callbackAt: cb });
  it('calls at the promised time, with one retry 30 minutes later, then returns to the cadence', () => {
    expect(plan(p, [], '2026-11-17T16:00:00')).toMatchObject({ kind: 'call', at: '2026-11-18T11:00:00+05:30', callReason: 'callback', attempt: 1, reason: 'Callback promised for tomorrow, 11:00 AM.' });
    const first = [na('2026-11-18T11:00:00')];
    expect(plan(p, first, '2026-11-18T11:02:00')).toMatchObject({ kind: 'call', at: '2026-11-18T11:30:00+05:30', callReason: 'callback', attempt: 2 });
    const both = [...first, na('2026-11-18T11:30:00')];
    expect(plan(p, both, '2026-11-18T11:32:00')).toMatchObject({ kind: 'call', callReason: 'retry', at: '2026-11-18T14:30:00+05:30' });
  });
});

describe('planNext: an open payment link', () => {
  const link = { id: 'PL-000001', amount: 16600, ins: 'B', sentAt: '2026-11-17T12:00:00+05:30', status: 'open' as const, channel: 'whatsapp' as const, by: 'Ria' };
  it('sends one payment reminder 24 hours after the link, then hands it to the owner 3 days before expiry', () => {
    const p = policy({ status: 'Link sent', link: { ...link }, links: [{ ...link }] });
    expect(plan(p, [], '2026-11-17T12:05:00')).toMatchObject({ kind: 'message', template: 'reminder', channel: 'whatsapp', at: '2026-11-18T12:00:00+05:30' });
    p.link!.reminderAt = '2026-11-18T12:00:00+05:30';
    expect(plan(p, [], '2026-11-18T12:01:00')).toMatchObject({
      kind: 'hand_to_owner', owner: 'Vasanth Raj', at: '2026-11-29T00:00:00+05:30', text: 'Help Priya complete the payment',
      reason: 'Agreed to renew and the payment link is still unpaid. The policy expires in 3 days.',
    });
    p.link!.handedAt = '2026-11-29T00:00:00+05:30';
    expect(plan(p, [], '2026-11-29T00:01:00')).toBeNull();
  });
  it('keeps the reminder inside calling hours', () => {
    const late = { ...link, sentAt: '2026-11-17T20:30:00+05:30' };
    expect(plan(policy({ status: 'Link sent', link: late }), [], '2026-11-17T21:00:00')?.at).toBe('2026-11-19T10:00:00+05:30');
  });
  it('sends no reminder on a refused channel, nor to a do-not-call customer', () => {
    const p = policy({ status: 'Link sent', link: { ...link }, consent: { whatsapp: { state: 'n', source: 'x' }, sms: { state: 'n', source: 'x' } } });
    expect(plan(p, [], '2026-11-18T12:00:00')?.kind).toBe('hand_to_owner');
    expect(plan(policy({ status: 'Link sent', link: { ...link }, dnc: true }), [], '2026-11-18T12:00:00')).toBeNull();
  });
});

describe('planNext across a whole cycle with nobody answering', () => {
  it('makes every allowed attempt inside hours, the gap apart, with one missed-call message per reminder, and stops', () => {
    const p = policy();
    const calls: CallRecord[] = [];
    let now = T('2026-10-25T09:00:00');
    const log: PlannedAction[] = [];
    for (let i = 0; i < 40; i++) {
      const a = planNext(p, null, calls, rules, now);
      if (!a) break;
      log.push(a);
      now = new Date(Date.parse(a.at) + 60_000);
      if (a.kind === 'call') calls.push(pastCall(NO, a.at, 'no_answer_voicemail'));
      else if (a.kind === 'message') calls[calls.length - 1].messages.push({ kind: a.template, channel: a.channel, text: '', at: a.at, link: null, policy: NO });
    }
    const dialled = log.filter(a => a.kind === 'call');
    expect(dialled).toHaveLength(9);
    expect(log.filter(a => a.kind === 'message')).toHaveLength(3);
    for (const a of dialled) {
      const m = istMins(a.at);
      expect(m).toBeGreaterThanOrEqual(600);
      expect(m).toBeLessThan(19 * 60);
      expect(istDate(a.at) <= p.expiry).toBe(true);
    }
    for (let i = 1; i < dialled.length; i++) expect(Date.parse(dialled[i].at) - Date.parse(dialled[i - 1].at)).toBeGreaterThanOrEqual(3 * 3_600_000);
    expect(dialled.map(a => (a.kind === 'call' ? a.milestone : 0))).toEqual([30, 30, 30, 15, 15, 15, 7, 7, 7]);
    expect(planNext(p, null, calls, rules, now)).toBeNull();
  });

  it('stops early at a lower call limit', () => {
    const p = policy();
    const calls: CallRecord[] = [];
    const r = { ...rules, maxCallsPerCycle: 4 };
    let now = T('2026-10-25T09:00:00');
    for (let i = 0; i < 40; i++) {
      const a = planNext(p, null, calls, r, now);
      if (!a) break;
      now = new Date(Date.parse(a.at) + 60_000);
      if (a.kind === 'call') calls.push(pastCall(NO, a.at, 'no_answer_voicemail'));
      else if (a.kind === 'message') calls[calls.length - 1].messages.push({ kind: a.template, channel: a.channel, text: '', at: a.at, link: null, policy: NO });
    }
    expect(calls).toHaveLength(4);
  });
});

describe('timeline', () => {
  it('shows the reminders, today\'s call and the expiry in date order', () => {
    const p = policy({ events: [{ type: 'msg', kind: 'missed', channel: 'whatsapp', at: '2026-11-02T16:01:00+05:30' }] });
    const calls = [na('2026-11-02T10:00:00'), na('2026-11-02T13:00:00'), { ...na('2026-11-17T10:00:00'), clock: '10:00 AM', dur: '0:05', outcome: 'callback_requested' as const }];
    const items = timeline(p, rules, T('2026-11-17T12:00:00'), calls);
    expect(items.map(i => [i.date, i.kind, i.st, i.note])).toEqual([
      ['2026-11-02', 'call', 'done', '2 attempts, no answer'],
      ['2026-11-02', 'msg', 'done', 'Missed-call message sent'],
      ['2026-11-17', 'call', 'live', 'Today at 10:00 AM: Callback requested, 0:05 long'],
      ['2026-11-17', 'msg', 'upcoming', 'After the call, or if unanswered'],
      ['2026-11-25', 'call', 'upcoming', 'Up to 3 attempts, at least 3 hours apart, between 10 AM and 7 PM IST'],
      ['2026-11-25', 'msg', 'upcoming', 'Sent if unanswered after 3 attempts, or after the call'],
      ['2026-12-02', 'end', 'upcoming', '2 Dec 2026'],
    ]);
  });
  it('shows every reminder blocked for a do-not-call customer', () => {
    const items = timeline(policy({ dnc: true }), rules, T('2026-11-10T12:00:00'), []);
    expect(items.filter(i => i.kind === 'call').every(i => i.note === 'Blocked: this number is on the do-not-call list')).toBe(true);
  });
});
