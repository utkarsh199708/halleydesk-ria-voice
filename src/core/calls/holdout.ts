/* The comparison group: a share of the list that Ria does not call, so a pilot can be judged against customers
   the desk handles as usual. Each policy number is given one of 10,000 places; a policy is in the group when its
   place is below the share (10% = places 0 to 999). So the same policy is always on the same side for the same
   share, and raising the share only adds policies, never swaps them.

   The demo's hash (h * 31 + c) gave neighbouring values to neighbouring policy numbers, so a list numbered in
   sequence fell into the group in runs (14 of 46 at 10%). Lists are nearly always numbered in sequence, so the place
   is worked out to spread a sequence as evenly as possible: the last run of digits n is multiplied by the golden
   ratio (Fibonacci hashing, 2654435769 / 2^32), which puts any run of consecutive numbers within about one policy of
   the share; the rest of the number (the prefix) moves the start by a well-mixed hash (FNV-1a with an avalanche
   step), so different series do not line up with each other. */
import { z } from 'zod';
import { CommandError, defineCommand } from '../kernel.js';
import { istIso } from '../time.js';
import { assignedFact } from './facts.js';

/** the shares an administrator may choose (demo pilot.js) */
export const COMPARISON_CHOICES = [0, 10, 20, 30, 50] as const;

/** the demo's string hash; kept for other uses of it, not for the comparison group */
export function hashNum(str: string): number {
  let h = 7;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}

/** a well-mixed 32-bit hash: FNV-1a over the UTF-16 code units, then the MurmurHash3 finaliser */
export function mixedHash(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

export const COMPARISON_PLACES = 10_000;
const GOLDEN = 2654435769n;
const TWO32 = 4294967296n;
/** where a policy stands, 0 to 9,999: it is in the group when this is below the share in hundredths of a per cent */
export function comparisonPlace(policyNo: string): number {
  const m = /(\d+)(?!.*\d)/.exec(policyNo);
  const n = m ? BigInt(m[1]!.slice(-18)) : 0n;
  const prefix = m ? policyNo.slice(0, m.index) + '#' + policyNo.slice(m.index + m[1]!.length) : policyNo;
  const at = (n * GOLDEN + BigInt(mixedHash('holdout|' + prefix))) % TWO32;
  return Number((at * BigInt(COMPARISON_PLACES)) / TWO32);
}

function share(pct: number): number {
  const v = Number(pct);
  return Number.isFinite(v) && v > 0 ? Math.min(100, v) : 0;
}

export function inComparisonGroup(policyNo: string, pct: number): boolean {
  return comparisonPlace(policyNo) < share(pct) * (COMPARISON_PLACES / 100);
}

export const setComparisonGroup = defineCommand({
  name: 'pilot.setComparisonGroup',
  summary: 'Set the share of the list that Ria leaves uncalled as the comparison group',
  allow: ['admin'],
  schema: z.object({ pct: z.number().int() }),
  async run(ctx, { pct }): Promise<{ pct: number; inGroup: number }> {
    if (!(COMPARISON_CHOICES as readonly number[]).includes(pct)) {
      throw new CommandError('bad_request', 'Choose one of ' + COMPARISON_CHOICES.map(c => c + '%').join(', ') + ' for the comparison group.');
    }
    const rules = await ctx.store.rules();
    const old = share(rules.holdoutPct);
    const policies = await ctx.store.list('policy');
    if (pct !== old) {
      rules.holdoutPct = pct;
      await ctx.store.saveRules(rules);
      ctx.rules.holdoutPct = pct;
      ctx.audit('rule', 'Comparison group changed from ' + old + '% to ' + pct + '% of the list');
    }
    /* outcome fact: a policy that changes sides before any call connected is assigned again under the new share.
       One that Ria already reached keeps the assignment it was contacted under. */
    const reached = ctx.outcome ? new Set((await ctx.store.list('call')).filter(c => c.connected).map(c => c.policyNo)) : null;
    let inGroup = 0;
    for (const p of policies) {
      const want = inComparisonGroup(p.no, pct);
      if (want) inGroup++;
      if (p.holdout !== want) {
        p.holdout = want; await ctx.store.put('policy', p.no, p);
        if (reached && !reached.has(p.no)) ctx.outcome?.(assignedFact(p, pct, istIso(ctx.now)));
      }
    }
    return { pct, inGroup };
  },
});
