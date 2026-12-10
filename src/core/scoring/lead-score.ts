/* The live lead score (RR-294): a points score from 0 to 100, before and during a call, with one reason per signal
   that counted. Rule based, so the same answers always give the same score, and a corrected answer takes its
   points back (the score is worked out from the slots as they are now, never added up as the call goes).

   It sits beside the renewal estimate (estimate.ts), which is a model's probability; the profile-fit points come
   from that estimate. Weights are in the rules (Rules.leadScore) and default to the spec's figures. */
import type { Policy, Rules } from '../types.js';
import type { Evaluation, QualState } from './qualify.js';
import { SPEED_TO_LEAD_WINDOW_MINUTES, leadAgeMinutes } from './estimate.js';

export interface LeadScoreWeights {
  /** lead added under five minutes ago */
  fresh: number;
  /** read or replied to a message, or opened the payment link */
  opened: number;
  /** most points for profile fit (scaled from the renewal estimate) */
  profileFitMax: number;
  right_person: number;
  wants_renewal: number;
  decision_maker: number;
  /** accepts a premium at or above the budget threshold */
  budget: number;
  /** agreed to an advisor or booked a callback */
  advisor_agreed: number;
  /** a "not interested" answer caps the score here */
  notInterestedCap: number;
  /** Hot from this score, Warm from `warm` */
  hot: number;
  warm: number;
}

export const LEAD_SCORE_WEIGHTS: LeadScoreWeights = {
  fresh: 15, opened: 10, profileFitMax: 10, right_person: 10, wants_renewal: 20, decision_maker: 15, budget: 15, advisor_agreed: 10,
  notInterestedCap: 10, hot: 70, warm: 40,
};

declare module '../types.js' {
  interface Rules {
    /** the lead score's weights; absent ones take LEAD_SCORE_WEIGHTS */
    leadScore?: Partial<LeadScoreWeights>;
  }
}

export function leadScoreWeights(rules?: Pick<Rules, 'leadScore'> | null): LeadScoreWeights {
  return { ...LEAD_SCORE_WEIGHTS, ...(rules?.leadScore ?? {}) };
}

export type LeadLabel = 'Hot' | 'Warm' | 'Cold';
export interface ScoreReason { key: string; points: number; text: string }
export interface LeadScore {
  score: number;
  label: LeadLabel;
  reasons: ScoreReason[];
  /** the points came to more than 100 */
  capped: boolean;
  /** "not interested" held the score down */
  notInterested: boolean;
}

export function leadLabel(score: number, w: Pick<LeadScoreWeights, 'hot' | 'warm'> = LEAD_SCORE_WEIGHTS): LeadLabel {
  return score >= w.hot ? 'Hot' : score >= w.warm ? 'Warm' : 'Cold';
}

export interface LeadScoreInput {
  policy: Pick<Policy, 'addedAt'>;
  now: Date;
  qual?: QualState | null;
  evaluation?: Pick<Evaluation, 'threshold'> | null;
  /** the renewal estimate's probability (0 to 1); null when the policy is not scored */
  estimate?: number | null;
  /** read or replied to a message, or opened the payment link */
  opened?: boolean;
  weights?: LeadScoreWeights;
}

export function leadScore(i: LeadScoreInput): LeadScore {
  const w = i.weights ?? LEAD_SCORE_WEIGHTS;
  const reasons: ScoreReason[] = [];
  const add = (key: string, points: number, text: string): void => { if (points > 0) reasons.push({ key, points, text }); };
  const age = leadAgeMinutes(i.policy as Policy, i.now);
  if (age !== null && age >= 0 && age < SPEED_TO_LEAD_WINDOW_MINUTES) add('fresh', w.fresh, 'New lead, added under ' + SPEED_TO_LEAD_WINDOW_MINUTES + ' minutes ago');
  if (i.opened) add('opened', w.opened, 'Read or replied to a message, or opened the link');
  if (i.estimate != null && Number.isFinite(i.estimate)) {
    const fit = Math.round(Math.max(0, Math.min(1, i.estimate)) * w.profileFitMax);
    add('profile_fit', fit, 'Profile fit ' + fit + ' of ' + w.profileFitMax + ', from the renewal estimate');
  }
  const s = i.qual?.slots ?? {};
  if (s.right_person?.value === true) add('right_person', w.right_person, 'Spoke to the policyholder');
  if (s.wants_renewal?.value === true) add('wants_renewal', w.wants_renewal, 'Wants to renew');
  if (s.decision_maker?.value === true) add('decision_maker', w.decision_maker, 'Decides on the renewal');
  const th = i.evaluation?.threshold ?? null;
  if (th != null && typeof s.budget?.value === 'number' && s.budget.value >= th) add('budget', w.budget, 'Accepts a premium of at least ₹' + th.toLocaleString('en-IN'));
  if (s.advisor_agreed?.value === true) add('advisor_agreed', w.advisor_agreed, 'Agreed to an advisor or a callback');
  const total = reasons.reduce((a, r) => a + r.points, 0);
  let score = Math.min(100, total);
  const notInterested = s.wants_renewal?.value === false;
  if (notInterested) score = Math.min(score, w.notInterestedCap);
  return { score, label: leadLabel(score, w), reasons, capped: total > 100, notInterested };
}

/** The order of a list of leads: highest score first; equal scores keep the order they came in. */
export function byLeadScore<T>(items: readonly T[], scoreOf: (x: T) => number): T[] {
  return items.map((x, i) => ({ x, i, s: scoreOf(x) })).sort((a, b) => (b.s - a.s) || (a.i - b.i)).map((r) => r.x);
}
