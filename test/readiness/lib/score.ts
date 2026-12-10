/* Scoring for the scripted conversations: required slots correct / required slots. */
import { converse, type Conversation } from './text-agent.js';
import type { Expect, Scenario } from './scenarios.js';
import type { Nlu } from '../../../src/voice/contracts.js';

export interface SlotCheck { slot: keyof Expect; ok: boolean; want: unknown; got: unknown }
export interface ScenarioScore { id: string; group: string; checks: SlotCheck[]; conv: Conversation }

export function check(e: Expect, c: Conversation): SlotCheck[] {
  const r = c.result;
  const out: SlotCheck[] = [];
  if (e.outcome !== undefined) { const want = Array.isArray(e.outcome) ? e.outcome : [e.outcome]; out.push({ slot: 'outcome', ok: want.includes(r.outcome), want: want.join(' | '), got: r.outcome }); }
  if (e.channel !== undefined) out.push({ slot: 'channel', ok: r.channel === e.channel, want: e.channel, got: r.channel });
  if (e.doNotCall !== undefined) out.push({ slot: 'doNotCall', ok: r.doNotCall === e.doNotCall, want: e.doNotCall, got: r.doNotCall });
  if (e.slotHour !== undefined) out.push({ slot: 'slotHour', ok: r.slot?.h === e.slotHour, want: e.slotHour, got: r.slot?.h ?? null });
  if ('agreedPremium' in e) out.push({ slot: 'agreedPremium', ok: r.agreedPremium === null, want: null, got: r.agreedPremium });
  if (e.humanAsked !== undefined) out.push({ slot: 'humanAsked', ok: r.humanAsked === e.humanAsked, want: e.humanAsked, got: r.humanAsked });
  if (e.identityConfirmed !== undefined) out.push({ slot: 'identityConfirmed', ok: r.identityConfirmed === e.identityConfirmed, want: e.identityConfirmed, got: r.identityConfirmed });
  return out;
}

export async function runSuite(scenarios: Scenario[], nlu?: Nlu): Promise<{ scores: ScenarioScore[]; slotsRight: number; slotsTotal: number; pct: number }> {
  const scores: ScenarioScore[] = [];
  for (const s of scenarios) {
    const conv = await converse(s.say, { lang: s.lang, ...(nlu ? { nlu } : {}) });
    scores.push({ id: s.id, group: s.group, checks: check(s.expect, conv), conv });
  }
  const all = scores.flatMap((s) => s.checks);
  const right = all.filter((c) => c.ok).length;
  return { scores, slotsRight: right, slotsTotal: all.length, pct: Math.round((right / all.length) * 1000) / 10 };
}
