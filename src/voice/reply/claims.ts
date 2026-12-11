/* The claims check (RR-265): every sentence a language model wrote is checked before it goes to the voice.
   Every number (price, percentage, count, date, clock time) and every plan or insurer name in it must come
   from the fact sheet or from this call's own data; a promise word (guarantee, discount, free, cashback)
   must be in the fact sheet's offer terms. A sentence that fails is not said: the safe line goes instead,
   and the block is logged with the reasons (not the sentence, which may hold personal detail).

   Approved script lines do not pass through here: they are fixed text with values from the call data. */
import type { Facts, Policy, Rules } from '../../core/types.js';
import { SPOKEN_NUMBERS } from '../nlu/lexicon.js';
import type { VoiceLogger } from '../providers/http.js';

export interface AllowedClaims {
  numbers: Set<number>;
  /** clock times as 'h:mm' (12-hour, no leading zero) */
  times: Set<string>;
  /** plan and insurer names, lower case */
  names: Set<string>;
  /** promise words the offer terms do use */
  promises: Set<string>;
}

export interface ClaimSources {
  facts: Facts;
  rules: Pick<Rules, 'insurers' | 'brokerName'>;
  policy?: Pick<Policy, 'renewal' | 'quotes' | 'ncb' | 'last4' | 'expiry' | 'idv' | 'last'>;
  /** other facts about this lead the call may say: '2:32 PM', '2026-11-23' */
  leadFacts?: string[];
}

const ENGLISH_SCALE: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000, lac: 100000, crore: 10000000, crores: 10000000, million: 1000000 };
const HINDI_SCALE: Record<string, number> = { sau: 100, hazaar: 1000, hajar: 1000, hazar: 1000, सौ: 100, हजार: 1000, हज़ार: 1000, लाख: 100000, करोड़: 10000000 };
/** words that make transliterated Hindi numbers count ("do" is also "give") */
const AMOUNT_CUE = /^(rupaye|rupaiye|rupees|rupee|rs|percent|pratishat|takka|फीसदी|प्रतिशत|रुपये|रुपए)$/u;
const ENGLISH_NUMBERS = new Set(['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']);
const MONTH = /\b(jan(uary)?|feb(ruary)?|mar(ch)?|apr(il)?|may|june?|july?|aug(ust)?|sep(tember)?|oct(ober)?|nov(ember)?|dec(ember)?)\b/i;

export const PROMISE_WORDS = ['guarantee', 'guaranteed', 'discount', 'free', 'cashback', 'cash back', 'refund', 'waiver', 'offer', 'pakka', 'गारंटी', 'डिस्काउंट', 'फ्री', 'छूट'];

/** clock times in a text, as 'h:mm' */
export function timesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/\b(\d{1,2})[:.](\d{2})\s*(am|pm|a\.m\.|p\.m\.)?/gi)) {
    const h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) continue;
    out.push(((h + 11) % 12 + 1) + ':' + String(mi).padStart(2, '0'));
  }
  return out;
}

/** every number in a text: digits (with Indian grouping or decimals) and spoken numbers in English or Hindi */
export function numbersIn(text: string): number[] {
  const out: number[] = [];
  // clock times are times, not numbers
  const t = text.replace(/\b\d{1,2}[:.]\d{2}\s*(am|pm|a\.m\.|p\.m\.)?/gi, ' ');
  for (const m of t.matchAll(/\d[\d,]*(\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ''));
    if (Number.isFinite(n)) out.push(n);
  }
  const words = t.toLowerCase().normalize('NFC').split(/[^\p{L}\p{M}\p{N}-]+/u).filter(Boolean);
  let total = 0, current = 0, seen = false, hindi = false, cue = false;
  const flush = (): void => {
    if (seen && (!hindi || cue)) out.push(total + current);
    total = 0; current = 0; seen = false; hindi = false; cue = false;
  };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (ENGLISH_SCALE[w] !== undefined || HINDI_SCALE[w] !== undefined) {
      const scale = ENGLISH_SCALE[w] ?? HINDI_SCALE[w];
      if (HINDI_SCALE[w] !== undefined) { hindi = true; cue = true; }
      if (!seen) current = 1;
      if (scale === 100) current *= 100; else { total += current * scale; current = 0; }
      seen = true;
      continue;
    }
    const english = ENGLISH_NUMBERS.has(w);
    const spoken = SPOKEN_NUMBERS[w];
    if (english || (spoken !== undefined && Number.isInteger(spoken) && spoken < 100)) {
      const v = english ? (SPOKEN_NUMBERS[w] as number) : spoken;
      if (!english) hindi = true;
      // "twenty five": tens then units add up
      current += v;
      seen = true;
      continue;
    }
    if (seen && AMOUNT_CUE.test(w)) { cue = true; flush(); continue; }
    if (seen) flush();
  }
  flush();
  return out;
}

/** plan names in the fact sheet: the words before ':' or ' - ' on each line or item of the plans field */
export function planNames(plans: string): string[] {
  const out: string[] = [];
  for (const item of plans.split(/[\n;•]+/)) {
    const m = /^\s*([^:\n]{2,60}?)\s*(?::|\s[-–—]\s)/u.exec(item);
    if (m) out.push(m[1].trim());
  }
  return out;
}

export function allowedClaims(src: ClaimSources): AllowedClaims {
  const numbers = new Set<number>([0, 1, 2]);
  const times = new Set<string>();
  const names = new Set<string>([src.rules.brokerName.toLowerCase()]);
  const promises = new Set<string>();
  const factText = [src.facts.company, src.facts.plans, src.facts.offerTerms].join('\n');
  for (const n of numbersIn(factText)) numbers.add(n);
  for (const t of timesIn(factText)) times.add(t);
  for (const n of planNames(src.facts.plans)) names.add(n.toLowerCase());
  for (const v of Object.values(src.rules.insurers)) names.add(v.toLowerCase());
  const terms = src.facts.offerTerms.toLowerCase();
  for (const w of PROMISE_WORDS) if (terms.includes(w)) promises.add(w);
  const p = src.policy;
  if (p) {
    for (const n of [p.renewal, p.ncb, p.idv, p.last, ...p.quotes.map(q => q.premium)]) if (typeof n === 'number' && n > 0) numbers.add(n);
    numbers.add(Number(p.last4));
    for (const part of p.expiry.split('-')) numbers.add(Number(part));
  }
  for (const f of src.leadFacts ?? []) {
    for (const n of numbersIn(f)) numbers.add(n);
    for (const t of timesIn(f)) times.add(t);
    for (const part of f.split(/[-T:+]/)) if (/^\d+$/.test(part)) numbers.add(Number(part));
  }
  return { numbers, times, names, promises };
}

export interface ClaimCheck { ok: boolean; problems: string[] }

/** words that start a sentence before 'plan' or 'policy' without naming one */
const COMMON = new Set(['your', 'this', 'that', 'the', 'our', 'my', 'a', 'an', 'which', 'what', 'any', 'each', 'every', 'same', 'new', 'current', 'renewal', 'insurance', 'motor', 'vehicle', 'car', 'bike', 'yes', 'so', 'and', 'but', 'i', 'we', 'it']);
const PLAN_NAME = /\b((?:[A-Z][\w+&]*\s+){0,3}[A-Z][\w+&]*)\s+(plan|cover|package|policy)\b/g;

/** Check one sentence. Problems name the kind of claim, never the sentence itself. */
export function checkClaims(sentence: string, allowed: AllowedClaims): ClaimCheck {
  const problems: string[] = [];
  for (const n of numbersIn(sentence)) if (!allowed.numbers.has(n)) problems.push('number not in the fact sheet or call data: ' + n);
  for (const t of timesIn(sentence)) if (!allowed.times.has(t)) problems.push('time not in the call data: ' + t);
  for (const m of sentence.matchAll(PLAN_NAME)) {
    const name = m[1].trim().toLowerCase().split(/\s+/).filter(w => !COMMON.has(w)).join(' ');
    if (!name) continue;
    if (!allowed.names.has(name) && ![...allowed.names].some(k => k.startsWith(name + ' ') || k === name + ' ' + m[2].toLowerCase())) {
      problems.push('plan name not in the fact sheet: ' + m[1].trim());
    }
  }
  const lower = sentence.toLowerCase();
  for (const w of PROMISE_WORDS) {
    if (allowed.promises.has(w)) continue;
    const re = /^[a-z ]+$/.test(w) ? new RegExp('\\b' + w + '\\b', 'g') : new RegExp(w, 'gu');
    for (const m of lower.matchAll(re)) {
      // "I can't offer a discount" refuses the promise; it does not make it
      const before = lower.slice(Math.max(0, (m.index ?? 0) - 30), m.index);
      if (/(\bnot\b|n't|\bnever\b|\bno\b|\bcannot\b|\bnahi\b|\bnahin\b|नहीं)/u.test(before)) continue;
      problems.push('promise not in the offer terms: ' + w);
      break;
    }
  }
  if (MONTH.test(sentence) && !numbersIn(sentence).length && /\b(by|until|till|before|valid)\b/i.test(sentence)) problems.push('date promise not in the call data');
  return { ok: problems.length === 0, problems };
}

export interface ClaimsGuard {
  /** the sentence to say: the sentence itself, or the safe line when it failed */
  check(sentence: string): { say: string; blocked: boolean; problems: string[] };
  readonly blocks: number;
}

export function createClaimsGuard(o: { allowed: AllowedClaims; safeLine: string; log?: VoiceLogger; callId?: string }): ClaimsGuard {
  let blocks = 0;
  return {
    check(sentence) {
      const r = checkClaims(sentence, o.allowed);
      if (r.ok) return { say: sentence, blocked: false, problems: [] };
      blocks++;
      o.log?.warn?.({ callId: o.callId, problems: r.problems }, 'sentence blocked by the claims check; safe line said instead');
      return { say: o.safeLine, blocked: true, problems: r.problems };
    },
    get blocks() { return blocks; },
  };
}
