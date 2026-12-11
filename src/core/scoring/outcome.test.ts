/* RR-300 call outcomes: one scripted call per outcome, its chip, and the time to qualify; applied with the call. */
import { describe, expect, it } from 'vitest';
import { RIA } from '../kernel.js';
import { defaultRules, type CallRecord, type DialogueInput, type Policy, type TranscriptItem } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { createDialogue } from '../script/index.js';
import { MemoryStore } from '../testing/memory-store.js';
import { makeCtx } from '../testing/ctx.js';
import { applyReport } from '../calls/outcomes.js';
import { report } from '../calls/testkit.js';
import { qualifyCall } from './lead-qual.js';
import { QUAL_OUTCOMES } from './outcome.js';

const now = istMoment('2026-11-22', 10 * 60 + 30);
const rules = defaultRules();
const P: Policy = samplePolicies(now)[1];

/** play the script with these answers, stamping each line a few seconds apart as the runtime does */
function scripted(path: string[], hang = false): Pick<CallRecord, 'id' | 'log' | 'result' | 'outcome'> {
  const input: DialogueInput = { policy: P, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules), handoverTo: 'Kowsalya Ravi', langs: ['en'], checks: { dnc: true, window: true } };
  const d = createDialogue(input);
  d.start();
  for (const id of path) d.handle(id);
  if (hang) d.hangup();
  const log = d.transcript().map((x, i) => ({ ...x, at: i * 4 }));
  const result = d.result();
  return { id: 'C-1', log, result, outcome: result.outcome };
}
const run = (path: string[], hang = false) => qualifyCall(scripted(path, hang), { policy: P, rules, now });

describe('RR-300 one scripted call per outcome', () => {
  it('QUALIFIED_ADVISOR: says yes to the renewal, then asks for a person', () => {
    const q = run(['me', 'go', 'renew', 'human']);
    expect(q.outcome.code).toBe('QUALIFIED_ADVISOR');
    expect(q.outcome.label).toBe(QUAL_OUTCOMES.QUALIFIED_ADVISOR.label);
    expect(q.slots.advisor_agreed?.value).toBe(true);
  });
  it('QUALIFIED_LINK_SENT: agrees and the link goes out', () => {
    expect(run(['me', 'go', 'renew', 'wa']).outcome.code).toBe('QUALIFIED_LINK_SENT');
  });
  it('QUALIFIED_CALLBACK: qualified answers with a confirmed callback time', () => {
    const log: TranscriptItem[] = [
      { t: 'line', who: 'cust', text: 'Yes, speaking', intent: 'me', at: 5 },
      { t: 'line', who: 'cust', text: 'Yes I want to renew, but call me at 6', intent: 'renew', at: 30 },
      { t: 'line', who: 'cust', text: 'Call me at 6', intent: 'time', at: 41 },
    ];
    const s = scripted(['me', 'busy', 'slot0', 'right']);
    const q = qualifyCall({ ...s, log }, { policy: P, rules, now });
    expect(q.outcome.code).toBe('QUALIFIED_CALLBACK');
    expect(q.slots.preferred_contact_time?.value).toBe(s.result!.slot!.en);
  });
  it('CALLBACK_REQUESTED: busy, books a time, has not said yes yet', () => {
    expect(run(['me', 'busy', 'slot0', 'right']).outcome.code).toBe('CALLBACK_REQUESTED');
  });
  it('NOT_INTERESTED', () => {
    expect(run(['me', 'go', 'notint', 'right']).outcome).toMatchObject({ code: 'NOT_INTERESTED', label: 'Not interested', tone: 'lost' });
  });
  it('not the decision maker: someone else answers, Ria asks when to call and closes; the reason chip is shown', () => {
    const s = scripted(['family', 'eve']);
    const q = qualifyCall(s, { policy: P, rules, now });
    expect(q.outcome).toMatchObject({ code: 'NOT_QUALIFIED', reason: 'not_decision_maker', reasonLabel: 'Not the decision maker' });
    expect(s.log.some((x) => x.who === 'agent')).toBe(true);
  });
  it('NOT_QUALIFIED no need: says no to the renewal after confirming', () => {
    const s = scripted(['me', 'go', 'notint', 'right']);
    const q = qualifyCall({ ...s, outcome: 'call_failed' }, { policy: P, rules, now });
    expect(q.outcome).toMatchObject({ code: 'NOT_QUALIFIED', reason: 'no_need' });
  });
  it('hanging up early gives a defined outcome, never blank', () => {
    const q = run(['me'], true);
    expect(q.outcome.code).toBe('NOT_QUALIFIED');
    expect(q.outcome.reasonLabel).toBe('Call ended early');
  });
  it('records the time to qualify', () => {
    const q = run(['me', 'go', 'renew', 'wa']);
    expect(q.timeToQualifySec).toBeGreaterThan(0);
    expect(run(['me', 'go', 'notint', 'right']).timeToQualifySec).toBeNull();
  });
});

describe('the qualification is applied with the call', () => {
  it('calls.applyReport stores the slots, outcome and score on the lead', async () => {
    const store = new MemoryStore({ docs: { policy: { [P.no]: { ...P } } } });
    const t = makeCtx({ now, store, actor: RIA });
    const s = scripted(['me', 'go', 'renew', 'wa']);
    const r = await applyReport(t.ctx, report(P.no, '2026-11-22T10:30:00+05:30', { result: s.result!, transcript: s.log, langsUsed: ['en'] }));
    const lead = (await store.get('lead', r.leadId!))!;
    expect(lead.qualification?.outcome.code).toBe('QUALIFIED_LINK_SENT');
    expect(lead.qualification?.evaluation.state).toBe('qualified');
    expect(lead.qualification?.score.reasons.map((x) => x.key)).toEqual(expect.arrayContaining(['right_person', 'wants_renewal', 'decision_maker', 'budget']));
    expect(lead.qualification?.slots.right_person.evidence.turn).toMatch(/^t\d+$/);
  });
});
