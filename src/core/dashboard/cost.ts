/* What the calls cost. Measured usage (what each call recorded: telephony and speech-to-text
   seconds, characters sent to the voice provider and served from the cache, model calls)
   priced with the provider price table passed in. The broker's own cost per connected
   minute is used only for calls that carry no usage. The fee is the broker's own figure.
   Nothing is assumed: with neither, there is no cost figure. */
import type { CallRecord } from '../types.js';
import { grp, inr } from '../format.js';

/** Provider list prices in rupees. Characters served from the audio cache are not billed. */
export interface PriceTable {
  telephonyPerMinute: number;
  sttPerMinute: number;
  ttsPer1000Chars: number;
  llmPerCall: number;
  /** where the prices come from and when, shown beside the figure */
  source: string;
}

export interface CostParts { telephony: number; stt: number; tts: number; llm: number; perMinute: number; fee: number }
export interface CostResult {
  /** 'measured': every call priced from its usage; 'mixed': some from usage, the rest at the broker's per-minute figure;
      'per_minute': the broker's per-minute figure only; 'none': no cost figure yet */
  basis: 'measured' | 'mixed' | 'per_minute' | 'none';
  /** rupees, rounded; null when there is nothing to price with */
  amount: number | null;
  parts: CostParts | null;
  /** calls priced from their usage, and calls with no usage */
  callsMeasured: number;
  callsUnmeasured: number;
  /** one sentence saying what the figure is based on */
  words: string;
}

export function priceTableProblems(p: PriceTable): string[] {
  const out: string[] = [];
  for (const k of ['telephonyPerMinute', 'sttPerMinute', 'ttsPer1000Chars', 'llmPerCall'] as const) {
    if (!Number.isFinite(p[k]) || p[k] < 0) out.push(k + ' must be a number of rupees, 0 or more');
  }
  return out;
}

/** rupees with paise when there are any: ₹7.50 */
function rupees(v: number): string {
  const p = Math.round(v * 100) % 100;
  return inr(Math.floor(v)) + (p ? '.' + String(p).padStart(2, '0') : '');
}

function hasUsage(c: CallRecord): boolean { return !!c.usage && Number.isFinite(c.usage.telephonySec); }

export function costOf(calls: readonly CallRecord[], o: { prices: PriceTable | null; costPerMinute: number | null; fee: number | null }): CostResult {
  const measured = o.prices ? calls.filter(hasUsage) : [];
  const unmeasured = calls.filter((c) => !measured.includes(c));
  const parts: CostParts = { telephony: 0, stt: 0, tts: 0, llm: 0, perMinute: 0, fee: o.fee ?? 0 };
  let chars = 0, cached = 0, secs = 0, sttSecs = 0, llm = 0;
  if (o.prices) {
    for (const c of measured) {
      const u = c.usage!;
      parts.telephony += (u.telephonySec / 60) * o.prices.telephonyPerMinute;
      parts.stt += (u.sttSec / 60) * o.prices.sttPerMinute;
      parts.tts += (u.ttsChars / 1000) * o.prices.ttsPer1000Chars;
      parts.llm += u.llmCalls * o.prices.llmPerCall;
      secs += u.telephonySec; sttSecs += u.sttSec; chars += u.ttsChars; cached += u.ttsCachedChars; llm += u.llmCalls;
    }
  }
  const unmeasuredSecs = unmeasured.filter((c) => c.connected).reduce((n, c) => n + Math.round(c.secs || 0), 0);
  const perMinOk = o.costPerMinute != null;
  if (perMinOk) parts.perMinute = (unmeasuredSecs / 60) * (o.costPerMinute as number);
  const usagePart = parts.telephony + parts.stt + parts.tts + parts.llm;
  const basis: CostResult['basis'] = measured.length
    ? (unmeasured.length && perMinOk && unmeasuredSecs ? 'mixed' : 'measured')
    : perMinOk ? 'per_minute' : 'none';
  const nothing = basis === 'none' && o.fee == null;
  const amount = nothing ? null : Math.round(usagePart + parts.perMinute + parts.fee);
  const feeWords = o.fee != null ? ', plus the ' + inr(o.fee) + ' fee' : '';
  let words: string;
  if (basis === 'measured' || basis === 'mixed') {
    words = 'Measured usage on ' + grp(measured.length) + (measured.length === 1 ? ' call' : ' calls') + ': ' + grp(Math.round(secs / 60)) + ' telephony minutes, ' +
      grp(Math.round(sttSecs / 60)) + ' speech-to-text minutes, ' + grp(chars) + ' characters synthesized (' + grp(cached) + ' more served from the cache), ' +
      grp(llm) + ' model calls, at ' + (o.prices?.source || 'the provider prices') +
      (basis === 'mixed' ? '; ' + grp(Math.round(unmeasuredSecs / 60)) + ' connected minutes without measured usage at ' + rupees(o.costPerMinute as number) + ' a minute (your figure)'
        : unmeasuredSecs ? '; ' + grp(Math.round(unmeasuredSecs / 60)) + ' connected minutes without measured usage are not priced, as no cost per minute is entered in Rules' : '') + feeWords + '.';
  } else if (basis === 'per_minute') {
    words = grp(Math.round(unmeasuredSecs / 60)) + ' connected minutes at ' + rupees(o.costPerMinute as number) + ' a minute (your figure)' + feeWords + '.';
  } else if (o.fee != null) {
    words = 'Your fee of ' + inr(o.fee) + ' only: no call usage is measured and no cost per minute is entered.';
  } else {
    words = calls.some(hasUsage) && !o.prices
      ? 'Calls carry measured usage, but no provider price table is set, and no cost per minute is entered in Rules.'
      : 'No cost yet: no measured usage and no cost per minute entered in Rules.';
  }
  return { basis, amount, parts: nothing ? null : parts, callsMeasured: measured.length, callsUnmeasured: unmeasured.length, words };
}
