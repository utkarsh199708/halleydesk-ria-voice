/* Values an intent can carry: a callback time or slot, a quote choice, a clock time, a language. */
import type { LangCode } from '../../core/kernel.js';
import { cleanEnglish } from './normalize.js';
import { HINDI_HOURS, LANGUAGE_NAMES, NUMBER_WORDS, ORDINALS, WEEKDAYS, WEEKDAY_SHORT } from './lexicon.js';

export type Part = 'morning' | 'afternoon' | 'evening' | 'night';
export interface TimeRef {
  day?: 'today' | 'tomorrow' | 'day_after' | (typeof WEEKDAYS)[number];
  hour?: number;   // 0-23
  minute?: number;
  part?: Part;
  relation?: 'at' | 'after' | 'before';
  /** "in an hour", "aadhe ghante baad": minutes from now */
  inMinutes?: number;
}

const NUM_WORD = '(?:' + Object.keys(NUMBER_WORDS).join('|') + ')';
const HOUR = '(\\d{1,2}|' + NUM_WORD + ')';
const MINUTE = '(?:[:. ](\\d{2})|\\s+(thirty|fifteen|forty-five|fortyfive|oh five|o five))';
const AMPM = '\\s*(am|pm|a m|p m|in the morning|in the evening|at night|in the afternoon|o clock|oclock|baje)?';

function wordNum(s: string | undefined): number | undefined {
  if (s === undefined) return undefined;
  if (/^\d+$/.test(s)) return Number(s);
  const k = s.replace(/\s+/g, '');
  if (k === 'ohfive' || k === 'ofive') return 5;
  return NUMBER_WORDS[s] ?? NUMBER_WORDS[k];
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

const HINDI_HOUR = '(\\d{1,2}|' + Object.keys(HINDI_HOURS).join('|') + ')';
const hindiHour = (w: string): string => String(/^\d+$/.test(w) ? Number(w) : HINDI_HOURS[w]);

/** Hinglish times in the order English puts them: "char baje" is "4 baje", "saadhe chaar" is "4:30",
    "5 baje ke baad" is "after 5 baje", "6 baje se pehle" is "before 6 baje" */
const HINDI_DAYS: Array<[RegExp, string]> = [
  [/\b(somvar|somvaar|somwar)\b/g, 'monday'], [/\b(mangalvar|mangalvaar|mangalwar)\b/g, 'tuesday'], [/\b(budhvar|budhvaar|budhwar)\b/g, 'wednesday'],
  [/\b(guruvar|guruvaar|guruwar|brihaspativar|veervar|virvar)\b/g, 'thursday'], [/\b(shukravar|shukravaar|shukrawar)\b/g, 'friday'],
  [/\b(shanivar|shanivaar|shaniwar)\b/g, 'saturday'], [/\b(ravivar|ravivaar|raviwar|itvar|itwar|itvaar|etwar)\b/g, 'sunday'],
  [/\b(this |is |coming )?weekend\b/g, 'saturday'],
];

/** Hinglish ways of saying an hour and its fraction ("dedh" 1:30, "dhai" 2:30, "paune paanch" 4:45), and
    "after lunch" / "office ke baad" as a part of the day */
function hinglishTimes(t: string): string {
  for (const [re, d] of HINDI_DAYS) t = t.replace(re, d);
  return t
    .replace(/\b(?:dedh|derh|dedh)\b(\s+baje)?/g, '1:30 baje').replace(/\b(?:dhai|dhaai|adhai|dhayi)\b(\s+baje)?/g, '2:30 baje')
    .replace(new RegExp('\\bpaune\\s+' + HINDI_HOUR + '\\b(\\s+baje)?', 'g'), (_m, h: string) => { const n = Number(hindiHour(h)); return (n === 1 ? 12 : n - 1) + ':45 baje'; })
    .replace(/\b(lunch|khana|khane|dinner|breakfast|nashta|nashte|office|kaam|work|college|school|class|pooja|puja) (?:ke |k )?(?:baad|bad)\b/g, 'after $1')
    .replace(/\b(\d{1,2}(?::\d{2})?) (?:ke |k )?(?:baad|bad)\b/g, 'after $1').replace(/\b(\d{1,2}(?::\d{2})?) se pehle\b/g, 'before $1')
    .replace(/\b(\d{1,2}(?::\d{2})?) (?:baje )?(?:ke )?(?:aas ?paas|around)\b/g, 'around $1')
    .replace(new RegExp('\\b(?:saadhe|sadhe|sadhe|saade)\\s+' + HINDI_HOUR + '\\b(\\s+baje)?', 'g'), (_m, h: string) => hindiHour(h) + ':30 baje')
    .replace(new RegExp('\\bsawa\\s+' + HINDI_HOUR + '\\b(\\s+baje)?', 'g'), (_m, h: string) => hindiHour(h) + ':15 baje')
    .replace(new RegExp('\\b' + HINDI_HOUR + '\\s+baje\\b', 'g'), (_m, h: string) => hindiHour(h) + ' baje')
    .replace(/\b(\d{1,2}(?::\d{2})?) baje (?:ke )?baad\b/g, 'after $1 baje')
    .replace(/\b(\d{1,2}(?::\d{2})?) baje se pehle\b/g, 'before $1 baje');
}

export function parseTime(english: string): TimeRef | undefined {
  const t = hinglishTimes(cleanEnglish(english));
  const ref: TimeRef = {};
  if (/\bday after tomorrow\b|\bparso\b|\bparson\b|\bnaalai marunaal\b|\bnalai marunal\b/.test(t)) ref.day = 'day_after';
  else if (/\b(tomorrow|naalaikku|nalaikku|naalai|kal)\b/.test(t)) ref.day = 'tomorrow';
  else if (/\b(today|tonight|aaj|indru|inniki|innaikku|this evening|this afternoon|this morning)\b/.test(t)) ref.day = 'today';
  else {
    for (const d of WEEKDAYS) if (new RegExp('\\b' + d + '\\b').test(t)) { ref.day = d; break; }
    if (!ref.day) for (const [s, d] of Object.entries(WEEKDAY_SHORT)) if (new RegExp('\\b' + s + '\\b').test(t)) { ref.day = d; break; }
  }
  if (/\b(morning|subah|subha|subeh|savere|savera|sawere|kaalai|kalai|first half|breakfast|nashta|nashte)\b/.test(t)) ref.part = 'morning';
  else if (/\b(afternoon|dopahar|dopehar|dupahar|dupehar|madhiyam|lunch|second half)\b/.test(t)) ref.part = 'afternoon';
  else if (/\b(evening|shaam|sham|saayangalam|sayankalam|saayankaalam|maalai)\b|\bafter (office|work|kaam|college)\b/.test(t)) ref.part = 'evening';
  else if (/\b(night|tonight|raat|iravu|dinner)\b/.test(t)) ref.part = 'night';
  if (/\b(noon|midday)\b/.test(t) && !/\bafternoon\b/.test(t)) { ref.hour = 12; ref.minute = 0; }
  const rel = relativeMinutes(t);
  if (rel !== undefined) { ref.inMinutes = rel; return ref; }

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

/** "in an hour", "after 2 hours", "aadhe ghante baad", "20 minute mein" -> minutes from now */
function relativeMinutes(t: string): number | undefined {
  const n = (w: string): number | undefined => (/^\d+$/.test(w) ? Number(w) : NUMBER_WORDS[w] ?? HINDI_HOURS[w] ?? ({ an: 1, a: 1, ek: 1, half: 0.5, aadha: 0.5, aadhe: 0.5, aadhi: 0.5, dedh: 1.5, dhai: 2.5, couple: 2 } as Record<string, number>)[w]);
  if (/\b(half an hour|half hour|aadhe ghante|aadha ghanta|adhe ghante|aadhe ghante mein)\b/.test(t)) return 30;
  let m = /\b(?:in|after|within)\s+(?:about\s+)?(an|a|one|two|three|couple of|\d{1,2}|half)\s+(hours?|hrs?|minutes?|mins?)\b/.exec(t);
  if (m) { const k = n(m[1].replace('couple of', 'couple')); if (k !== undefined) return Math.round(k * (/^h/.test(m[2]) ? 60 : 1)); }
  m = /\b(\d{1,2}|ek|do|teen|char|chaar|paanch|das|pandrah|bees|tees|dedh|dhai)\s+(ghante|ghanta|ghanto|minute|minutes|min|mint)\s+(?:mein|me|main|baad|bad|ke baad|tak|later)\b/.exec(t);
  if (m) {
    const extra: Record<string, number> = { pandrah: 15, bees: 20, tees: 30 };
    const k = n(m[1]) ?? extra[m[1]];
    if (k !== undefined) return Math.round(k * (/^gh/.test(m[2]) ? 60 : 1));
  }
  m = /\b(\d{1,2}|an|a|one|two|half)\s+(hours?|minutes?|mins?)\s+(?:later|from now)\b/.exec(t);
  if (m) { const k = n(m[1]); if (k !== undefined) return Math.round(k * (/^h/.test(m[2]) ? 60 : 1)); }
  return undefined;
}

function finishHour(ref: TimeRef, marker: string | undefined): void {
  if (ref.hour === undefined) return;
  if (ref.hour <= 12) ref.hour = to24(ref.hour, marker, ref.part);
  if (!ref.part) ref.part = partOfHour(ref.hour);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** "tomorrow 18:00", "after 18:00", "tomorrow morning", "17:30" */
export function formatTimeRef(r: TimeRef): string {
  if (r.inMinutes !== undefined) return 'in ' + r.inMinutes + ' min';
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

/** rupee amounts in a text: ₹16,600, Rs 16600, 16,600 rupees */
export function parseAmounts(text: string): number[] {
  const out: number[] = [];
  const re = /(?:₹|rs\.?|inr)\s*(\d[\d,]*)|(\d[\d,]*)\s*(?:rupees|rs\b)/gi;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const v = Number((m[1] ?? m[2]).replace(/,/g, ''));
    if (Number.isFinite(v) && v > 0) out.push(v);
  }
  return out;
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
  if (r.inMinutes !== undefined) {
    // a few minutes from now, rounded up to five; past midnight it is a moment on the next day
    const at = new Date(Math.ceil((now.getTime() + r.inMinutes * 60000) / 300000) * 300000);
    const t = new Date(at.getTime() + IST_OFFSET_MIN * 60000);
    const hm = pad(t.getUTCHours()) + ':' + pad(t.getUTCMinutes());
    if (istParts(at).day === istParts(now).day) return hm;
    return t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()) + 'T' + hm + ':00+05:30';
  }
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
