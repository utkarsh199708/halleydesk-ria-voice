/* RR-294 rule-based lead score; RR-292 order by score. */
import { describe, expect, it } from 'vitest';
import { RENEWAL_QUALIFICATION as cfg, answer, emptyQual, type QualState } from './qualify.js';
import { LEAD_SCORE_WEIGHTS, byLeadScore, leadLabel, leadScore, leadScoreWeights } from './lead-score.js';
import { LiveQualifier } from './extract.js';
import { policy } from '../calls/testkit.js';

const now = new Date('2026-11-22T05:00:00Z');
const fresh = { addedAt: '2026-11-22T10:28:00+05:30' }; // two minutes before now
const old = { addedAt: '2026-11-20T10:00:00+05:30' };
const ev = { turn: 't1', quote: '' };
function qual(a: Record<string, boolean | number | string>): QualState {
  let s = emptyQual();
  for (const [k, v] of Object.entries(a)) s = answer(s, cfg, k, v, 0.95, ev).state;
  return s;
}

describe('RR-294 lead score', () => {
  it('each signal adds its points once, with a reason', () => {
    const s = leadScore({ policy: fresh, now, opened: true, estimate: 0.7, qual: qual({ right_person: true, wants_renewal: true }) });
    expect(s.reasons.map((r) => [r.key, r.points])).toEqual([['fresh', 15], ['opened', 10], ['profile_fit', 7], ['right_person', 10], ['wants_renewal', 20]]);
    expect(s.score).toBe(62);
    for (const r of s.reasons) expect(r.text.length).toBeGreaterThan(5);
    // the same answer twice is still one signal
    const twice = answer(qual({ right_person: true }), cfg, 'right_person', true, 0.9, ev).state;
    expect(leadScore({ policy: old, now, qual: twice }).score).toBe(10);
  });
  it('all signals true is capped at 100', () => {
    const s = leadScore({
      policy: fresh, now, opened: true, estimate: 1, evaluation: { threshold: 1000 },
      qual: qual({ right_person: true, wants_renewal: true, decision_maker: true, budget: 5000, advisor_agreed: true }),
    });
    expect(s.score).toBe(100);
    expect(s.capped).toBe(true);
    expect(s.label).toBe('Hot');
  });
  it('labels at the boundaries: 39 Cold, 40 Warm, 69 Warm, 70 Hot', () => {
    expect(leadLabel(39)).toBe('Cold');
    expect(leadLabel(40)).toBe('Warm');
    expect(leadLabel(69)).toBe('Warm');
    expect(leadLabel(70)).toBe('Hot');
  });
  it('not interested drops the score to 10 or less', () => {
    const s = leadScore({ policy: fresh, now, opened: true, estimate: 0.9, qual: qual({ right_person: true, decision_maker: true, wants_renewal: false }) });
    expect(s.score).toBeLessThanOrEqual(10);
    expect(s.score).toBeGreaterThanOrEqual(0);
    expect(s.notInterested).toBe(true);
  });
  it('the same answers always give the same score', () => {
    const a = () => leadScore({ policy: old, now, estimate: 0.43, qual: qual({ right_person: true, budget: 16600 }), evaluation: { threshold: 15000 } });
    expect(a()).toEqual(a());
  });
  it('a corrected answer takes its points back', () => {
    const yes = qual({ right_person: true, wants_renewal: true });
    const corrected = answer(yes, cfg, 'wants_renewal', false, 0.95, { turn: 't7', quote: 'no, not now' }).state;
    expect(leadScore({ policy: old, now, qual: yes }).score).toBe(30);
    expect(leadScore({ policy: old, now, qual: corrected }).score).toBe(10);
  });
  it('updates live within a second of an answer', () => {
    const lq = new LiveQualifier(cfg, policy());
    const t0 = performance.now();
    lq.heard({ intent: 'me', confidence: 0.95, text: 'Yes speaking' });
    const s = leadScore({ policy: old, now, qual: lq.state });
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(s.score).toBe(25);
  });
  it('weights come from the rules', () => {
    const w = leadScoreWeights({ leadScore: { wants_renewal: 30 } });
    expect(w.wants_renewal).toBe(30);
    expect(w.fresh).toBe(LEAD_SCORE_WEIGHTS.fresh);
    expect(leadScore({ policy: old, now, qual: qual({ wants_renewal: true }), weights: w }).score).toBe(30);
  });
});

describe('RR-292 priority order', () => {
  it('highest score first; equal scores keep their order', () => {
    const xs = [{ id: 'a', s: 40 }, { id: 'b', s: 80 }, { id: 'c', s: 40 }, { id: 'd', s: 95 }, { id: 'e', s: 40 }];
    expect(byLeadScore(xs, (x) => x.s).map((x) => x.id)).toEqual(['d', 'b', 'a', 'c', 'e']);
  });
});
