/* =====================================================================================
   Outcome facts: the few business facts the Halley Desk dashboard counts (a policy was
   placed in a group, the first call connected, a payment was confirmed, a renewal journey
   ended without a renewal, a call with the owner finished, a person took a customer over).

   A command states a fact with ctx.outcome at the place where the fact becomes true, the
   same way it records an Activity entry or an effect. The core does nothing else with it.
   The server decides what happens next: with HD_EVENTS=on it stores the fact as an outcome
   event in the same transaction (src/server/hd-events); with HD_EVENTS=off ctx.outcome is
   absent and nothing is built or kept.

   A fact names records by their own ids (policy number, call id). The server turns those
   into keys that cannot be read back before anything leaves the product; no name, phone
   number or other personal detail belongs in a fact.
   ===================================================================================== */
import type { Role } from './kernel.js';

/** which side of the comparison a policy is on: Ria calls it, or it is left to the usual process */
export type RenewalGroup = 'ria' | 'holdout';
/** why a renewal journey ended without a renewal */
export type ClosedReason = 'opted_out' | 'sold' | 'renewed_elsewhere' | 'not_interested' | 'wrong_person' | 'handed_to_person';
/** how a call with the owner ended: it did its job, the customer said no, or it ended with nothing to do */
export type CaseOutcome = 'done' | 'rejected' | 'closed';

/** one renewal: a policy and the day it ends. `at` is when the fact became true (India time, with the offset). */
interface RenewalRef { policyNo: string; endDate: string; at: string }

export type OutcomeFact =
  | (RenewalRef & { event: 'renewal.assigned'; group: RenewalGroup; ruleVersion: string })
  | (RenewalRef & { event: 'renewal.contacted' })
  | (RenewalRef & {
      event: 'renewal.completed';
      /** when the payment was made */
      completedAt: string;
      /** who confirmed the payment; a payment only a member of staff recorded is not a confirmed one */
      confirmedBy: 'gateway' | 'insurer';
      /** whole rupees paid */
      amount: number;
      personInvolved: boolean;
    })
  | (RenewalRef & { event: 'renewal.closed'; reason: ClosedReason })
  | { event: 'case.finished'; callId: string; at: string; startedAt: string; finishedAt: string; outcome: CaseOutcome; personInvolved: boolean }
  | {
      event: 'case.person_action'; callId: string; at: string; action: 'takeover'; actorRole: Role;
      /** the record the action was taken on (the handover id), so the same action is the same fact */
      ref: string;
    };

declare module './kernel.js' {
  interface Ctx {
    /** state an outcome fact; absent when the server does not collect them */
    outcome?(fact: OutcomeFact): void;
  }
}
