/* The renewal estimate for a stored policy: its inputs from what the policy and its calls
   already carry, plus any history columns the renewal list supplied. Anything else is "not
   supplied" and scored as such, never guessed. The model was trained on made-up history
   (see model.ts, trainedOn), so the estimate is an illustration of the method until it is
   trained on the broker's own renewals. */
import type { CallRecord, Policy, Rules } from '../types.js';
import { daysUntil } from '../time.js';
import { noCallReason, statusWords } from '../calls/eligibility.js';
import { SCORE_MODEL } from './model.js';
import type { Factor, FactorGroup, ScoreModel } from './model-types.js';
import { bandOf, scoreInputs, sigmoid, type InputValue, type ScoreInputs } from './engine.js';
import { factorWords } from './words.js';
import { grp } from '../format.js';

export interface EstimateContext {
  now: Date;
  rules: Rules;
  /** this cycle's calls to the policy (any others are ignored) */
  calls: readonly CallRecord[];
  /** whether the customer read or replied to a message; null or absent when receipts are not connected */
  messageReplied?: boolean | null;
  model?: ScoreModel;
}

export type Direction = 'up' | 'down' | 'none';
export interface FactorEffect {
  key: string; label: string; group: FactorGroup;
  /** log-odds against the reference */
  effect: number;
  /** percentage points the factor moves this customer's estimate */
  pp: number;
  direction: Direction;
}
export interface SuppliedFactor extends FactorEffect { value: string; raw: number | string; source: 'policy' | 'list' }
export interface MissingFactor extends FactorEffect { why: string }

export interface Handling { key: 'none' | 'owner' | 'remind' | 'team' | 'ria' | 'link'; text: string; sub: string }

export interface CallTally { tries: number; answered: number; declined: number; wrong: number; linkNew: number; n: number }

export type RenewalScore =
  | { scored: false; reason: string; prob: null; band: null; factors: []; missing: []; handling: Handling }
  | {
    scored: true; prob: number; pct: number; logit: number;
    band: { key: string; label: string };
    factors: SuppliedFactor[]; missing: MissingFactor[];
    /** the two or three supplied factors that move the estimate most */
    top: SuppliedFactor[];
    inputs: ScoreInputs; calls: CallTally;
    handling: Handling;
    /** what an answered call would do; null when Ria may not call */
    callHelp: CallHelp | null;
  };
export interface CallHelp { pp: number; premium: number; prob: number; reached: boolean }

const CLOSED: Partial<Record<Policy['status'], string>> = { 'Renewed': 'Renewed and paid', 'Renewed elsewhere': 'Renewed elsewhere', 'Vehicle sold': 'Vehicle sold' };

/** The premium to collect: the open or paid link's amount, else the chosen quote, else the renewal premium. */
export function payable(p: Policy): number {
  if (p.link && (p.link.status === 'open' || p.link.status === 'paid')) return p.link.amount;
  return p.agreed ? p.agreed.premium : p.renewal;
}

/* ---------- reading a list's history columns ---------- */
function yes(v: string): number | null {
  const s = String(v).trim().toLowerCase();
  return /^(y|yes|true|1)$/.test(s) ? 1 : /^(n|no|false|0)$/.test(s) ? 0 : null;
}
function num(v: string): number | null {
  const s = String(v).replace(/[₹,%\s]|rs\.?|inr/gi, '');
  return /^[-+]?\d*\.?\d+$/.test(s) ? Number(s) : null;
}
const SYNONYMS: Record<string, Record<string, string[]>> = {
  cover_type: { comprehensive: ['comprehensive', 'comp', 'package', 'own damage', 'od', 'full'], third_party: ['third party', 'third_party', 'tp', 'liability', 'liability only', 'third party only', 'act only'] },
  vehicle_class: { two_wheeler: ['two wheeler', 'two_wheeler', '2w', 'bike', 'motorcycle', 'scooter'], car: ['car', 'private car', 'pvt car', '4w'], commercial: ['commercial', 'commercial vehicle', 'goods', 'taxi', 'truck', 'bus'] },
  last_payment_route: { link: ['link', 'payment link', 'online', 'upi', 'card'], advisor: ['advisor', 'agent', 'posp', 'cash', 'cheque', 'branch', 'transfer'] },
  link_status: { none: ['none', 'no', 'not sent'], sent: ['sent', 'sent not opened'], opened: ['opened', 'clicked'] },
  expiry_month_part: { start: ['start'], middle: ['middle', 'mid'], end: ['end'] },
};
/** a value from an imported list in the form the model expects, or null */
export function parseListValue(f: Factor, raw: string | undefined): number | string | null {
  if (raw == null || String(raw).trim() === '') return null;
  if (f.kind === 'bins') return f.edges.length === 1 && f.edges[0] === 0.5 ? yes(raw) : num(raw);
  if (typeof f.levels[0][0] === 'number') return num(raw);
  const s = String(raw).trim().toLowerCase().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  const syn = SYNONYMS[f.key] ?? {};
  for (const k of Object.keys(syn)) if (syn[k].includes(s) || k.replace(/_/g, ' ') === s) return k;
  return null;
}

export function tallyCalls(policyNo: string, calls: readonly CallRecord[]): CallTally {
  const t: CallTally = { tries: 0, answered: 0, declined: 0, wrong: 0, linkNew: 0, n: 0 };
  for (const c of calls) {
    if (c.policyNo !== policyNo) continue;
    t.n++;
    t.tries += c.attempts || 1;
    if (c.connected && c.outcome !== 'call_failed' && c.outcome !== 'stopped_by_team') t.answered = 1;
    if (c.outcome === 'not_interested') t.declined = 1;
    if (c.outcome === 'wrong_person') t.wrong = 1;
    if (c.outcome === 'renewal_agreed' || c.outcome === 'alternative_quote_chosen') t.linkNew = 1;
  }
  return t;
}

export function vehicleClass(p: Pick<Policy, 'vtype' | 'vehicle'>): string | null {
  const t = String(p.vtype || ''), v = String(p.vehicle || '').toLowerCase();
  if (/^(Motorcycle|Scooter)$/.test(t) || /motorcycle|scooter|bike|moped/.test(v)) return 'two_wheeler';
  if (/truck|goods|bus|taxi|commercial|pickup|tempo|lorry|auto rickshaw/.test(v)) return 'commercial';
  if (/^(Sedan|Hatchback|MPV|Compact SUV|SUV)$/.test(t) || /sedan|hatchback|suv|mpv|car/.test(v)) return 'car';
  return null;
}

export interface PolicyInputs { values: ScoreInputs; source: Record<string, 'policy' | 'list' | null>; why: Record<string, string>; calls: CallTally }

/** The model's inputs for a policy: what the policy knows, then anything the list supplied. */
export function policyInputs(p: Policy, c: EstimateContext): PolicyInputs {
  const model = c.model ?? SCORE_MODEL;
  const calls = tallyCalls(p.no, c.calls);
  const values: ScoreInputs = {};
  const source: Record<string, 'policy' | 'list' | null> = {};
  const why: Record<string, string> = {};
  const put = (k: string, v: InputValue, note?: string): void => {
    if (v === null || v === undefined) { if (note) why[k] = note; return; }
    values[k] = v; source[k] = 'policy';
  };
  const quotes = (p.quotes ?? []).filter((q) => q && q.premium > 0);
  const linkUp = /^Link sent/.test(p.status) || p.link?.status === 'open';
  const [, mo, d] = p.expiry.split('-').map(Number);
  put('ncb_percent', p.ncb != null ? Number(p.ncb) : null);
  put('premium_change_pct', p.last && p.last > 0 && p.renewal > 0 ? ((p.renewal - p.last) / p.last) * 100 : null, 'No premium for last year');
  put('premium_to_idv_pct', p.idv && p.idv > 0 && p.renewal > 0 ? (p.renewal / p.idv) * 100 : null, 'No insured value in your list');
  put('best_quote_saving_pct', quotes.length ? Math.max(0, ((p.renewal - Math.min(...quotes.map((q) => q.premium))) / p.renewal) * 100) : null, 'No other quotes for this policy');
  put('needs_insurer_change', p.renewal > 0 ? 0 : null);
  put('vehicle_class', vehicleClass(p), 'Vehicle type not recognised');
  put('idv', p.idv && p.idv > 0 ? p.idv : null, 'No insured value in your list');
  put('days_left', Math.max(0, daysUntil(c.now, p.expiry)));
  put('calls_attempted', calls.tries);
  put('call_answered', calls.answered);
  put('declined_on_call', calls.declined);
  put('callback_booked', p.callbackAt ? 1 : 0);
  if (c.messageReplied == null) why.message_replied = 'Message read and reply receipts are not connected';
  else put('message_replied', c.messageReplied ? 1 : 0);
  // "opened" needs the payment provider's open receipts; until they are connected a link counts as sent
  put('link_status', linkUp ? 'sent' : 'none');
  put('whatsapp', p.wa ? 1 : 0);
  put('phone_valid', calls.wrong || p.status === 'Wrong number' || p.phoneIssue || !p.phone || p.phone === 'No number' ? 0 : 1);
  put('expiry_month', mo);
  put('expiry_month_part', d <= 10 ? 'start' : d <= 20 ? 'middle' : 'end');
  const cols = p.scoreColumns ?? {};
  for (const f of model.factors) {
    if (!Object.prototype.hasOwnProperty.call(cols, f.key)) continue;
    const v = parseListValue(f, (cols as Record<string, string>)[f.key]);
    if (v !== null) { values[f.key] = v; source[f.key] = 'list'; delete why[f.key]; }
  }
  for (const f of model.factors) {
    if (!(f.key in values)) { values[f.key] = null; source[f.key] = null; if (!why[f.key]) why[f.key] = f.key === 'paid_days_before_expiry_last_year' ? 'Not in your list (empty in a first year with you)' : 'Not in your list'; }
  }
  return { values, source, why, calls };
}

/* ---------- speed to lead (RR-221) ----------
   A customer who arrived minutes ago is rung first: leads added under five minutes ago get
   +15 points on the estimate, on top of the model, and float to the top of the call queue.
   The model itself is untouched; this is a business rule applied after it, recorded as its
   own factor so the screens say why the estimate is higher. */
export const SPEED_TO_LEAD_WINDOW_MINUTES = 5;
export const SPEED_TO_LEAD_BONUS_PP = 15;

/** minutes since the policy came onto the list; null when that was never recorded */
export function leadAgeMinutes(p: Policy, now: Date): number | null {
  if (!p.addedAt) return null;
  const t = Date.parse(p.addedAt);
  if (Number.isNaN(t)) return null;
  return (now.getTime() - t) / 60000;
}

/** the speed-to-lead bonus in percentage points: +15 within five minutes of arrival, else 0 */
export function speedToLeadBonus(p: Policy, now: Date): number {
  const age = leadAgeMinutes(p, now);
  return age !== null && age >= 0 && age < SPEED_TO_LEAD_WINDOW_MINUTES ? SPEED_TO_LEAD_BONUS_PP : 0;
}

/** an estimate with the bonus on it: never above 99%, and never lower than without it */
function withBonus(prob: number, bonus: number): number {
  return bonus ? Math.max(prob, Math.min(0.99, prob + bonus / 100)) : prob;
}

/** The suggested handling: one fixed rule, the same words as the demo. */
export function suggestedHandling(p: Policy, c: EstimateContext, s: { scored: boolean; reason?: string; bandKey?: string }): Handling {
  const ria = c.rules.agentName || 'Ria';
  if (!s.scored) return { key: 'none', text: s.reason ?? '', sub: '' };
  if (p.dnc) return { key: 'owner', text: 'No contact', sub: 'On the do-not-call list: ' + p.agent + ' renews only if the customer gets in touch' };
  const w = noCallReason(p, c.rules, c.now, c.calls.filter((x) => x.policyNo === p.no))?.word ?? '';
  if (w === 'Payment link out') return { key: 'remind', text: 'One payment reminder by message', sub: 'Payment link already sent, so no call' };
  if (w === 'With your team') return { key: 'team', text: 'Your team has it', sub: 'Handed over, so no AI call' };
  if (w === 'Paused') return { key: 'team', text: 'Paused', sub: 'No calls while paused' };
  if (w) return { key: 'owner', text: s.bandKey === 'unlikely' || s.bandKey === 'uncertain' ? p.agent + ' decides on a personal call' : 'No more AI calls this cycle', sub: statusWords(p.status) };
  if (p.callbackAt?.en) return { key: 'ria', text: ria + ' calls back as booked', sub: p.callbackAt.en };
  if (s.bandKey === 'very') return { key: 'link', text: 'Payment link and one reminder', sub: 'A call adds little here' };
  if (s.bandKey === 'unlikely') return { key: 'owner', text: p.agent + ' calls personally', sub: 'Unlikely to renew without a person' };
  return { key: 'ria', text: ria + ' calls first', sub: '' };
}

export function renewalScore(p: Policy, c: EstimateContext): RenewalScore {
  const model = c.model ?? SCORE_MODEL;
  const closed = CLOSED[p.status] ?? (p.link?.status === 'paid' ? 'Renewed and paid' : undefined);
  if (closed) return { scored: false, reason: closed, prob: null, band: null, factors: [], missing: [], handling: { key: 'none', text: closed, sub: '' } };
  const inp = policyInputs(p, c);
  const r = scoreInputs(inp.values, model);
  const factors: SuppliedFactor[] = [];
  const missing: MissingFactor[] = [];
  model.factors.forEach((f, i) => {
    const effect = r.parts[i] - f.ref;
    const pp = (r.prob - sigmoid(r.logit - effect)) * 100;
    const direction: Direction = Math.abs(pp) < 0.5 ? 'none' : effect > 0 ? 'up' : 'down';
    const v = inp.values[f.key];
    const base = { key: f.key, label: f.label, group: f.group, effect, pp, direction };
    if (v === null || v === undefined) missing.push({ ...base, why: inp.why[f.key] });
    else factors.push({ ...base, value: factorWords(f.key, v), raw: v, source: inp.source[f.key] ?? 'policy' });
  });
  /* speed to lead (RR-221): +15 points within five minutes of arrival, capped below certainty */
  const bonus = speedToLeadBonus(p, c.now);
  const prob = withBonus(r.prob, bonus);
  if (bonus) {
    const age = leadAgeMinutes(p, c.now) ?? 0;
    factors.push({
      key: 'speed_to_lead', label: 'New lead, rung within minutes', group: 'timing',
      effect: prob - r.prob, pp: (prob - r.prob) * 100, direction: 'up',
      value: age < 1 ? 'Added under a minute ago' : 'Added about ' + Math.max(1, Math.round(age)) + ' minutes ago',
      raw: Math.round(age * 10) / 10, source: 'policy',
    });
  }
  const band = bandOf(prob, model);
  const top = factors.filter((f) => f.direction !== 'none').sort((a, b) => Math.abs(b.pp) - Math.abs(a.pp)).slice(0, 3);
  const handling = suggestedHandling(p, c, { scored: true, bandKey: band.key });
  const out: RenewalScore = {
    scored: true, prob, pct: Math.round(prob * 100), logit: r.logit, band: { key: band.key, label: band.label },
    factors, missing, top, inputs: inp.values, calls: inp.calls, handling, callHelp: null,
  };
  out.callHelp = callHelp(p, c, out);
  return out;
}

/** How much an answered call would move the estimate: the model with the call answered, against now.
    A guide from the training history, not a measured effect of calling. */
export function callHelp(p: Policy, c: EstimateContext, sc: RenewalScore): CallHelp | null {
  if (!sc.scored) return null;
  if (noCallReason(p, c.rules, c.now, c.calls.filter((x) => x.policyNo === p.no))) return null;
  if (sc.inputs.call_answered === 1) return { pp: 0, premium: 0, prob: sc.prob, reached: true };
  const alt: ScoreInputs = { ...sc.inputs, call_answered: 1, declined_on_call: 0, calls_attempted: (Number(sc.inputs.calls_attempted) || 0) + 1 };
  /* the bonus is on both sides, or it would be counted against what the call adds (RR-221) */
  const gain = Math.max(0, withBonus(scoreInputs(alt, c.model ?? SCORE_MODEL).prob, speedToLeadBonus(p, c.now)) - sc.prob);
  return { pp: gain * 100, premium: gain * payable(p), prob: sc.prob + gain, reached: false };
}

export interface BatchContext {
  now: Date; rules: Rules; calls: readonly CallRecord[]; model?: ScoreModel; replied?: (policyNo: string) => boolean | null;
  /** the estimate of one policy when the caller already holds it (the server keeps them between requests); must equal renewalScore */
  scoreOf?: (p: Policy, c: EstimateContext) => RenewalScore;
}
function scoreWith(b: BatchContext, p: Policy, c: EstimateContext): RenewalScore { return b.scoreOf ? b.scoreOf(p, c) : renewalScore(p, c); }

function ctxFor(b: BatchContext, p: Policy, byNo: Map<string, CallRecord[]>): EstimateContext {
  return { now: b.now, rules: b.rules, calls: byNo.get(p.no) ?? [], model: b.model, messageReplied: b.replied ? b.replied(p.no) : null };
}
function callsByPolicy(calls: readonly CallRecord[]): Map<string, CallRecord[]> {
  const m = new Map<string, CallRecord[]>();
  for (const c of calls) { const l = m.get(c.policyNo); if (l) l.push(c); else m.set(c.policyNo, [c]); }
  return m;
}

/** The policies in call-queue order: where an answered call helps most (estimate gain times premium) first,
    then soonest expiry; policies Ria may not call go last, soonest expiry first. */
export function scoreOrder(policies: readonly Policy[], b: BatchContext): Policy[] {
  const byNo = callsByPolicy(b.calls);
  const days = (p: Policy): number => daysUntil(b.now, p.expiry);
  const rows = policies.map((p) => { const c = ctxFor(b, p, byNo); const sc = scoreWith(b, p, c); return { p, help: sc.scored ? sc.callHelp : null }; });
  const callable = rows.filter((r) => r.help), rest = rows.filter((r) => !r.help);
  /* speed to lead (RR-221): leads that arrived minutes ago ring first, then the best gain */
  const freshRank = (p: Policy): number => (speedToLeadBonus(p, b.now) > 0 ? 0 : 1);
  callable.sort((x, y) => (freshRank(x.p) - freshRank(y.p)) || (y.help!.premium - x.help!.premium) || (days(x.p) - days(y.p)));
  rest.sort((x, y) => days(x.p) - days(y.p));
  return [...callable, ...rest].map((r) => r.p);
}

export interface ScoreSummary {
  scored: number; notScored: number;
  /** expected renewals, an estimate */
  expected: number;
  premium: number;
  expectedPremium: number;
  bands: Record<string, { label: string; n: number; premium: number; expectedPremium: number }>;
  /** what the estimate is based on, to show beside it */
  basis: string;
}
export function scoreSummary(policies: readonly Policy[], b: BatchContext): ScoreSummary {
  const model = b.model ?? SCORE_MODEL;
  const byNo = callsByPolicy(b.calls);
  const out: ScoreSummary = { scored: 0, notScored: 0, expected: 0, premium: 0, expectedPremium: 0, bands: {}, basis: '' };
  for (const band of model.bands) out.bands[band.key] = { label: band.label, n: 0, premium: 0, expectedPremium: 0 };
  for (const p of policies) {
    const sc = scoreWith(b, p, ctxFor(b, p, byNo));
    if (!sc.scored) { out.notScored++; continue; }
    const prem = payable(p), x = out.bands[sc.band.key];
    out.scored++; out.expected += sc.prob; out.premium += prem; out.expectedPremium += sc.prob * prem;
    x.n++; x.premium += prem; x.expectedPremium += sc.prob * prem;
  }
  out.basis = model.trainedOn === 'made_up_history'
    ? 'The model was trained on ' + grp(model.rows) + ' made-up past renewals (sample history), not on your customers, so these are illustrations of the method, not forecasts.'
    : 'The model was trained on your own past renewals.';
  return out;
}
