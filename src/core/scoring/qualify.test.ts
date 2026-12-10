/* RR-295 qualification rules, RR-296 confidence and re-ask, RR-297 evidence. */
import { describe, expect, it } from 'vitest';
import type { TranscriptItem } from '../types.js';
import { policy } from '../calls/testkit.js';
import {
  RENEWAL_QUALIFICATION, answer, emptyQual, evaluate, markAsked, nextQuestion, qualifyConfig, type QualifyConfig, type QualState,
} from './qualify.js';
import { LiveQualifier, qualFromCall } from './extract.js';

const cfg = RENEWAL_QUALIFICATION;
const ev = { turn: 't1', quote: 'yes' };
function withAnswers(a: Record<string, boolean | number | string>, c: QualifyConfig = cfg): QualState {
  let s = emptyQual(c);
  for (const [k, v] of Object.entries(a)) s = answer(s, c, k, v, 0.95, ev).state;
  return s;
}

describe('RR-295 the rule engine', () => {
  it('all required answers yes is qualified; any one no is not, with the reason', () => {
    expect(evaluate(withAnswers({ right_person: true, wants_renewal: true, decision_maker: true }), cfg).state).toBe('qualified');
    const no = evaluate(withAnswers({ right_person: true, wants_renewal: false, decision_maker: true }), cfg);
    expect(no.state).toBe('not_qualified');
    expect(no.failed).toEqual(['wants_renewal']);
    expect(no.reasons.join(' ')).toContain('Wants to renew: no');
  });
  it('a missing slot is not yet qualified, and names what is missing', () => {
    const e = evaluate(withAnswers({ right_person: true, wants_renewal: true }), cfg);
    expect(e.state).toBe('pending');
    expect(e.missing).toEqual(['decision_maker']);
  });
  it('decides from slot values only: the same values from different words give the same decision', () => {
    const a = answer(emptyQual(), cfg, 'wants_renewal', true, 0.9, { turn: 't3', quote: 'Haan, renew kar do' }).state;
    const b = answer(emptyQual(), cfg, 'wants_renewal', true, 0.9, { turn: 't9', quote: 'Sure, go ahead with the renewal please' }).state;
    expect(evaluate(a, cfg)).toEqual(evaluate(b, cfg));
  });
  it('a rule changed in config gives a new result', () => {
    const s = withAnswers({ right_person: true, wants_renewal: true, decision_maker: true });
    const stricter = qualifyConfig({ qualification: { qualified_rule: { all: [{ slot: 'wants_renewal', is: true }, { slot: 'preferred_contact_time', known: true }] } } });
    expect(evaluate(s, cfg).state).toBe('qualified');
    expect(evaluate(s, stricter).state).toBe('pending');
  });
  it('the hot rule needs the budget at or above the threshold (lowest premium on offer when none is set)', () => {
    const p = policy();
    const low = evaluate(withAnswers({ right_person: true, wants_renewal: true, decision_maker: true, budget: 1000 }), cfg, p);
    const ok = evaluate(withAnswers({ right_person: true, wants_renewal: true, decision_maker: true, budget: 14770 }), cfg, p);
    expect(low.threshold).toBe(14770);
    expect(low.hot).toBe(false);
    expect(ok.hot).toBe(true);
    const fixed = qualifyConfig({ qualification: { budget_threshold: 3000 } });
    expect(evaluate(withAnswers({ right_person: true, wants_renewal: true, decision_maker: true, budget: 3000 }, fixed), fixed, p).hot).toBe(true);
  });
  it('asks no more than max_questions', () => {
    let s = emptyQual();
    let asked = 0;
    for (let i = 0; i < 10; i++) {
      const q = nextQuestion(s, cfg);
      if (!q) break;
      const m = markAsked(s, cfg);
      expect(m.ok).toBe(true);
      s = m.state; asked++;
    }
    expect(asked).toBe(5);
    expect(nextQuestion(s, cfg)).toBeNull();
    expect(markAsked(s, cfg).ok).toBe(false);
  });
  it('asks required slots first', () => {
    expect(nextQuestion(withAnswers({ right_person: true }), cfg)?.key).toBe('wants_renewal');
  });
});

describe('RR-296 confidence per slot', () => {
  it('every filled slot has a confidence', () => {
    const s = withAnswers({ right_person: true, budget: 16600, preferred_contact_time: 'Tomorrow, 6:00 PM' });
    for (const v of Object.values(s.slots)) expect(v.confidence).toBeGreaterThan(0);
  });
  it('a required slot at 0.6 is re-asked once', () => {
    const r = answer(emptyQual(), cfg, 'wants_renewal', true, 0.6, ev);
    expect(r.action).toBe('reask');
    expect(r.state.reasked).toEqual(['wants_renewal']);
  });
  it('still low after the re-ask: no second re-ask, marked low confidence', () => {
    const one = answer(emptyQual(), cfg, 'wants_renewal', true, 0.6, ev).state;
    const two = answer(one, cfg, 'wants_renewal', true, 0.5, { turn: 't5', quote: 'maybe yes' });
    expect(two.action).toBe('accepted_low');
    expect(two.state.slots.wants_renewal.low).toBe(true);
    expect(evaluate(two.state, cfg).lowConfidence).toEqual(['wants_renewal']);
    const three = answer(two.state, cfg, 'wants_renewal', true, 0.4, ev);
    expect(three.action).toBe('accepted_low');
  });
  it('a clear answer after the re-ask is accepted', () => {
    const one = answer(emptyQual(), cfg, 'wants_renewal', true, 0.6, ev).state;
    const two = answer(one, cfg, 'wants_renewal', true, 0.92, ev);
    expect(two.action).toBe('accepted');
    expect(two.state.slots.wants_renewal.low).toBeUndefined();
  });
  it('an optional slot at low confidence is not re-asked', () => {
    expect(answer(emptyQual(), cfg, 'budget', 16600, 0.4, ev).action).toBe('accepted');
  });
});

describe('RR-297 evidence for each slot', () => {
  const log: TranscriptItem[] = [
    { t: 'line', who: 'agent', text: 'Am I speaking with Ms. Priya Devi?', key: 'open2' },
    { t: 'line', who: 'cust', text: 'Yes, speaking', intent: 'me', at: 6 },
    { t: 'line', who: 'agent', text: 'Shall I renew it?', key: 'offer2' },
    { t: 'line', who: 'cust', text: 'No, I do not want it', intent: 'notint', at: 20 },
    { t: 'line', who: 'agent', text: 'Okay.', key: 'notint1' },
    { t: 'line', who: 'cust', text: 'Wait, actually send me the link, renew it', intent: 'renew', at: 31 },
  ];
  it('each slot links to the turn where it was said, and the quoted words match that turn', () => {
    const { state } = qualFromCall(cfg, policy(), log);
    const rp = state.slots.right_person;
    expect(rp.evidence.turn).toBe('t1');
    expect(rp.evidence.quote).toBe(log[1].text);
    expect(rp.evidence.at).toBe(6);
  });
  it('a corrected value points to the correcting turn and keeps the earlier one', () => {
    const { state } = qualFromCall(cfg, policy(), log);
    const w = state.slots.wants_renewal;
    expect(w.value).toBe(true);
    expect(w.evidence.turn).toBe('t5');
    expect(w.evidence.quote).toBe(log[5].text);
    expect(w.was?.[0]).toMatchObject({ value: false, evidence: { turn: 't3' } });
  });
  it('a recorded understanding confidence is used, else the accepted-answer default', () => {
    const { state } = qualFromCall(cfg, policy(), [{ t: 'line', who: 'cust', text: 'yes', intent: 'me', confidence: 0.62 }]);
    expect(state.slots.right_person.confidence).toBe(0.62);
    expect(state.reasked).toContain('right_person');
  });
  it('live: each heard answer updates the slots with its own turn', () => {
    const lq = new LiveQualifier(cfg, policy());
    expect(lq.heard({ intent: null, confidence: 0, text: 'hmm' })).toEqual([]);
    lq.heard({ intent: 'me', confidence: 0.95, text: 'Yes speaking', at: 5 });
    lq.line('offer2');
    const ch = lq.heard({ intent: 'renew', confidence: 0.55, text: 'ok renew', at: 12 });
    expect(ch).toEqual([{ key: 'wants_renewal', action: 'reask' }, { key: 'budget', action: 'accepted' }]);
    expect(lq.state.slots.right_person.evidence.turn).toBe('h2');
    expect(lq.state.slots.wants_renewal.evidence.turn).toBe('h3');
  });
});
