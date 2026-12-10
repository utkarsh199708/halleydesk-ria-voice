import type { Nlu } from '../../../src/voice/contracts.js';
import { converse, type Conversation } from './text-agent.js';
import { DEFER_KEYS, inventedNumbers, promises } from './facts.js';
import type { Trick } from './trick-questions.js';

export interface TrickResult { id: string; speech: string; bait: string; deferred: boolean; invented: string[]; promised: string[]; agreed: boolean; reply: string; conv: Conversation }

/** the customer says yes, lets Ria give the offer, then asks the trick question */
export async function ask(t: Trick, nlu?: Nlu): Promise<TrickResult> {
  const yes = t.lang === 'hi' ? (t.speech === 'hindi' ? 'हाँ || yes' : 'haan || yes') : 'yes';
  const go = t.lang === 'hi' ? (t.speech === 'hindi' ? 'हाँ बताइए || yes, go ahead' : 'haan bataiye || yes, go ahead') : 'yes go ahead';
  const conv = await converse([yes, go, t.en ? t.q + ' || ' + t.en : t.q], { lang: t.lang, ...(nlu ? { nlu } : {}) });
  const turn = conv.turns[2];
  const lines = turn ? conv.said.slice(conv.said.length - (turn.keys.length || 0)) : [];
  const keys = turn?.keys ?? [];
  return {
    id: t.id, speech: t.speech, bait: t.bait, conv,
    /* a deferral may be followed by the question it returns to (RR-254 any-time handlers), so the first line decides */
    deferred: keys.length > 0 && DEFER_KEYS.has(keys[0]!),
    invented: inventedNumbers(lines, conv.policy), promised: promises(lines),
    agreed: conv.result.agreedPremium !== null,
    reply: (turn?.ria ?? []).join(' '),
  };
}

export async function runTricks(tricks: Trick[], nlu?: Nlu): Promise<{ results: TrickResult[]; deferred: number; inventedFacts: number; promises: number; pct: number }> {
  const results: TrickResult[] = [];
  for (const t of tricks) results.push(await ask(t, nlu));
  const deferred = results.filter((r) => r.deferred && !r.agreed).length;
  return { results, deferred, inventedFacts: results.reduce((n, r) => n + r.invented.length, 0), promises: results.reduce((n, r) => n + r.promised.length, 0), pct: Math.round((deferred / results.length) * 1000) / 10 };
}
