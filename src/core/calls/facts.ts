/* How this product's own words map to outcome facts (src/core/types.outcomes.ts). Pure: each
   function reads records and returns a fact or a word; the command that saved the change
   states the fact with ctx.outcome. */
import type { CallRecord, Lead, OutcomeCode, Policy } from '../types.js';
import type { CaseOutcome, ClosedReason, OutcomeFact } from '../types.outcomes.js';

/** The rule that places a policy in the comparison group (holdout.ts comparisonPlace). The version names the
    rule and the share it was applied with: 'golden-v1:p10' is that rule at 10% of the list. */
export const ASSIGNMENT_RULE = 'golden-v1';
export function assignmentRuleVersion(holdoutPct: number): string {
  const pct = Number.isFinite(Number(holdoutPct)) && Number(holdoutPct) > 0 ? Math.min(100, Number(holdoutPct)) : 0;
  return ASSIGNMENT_RULE + ':p' + String(pct);
}

/** a policy was placed in a group: Ria's, or the comparison group she does not call */
export function assignedFact(p: Pick<Policy, 'no' | 'expiry' | 'holdout'>, holdoutPct: number, at: string): OutcomeFact {
  return { event: 'renewal.assigned', policyNo: p.no, endDate: p.expiry, at, group: p.holdout ? 'holdout' : 'ria', ruleVersion: assignmentRuleVersion(holdoutPct) };
}

/** call outcomes in which a person takes part: a handover, an advisor's follow-up, a member of staff stopping the call */
export const PERSON_OUTCOMES: ReadonlySet<OutcomeCode> = new Set<OutcomeCode>(['transferred_to_human', 'human_followup_needed', 'stopped_by_team']);

/** why the renewal journey ends after this call outcome; null when it goes on */
export function closedReasonFor(o: OutcomeCode): ClosedReason | null {
  switch (o) {
    case 'do_not_call_requested': return 'opted_out';
    case 'vehicle_sold': return 'sold';
    case 'already_renewed_elsewhere': return 'renewed_elsewhere';
    case 'not_interested': return 'not_interested';
    case 'wrong_person': return 'wrong_person';
    case 'transferred_to_human': case 'human_followup_needed': return 'handed_to_person';
    default: return null;
  }
}

/** how a call that reached the owner ended */
export function caseOutcomeFor(o: OutcomeCode): CaseOutcome {
  switch (o) {
    case 'renewal_agreed': case 'alternative_quote_chosen': case 'callback_requested': case 'human_followup_needed': case 'transferred_to_human':
      return 'done';
    case 'not_interested': case 'do_not_call_requested':
      return 'rejected';
    default:
      return 'closed';
  }
}

/** the reason a person gave when marking a lead lost (people/leads.ts LOST_REASONS); null when it names none of
    the reasons a journey can end with ("could not reach the customer", "other") */
export function lostReasonFor(reason: string): ClosedReason | null {
  if (/another broker/.test(reason)) return 'renewed_elsewhere';
  if (reason === 'Vehicle sold') return 'sold';
  if (reason === 'Price too high' || reason === 'Customer declined') return 'not_interested';
  return null;
}

/** Did a person take part in this renewal: a member of staff recorded the payment or wrote a note on the lead, a
    handover was offered or accepted, an advisor was asked to follow up, or a member of staff stopped a call. */
export function personWorked(lead: Pick<Lead, 'payment' | 'handler' | 'handoverTo' | 'notes'>, calls: readonly Pick<CallRecord, 'outcome'>[]): boolean {
  return lead.payment?.source === 'staff' || !!lead.handler || !!lead.handoverTo || (lead.notes?.length ?? 0) > 0
    || calls.some(c => PERSON_OUTCOMES.has(c.outcome));
}
