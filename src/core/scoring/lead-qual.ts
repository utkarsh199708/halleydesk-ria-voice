/* The qualification a lead carries after a call: the slots with their evidence, the rule decision, the outcome
   chip, the lead score with its reasons, the time to qualify, any disagreement with the post-call model, and a
   reviewer's decision (RR-295 to RR-300). Worked out when a call is applied and again after a re-extraction or a
   review, always from the slots, so the decision cannot drift from them. */
import type { CallRecord, Lead, OutcomeCode, Policy, Rules } from '../types.js';
import { evaluate, qualifyConfig, type Evaluation, type QualState, type SlotValue } from './qualify.js';
import { qualFromCall } from './extract.js';
import { leadScore, leadScoreWeights, type LeadScore } from './lead-score.js';
import { qualificationOutcome, timeToQualify, type QualOutcome } from './outcome.js';
import type { Disagreement } from './reextract.js';

export interface ReviewDecision { decision: 'qualified' | 'not_qualified'; note: string; by: string; at: string }
export interface LeadQualification {
  campaign: string;
  /** the call the slots were read from */
  callId: string;
  slots: Record<string, SlotValue>;
  asked: number;
  reasked: string[];
  evaluation: Evaluation;
  outcome: QualOutcome;
  score: LeadScore;
  /** seconds from the start of the call to qualifying; null when it did not qualify on the call */
  timeToQualifySec: number | null;
  disagreements: Disagreement[];
  /** the post-call re-extraction: what it did, or why the live values were kept */
  reextract: { at: string; by: string; ok: boolean; note: string } | null;
  review: ReviewDecision | null;
}

declare module '../types.js' {
  interface Lead {
    /** the qualification from the latest call that changed the lead */
    qualification?: LeadQualification | null;
  }
}

export interface QualifyInputs {
  policy: Policy;
  rules: Rules;
  now: Date;
  /** the renewal estimate's probability, for profile fit; null when not scored */
  estimate?: number | null;
  opened?: boolean;
}

function stateOf(q: LeadQualification): QualState {
  return { campaign: q.campaign, slots: q.slots, asked: q.asked, reasked: q.reasked };
}

/** Re-evaluate the rules and the score from a slot state. */
export function settle(state: QualState, base: Pick<LeadQualification, 'callId' | 'timeToQualifySec' | 'disagreements' | 'reextract' | 'review'>,
  outcome: OutcomeCode, i: QualifyInputs): LeadQualification {
  const cfg = qualifyConfig(i.rules);
  const evaluation = evaluate(state, cfg, i.policy);
  const score = leadScore({ policy: i.policy, now: i.now, qual: state, evaluation, estimate: i.estimate ?? null, opened: !!i.opened, weights: leadScoreWeights(i.rules) });
  return {
    campaign: state.campaign, slots: state.slots, asked: state.asked, reasked: state.reasked,
    evaluation, outcome: qualificationOutcome(outcome, evaluation), score, ...base,
  };
}

/** The qualification of a finished call. */
export function qualifyCall(call: Pick<CallRecord, 'id' | 'log' | 'outcome'> & { result?: CallRecord['result'] | null }, i: QualifyInputs): LeadQualification {
  const cfg = qualifyConfig(i.rules);
  const { state } = qualFromCall(cfg, i.policy, call.log, call.result ?? null);
  return settle(state, { callId: call.id, timeToQualifySec: timeToQualify(cfg, i.policy, call.log), disagreements: [], reextract: null, review: null }, call.outcome, i);
}

/** The same qualification with new slots (after a re-extraction), keeping its call and review. */
export function requalify(q: LeadQualification, state: QualState, outcome: OutcomeCode, i: QualifyInputs,
  extra: Partial<Pick<LeadQualification, 'disagreements' | 'reextract'>> = {}): LeadQualification {
  return settle(state, {
    callId: q.callId, timeToQualifySec: q.timeToQualifySec,
    disagreements: extra.disagreements ?? q.disagreements, reextract: extra.reextract ?? q.reextract, review: q.review,
  }, outcome, i);
}
export { stateOf as qualState };

/* ---------- human review (RR-299) ---------- */
export type ReviewWhy = 'low_confidence' | 'disputed';
/** Why a qualification needs a person: a required slot still unsure after its re-ask, or the post-call model
    disagreed with the live values. Empty for a clean one, and once a reviewer has decided. */
export function reviewReasons(q: LeadQualification | null | undefined): ReviewWhy[] {
  if (!q || q.review) return [];
  const out: ReviewWhy[] = [];
  if (q.evaluation.lowConfidence.length) out.push('low_confidence');
  if (q.disagreements.length) out.push('disputed');
  return out;
}
export const REVIEW_WORDS: Record<ReviewWhy, string> = { low_confidence: 'An answer was unclear even after asking again', disputed: 'The post-call check disagreed with the call' };

/** The leads waiting for a reviewer, oldest call first. */
export function reviewQueue(leads: readonly Lead[]): Array<{ lead: Lead; why: ReviewWhy[] }> {
  return leads
    .map((lead) => ({ lead, why: reviewReasons(lead.qualification) }))
    .filter((x) => x.why.length && !x.lead.paid)
    .sort((a, b) => (a.lead.at < b.lead.at ? -1 : a.lead.at > b.lead.at ? 1 : 0));
}
