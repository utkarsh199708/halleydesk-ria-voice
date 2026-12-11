import { describe, expect, it } from 'vitest';
import type { TranscriptItem } from '../types.js';
import {
  callStats, checkSummary, fallbackSummary, outcomeView, scoreLabel, scoreLedger, slotLedger, summaryLines, summarySources, unsupportedFacts,
} from './post-call.js';

const sum = (r: { points: number }[]) => r.reduce((a, x) => a + x.points, 0);
const agent = (text: string, x: Partial<TranscriptItem> = {}): TranscriptItem => ({ t: 'line', who: 'agent', text, ...x });
const cust = (text: string): TranscriptItem => ({ t: 'line', who: 'cust', text });

describe('RR-315 final score with reasons', () => {
  it('labels follow the boundaries 39/40 and 69/70', () => {
    expect([scoreLabel(39), scoreLabel(40), scoreLabel(69), scoreLabel(70), scoreLabel(100)]).toEqual(['Cold', 'Warm', 'Warm', 'Hot', 'Hot']);
  });

  it('the listed reasons add up to the final score, in order', () => {
    const s = scoreLedger([{ delta: 10, reason: 'saw the lead' }, { delta: 20, reason: 'wants more leads' }, { delta: 15, reason: 'decision maker' }], 15);
    expect(s.reasons.map((r) => r.reason)).toEqual(['Score before the call', 'saw the lead', 'wants more leads', 'decision maker']);
    expect(s.score).toBe(60);
    expect(sum(s.reasons)).toBe(60);
    expect(s.label).toBe('Warm');
  });

  it('a score over 100 is capped and the cap is a listed line', () => {
    const s = scoreLedger([{ delta: 60, reason: 'a' }, { delta: 55, reason: 'b' }]);
    expect(s.score).toBe(100);
    expect(s.reasons.at(-1)).toEqual({ points: -15, reason: 'Capped at 100' });
    expect(sum(s.reasons)).toBe(100);
  });

  it('a reversal is a negative line (RR-310)', () => {
    const s = scoreLedger([{ score: 20, reason: 'wants more leads' }, { score: 0, reason: 'changed their mind' }]);
    expect(s.reasons).toEqual([{ points: 20, reason: 'wants more leads' }, { points: -20, reason: 'changed their mind' }]);
    expect(s.score).toBe(0);
  });

  it('a score the rules capped while the delta says more gets its own line', () => {
    const s = scoreLedger([{ score: 95, delta: 95, reason: 'x' }, { score: 100, delta: 20, reason: 'wants more leads' }]);
    expect(s.score).toBe(100);
    expect(sum(s.reasons)).toBe(100);
    expect(s.reasons.at(-1)!.reason).toBe('Capped at 100');
  });

  it('a full breakdown from the scoring rules is taken as it is', () => {
    const s = scoreLedger([{ delta: 5, reason: 'x' }, { score: 45, reasons: [{ points: 15, reason: 'fresh lead' }, { points: 30, reason: 'two answers' }] }]);
    expect(s.reasons).toEqual([{ points: 15, reason: 'fresh lead' }, { points: 30, reason: 'two answers' }]);
    expect(s.score).toBe(45);
  });

  it('live score_changed breakdowns that use text instead of reason still list the real signals', () => {
    const s = scoreLedger([
      { score: 25, reasons: [{ points: 15, text: 'New lead, added under 5 minutes ago' }, { points: 10, text: 'Spoke to the policyholder' }] },
      { score: 45, delta: 20, reasons: [{ points: 15, text: 'New lead, added under 5 minutes ago' }, { points: 10, text: 'Spoke to the policyholder' }, { points: 20, text: 'Wants to renew' }] },
    ]);
    expect(s.reasons.map((r) => r.reason)).toEqual([
      'New lead, added under 5 minutes ago',
      'Spoke to the policyholder',
      'Wants to renew',
    ]);
    expect(s.reasons.every((r) => r.reason !== 'Score raised' && r.reason !== 'Score lowered')).toBe(true);
    expect(s.score).toBe(45);
    expect(sum(s.reasons)).toBe(45);
  });
});

describe('RR-309 slots', () => {
  it('keeps the latest value, marks a correction and orders the five', () => {
    const v = slotLedger([
      { slot: 'budget', value: '3000', quote: 'about three thousand' },
      { slot: 'saw_lead', value: true, quote: 'haan dekha tha', confidence: 0.9 },
      { slot: 'budget', value: '5000', quote: 'actually five thousand' },
    ]);
    expect(v.map((s) => s.slot)).toEqual(['right_person', 'budget']);
    expect(v[0]).toMatchObject({ label: 'Spoke to the policyholder', value: 'Yes', confidence: 0.9, corrected: false });
    expect(v[1]).toMatchObject({ value: '5000', quote: 'actually five thousand', corrected: true });
  });
  it('reads the other names for the callback time', () => {
    expect(slotLedger([{ slot: 'preferred_contact_time', value: '6 PM' }])[0]!.label).toBe('Time to call back');
  });
});

describe('RR-314 outcome and reason', () => {
  it('a qualified call shows the deciding rule and the time to qualify', () => {
    const o = outcomeView('QUALIFIED_ADVISOR', { status: 'qualified', rule: 'saw the lead, wants more leads and is the decision maker', atSec: 58.2 });
    expect(o.label).toBe('Qualified, advisor offered');
    expect(o.rule).toBe('Qualified because saw the lead, wants more leads and is the decision maker');
    expect(o.timeText).toBe('Qualified in 58 s');
    expect(o.reason).toBeNull();
  });
  it('not qualified shows the reason', () => {
    const o = outcomeView('NOT_QUALIFIED', { status: 'not_qualified', rule: 'is_decision_maker is no', reason: 'not the decision maker' });
    expect(o.reason).toBe('not the decision maker');
    expect(o.timeText).toBeNull();
  });
  it('a renewal outcome without a rule says the script set it', () => {
    const o = outcomeView('renewal_agreed', null);
    expect(o.label).toBe('Renewal agreed');
    expect(o.rule).toMatch(/call script/);
  });
});

describe('RR-316 stats', () => {
  it('figures match the per-turn latencies, leaving out the cached greeting', () => {
    const s = callStats({ durationSec: 61.4, transcript: [agent('Hello'), cust('hi'), agent('Ok')], latencies: [{ ms: 90, cached: true }, { ms: 600 }, { ms: 800 }, { ms: 1000 }] });
    expect(s).toEqual({ durationSec: 61, turns: 3, avgLatencyMs: 800, p95LatencyMs: 1000, interruptions: 0 });
  });
  it('falls back to the latencies in the transcript', () => {
    expect(callStats({ durationSec: 5, transcript: [agent('a', { latencyMs: 700 })], latencies: [] }).avgLatencyMs).toBe(700);
  });
  it('a one-turn call has no NaN', () => {
    const s = callStats({ durationSec: 3, transcript: [agent('Hello')], latencies: [] });
    expect(s).toEqual({ durationSec: 3, turns: 1, avgLatencyMs: null, p95LatencyMs: null, interruptions: 0 });
    expect(JSON.stringify(s)).not.toContain('NaN');
  });
  it('backchannels are not interruptions', () => {
    const s = callStats({ durationSec: 30, latencies: [], transcript: [
      agent('Long line', { interrupted: true }), cust('haan'),
      agent('Another', { interrupted: true }), cust('wait, I am busy right now'),
    ] });
    expect(s.interruptions).toBe(1);
  });
});

describe('RR-313 summary lines', () => {
  const transcript = [agent('Hello, this is Ria'), cust('Yes I run Sharma Traders in Pune, budget around 3000')];
  const sources = summarySources(transcript, { name: 'Ravi Sharma', city: 'Pune' });

  it('a line with a number or a name not in the call is dropped', () => {
    expect(unsupportedFacts('Ravi runs Sharma Traders in Pune.', sources)).toEqual([]);
    expect(unsupportedFacts('He has a budget of 9000.', sources)).toEqual(['9000']);
    expect(unsupportedFacts('He also works with Mehta Logistics.', sources)).toEqual(['Mehta', 'Logistics']);
    const r = checkSummary(['Ravi runs Sharma Traders in Pune.', 'Budget is about 3000.', 'He wants 50 leads a month.'], sources);
    expect(r.kept).toEqual(['Ravi runs Sharma Traders in Pune.', 'Budget is about 3000.']);
    expect(r.dropped).toHaveLength(1);
  });

  it('splits a model reply into lines', () => {
    expect(summaryLines('- one\n2) two\n\n• three')).toEqual(['one', 'two', 'three']);
  });

  it('a very short or declined call still gets lines', () => {
    const stats = callStats({ durationSec: 8, transcript: [agent('Hello')], latencies: [] });
    const lines = fallbackSummary({ name: 'Ravi Sharma', outcome: outcomeView('NOT_INTERESTED', null), slots: [], stats, customerLines: 0 });
    expect(lines.length).toBeGreaterThanOrEqual(3);
    expect(lines[0]).toContain('before they said anything');
    expect(lines).toContain('Outcome: Not interested.');
  });

  it('the data lines hold the slots and the outcome, never more than five', () => {
    const slots = slotLedger(['saw_lead', 'wants_more_leads', 'is_decision_maker', 'budget', 'callback_time'].map((slot) => ({ slot, value: 'Yes' })));
    const stats = callStats({ durationSec: 90, transcript: [], latencies: [] });
    const lines = fallbackSummary({ name: 'Ravi', outcome: outcomeView('QUALIFIED_CALLBACK', { status: 'qualified', atSec: 40 }), slots, stats, customerLines: 4 });
    expect(lines).toHaveLength(5);
    expect(lines[1]).toBe('Outcome: Qualified, callback booked.');
    expect(lines[2]).toBe('Qualified in 40 s.');
  });
});

describe('erasure', () => {
  it('erasing a customer removes their post-call summaries', async () => {
    const { eraseRecord, forgetCustomer } = await import('../compliance/record.js');
    const { ADMIN, exec, world } = await import('../people/fixtures.js');
    const w = world();
    const p = w.policies[0]!;
    const stats = callStats({ durationSec: 10, transcript: [], latencies: [] });
    await w.store.put('postCall', 'C-9', {
      callId: 'C-9', policyNo: p.no, lines: ['a', 'b', 'c'], source: 'data', notice: null, outcome: outcomeView('not_interested', null),
      score: null, slots: slotLedger([{ slot: 'budget', value: '3000', quote: 'about 3000' }]), stats, readyAfterSec: 0.1,
    });
    expect((await forgetCustomer(w.store, p.no)).remove).toContainEqual(expect.objectContaining({ kind: 'postCall', id: 'C-9' }));
    await exec(eraseRecord, w.ctx(ADMIN), { policyNo: p.no, confirm: true });
    expect(await w.store.get('postCall', 'C-9')).toBeUndefined();
  });
});
