/* The comparison group: a share of the list that Ria does not call, so a pilot can be judged against customers
   the desk handles as usual. Each policy number is given one of 10,000 places; a policy is in the group when its
   place is below the share (10% = places 0 to 999). So the same policy is always on the same side for the same
   share, and raising the share only adds policies, never swaps them.

   The demo's hash (h * 31 + c) gave neighbouring values to neighbouring policy numbers, so a list numbered in
   sequence fell into the group in runs (14 of 46 at 10%). Lists are nearly always numbered in sequence, so the place
   is worked out to spread a sequence as evenly as possible: the last run of digits n is multiplied by the golden
   ratio (Fibonacci hashing, 2654435769 / 2^32), which puts any run of consecutive numbers within about one policy of
   the share; the rest of the number (the prefix) moves the start by a well-mixed hash (FNV-1a with an avalanche
   step), so different series do not line up with each other.

   With outcome events on (HD_EVENTS=on) the group of each renewal is reported to Halley Desk once, in one
   renewal.assigned, and the collector keeps the first one it gets ("No policy leaves its group after assignment").
   So a renewal's group is reported only when it is final, and then never changes:
   - A renewal loaded while outcome events are on waits (Policy.assignment with group null) until an administrator
     first chooses the share (pilot.setComparisonGroup, any value, 0% too) or Ria first starts a call to it (then it
     is in Ria's group), whichever comes first. A renewal loaded after the share was chosen is reported at once.
   - Once reported, the policy keeps that group: a later share moves only policies not reported yet, so the product
     never calls, or stops calling, a policy against what the dashboard was told (heldOut).
   Everything is read from stored records (the policy and the rules), so nothing waiting is lost on a restart. With
   outcome events off nothing is reported or written, and every policy takes its side from the share, as before. */
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx } from '../kernel.js';
import { istIso } from '../time.js';
import type { Policy, Rules } from '../types.js';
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

/** the group reported to Halley Desk for this renewal (its end date now); undefined when none is */
export function reportedGroup(p: Pick<Policy, 'expiry' | 'assignment'>): 'ria' | 'holdout' | undefined {
  const a = p.assignment;
  return a && a.endDate === p.expiry && a.group ? a.group : undefined;
}

/** this renewal waits for its group to be final before it is reported */
export function assignmentWaits(p: Pick<Policy, 'expiry' | 'assignment'>): boolean {
  const a = p.assignment;
  return !!a && a.endDate === p.expiry && a.group === null;
}

/** In the comparison group now: the group reported for this renewal when there is one, otherwise the share's. With
    outcome events off nothing is reported, so this is always the share's. Every decision to call, message or count
    a policy as held back goes through here. */
export function heldOut(p: Pick<Policy, 'no' | 'expiry' | 'assignment'>, pct: number): boolean {
  const g = reportedGroup(p);
  return g ? g === 'holdout' : inComparisonGroup(p.no, pct);
}

/** The share is final for a renewal loaded now: an administrator chose it while outcome events were on, or it is not
    0% (only an administrator sets a share). */
export function shareChosen(rules: Pick<Rules, 'holdoutPct' | 'holdoutSetAt'>): boolean {
  return !!rules.holdoutSetAt || share(rules.holdoutPct) > 0;
}

/** Report a waiting renewal's group now that it is final: sets the policy's group and states renewal.assigned. The
    caller saves the policy. Does nothing, and returns false, with outcome events off or when nothing waits. */
export function reportAssignment(ctx: Pick<Ctx, 'outcome' | 'now'>, p: Policy, pct: number, held: boolean): boolean {
  if (!ctx.outcome || !assignmentWaits(p)) return false;
  p.holdout = held;
  p.assignment = { endDate: p.expiry, group: held ? 'holdout' : 'ria' };
  ctx.outcome(assignedFact(p, pct, istIso(ctx.now)));
  return true;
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
    /* with outcome events on, an administrator's first choice makes the share final, even when it stays as it was */
    const firstChoice = !!ctx.outcome && !rules.holdoutSetAt;
    if (pct !== old || firstChoice) {
      rules.holdoutPct = pct;
      if (firstChoice) rules.holdoutSetAt = istIso(ctx.now);
      await ctx.store.saveRules(rules);
      ctx.rules.holdoutPct = pct;
      if (firstChoice) ctx.rules.holdoutSetAt = rules.holdoutSetAt;
      if (pct !== old) ctx.audit('rule', 'Comparison group changed from ' + old + '% to ' + pct + '% of the list');
    }
    /* A policy whose group was reported keeps it (heldOut); every other policy takes its side under the new share,
       and one that waited for the share is reported now, once. */
    let inGroup = 0;
    for (const p of policies) {
      const want = heldOut(p, pct);
      if (want) inGroup++;
      let changed = false;
      if (p.holdout !== want) { p.holdout = want; changed = true; }
      if (reportAssignment(ctx, p, pct, want)) changed = true;
      if (changed) await ctx.store.put('policy', p.no, p);
    }
    return { pct, inGroup };
  },
});
