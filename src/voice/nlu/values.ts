/* Values an intent can carry: a callback time or slot, a quote choice, a clock time, a language. */
import type { LangCode } from '../../core/kernel.js';
import { cleanEnglish } from './normalize.js';
import { LANGUAGE_NAMES, NUMBER_WORDS, SPOKEN_NUMBERS, ORDINALS, WEEKDAYS, WEEKDAY_SHORT } from './lexicon.js';

export type Part = 'morning' | 'afternoon' | 'evening' | 'night';
export interface TimeRef {
  day?: 'today' | 'tomorrow' | 'day_after' | (typeof WEEKDAYS)[number];
  hour?: number;   // 0-23
  minute?: number;
  part?: Part;
  relation?: 'at' | 'after' | 'before';
}

const NUM_WORD = '(?:' + Object.keys(NUMBER_WORDS).join('|') + ')';
const HOUR = '(\\d{1,2}|' + NUM_WORD + ')';
const MINUTE = '(?:[:. ](\\d{2})|\\s+(thirty|fifteen|forty-five|fortyfive|oh five|o five))';
const AMPM = '\\s*(am|pm|a m|p m|in the morning|in the evening|at night|in the afternoon|o clock|oclock|baje|बजे)?';

function wordNum(s: string | undefined): number | undefined {
  if (s === undefined) return undefined;
  if (/^\d+$/.test(s)) return Number(s);
  const k = s.replace(/\s+/g, '');
  if (k === 'ohfive' || k === 'ofive') return 5;
  return SPOKEN_NUMBERS[s] ?? SPOKEN_NUMBERS[k];
}

export const CORRECTION = /(?:\b(?:nahi|nahin|nai|no)\b|(?<![\p{L}\p{M}])(?:नहीं|नही|ना)(?![\p{L}\p{M}]))/iu;
const AMOUNT_SCALE: Record<string, number> = {
  hundred: 100, sau: 100, thousand: 1000, hazaar: 1000, hajar: 1000,
  lakh: 100000, lac: 100000, crore: 10000000, karod: 10000000,
  सौ: 100, हजार: 1000, हज़ार: 1000, लाख: 100000, करोड़: 10000000,
};
const AMOUNT_CONNECTORS = new Set(['and', 'rupee', 'rupees', 'rs', 'inr', 'rupaye', 'rupya', 'rupiya', 'rupaiye', 'रुपये', 'रुपया', 'रुपए', 'रूपये', 'रूपया']);
const AMOUNT_CUE = /\b(?:budget|price|premium|amount|cost|rupees?|rs\.?|inr|rupaye|rupya|rupiya|rupaiye)\b|₹|रुपये|रुपया|रुपए|रूपये|रूपया/i;
const PHONE_CUE = /\b(?:phone|mobile|cell|contact|number)\b|फ़ोन|फोन|मोबाइल|नंबर|संख्या/i;
const DIGIT_WORDS = new Map(Object.entries(SPOKEN_NUMBERS).filter(([, value]) => Number.isInteger(value) && value >= 0 && value <= 9));
DIGIT_WORDS.set('oh', 0);

function nearestCue(tokens: string[], start: number, end: number, cue: RegExp): number {
  let nearest = Infinity;
  for (let i = 0; i < tokens.length; i++) if (cue.test(tokens[i])) {
    nearest = Math.min(nearest, i < start ? start - i : i > end ? i - end : 0);
  }
  return nearest;
}

/** Parses Indian and English cardinal words without storing the spoken value. */
function parseCardinal(words: string[]): { value: number; scaled: boolean } | undefined {
  let total = 0, current = 0, sawNumber = false, scaled = false;
  for (const word of words) {
    if (AMOUNT_CONNECTORS.has(word)) continue;
    if (/^\d[\d,]*$/.test(word)) {
      current += Number(word.replace(/,/g, ''));
      sawNumber = true;
      continue;
    }
    const multiplier = AMOUNT_SCALE[word];
    if (multiplier !== undefined) {
      scaled = true;
      sawNumber = true;
      if (multiplier === 100) current = (current || 1) * multiplier;
      else { total += (current || 1) * multiplier; current = 0; }
      continue;
    }
    const value = SPOKEN_NUMBERS[word];
    if (value === undefined || value > 99) return undefined;
    current += value;
    sawNumber = true;
  }
  if (!sawNumber) return undefined;
  const value = Math.round(total + current);
  return value > 0 && Number.isSafeInteger(value) ? { value, scaled } : undefined;
}

function amountRuns(text: string): number[] {
  const tokens = cleanEnglish(text).match(/₹|[\p{L}\p{M}\p{N},]+/gu) ?? [];
  const allowed = new Set([...Object.keys(SPOKEN_NUMBERS), ...Object.keys(AMOUNT_SCALE), ...AMOUNT_CONNECTORS]);
  const out: number[] = [];
  for (let i = 0; i < tokens.length; i++) {
    if (!(/^\d[\d,]*$/.test(tokens[i]) || allowed.has(tokens[i]))) continue;
    const start = i;
    const words: string[] = [];
    while (i < tokens.length && words.length < 12 && (allowed.has(tokens[i]) || /^\d[\d,]*$/.test(tokens[i]))) {
      words.push(tokens[i++]);
    }
    i--;
    const parsed = parseCardinal(words);
    if (!parsed) continue;
    const amountDistance = nearestCue(tokens, start, i, AMOUNT_CUE);
    const phoneDistance = nearestCue(tokens, start, i, PHONE_CUE);
    // A nearby phone cue wins over a farther or equally close amount cue. Scaled groups still
    // work without a currency word unless they belong to an explicit phone phrase.
    if (phoneDistance <= 4 && phoneDistance <= amountDistance) continue;
    // Without a scale word a small number is a count or an option ("option one"), not a price.
    if (parsed.scaled || (parsed.value >= 100 && amountDistance <= 4)) out.push(parsed.value);
  }
  return out;
}

function parseAmountsWithoutCorrection(text: string): number[] {
  const found: number[] = [];
  const currency = /(?:₹|rs\.?|inr)\s*(\d[\d,]*)|(\d[\d,]*)\s*(?:rupees?|rs\b)/gi;
  for (let m = currency.exec(text); m; m = currency.exec(text)) {
    const value = Number((m[1] ?? m[2]).replace(/,/g, ''));
    if (Number.isSafeInteger(value) && value > 0) found.push(value);
  }
  found.push(...amountRuns(text));
  return [...new Set(found)];
}

export function partOfHour(h: number): Part {
  if (h < 12) return 'morning';
  if (h < 16) return 'afternoon';
  if (h < 20) return 'evening';
  return 'night';
}

/** 12-hour reading inside calling hours: "at 6" is 6 PM, "at 10" is 10 AM */
function to24(h: number, marker: string | undefined, part: Part | undefined): number {
  const m = marker ?? '';
  if (/^p|evening|night|afternoon/.test(m) || part === 'evening' || part === 'night' || (part === 'afternoon' && h <= 7)) return h === 12 ? 12 : (h % 12) + 12;
  if (/^a|morning/.test(m) || part === 'morning') return h === 12 ? 0 : h;
  if (h >= 13) return h;
  return h >= 1 && h <= 8 ? h + 12 : h;
}

function parseTimeBase(english: string): TimeRef | undefined {
  const t = cleanEnglish(english);
  const ref: TimeRef = {};
  if (/\bday after tomorrow\b|\bparso\b|\bnaalai marunaal\b|\bnalai marunal\b|परसों/u.test(t)) ref.day = 'day_after';
  else if (/\b(tomorrow|naalaikku|nalaikku|naalai|kal)\b|कल/u.test(t)) ref.day = 'tomorrow';
  else if (/\b(today|tonight|aaj|indru|inniki|innaikku|this evening|this afternoon|this morning)\b|आज/u.test(t)) ref.day = 'today';
  else {
    for (const d of WEEKDAYS) if (new RegExp('\\b' + d + '\\b').test(t)) { ref.day = d; break; }
    if (!ref.day) for (const [s, d] of Object.entries(WEEKDAY_SHORT)) if (new RegExp('\\b' + s + '\\b').test(t)) { ref.day = d; break; }
  }
  if (/\b(morning|subah|kaalai|kalai)\b|सुबह/u.test(t)) ref.part = 'morning';
  else if (/\b(afternoon|dopahar|madhiyam|lunch)\b|दोपहर/u.test(t)) ref.part = 'afternoon';
  else if (/\b(evening|shaam|saayangalam|sayankalam|saayankaalam|maalai)\b|शाम/u.test(t)) ref.part = 'evening';
  else if (/\b(night|tonight|raat|iravu)\b|रात/u.test(t)) ref.part = 'night';
  if (/\bnoon\b/.test(t) && !/\bafternoon\b/.test(t)) { ref.hour = 12; ref.minute = 0; }

  // Hindi half-quarter readings are common in callback answers and do not map to literal clock digits.
  let spoken = /(?:\b(?:saadhe|saade|sade)\b|साढ़े|साढे)\s+([\p{L}-]+)(?:\s+(?:baje|बजे))?/u.exec(t);
  if (spoken) {
    const hour = wordNum(spoken[1]);
    if (hour !== undefined && hour >= 1 && hour <= 12) {
      ref.hour = hour; ref.minute = 30; ref.relation = 'at'; finishHour(ref, undefined);
      return ref;
    }
  }
  spoken = /(?:\b(?:sawa|sava|sawaa)\b|सवा)\s+([\p{L}-]+)(?:\s+(?:baje|बजे))?/u.exec(t);
  if (spoken) {
    const hour = wordNum(spoken[1]);
    if (hour !== undefined && hour >= 1 && hour <= 12) {
      ref.hour = hour; ref.minute = 15; ref.relation = 'at'; finishHour(ref, undefined);
      return ref;
    }
  }
  spoken = /(?:\bpaune\b|पौने)\s+([\p{L}-]+)(?:\s+(?:baje|बजे))?/u.exec(t);
  if (spoken) {
    const hour = wordNum(spoken[1]);
    if (hour !== undefined && hour >= 2 && hour <= 12) {
      ref.hour = hour - 1; ref.minute = 45; ref.relation = 'at'; finishHour(ref, undefined);
      return ref;
    }
  }
  if (/\bdedh\s+baje\b|डेढ़\s+बजे/u.test(t)) { ref.hour = 1; ref.minute = 30; ref.relation = 'at'; finishHour(ref, undefined); return ref; }
  if (/\bdhai\s+baje\b|ढाई\s+बजे/u.test(t)) { ref.hour = 2; ref.minute = 30; ref.relation = 'at'; finishHour(ref, undefined); return ref; }
  // "paanch baje": Hindi number words only count as an hour when followed by "baje".
  const romanBaje = /(?<![\p{L}\p{M}])([a-z]+)\s+baje\b/u.exec(t);
  if (romanBaje && !(romanBaje[1] in NUMBER_WORDS)) {
    const hour = wordNum(romanBaje[1]);
    if (hour !== undefined && hour >= 1 && hour <= 12) {
      ref.hour = hour; ref.minute = 0; ref.relation = 'at'; finishHour(ref, undefined); return ref;
    }
  }
  const nativeBaje = /([\u0900-\u097f]+)\s+बजे/u.exec(t);
  if (nativeBaje) {
    const hour = wordNum(nativeBaje[1]);
    if (hour !== undefined && hour >= 1 && hour <= 12) {
      ref.hour = hour; ref.minute = 0; ref.relation = 'at'; finishHour(ref, undefined); return ref;
    }
  }

  let m = new RegExp('\\bhalf past ' + HOUR + AMPM, 'i').exec(t);
  if (m) { ref.hour = wordNum(m[1]); ref.minute = 30; ref.relation = 'at'; finishHour(ref, m[2]); }
  m = m ? null : new RegExp('\\bquarter past ' + HOUR + AMPM).exec(t);
  if (m) { ref.hour = wordNum(m[1]); ref.minute = 15; finishHour(ref, m[2]); }
  if (ref.hour === undefined) {
    // groups: 1 relation, 2 hour, 3 minute digits, 4 minute words, 5 am/pm marker
    const re = new RegExp('(?:\\b(at|after|before|around|by|about|from)\\s+)?\\b' + HOUR + MINUTE + '?' + AMPM
      + '(?![a-z])(?!\\s*(?:days?|weeks?|months?|minutes?|mins?|hours?|hrs?|years?|percent|rupees|lakhs?|thousand))', 'g');
    for (let x = re.exec(t); x; x = re.exec(t)) {
      const h = wordNum(x[2]);
      if (h === undefined || h < 1 || h > 23) continue;
      // a bare number is a time only with a cue: at/after, a minute part, or am/pm
      if (!x[1] && !x[3] && !x[4] && !x[5]) continue;
      ref.hour = h;
      ref.minute = x[3] ? Number(x[3]) : x[4] ? wordNum(x[4]) ?? 0 : 0;
      ref.relation = x[1] === 'after' ? 'after' : x[1] === 'before' || x[1] === 'by' ? 'before' : 'at';
      finishHour(ref, x[5]);
      break;
    }
  }
  if (ref.relation === undefined && /\bafter\b/.test(t.replace(/\bday after tomorrow\b/g, '')) && ref.part) ref.relation = 'after';
  return ref.day || ref.part || ref.hour !== undefined ? ref : undefined;
}

function finishHour(ref: TimeRef, marker: string | undefined): void {
  if (ref.hour === undefined) return;
  if (ref.hour <= 12) ref.hour = to24(ref.hour, marker, ref.part);
  if (!ref.part) ref.part = partOfHour(ref.hour);
}

/** A correction wins only when both sides contain a time, so a filler "nahi" leaves the value alone. */
export function parseTime(english: string): TimeRef | undefined {
  const marker = /(?:\b(?:nahi|nahin|nai|no)\b|नहीं|नही|ना)/iu;
  const matches = [...english.matchAll(new RegExp(marker.source, marker.flags + 'g'))];
  if (matches.length) {
    const parts: string[] = [];
    let from = 0;
    for (const split of matches) {
      parts.push(english.slice(from, split.index));
      from = split.index + split[0].length;
    }
    parts.push(english.slice(from));
    let previous = parseTimeBase(parts[0]);
    let corrected: TimeRef | undefined;
    for (let i = 1; i < parts.length; i++) {
      let current = parseTimeBase(parts[i]);
      if (!current || (current.hour === undefined && !current.part)) current = undefined;
      if (previous && current) corrected = current;
      if (current) previous = current;
    }
    if (corrected) return corrected;
  }
  return parseTimeBase(english);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "tomorrow 18:00", "after 18:00", "tomorrow morning", "17:30" */
export function formatTimeRef(r: TimeRef): string {
  const parts: string[] = [];
  if (r.day) parts.push(r.day);
  if (r.relation === 'after' || r.relation === 'before') parts.push(r.relation);
  if (r.hour !== undefined) parts.push(pad(r.hour) + ':' + pad(r.minute ?? 0));
  else if (r.part) parts.push(r.part);
  return parts.join(' ');
}

/** how well a heard time fits an offered one: 0 (no relation) to 1; negative when they clash */
export function timeFit(heard: TimeRef, offered: TimeRef): number {
  let score = 0;
  if (heard.day && offered.day) {
    if (heard.day !== offered.day && isRelative(heard.day) === isRelative(offered.day)) return -0.4;
    if (heard.day === offered.day) score += 0.45;
  }
  if (heard.hour !== undefined && offered.hour !== undefined) {
    if (heard.relation === 'after' && offered.hour >= heard.hour) score += 0.45;
    else if (offered.relation === 'after' && heard.hour >= offered.hour) score += 0.4;
    else if (heard.relation === 'before' && offered.hour <= heard.hour) score += 0.45;
    else if (heard.hour === offered.hour && (heard.minute ?? 0) === (offered.minute ?? 0)) score += 0.5;
    else if (heard.hour === offered.hour) score += 0.4;
    else return -0.4;
  } else {
    const hp = heard.part, op = offered.part ?? (offered.hour !== undefined ? partOfHour(offered.hour) : undefined);
    if (hp && op) {
      if (hp === op) score += 0.35;
      else return -0.3;
    }
  }
  return Math.min(1, score);
}

function isRelative(d: string): boolean {
  return d === 'today' || d === 'tomorrow' || d === 'day_after';
}

/** "the second one", "option two", "first" -> 1-based position */
export function parseOrdinal(english: string): number | undefined {
  const t = cleanEnglish(english);
  if (/\b(the last|last one|last option|last slot|last time|final one|latter)\b/.test(t)) return -1;
  for (const [w, n] of Object.entries(ORDINALS)) if (new RegExp('(?<![a-z0-9])' + w + '(?![a-z])').test(t)) return n;
  const m = /\b(option|number|plan|quote|choice|slot|no)\s+(\d|one|two|three|four|five)\b/.exec(t);
  if (m) return wordNum(m[2]);
  const bare = /^(?:the )?(one|two|three|1|2|3)(?: please)?$/.exec(t);
  if (bare) return wordNum(bare[1]);
  return undefined;
}

/** "the cheaper one" -> 'cheapest'; "the costlier one" -> 'costliest' */
export function parsePriceChoice(english: string): 'cheapest' | 'costliest' | undefined {
  const t = cleanEnglish(english);
  if (/\b(cheaper|cheapest|lower|lowest|less expensive|least expensive|cheap|sasta|kam wala|kammi|kammiya|low price|lower price)\b.{0,12}\b(one|option|plan|quote|wala|it)\b|\b(the )?(cheaper|cheapest|lowest|least expensive)\b/.test(t)) return 'cheapest';
  if (/\b(costlier|costliest|more expensive|most expensive|higher|highest|expensive one|bigger one|full cover one)\b/.test(t)) return 'costliest';
  return undefined;
}

/** a language the customer asks for; only with a request cue or in a very short reply */
export function parseLanguage(english: string, native = ''): LangCode | undefined {
  const t = cleanEnglish(english);
  const n = native.normalize('NFC');
  let found: LangCode | undefined;
  for (const [re, code] of LANGUAGE_NAMES) if (re.test(t) || re.test(n)) { found = code; break; }
  if (!found) return undefined;
  const words = t.split(' ').filter(Boolean).length;
  const cue = /\b(speak|talk|language|in|please|mein|me|la|le|il|pesunga|pesungal|bolo|boliye|baat|can|could|prefer|switch|change|only|continue)\b/.test(t) || /(ில்|ல|में)/u.test(n);
  return cue || words <= 3 ? found : undefined;
}

/** rupee amounts, including Hindi/Hinglish groups like "barah hazaar paanch sau" */
export function parseAmounts(text: string): number[] {
  const marker = /(?:\b(?:nahi|nahin|nai|no)\b|नहीं|नही|ना)/giu;
  const matches = [...text.matchAll(marker)];
  if (matches.length) {
    const parts: string[] = [];
    let from = 0;
    for (const split of matches) {
      parts.push(text.slice(from, split.index));
      from = split.index + split[0].length;
    }
    parts.push(text.slice(from));
    let previous = parseAmountsWithoutCorrection(parts[0]);
    let corrected: number[] | undefined;
    for (let i = 1; i < parts.length; i++) {
      let current = parseAmountsWithoutCorrection(parts[i]);
      // The first amount establishes the field; an unmarked number after its correction word is
      // the replacement amount. Local phone cues still suppress nearby phone digits.
      if (previous.length && !current.length) current = parseAmountsWithoutCorrection(parts[i] + ' rupees');
      if (previous.length && current.length) corrected = current;
      if (current.length) previous = current;
    }
    if (corrected) return corrected;
  }
  return parseAmountsWithoutCorrection(text);
}

/** Spoken phone digits, returned only to the caller for immediate normalization. */
export function parseSpokenPhoneDigits(text: string): string | undefined {
  const tokens = cleanEnglish(text).match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  const cue = tokens.findIndex((word) => PHONE_CUE.test(word));
  if (cue < 0) return undefined;
  const ignored = new Set(['number', 'is', 'my', 'the', 'please', 'and', 'mera', 'meri', 'ka', 'hai', 'मेरा', 'मेरी', 'का', 'है', 'नंबर', 'संख्या']);
  let started = false;
  let digits = '';
  for (let i = cue + 1; i < tokens.length; i++) {
    const word = tokens[i];
    if (/^\d+$/.test(word)) {
      digits += word;
      started = true;
      continue;
    }
    const digit = DIGIT_WORDS.get(word);
    if (digit !== undefined) {
      digits += String(digit);
      started = true;
      continue;
    }
    if (!started && ignored.has(word)) continue;
    if (started) break;
  }
  return digits || undefined;
}

/* ---------- a heard time as the script engine reads it ----------
   The script engine turns IntentData.time into a callback slot: "HH:MM" means the next such
   time (today, or tomorrow if it has passed), and an ISO time with +05:30 means that moment.
   So a time with a day ("tomorrow at 5") needs today's date, which the caller's clock gives. */

/** when only a part of the day is named, the time Ria offers back (the demo's own choices) */
const PART_TIME: Record<Part, [number, number]> = { morning: [10, 30], afternoon: [14, 0], evening: [18, 30], night: [20, 0] };
const IST_OFFSET_MIN = 330;

function istParts(d: Date): { y: number; mo: number; day: number; dow: number } {
  const t = new Date(d.getTime() + IST_OFFSET_MIN * 60000);
  return { y: t.getUTCFullYear(), mo: t.getUTCMonth(), day: t.getUTCDate(), dow: t.getUTCDay() };
}

/** "HH:MM" or "YYYY-MM-DDTHH:MM:00+05:30"; undefined when no clock time or part of day was heard */
export function resolveTime(r: TimeRef, now: Date): string | undefined {
  let h: number, m: number;
  if (r.hour !== undefined) { h = r.hour; m = r.minute ?? 0; }
  else if (r.part) [h, m] = PART_TIME[r.part];
  else return undefined;
  // "after six" is half past, "before five" half an hour before
  if (r.relation === 'after' && r.hour !== undefined) m += 30;
  if (r.relation === 'before' && r.hour !== undefined) m -= 30;
  h += Math.floor(m / 60); m = ((m % 60) + 60) % 60;
  if (h < 0 || h > 23) return undefined;
  const hm = pad(h) + ':' + pad(m);
  let addDays = 0;
  if (r.day === 'tomorrow') addDays = 1;
  else if (r.day === 'day_after') addDays = 2;
  else if (r.day && r.day !== 'today') {
    const target = WEEKDAYS.indexOf(r.day);
    const today = istParts(now).dow;
    addDays = ((target - today + 7) % 7) || 7;
  }
  if (!addDays) return hm;
  const p = istParts(now);
  const d = new Date(Date.UTC(p.y, p.mo, p.day + addDays));
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate()) + 'T' + hm + ':00+05:30';
}
