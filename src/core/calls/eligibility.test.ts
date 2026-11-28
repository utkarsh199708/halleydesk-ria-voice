import { describe, expect, it } from 'vitest';
import { defaultRules } from '../types.js';
import { callingWindowReason, canMessage, messageChannel, noCallReason } from './eligibility.js';
import { inComparisonGroup } from './holdout.js';
import { policy } from './testkit.js';

const now = new Date('2026-11-02T11:00:00+05:30');
const rules = defaultRules();

describe('noCallReason', () => {
  it('lets Ria call an ordinary customer', () => {
    expect(noCallReason(policy(), rules, now, 0)).toBeNull();
  });

  it('fails closed on do not call: no clear "no" means not called', () => {
    const p = policy({ dnc: undefined as unknown as boolean });
    expect(noCallReason(p, rules, now, 0)).toMatchObject({ code: 'dnc', word: 'Not called', explain: 'Blocked: Priya Devi is on the do-not-call list.' });
    const withdrawn = policy({ consent: { call: { state: 'n', source: 'Customer asked on a call' } } });
    expect(noCallReason(withdrawn, rules, now, 0)?.code).toBe('dnc');
  });

  it('gives the demo words in the demo order', () => {
    const r = (over: Parameters<typeof policy>[0], calls = 0) => noCallReason(policy(over), rules, now, calls);
    expect(r({ dnc: true, paused: { by: 'X', at: '' } })?.word).toBe('Not called');
    expect(r({ paused: { by: 'Deepa Rani', at: '' } })).toEqual({ code: 'paused', word: 'Paused', explain: 'Priya Devi: Ria is paused for this customer. Resume her on the lead card to call.' });
    const link = { id: 'PL-000001', amount: 16600, ins: 'B', sentAt: '2026-11-01T10:00:00+05:30', status: 'open' as const, channel: 'whatsapp' as const, by: 'Ria' };
    expect(r({ link, paused: null })).toEqual({ code: 'link_open', word: 'Payment link out', explain: 'Priya Devi: a payment link is open, so Ria sends a reminder message instead of calling.' });
    expect(r({ status: 'Transferred to a person' })).toEqual({ code: 'with_team', word: 'With your team', explain: 'Priya Devi: your team has this customer after a handover, so Ria does not call.' });
    expect(r({ status: 'Not interested' })).toEqual({ code: 'no_more_calls', word: 'No more calls', explain: 'Priya Devi: not interested. Ria makes no more calls on this policy this cycle.' });
    expect(r({ status: 'Renewed' })).toEqual({ code: 'renewed', word: 'Renewed', explain: 'Priya Devi has renewed and paid. There is nothing to call about.' });
    expect(r({ phoneIssue: 'No phone number' })).toEqual({ code: 'no_valid_number', word: 'No valid number', explain: 'Priya Devi: No phone number. Ria cannot call until the number is corrected in your list.' });
    expect(r({}, 9)).toEqual({ code: 'call_limit', word: 'Call limit reached', explain: 'Priya Devi has had 9 calls this cycle, the most the rules allow. Ria makes no more calls until the next renewal.' });
    expect(r({}, 8)).toBeNull();
  });

  it('keeps the comparison group uncalled', () => {
    const r50 = { ...rules, holdoutPct: 50 };
    const nos = Array.from({ length: 40 }, (_, i) => 'HD-MOT-2026-' + String(i).padStart(5, '0'));
    const inGroup = nos.find(n => inComparisonGroup(n, 50))!;
    expect(noCallReason(policy({ no: inGroup }), r50, now, 0)).toMatchObject({ code: 'comparison_group', word: 'Comparison group', explain: 'Priya Devi: in the comparison group, so Ria does not call.' });
  });
});

describe('callingWindowReason', () => {
  it('uses the broker window', () => {
    expect(callingWindowReason(rules, new Date('2026-11-02T10:00:00+05:30'))).toBeNull();
    expect(callingWindowReason(rules, new Date('2026-11-02T19:00:00+05:30'), 'Priya Devi')).toEqual({
      code: 'hours', word: 'Outside calling hours', explain: 'Outside calling hours (10 AM to 7 PM IST), so Ria has not dialled Priya Devi. Call inside the hours.',
    });
  });
  it('never goes outside 9 AM to 9 PM India time whatever the rules say', () => {
    const wide = { ...rules, callingWindow: { start: '06:00', end: '23:30', utcOffsetMin: 330 } };
    expect(callingWindowReason(wide, new Date('2026-11-02T08:59:00+05:30'))).not.toBeNull();
    expect(callingWindowReason(wide, new Date('2026-11-02T09:00:00+05:30'))).toBeNull();
    expect(callingWindowReason(wide, new Date('2026-11-02T20:59:00+05:30'))).toBeNull();
    expect(callingWindowReason(wide, new Date('2026-11-02T21:00:00+05:30'))).not.toBeNull();
    /* the machine's zone plays no part: the same moment written in UTC */
    expect(callingWindowReason(wide, new Date('2026-11-02T15:45:00Z'))).not.toBeNull();
  });
});

describe('canMessage', () => {
  it('sends nothing to a do-not-call customer on any channel', () => {
    const p = policy({ dnc: true });
    expect(canMessage(p, 'whatsapp')).toBe(false);
    expect(canMessage(p, 'sms')).toBe(false);
    expect(messageChannel(p, 'sms')).toBeNull();
  });
  it('never uses a channel the customer refused', () => {
    const p = policy({ consent: { whatsapp: { state: 'n', source: 'Customer asked on a call' } } });
    expect(canMessage(p, 'whatsapp')).toBe(false);
    expect(messageChannel(p, 'whatsapp')).toBe('sms');
    const both = policy({ consent: { whatsapp: { state: 'n', source: 'x' }, sms: { state: 'n', source: 'x' } } });
    expect(messageChannel(both, null)).toBeNull();
  });
  it('needs WhatsApp consent for WhatsApp', () => {
    expect(canMessage(policy({ wa: false }), 'whatsapp')).toBe(false);
    expect(messageChannel(policy({ wa: false }), 'whatsapp')).toBe('sms');
  });
});
