/* The post-call summary (RR-313 to RR-316): what the Live call screen shows when a call ends.

   Everything here is worked out from what the call itself reported: the transcript, the
   qualification slots and score changes pushed on the side channel (RR-214), the per-turn
   latencies (RR-215) and the outcome. Nothing is guessed. The few lines of prose may come from
   a larger language model (src/server/summary); this module checks those lines against the
   transcript and the lead, and writes plain lines from the data when there is no model or the
   model fails.

   Pure: no IO, no clock. Times come in as seconds from the start of the call. */
import { OUTCOMES, isOutcomeCode, type TranscriptItem } from '../types.js';

declare module '../kernel.js' {
  /** stored under the call id; erased with the customer's other records (compliance/record.ts) */
  interface DocKinds { postCall: PostCallSummary }
}

/* ---------- score ---------- */

export type ScoreLabel = 'Hot' | 'Warm' | 'Cold';
export const SCORE_CAP = 100;

/** Hot 70-100, Warm 40-69, Cold below 40 (RR-294 boundaries). */
export function scoreLabel(score: number): ScoreLabel {
  return score >= 70 ? 'Hot' : score >= 40 ? 'Warm' : 'Cold';
}

/** One score change as the side channel reports it (`score_changed`). */
export interface ScoreChange {
  /** the score after the change */
  score?: number;
  /** points this change added (negative for a reversal) */
  delta?: number;
  reason?: string;
  /** a full breakdown of the score at this point; when present it is taken as it is.
      Live scoring (leadScore) sends each line as `text`; the post-call ledger stores `reason`. */
  reasons?: Array<{ points: number; reason?: string; text?: string }>;
}
export interface ScoreLine { points: number; reason: string }
export interface FinalScore { score: number; label: ScoreLabel; reasons: ScoreLine[] }

function finite(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n);
}

/** Words for one breakdown line: live events use `text`, the ledger and older events use `reason`. */
export function scoreReasonText(r: { reason?: unknown; text?: unknown }): string | null {
  if (typeof r.reason === 'string' && r.reason.trim()) return r.reason.trim();
  if (typeof r.text === 'string' && r.text.trim()) return r.text.trim();
  return null;
}

/** The final score with the reasons that add up to it. A score the rules capped or set
    outright gets its own line, so the listed points always sum to the final score. */
export function scoreLedger(changes: readonly ScoreChange[], start = 0): FinalScore {
  const reasons: ScoreLine[] = start ? [{ points: start, reason: 'Score before the call' }] : [];
  let running = start;
  for (const c of changes) {
    const breakdown: ScoreLine[] = [];
    if (Array.isArray(c.reasons)) {
      for (const r of c.reasons) {
        const reason = scoreReasonText(r);
        if (!finite(r.points) || !reason) { breakdown.length = 0; break; }
        breakdown.push({ points: r.points, reason });
      }
    }
    if (breakdown.length) {
      reasons.length = 0;
      for (const r of breakdown) reasons.push(r);
      running = breakdown.reduce((a, r) => a + r.points, 0);
    } else {
      const delta = finite(c.delta) ? c.delta : finite(c.score) ? c.score - running : 0;
      if (delta !== 0) {
        reasons.push({ points: delta, reason: c.reason?.trim() || (delta > 0 ? 'Score raised' : 'Score lowered') });
        running += delta;
      }
    }
    if (finite(c.score) && c.score !== running) {
      reasons.push({ points: c.score - running, reason: running > SCORE_CAP && c.score === SCORE_CAP ? 'Capped at 100' : 'Set by the scoring rules' });
      running = c.score;
    }
  }
  const final = Math.max(0, Math.min(SCORE_CAP, running));
  if (final !== running) reasons.push({ points: final - running, reason: final === SCORE_CAP ? 'Capped at 100' : 'Score cannot go below 0' });
  return { score: final, label: scoreLabel(final), reasons };
}

/* ---------- qualification slots ---------- */

/** The five answers the call qualifies on, in the order the screen lists them. */
export const SLOT_ORDER = ['right_person', 'wants_renewal', 'decision_maker', 'budget', 'callback_time'] as const;
export const SLOT_LABELS: Readonly<Record<string, string>> = {
  right_person: 'Spoke to the policyholder',
  wants_renewal: 'Wants to renew',
  decision_maker: 'Decides on the renewal',
  budget: 'Premium they accept',
  callback_time: 'Time to call back',
};
/** names other parts of the product use for the same slot */
const SLOT_ALIASES: Readonly<Record<string, string>> = { preferred_contact_time: 'callback_time', time: 'callback_time', saw_lead: 'right_person', wants_more_leads: 'wants_renewal', wants_more: 'wants_renewal', is_decision_maker: 'decision_maker' };
export function slotKey(name: string): string {
  return SLOT_ALIASES[name] ?? name;
}

/** One slot fill as the side channel reports it (`slot_updated`). */
export interface SlotUpdate {
  slot: string;
  value: unknown;
  confidence?: number;
  /** the customer's words the value came from */
  quote?: string;
  /** the transcript turn that holds the quote */
  turn?: number | string;
}
export interface SlotView {
  slot: string;
  label: string;
  value: string;
  confidence: number | null;
  quote: string | null;
  /** an earlier value was replaced */
  corrected: boolean;
}

export function slotValueText(v: unknown): string {
  if (v === true) return 'Yes';
  if (v === false) return 'No';
  if (v === null || v === undefined) return '';
  return String(v).trim();
}

/** The latest value of every slot, in screen order (unknown slots after the five). */
export function slotLedger(updates: readonly SlotUpdate[]): SlotView[] {
  const by = new Map<string, SlotView>();
  for (const u of updates) {
    if (!u || typeof u.slot !== 'string' || !u.slot) continue;
    const key = slotKey(u.slot);
    const value = slotValueText(u.value);
    const prev = by.get(key);
    if (!value) { by.delete(key); continue; }
    by.set(key, {
      slot: key, label: SLOT_LABELS[key] ?? key.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase()), value,
      confidence: finite(u.confidence) ? u.confidence : null,
      quote: typeof u.quote === 'string' && u.quote.trim() ? u.quote.trim() : null,
      corrected: !!prev && prev.value !== value,
    });
  }
  const rank = (k: string) => { const i = (SLOT_ORDER as readonly string[]).indexOf(k); return i < 0 ? SLOT_ORDER.length : i; };
  return [...by.values()].sort((a, b) => rank(a.slot) - rank(b.slot));
}

/* ---------- outcome ---------- */

export interface Qualification {
  status: 'qualified' | 'not_qualified' | 'pending';
  /** the rule that decided it, in words ('saw the lead, wants more leads and is the decision maker') */
  rule?: string;
  /** why not qualified ('no budget') */
  reason?: string;
  /** seconds from the start of the call when it was decided */
  atSec?: number;
}

/** RR-300 outcome codes, with the words the screen uses. */
const LEAD_OUTCOMES: Readonly<Record<string, string>> = {
  QUALIFIED_ADVISOR: 'Qualified, advisor offered',
  QUALIFIED_CALLBACK: 'Qualified, callback booked',
  CALLBACK_REQUESTED: 'Callback requested',
  NOT_QUALIFIED: 'Not qualified',
  NOT_INTERESTED: 'Not interested',
};

export function outcomeLabel(code: string): string {
  if (LEAD_OUTCOMES[code]) return LEAD_OUTCOMES[code];
  if (isOutcomeCode(code)) return OUTCOMES[code].label;
  const w = code.replace(/_/g, ' ').trim().toLowerCase();
  return w ? w.charAt(0).toUpperCase() + w.slice(1) : 'Call ended';
}

export interface OutcomeView {
  code: string;
  label: string;
  /** what decided the outcome, in words */
  rule: string;
  /** why the lead did not qualify; null otherwise */
  reason: string | null;
  timeToQualifySec: number | null;
  /** 'Qualified in 58 s' */
  timeText: string | null;
}

export function durationWords(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return s + ' s';
  const m = Math.floor(s / 60), r = s % 60;
  return m + ' min' + (r ? ' ' + r + ' s' : '');
}

export function outcomeView(code: string, q: Qualification | null): OutcomeView {
  const qualified = q?.status === 'qualified';
  const notQualified = q?.status === 'not_qualified' || code === 'NOT_QUALIFIED';
  const rule = q?.rule?.trim()
    ? (qualified ? 'Qualified because ' : notQualified ? 'Not qualified because ' : 'Rule: ') + q.rule.trim()
    : 'Set by the call script when the call ended';
  const reason = notQualified ? (q?.reason?.trim() || 'No reason was recorded') : null;
  const t = qualified && finite(q?.atSec) ? Math.max(0, Math.round(q.atSec)) : null;
  return { code, label: outcomeLabel(code), rule, reason, timeToQualifySec: t, timeText: t === null ? null : 'Qualified in ' + durationWords(t) };
}

/* ---------- stats ---------- */

export interface TurnLatency {
  ms: number;
  /** the line came from the audio cache (the greeting): left out of the average */
  cached?: boolean;
}
export interface CallStats {
  durationSec: number;
  /** lines spoken, both sides */
  turns: number;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  /** times the customer cut Ria off; backchannels ("haan", "okay") are not interruptions */
  interruptions: number;
}

/** Short acknowledgements a caller makes while listening. Ria does not stop for them. */
const BACKCHANNEL = /^(?:h+m+|hmm+|mm+|uh[- ]?huh|haa?n+(?: ji)?|ha+|ji|ok(?:ay)?|achha|accha|theek(?: hai)?|right|yes|yeah|ya|sure)[.!,]?$/i;
export function isBackchannel(text: string): boolean {
  return BACKCHANNEL.test(text.trim());
}

/** Nearest-rank p95, the same rule as turnStats in turns.ts. */
function p95(sorted: number[]): number | null {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.ceil(0.95 * sorted.length) - 1)]! : null;
}

export function callStats(i: { durationSec: number; transcript: readonly TranscriptItem[]; latencies: readonly TurnLatency[] }): CallStats {
  const lines = i.transcript.filter((t) => t.t === 'line');
  /* per-turn latencies from the side channel; when there are none, the ones the transcript carries */
  const fromLog: TurnLatency[] = lines.filter((t) => t.who === 'agent' && finite(t.latencyMs)).map((t) => ({ ms: t.latencyMs as number }));
  const all = i.latencies.length ? i.latencies : fromLog;
  const ms = all.filter((l) => finite(l.ms) && l.ms >= 0 && !l.cached).map((l) => l.ms).sort((a, b) => a - b);
  let interruptions = 0;
  lines.forEach((t, k) => {
    if (t.who !== 'agent' || !t.interrupted) return;
    const next = lines.slice(k + 1).find((x) => x.who === 'cust');
    if (!next || !isBackchannel(next.text)) interruptions++;
  });
  return {
    durationSec: finite(i.durationSec) ? Math.max(0, Math.round(i.durationSec)) : 0,
    turns: lines.length,
    avgLatencyMs: ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length) : null,
    p95LatencyMs: p95(ms),
    interruptions,
  };
}

/* ---------- the summary lines ---------- */

/** What the call may be summarised from: every fact in a summary line must be found here. */
export function summarySources(transcript: readonly TranscriptItem[], lead: Readonly<Record<string, unknown>> | null, extra: readonly string[] = []): string {
  const parts: string[] = transcript.map((t) => t.text ?? '');
  if (lead) for (const v of Object.values(lead)) if (typeof v === 'string' || typeof v === 'number') parts.push(String(v));
  return parts.concat(extra).join('\n').toLowerCase();
}

const COMMON_CAPITALS = new Set(['i', 'the', 'a', 'an', 'he', 'she', 'they', 'we', 'it', 'ria', 'call', 'customer', 'lead', 'outcome', 'score', 'no', 'yes', 'not']);

/** Facts in a line that the sources do not hold: numbers and names (a capital word inside a sentence). */
export function unsupportedFacts(line: string, sources: string): string[] {
  const out: string[] = [];
  for (const m of line.matchAll(/\d[\d,.:]*/g)) {
    const n = m[0].replace(/[.,:]+$/, '');
    if (!sources.includes(n.toLowerCase()) && !sources.includes(n.replace(/,/g, ''))) out.push(n);
  }
  const words = line.split(/\s+/);
  words.forEach((w, k) => {
    const clean = w.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
    if (!clean || k === 0 || !/^\p{Lu}/u.test(clean)) return;
    if (/[.!?:]$/.test(words[k - 1] ?? '')) return; // a new sentence
    if (COMMON_CAPITALS.has(clean.toLowerCase())) return;
    if (!sources.includes(clean.toLowerCase())) out.push(clean);
  });
  return out;
}

/** Split a model's reply into lines: bullets and numbering removed, empty lines dropped. */
export function summaryLines(text: string): string[] {
  return text.split(/\r?\n/).map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()).filter((l) => l.length > 0);
}

/** Keep the model's lines whose facts are all in the sources, at most five. */
export function checkSummary(lines: readonly string[], sources: string): { kept: string[]; dropped: string[] } {
  const kept: string[] = [], dropped: string[] = [];
  for (const l of lines) (unsupportedFacts(l, sources).length ? dropped : kept).push(l);
  return { kept: kept.slice(0, 5), dropped };
}

/** Plain lines written from the data alone: used when there is no model, the model fails or
    its lines do not hold up. A very short or declined call still gets lines. */
export function fallbackSummary(i: { name: string; outcome: OutcomeView; slots: readonly SlotView[]; stats: CallStats; customerLines: number }): string[] {
  const who = i.name.trim() || 'the customer';
  const out: string[] = [];
  out.push(i.customerLines
    ? 'Call with ' + who + ' lasted ' + durationWords(i.stats.durationSec) + '.'
    : 'The call with ' + who + ' ended after ' + durationWords(i.stats.durationSec) + ', before they said anything.');
  out.push('Outcome: ' + i.outcome.label + (i.outcome.reason ? ', ' + i.outcome.reason : '') + '.');
  if (i.outcome.timeText) out.push(i.outcome.timeText + '.');
  if (!i.slots.length) out.push('No qualification answers were given on the call.');
  for (const s of i.slots.slice(0, 5 - out.length)) out.push(s.label + ': ' + s.value + '.');
  return out.slice(0, 5);
}

/* ---------- the whole summary ---------- */

export interface PostCallSummary {
  callId: string;
  policyNo: string;
  /** 3-5 lines */
  lines: string[];
  /** 'model' when the lines came from the language model; 'data' when written from the call data */
  source: 'model' | 'data';
  /** shown above the lines when the model was not used ('The summary model is not connected...') */
  notice: string | null;
  outcome: OutcomeView;
  score: FinalScore | null;
  slots: SlotView[];
  stats: CallStats;
  /** seconds from hang-up to the summary being ready */
  readyAfterSec: number;
}
