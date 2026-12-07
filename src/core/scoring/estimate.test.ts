import { describe, expect, it } from 'vitest';
import { defaultRules } from '../types.js';
import { policyInputs, renewalScore, scoreOrder, scoreSummary, speedToLeadBonus, SPEED_TO_LEAD_BONUS_PP } from './estimate.js';
import { scoreInputs } from './engine.js';
import { basisWords } from './engine.js';
import { estimatesCsv } from './export.js';
import { SCORE_MODEL } from './model.js';
import { call, link, NOW, policy } from '../data/test/fixtures.js';

const rules = defaultRules();
const ctx = (calls = [] as ReturnType<typeof call>[]) => ({ now: NOW, rules, calls });

describe('renewal estimate for a policy', () => {
  it('takes its inputs from the policy and the calls, and leaves the rest not supplied', () => {
    const p = policy('P-0001', { expiry: '2026-12-21', last: 15000, renewal: 16500, idv: 500000, ncb: 35, wa: true });
    const inp = policyInputs(p, ctx([call('C-1', 'P-0001', { outcome: 'callback_requested' })]));
    expect(inp.values.days_left).toBe(30);
    expect(inp.values.premium_change_pct).toBeCloseTo(10);
    expect(inp.values.premium_to_idv_pct).toBeCloseTo(3.3);
    expect(inp.values.vehicle_class).toBe('car');
    expect(inp.values.calls_attempted).toBe(1);
    expect(inp.values.call_answered).toBe(1);
    expect(inp.values.expiry_month).toBe(12);
    expect(inp.values.expiry_month_part).toBe('end');
    expect(inp.values.years_with_us).toBeNull();
    expect(inp.why.years_with_us).toBe('Not in your list');
    expect(inp.values.message_replied).toBeNull();
    expect(inp.why.message_replied).toMatch(/not connected/);
  });
  it('uses the list columns and scores exactly as the model on raw inputs', () => {
    const p = policy('P-0001', { scoreColumns: { years_with_us: '4', claim_last_year: 'n', cover_type: 'third party', on_loan: 'Y' } });
    const sc = renewalScore(p, ctx());
    if (!sc.scored) throw new Error('not scored');
    expect(sc.inputs.cover_type).toBe('third_party');
    expect(sc.inputs.on_loan).toBe(1);
    expect(sc.prob).toBe(scoreInputs(sc.inputs).prob);
    expect(sc.factors.find((f) => f.key === 'years_with_us')!.source).toBe('list');
    expect(sc.factors.find((f) => f.key === 'years_with_us')!.value).toBe('With you for 4 years');
    expect(sc.top.length).toBeLessThanOrEqual(3);
    expect(['very', 'likely', 'uncertain', 'unlikely']).toContain(sc.band.key);
  });
  it('never reads gender, name, language, age or address', () => {
    const a = policy('P-0001', { g: 'F', name: 'Priya Devi', lang: 'ta' });
    const b = policy('P-0001', { g: 'M', name: 'Ravi Kumar', lang: 'en' });
    expect(renewalScore(a, ctx()).prob).toBe(renewalScore(b, ctx()).prob);
    expect(SCORE_MODEL.notUsed).toEqual(['Gender', 'Name', 'Religion', 'Caste', 'Language', 'Age of the customer', 'Address']);
  });
  it('does not score closed policies', () => {
    const sc = renewalScore(policy('P-0001', { status: 'Renewed' }), ctx());
    expect(sc.scored).toBe(false);
    expect(sc.handling.text).toBe('Renewed and paid');
  });
  it('suggests handling by the fixed rule', () => {
    expect(renewalScore(policy('P-1', { dnc: true, status: 'Do not call' }), ctx()).handling.text).toBe('No contact');
    expect(renewalScore(policy('P-2', { link: link('L', 16000, 'open'), status: 'Link sent' }), ctx()).handling.key).toBe('remind');
    expect(renewalScore(policy('P-3', { status: 'Transferred to a person' }), ctx()).handling.text).toBe('Your team has it');
    const declined = renewalScore(policy('P-4'), ctx([call('C-1', 'P-4', { outcome: 'not_interested' })]));
    if (!declined.scored) throw new Error('not scored');
    expect(declined.band.key).toBe('unlikely');
    expect(declined.handling.text).toBe('Vasanth Raj calls personally');
  });
  it('orders the queue by the gain of an answered call times the premium', () => {
    const big = policy('P-BIG', { renewal: 40000, last: 39000 }), small = policy('P-SMALL', { renewal: 2000, last: 1900 });
    const dnc = policy('P-DNC', { dnc: true, expiry: '2026-11-22' });
    expect(scoreOrder([small, dnc, big], { now: NOW, rules, calls: [] }).map((p) => p.no)).toEqual(['P-BIG', 'P-SMALL', 'P-DNC']);
  });
  it('gives +15 speed-to-lead points to leads that arrived minutes ago (RR-221)', () => {
    const at = (minsAgo: number): string => new Date(NOW.getTime() - minsAgo * 60000).toISOString();
    expect(SPEED_TO_LEAD_BONUS_PP).toBe(15);
    expect(speedToLeadBonus(policy('P-1', { addedAt: at(2) }), NOW)).toBe(15);
    expect(speedToLeadBonus(policy('P-1', { addedAt: at(4.9) }), NOW)).toBe(15);
    expect(speedToLeadBonus(policy('P-1', { addedAt: at(5) }), NOW)).toBe(0);
    expect(speedToLeadBonus(policy('P-1', { addedAt: at(60) }), NOW)).toBe(0);
    expect(speedToLeadBonus(policy('P-1'), NOW)).toBe(0);
    expect(speedToLeadBonus(policy('P-1', { addedAt: 'not a time' }), NOW)).toBe(0);
    /* a future arrival time never counts as new */
    expect(speedToLeadBonus(policy('P-1', { addedAt: at(-2) }), NOW)).toBe(0);
  });
  it('adds the speed-to-lead bonus on top of the model and records it as a factor', () => {
    const at = (minsAgo: number): string => new Date(NOW.getTime() - minsAgo * 60000).toISOString();
    const stale = renewalScore(policy('P-1', { addedAt: at(60) }), ctx());
    if (!stale.scored) throw new Error('not scored');
    expect(stale.factors.some((f) => f.key === 'speed_to_lead')).toBe(false);
    expect(stale.prob).toBe(scoreInputs(stale.inputs).prob);
    const fresh = renewalScore(policy('P-1', { addedAt: at(2) }), ctx());
    if (!fresh.scored) throw new Error('not scored');
    const factor = fresh.factors.find((f) => f.key === 'speed_to_lead');
    expect(factor).toMatchObject({ direction: 'up', source: 'policy' });
    expect(factor!.pp).toBeCloseTo((fresh.prob - stale.prob) * 100, 10);
    expect(fresh.prob - stale.prob).toBeLessThanOrEqual(0.1500000001);
    expect(fresh.prob).toBeCloseTo(Math.min(0.99, stale.prob + 0.15), 12);
    expect(fresh.pct).toBe(Math.round(fresh.prob * 100));
  });
  it('does not count the new-lead bonus against what a call adds (RR-221)', () => {
    const at = (minsAgo: number): string => new Date(NOW.getTime() - minsAgo * 60000).toISOString();
    const stale = renewalScore(policy('P-1', { addedAt: at(60) }), ctx());
    const fresh = renewalScore(policy('P-1', { addedAt: at(2) }), ctx());
    if (!stale.scored || !fresh.scored || !stale.callHelp || !fresh.callHelp) throw new Error('not scored or not callable');
    expect(stale.callHelp.pp).toBeGreaterThan(0);
    /* the same call, 15 points higher on both sides, short of the 99% ceiling */
    expect(fresh.callHelp.prob).toBeCloseTo(Math.min(0.99, stale.callHelp.prob + 0.15), 10);
    expect(fresh.callHelp.pp).toBeGreaterThan(0);
  });
  it('rings new leads first in the call queue', () => {
    const at = (minsAgo: number): string => new Date(NOW.getTime() - minsAgo * 60000).toISOString();
    const big = policy('P-BIG', { renewal: 40000, last: 39000, addedAt: at(60) });
    const small = policy('P-SMALL', { renewal: 2000, last: 1900, addedAt: at(1) });
    expect(scoreOrder([big, small], { now: NOW, rules, calls: [] }).map((p) => p.no)).toEqual(['P-SMALL', 'P-BIG']);
  });
  it('summarises expected renewals and says what the model was trained on', () => {
    const s = scoreSummary([policy('P-1'), policy('P-2', { status: 'Renewed' })], { now: NOW, rules, calls: [] });
    expect(s.scored).toBe(1);
    expect(s.notScored).toBe(1);
    expect(s.expected).toBeGreaterThan(0);
    expect(s.basis).toMatch(/made-up past renewals/);
    expect(basisWords()).toMatch(/made-up history/);
    const csv = estimatesCsv({ actor: { id: 'a', name: 'A', role: 'admin' }, now: NOW, rules, policies: [policy('P-1')], calls: [] });
    expect(csv.text).toMatch(/made-up history/);
  });
});
