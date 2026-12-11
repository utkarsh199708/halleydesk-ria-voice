/* RR-298 post-call re-extraction; RR-299 human review queue and decision. */
import { describe, expect, it } from 'vitest';
import { RIA } from '../kernel.js';
import { defaultRules, type Lead, type TranscriptItem } from '../types.js';
import { MemoryStore } from '../testing/memory-store.js';
import { makeCtx, TEST_ADMIN } from '../testing/ctx.js';
import { lead as mkLead, pastCall, policy } from '../calls/testkit.js';
import { RENEWAL_QUALIFICATION as cfg } from './qualify.js';
import { qualFromCall } from './extract.js';
import { mergeReextraction, modelExtractor, runExtractor, transcriptTurns, type SlotExtractor } from './reextract.js';
import { qualifyCall, reviewQueue, reviewReasons } from './lead-qual.js';
import { applyReextraction, reviewQualification } from '../people/qualify-commands.js';

const now = new Date('2026-11-22T05:00:00Z');
const rules = defaultRules();
const log: TranscriptItem[] = [
  { t: 'line', who: 'agent', text: 'Am I speaking with Ms. Priya Devi?', key: 'open2' },
  { t: 'line', who: 'cust', text: 'Yes speaking', intent: 'me', at: 4 },
  { t: 'line', who: 'agent', text: 'Shall I renew it?', key: 'offer2' },
  { t: 'line', who: 'cust', text: 'I will pay sixteen thousand six hundred, go ahead', at: 12 },
  { t: 'line', who: 'cust', text: 'Maybe yes', intent: 'renew', confidence: 0.6, at: 20 },
];

describe('RR-298 re-extraction', () => {
  const live = qualFromCall(cfg, policy(), log.slice(0, 4)).state;
  it('a slot missed live is filled, with the turn it came from', () => {
    expect(live.slots.wants_renewal).toBeUndefined();
    const m = mergeReextraction(live, cfg, log, { wants_renewal: { value: true, confidence: 0.9, turn: 't3' } });
    expect(m.filled).toEqual(['wants_renewal']);
    expect(m.state.slots.wants_renewal).toMatchObject({ value: true, source: 'post_call', evidence: { turn: 't3', quote: log[3].text } });
  });
  it('a disagreement is flagged with both values', () => {
    const m = mergeReextraction(live, cfg, log, { right_person: { value: false, confidence: 0.95, turn: 't1' } });
    expect(m.disagreements).toEqual([{ key: 'right_person', live: true, post: false, taken: 'post' }]);
    const weaker = mergeReextraction(live, cfg, log, { right_person: { value: false, confidence: 0.3, turn: 't1' } });
    expect(weaker.disagreements[0].taken).toBe('live');
    expect(weaker.state.slots.right_person.value).toBe(true);
  });
  it('ignores unknown slots, wrong types and turns that are not the customer\'s', () => {
    const m = mergeReextraction(live, cfg, log, {
      favourite_colour: { value: 'blue', confidence: 1, turn: 't1' },
      budget: { value: 'lots', confidence: 1, turn: 't3' },
      wants_renewal: { value: true, confidence: 1, turn: 't2' },
    });
    expect(m.ignored.sort()).toEqual(['budget', 'favourite_colour', 'wants_renewal']);
    expect(m.state).toBe(live);
  });
  it('a model failure keeps the live values', async () => {
    const broken: SlotExtractor = { name: 'broken', extract: async () => { throw new Error('timeout'); } };
    expect(await runExtractor(broken, log, cfg)).toBeNull();
    const nonsense = modelExtractor({ name: 'm', complete: async () => ({ text: 'I cannot help with that' }) });
    expect(await runExtractor(nonsense, log, cfg)).toBeNull();
  });
  it('a chat model answering JSON is read into slots', async () => {
    let asked = '';
    const m = modelExtractor({ name: 'm', complete: async (r) => { asked = r.user; return { text: '{"wants_renewal":{"value":true,"confidence":0.8,"turn":"t3"}}' }; } });
    expect(await runExtractor(m, log, cfg)).toEqual({ wants_renewal: { value: true, confidence: 0.8, turn: 't3' } });
    expect(asked).toContain('t3 Customer: I will pay');
    expect(transcriptTurns(log).map((t) => t.turn)).toEqual(['t0', 't1', 't2', 't3', 't4']);
  });
});

async function world(q: ReturnType<typeof qualifyCall>) {
  const call = pastCall('HD-MOT-2026-00102', '2026-11-22T10:20:00+05:30', 'callback_requested', { id: 'C-9', log });
  const L: Lead = { ...mkLead(), qualification: { ...q, callId: 'C-9' } };
  const store = new MemoryStore({ docs: { policy: { [L.policyNo]: policy({ leadId: L.id }) }, lead: { [L.id]: L }, call: { 'C-9': call } } });
  return { store, L };
}

describe('the re-extraction command re-evaluates rules and score', () => {
  it('fills, flags and re-scores; a failure keeps the live values', async () => {
    const q = qualifyCall({ id: 'C-9', log: log.slice(0, 4), result: null, outcome: 'callback_requested' }, { policy: policy(), rules, now });
    const { store, L } = await world(q);
    const t = makeCtx({ now, store, actor: RIA });
    await applyReextraction.run(t.ctx, { leadId: L.id, callId: 'C-9', model: 'big', values: null });
    let got = (await store.get('lead', L.id))!.qualification!;
    expect(got.reextract).toMatchObject({ ok: false });
    expect(got.slots).toEqual(q.slots);
    await applyReextraction.run(t.ctx, { leadId: L.id, callId: 'C-9', model: 'big', values: { wants_renewal: { value: true, confidence: 0.9, turn: 't3' } } });
    got = (await store.get('lead', L.id))!.qualification!;
    expect(got.slots.wants_renewal.value).toBe(true);
    expect(got.evaluation.state).toBe('qualified');
    expect(got.outcome.code).toBe('QUALIFIED_CALLBACK');
    expect(got.score.reasons.find((r) => r.key === 'wants_renewal')?.points).toBe(20);
    expect(got.reextract).toMatchObject({ ok: true, note: 'filled 1' });
  });
});

describe('RR-299 review queue', () => {
  it('low-confidence or disputed qualifications are queued; clean ones are not', () => {
    const low = qualifyCall({ id: 'C-1', log: [...log, { t: 'line', who: 'cust', text: 'hmm yes', intent: 'renew', confidence: 0.5, at: 30 }], result: null, outcome: 'callback_requested' }, { policy: policy(), rules, now });
    const clean = qualifyCall({ id: 'C-2', log: log.slice(0, 2), result: null, outcome: 'callback_requested' }, { policy: policy(), rules, now });
    const disputed = { ...clean, disagreements: [{ key: 'right_person', live: true, post: false, taken: 'live' as const }] };
    expect(reviewReasons(low)).toEqual(['low_confidence']);
    expect(reviewReasons(clean)).toEqual([]);
    expect(reviewReasons(disputed)).toEqual(['disputed']);
    const q = reviewQueue([mkLead({ id: 'A', qualification: low }), mkLead({ id: 'B', qualification: clean }), mkLead({ id: 'C', qualification: disputed })]);
    expect(q.map((x) => x.lead.id)).toEqual(['A', 'C']);
  });
  it('the reviewer\'s decision is saved, shown on the lead, and takes it off the queue', async () => {
    const low = qualifyCall({ id: 'C-9', log: [...log, { t: 'line', who: 'cust', text: 'hmm yes', intent: 'renew', confidence: 0.5, at: 30 }], result: null, outcome: 'callback_requested' }, { policy: policy(), rules, now });
    const { store, L } = await world(low);
    const t = makeCtx({ now, store, actor: TEST_ADMIN });
    await reviewQualification.run(t.ctx, { leadId: L.id, decision: 'qualified', note: 'Listened to the call: clear yes' });
    const saved = (await store.get('lead', L.id))!;
    expect(saved.qualification!.review).toMatchObject({ decision: 'qualified', by: TEST_ADMIN.name });
    expect(reviewQueue([saved])).toEqual([]);
    expect(t.audits[0].text).toContain('Reviewed the qualification of Priya Devi: qualified');
    await expect(reviewQualification.run(t.ctx, { leadId: L.id, decision: 'not_qualified' })).rejects.toThrow(/already decided/);
  });
});
