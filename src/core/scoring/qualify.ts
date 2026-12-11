/* Qualification (RR-295, RR-296, RR-297): which facts a call must establish about a customer, the rules that turn
   those facts into "qualified", "not qualified" or "not yet", and the record of each fact: its value, how sure the
   understanding layer was, and the transcript turn it came from.

   The decision is made here, in code, from slot values only. Whatever words the customer or a language model
   used, the same values give the same decision.

   The slots are those of a motor renewal call. The written spec's example (p.26) is a different campaign; its
   three required answers map to these:
     saw_lead          -> right_person     (the policyholder is on the line)
     wants_more_leads  -> wants_renewal    (wants to renew)
     is_decision_maker -> decision_maker   (decides on the renewal)
   Open question carried from the ticket ("Confirm first"): the p.26 example also asks for a budget of at least
   Rs 3,000 or open_to_paid_plan, and a preferred contact time, while its config rule asks only for the three
   answers above. The default here follows the config rule; the budget is part of the hot rule instead, and
   open_to_paid_plan is not a slot. Both are one line of config to change. */
import type { Policy, Rules } from '../types.js';

export type SlotScalar = boolean | number | string;
export type SlotKind = 'yesno' | 'rupees' | 'text';

export interface SlotDef {
  key: string;
  /** words on screen */
  label: string;
  kind: SlotKind;
  /** a required slot is re-asked once when the answer was understood with low confidence */
  required: boolean;
}

/** One condition of a rule. `gte: 'threshold'` compares with the budget threshold of the policy. */
export type Cond =
  | { slot: string; is: SlotScalar }
  | { slot: string; gte: number | 'threshold' }
  | { slot: string; known: true }
  | { rule: 'qualified' }
  | { all: Cond[] }
  | { any: Cond[] };

export interface QualifyConfig {
  campaign: string;
  slots: SlotDef[];
  qualified_rule: Cond;
  hot_rule: Cond;
  /** what Ria offers once the customer qualifies, while an advisor is free */
  on_qualified: 'offer_advisor' | 'offer_callback' | 'none';
  /** what she offers when nobody is free */
  on_qualified_no_advisor: 'offer_callback' | 'none';
  /** most qualification questions asked on one call */
  max_questions: number;
  /** below this, an answer to a required slot is asked again once */
  min_confidence: number;
  /** rupees the customer must accept for the hot rule; null means the lowest premium on offer for the policy */
  budget_threshold: number | null;
}

export const RENEWAL_QUALIFICATION: QualifyConfig = {
  campaign: 'motor_renewal',
  slots: [
    { key: 'right_person', label: 'Spoke to the policyholder', kind: 'yesno', required: true },
    { key: 'wants_renewal', label: 'Wants to renew', kind: 'yesno', required: true },
    { key: 'decision_maker', label: 'Decides on the renewal', kind: 'yesno', required: true },
    { key: 'budget', label: 'Premium they accept', kind: 'rupees', required: false },
    { key: 'preferred_contact_time', label: 'Time to call back', kind: 'text', required: false },
    { key: 'advisor_agreed', label: 'Agreed to an advisor or a callback', kind: 'yesno', required: false },
  ],
  qualified_rule: { all: [{ slot: 'right_person', is: true }, { slot: 'wants_renewal', is: true }, { slot: 'decision_maker', is: true }] },
  hot_rule: { all: [{ rule: 'qualified' }, { slot: 'budget', gte: 'threshold' }] },
  on_qualified: 'offer_advisor',
  on_qualified_no_advisor: 'offer_callback',
  max_questions: 5,
  min_confidence: 0.7,
  budget_threshold: null,
};

declare module '../types.js' {
  interface Rules {
    /** the qualification config of this deployment's campaign; absent means RENEWAL_QUALIFICATION */
    qualification?: Partial<QualifyConfig>;
  }
}

export function qualifyConfig(rules?: Pick<Rules, 'qualification'> | null): QualifyConfig {
  return { ...RENEWAL_QUALIFICATION, ...(rules?.qualification ?? {}) };
}

/* ---------- slot values and their evidence ---------- */
export interface SlotEvidence {
  /** the transcript turn: 't' + its index in the call's transcript; live turns are 'h' + the heard-event number */
  turn: string | null;
  /** the customer's words in that turn */
  quote: string;
  /** seconds from the start of the call */
  at?: number;
}
export type SlotSource = 'live' | 'call' | 'post_call' | 'reviewer';
export interface SlotValue {
  value: SlotScalar;
  /** 0 to 1 */
  confidence: number;
  evidence: SlotEvidence;
  source: SlotSource;
  /** a required slot still below the confidence floor after its one re-ask */
  low?: boolean;
  /** asked again once because the first answer was unsure */
  reasked?: boolean;
  /** earlier values, oldest first, when the customer corrected an answer */
  was?: Array<{ value: SlotScalar; confidence: number; evidence: SlotEvidence }>;
}
export interface QualState {
  campaign: string;
  slots: Record<string, SlotValue>;
  /** qualification questions asked so far */
  asked: number;
  /** required slots already re-asked once */
  reasked: string[];
}

export function emptyQual(cfg: QualifyConfig = RENEWAL_QUALIFICATION): QualState {
  return { campaign: cfg.campaign, slots: {}, asked: 0, reasked: [] };
}

export type AnswerAction = 'accepted' | 'reask' | 'accepted_low' | 'unknown_slot';

/** Record one answer. A required slot heard below the confidence floor is asked again once; if the answer is still
    unsure after that, it is kept and marked low confidence. A later answer replaces an earlier one and its
    evidence points to the later turn; the earlier value stays in `was`. Returns a new state. */
export function answer(state: QualState, cfg: QualifyConfig, key: string, value: SlotScalar, confidence: number,
  evidence: SlotEvidence, source: SlotSource = 'live'): { state: QualState; action: AnswerAction } {
  const def = cfg.slots.find((s) => s.key === key);
  if (!def) return { state, action: 'unknown_slot' };
  const c = Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : 0;
  const prev = state.slots[key];
  const was = prev ? [...(prev.was ?? []), { value: prev.value, confidence: prev.confidence, evidence: prev.evidence }] : undefined;
  const unsure = def.required && c < cfg.min_confidence;
  const firstUnsure = unsure && !state.reasked.includes(key);
  const v: SlotValue = {
    value, confidence: c, evidence, source,
    ...(was && was.length ? { was } : {}),
    ...(state.reasked.includes(key) || firstUnsure ? { reasked: true } : {}),
    ...(unsure && !firstUnsure ? { low: true } : {}),
  };
  const next: QualState = {
    ...state,
    slots: { ...state.slots, [key]: v },
    reasked: firstUnsure ? [...state.reasked, key] : state.reasked,
  };
  return { state: next, action: firstUnsure ? 'reask' : unsure ? 'accepted_low' : 'accepted' };
}

/** The next slot worth asking about: required ones first, in config order; null once max_questions were asked or
    nothing is missing. */
export function nextQuestion(state: QualState, cfg: QualifyConfig): SlotDef | null {
  if (state.asked >= cfg.max_questions) return null;
  const open = cfg.slots.filter((s) => !(s.key in state.slots));
  return open.find((s) => s.required) ?? open[0] ?? null;
}
/** One more question asked; refuses past max_questions (returns the state unchanged and false). */
export function markAsked(state: QualState, cfg: QualifyConfig): { state: QualState; ok: boolean } {
  if (state.asked >= cfg.max_questions) return { state, ok: false };
  return { state: { ...state, asked: state.asked + 1 }, ok: true };
}

/* ---------- the rule engine ---------- */
type Tri = true | false | null;
export type QualifiedState = 'qualified' | 'not_qualified' | 'pending';
export interface Evaluation {
  state: QualifiedState;
  /** the hot rule; null while it cannot be decided */
  hot: boolean | null;
  /** slots whose values made a rule fail */
  failed: string[];
  /** slots a rule still waits for */
  missing: string[];
  /** required slots kept at low confidence */
  lowConfidence: string[];
  /** plain sentences: why it is decided this way */
  reasons: string[];
  /** the budget threshold used, in rupees; null when there is none */
  threshold: number | null;
}

/** The budget threshold for a policy: the config's figure, else the lowest premium on offer (renewal or a quote). */
export function budgetThreshold(cfg: QualifyConfig, policy?: Pick<Policy, 'renewal' | 'quotes'> | null): number | null {
  if (cfg.budget_threshold != null) return cfg.budget_threshold;
  if (!policy) return null;
  const all = [policy.renewal, ...(policy.quotes ?? []).map((q) => q.premium)].filter((n) => Number.isFinite(n) && n > 0);
  return all.length ? Math.min(...all) : null;
}

interface EvalCtx { slots: Record<string, SlotValue>; threshold: number | null; qualified: Tri; failed: Set<string>; missing: Set<string> }

function evalCond(c: Cond, x: EvalCtx): Tri {
  if ('all' in c) {
    const r = c.all.map((y) => evalCond(y, x));
    return r.includes(false) ? false : r.includes(null) ? null : true;
  }
  if ('any' in c) {
    const r = c.any.map((y) => evalCond(y, x));
    return r.includes(true) ? true : r.includes(null) ? null : false;
  }
  if ('rule' in c) return x.qualified;
  const v = x.slots[c.slot];
  if (!v) { x.missing.add(c.slot); return null; }
  let ok: boolean;
  if ('known' in c) ok = true;
  else if ('is' in c) ok = v.value === c.is;
  else {
    const n = c.gte === 'threshold' ? x.threshold : c.gte;
    if (n == null) { x.missing.add(c.slot); return null; }
    ok = typeof v.value === 'number' && v.value >= n;
  }
  if (!ok) x.failed.add(c.slot);
  return ok;
}

export function evaluate(state: QualState, cfg: QualifyConfig, policy?: Pick<Policy, 'renewal' | 'quotes'> | null): Evaluation {
  const threshold = budgetThreshold(cfg, policy);
  const label = (k: string): string => cfg.slots.find((s) => s.key === k)?.label ?? k;
  const q: EvalCtx = { slots: state.slots, threshold, qualified: null, failed: new Set(), missing: new Set() };
  const qualified = evalCond(cfg.qualified_rule, q);
  const h: EvalCtx = { slots: state.slots, threshold, qualified, failed: new Set(), missing: new Set() };
  const hot = evalCond(cfg.hot_rule, h);
  const lowConfidence = cfg.slots.filter((s) => s.required && state.slots[s.key]?.low).map((s) => s.key);
  const st: QualifiedState = qualified === true ? 'qualified' : qualified === false ? 'not_qualified' : 'pending';
  const failed = [...q.failed], missing = st === 'pending' ? [...q.missing] : [];
  const reasons: string[] = [];
  if (st === 'qualified') reasons.push('Every required answer is yes.');
  for (const k of failed) reasons.push(label(k) + ': ' + words(state.slots[k]?.value) + '.');
  if (missing.length) reasons.push('Not yet known: ' + missing.map(label).join(', ') + '.');
  for (const k of lowConfidence) reasons.push(label(k) + ' was unclear even after asking again.');
  return { state: st, hot, failed, missing, lowConfidence, reasons, threshold };
}

export function words(v: SlotScalar | undefined): string {
  if (v === undefined) return 'unknown';
  if (v === true) return 'yes';
  if (v === false) return 'no';
  return String(v);
}
