/* The call queue: who Ria may call now, in the order a call helps most (the renewal estimate's
   gain from an answered call, times the premium), and why the others are passed by. Who is
   due at which reminder is the Outcomes area's cadence; this decides only the order and the
   plain reasons. */
import type { Actor } from '../kernel.js';
import type { CallRecord, Lead, Policy, Rules } from '../types.js';
import { istDate } from '../time.js';
import { noCallReason } from '../calls/eligibility.js';
import { seesPolicy } from '../people/permissions.js';
import { scoreOrder } from '../scoring/estimate.js';

export type SkipReason =
  | 'other' | 'do not call' | 'payment link open' | 'with a person' | 'paused' | 'callback booked'
  | 'no valid number' | 'call limit reached' | 'not calling' | 'contacted today';

export const SKIP_WORDS: Record<Exclude<SkipReason, 'other' | 'not calling'>, string> = {
  'do not call': 'on the do-not-call list', 'payment link open': 'with a payment link open', 'with a person': 'being handled by a person',
  'paused': 'paused', 'callback booked': 'with a callback booked', 'no valid number': 'with no valid number',
  'call limit reached': 'at the call limit', 'contacted today': 'contacted today',
};

export interface QueueContext {
  now: Date;
  rules: Rules;
  /** this cycle's calls */
  calls: readonly CallRecord[];
  leads: readonly Lead[];
  /** when set, only this person's customers are queued (a POSP running their own queue) */
  actor?: Actor;
}

/** Why the queue passes a customer by, or '' when Ria may call them now. */
export function queueSkip(p: Policy, q: QueueContext): SkipReason | '' {
  if (q.actor && !seesPolicy(q.actor, p)) return 'other';
  if (p.dnc) return 'do not call';
  if (p.link && p.link.status === 'open') return 'payment link open';
  const lead = q.leads.find((l) => l.policyNo === p.no);
  if (lead && lead.handler && !lead.paid) return 'with a person';
  if (p.paused) return 'paused';
  if (p.callbackAt || p.status === 'Callback requested' || p.status === 'Callback booked') return 'callback booked';
  if (p.phoneIssue) return 'no valid number';
  const mine = q.calls.filter((c) => c.policyNo === p.no);
  const r = noCallReason(p, q.rules, q.now, mine);
  if (r) {
    if (r.code === 'dnc') return 'do not call';
    if (r.code === 'link_open') return 'payment link open';
    if (r.code === 'with_team') return 'with a person';
    if (r.code === 'call_limit') return 'call limit reached';
    return 'not calling';
  }
  const today = istDate(q.now);
  if (p.lastContact === today || mine.some((c) => istDate(c.at) === today)) return 'contacted today';
  return '';
}

export interface QueuePlan {
  /** the policies to call, in order */
  order: Policy[];
  /** how many were passed by, per reason (not counting other people's customers) */
  skipped: Partial<Record<SkipReason, number>>;
  /** 'Passed by: 2 on the do-not-call list, 1 paused', or '' */
  skipText: string;
}

export function queueSkipText(skipped: Partial<Record<SkipReason, number>>): string {
  return (Object.keys(SKIP_WORDS) as (keyof typeof SKIP_WORDS)[])
    .filter((k) => skipped[k])
    .map((k) => skipped[k] + ' ' + SKIP_WORDS[k]).join(', ');
}

/** The queue for the policies given (the ones due now): callable ones in score order. */
export function planQueue(policies: readonly Policy[], q: QueueContext): QueuePlan {
  const skipped: Partial<Record<SkipReason, number>> = {};
  const pass: Policy[] = [];
  for (const p of policies) {
    const w = queueSkip(p, q);
    if (!w) { pass.push(p); continue; }
    if (w !== 'other') skipped[w] = (skipped[w] ?? 0) + 1;
  }
  const order = scoreOrder(pass, { now: q.now, rules: q.rules, calls: q.calls });
  return { order, skipped, skipText: queueSkipText(skipped) };
}

/** The Activity sentence when a queue run starts. */
export function queueStartedText(plan: QueuePlan, n: number = plan.order.length): string {
  return 'Call queue started: ' + n + (n === 1 ? ' call' : ' calls') + (plan.skipText ? '. Passed by: ' + plan.skipText : '');
}
