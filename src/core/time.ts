/* India time. Every helper takes the moment it works on as an argument (the core never reads the clock) and
   reads it in India time (UTC+05:30) whatever zone the machine is in. Calendar days are 'YYYY-MM-DD' strings. */
import type { CallbackSlot, CallingWindow, Rules } from './types.js';
import { DOW, fmtShort, fmtTime, lowerFirst, MON, offsetText } from './format.js';

export const IST_OFFSET_MIN = 330;
const DAY_MS = 86_400_000;

function ms(at: Date | string | number): number {
  const v = at instanceof Date ? at.getTime() : typeof at === 'number' ? at : Date.parse(at);
  if (!Number.isFinite(v)) throw new RangeError('Not a valid time: ' + String(at));
  return v;
}
const pad = (n: number): string => String(n).padStart(2, '0');

export interface IstParts { y: number; mo: number; d: number; h: number; mi: number; s: number; dow: number }
/** wall clock in India: month is 0-based, dow 0 = Sunday */
export function istParts(at: Date | string | number, offsetMin: number = IST_OFFSET_MIN): IstParts {
  const z = new Date(ms(at) + offsetMin * 60_000);
  return { y: z.getUTCFullYear(), mo: z.getUTCMonth(), d: z.getUTCDate(), h: z.getUTCHours(), mi: z.getUTCMinutes(), s: z.getUTCSeconds(), dow: z.getUTCDay() };
}
/** '2026-11-22T16:05:09+05:30' */
export function istIso(at: Date | string | number, offsetMin: number = IST_OFFSET_MIN): string {
  const p = istParts(at, offsetMin);
  return p.y + '-' + pad(p.mo + 1) + '-' + pad(p.d) + 'T' + pad(p.h) + ':' + pad(p.mi) + ':' + pad(p.s) + offsetText(offsetMin);
}
/** the India calendar day of a moment: '2026-11-22' */
export function istDate(at: Date | string | number, offsetMin: number = IST_OFFSET_MIN): string {
  const p = istParts(at, offsetMin);
  return p.y + '-' + pad(p.mo + 1) + '-' + pad(p.d);
}
/** minutes since India midnight */
export function istMins(at: Date | string | number, offsetMin: number = IST_OFFSET_MIN): number {
  const p = istParts(at, offsetMin);
  return p.h * 60 + p.mi;
}
function dateUtcMs(date: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!m) throw new RangeError('Not a calendar date: ' + date);
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
/** the moment of an India date and clock (minutes since midnight) */
export function istMoment(date: string, mins: number, offsetMin: number = IST_OFFSET_MIN): Date {
  return new Date(dateUtcMs(date) + mins * 60_000 - offsetMin * 60_000);
}
/** ISO time of an India date and clock: istAt('2026-11-22', 990) -> '2026-11-22T16:30:00+05:30' */
export function istAt(date: string, mins: number, offsetMin: number = IST_OFFSET_MIN): string {
  return istIso(istMoment(date, mins, offsetMin), offsetMin);
}
/** calendar arithmetic on India dates */
export function addDays(date: string, n: number): string {
  const d = new Date(dateUtcMs(date) + n * DAY_MS);
  return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
}
/** whole days from a to b (b later is positive) */
export function diffDays(a: string, b: string): number { return Math.round((dateUtcMs(b) - dateUtcMs(a)) / DAY_MS); }
/** days from today (India) to a date: 0 today, 1 tomorrow, negative when past */
export function daysUntil(now: Date, date: string): number { return diffDays(istDate(now), date); }
/** 'YYYY-MM-DD' plus whole years, keeping the day (29 Feb becomes 28 Feb) */
export function addYears(date: string, n: number): string {
  const [y, mo, d] = date.split('-').map(Number);
  const last = new Date(Date.UTC(y + n, mo, 0)).getUTCDate();
  return (y + n) + '-' + pad(mo) + '-' + pad(Math.min(d, last));
}

/** 'Today', 'Yesterday', 'Tomorrow' or '20 Nov' for a moment or date, as seen on the day of now */
export function dayWords(at: Date | string, now: Date): string {
  const day = typeof at === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(at) ? at : istDate(at);
  const n = diffDays(istDate(now), day);
  return n === 0 ? 'Today' : n === -1 ? 'Yesterday' : n === 1 ? 'Tomorrow' : fmtShort(day);
}
/** inside a sentence, for a day n days ago: 'today', 'yesterday', 'on 20 Nov' */
export function agoWords(daysAgo: number, now: Date): string {
  return daysAgo <= 0 ? 'today' : daysAgo === 1 ? 'yesterday' : 'on ' + fmtShort(addDays(istDate(now), -daysAgo));
}

/** What a moment looks like everywhere it is shown (demo istStamp). */
export interface Stamp { at: string; time: string; date: string; when: string; label: string; text: string }
export function stamp(now: Date): Stamp {
  const p = istParts(now);
  const time = fmtTime(p.h, p.mi);
  const date = istDate(now);
  return { at: istIso(now), time, date, when: 'today, ' + time, label: 'Today, ' + time, text: p.d + ' ' + MON[p.mo] + ' ' + p.y + ', ' + time + ' IST' };
}

/* ---------- Calling hours ---------- */
/** '10:00' -> 600 */
export function parseHM(s: string): number {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s).trim());
  if (!m) throw new RangeError('Not a clock time: ' + s);
  return Number(m[1]) * 60 + Number(m[2]);
}
/** the legal outer limit: no window may open before 9 AM or close after 9 PM India time */
export const LEGAL_WINDOW = { start: 9 * 60, end: 21 * 60 } as const;
/** The window in minutes after India midnight, clamped to the legal 9 AM to 9 PM; null when the stored window
    cannot be read or is empty. Always India time: the stored offset is not trusted, because a wrong one would move
    calls outside the legal hours. */
export function windowMins(w: Partial<CallingWindow> | null | undefined): { s: number; e: number } | null {
  try {
    if (!w || typeof w.start !== 'string' || typeof w.end !== 'string') return null;
    const s = Math.max(parseHM(w.start), LEGAL_WINDOW.start), e = Math.min(parseHM(w.end), LEGAL_WINDOW.end);
    return s < e ? { s, e } : null;
  } catch {
    return null;
  }
}
/** start inclusive, end exclusive, and never outside 9 AM to 9 PM India time whatever the rules say; a window that
    cannot be read is closed */
export function inCallingWindow(now: Date, w: CallingWindow): boolean {
  const win = windowMins(w);
  if (!win) return false;
  const n = istMins(now, IST_OFFSET_MIN);
  return n >= win.s && n < win.e;
}
/** '10 AM to 7 PM IST' */
export function windowLabel(w: CallingWindow): string {
  const f = (x: number): string => fmtTime(Math.floor(x / 60), x % 60).replace(':00', '');
  const win = windowMins(w);
  return win ? f(win.s) + ' to ' + f(win.e) + ' IST' : 'none: the calling hours in Rules cannot be read';
}
/** the next moment calls may be made: now when inside the window, else the next opening */
export function nextWindowOpen(now: Date, w: CallingWindow): Date {
  if (inCallingWindow(now, w)) return now;
  // a window that cannot be read never opens; the next legal opening is returned and the dialler refuses it then
  const s = windowMins(w)?.s ?? LEGAL_WINDOW.start;
  const today = istDate(now);
  const open = istMoment(today, s);
  return open.getTime() > now.getTime() ? open : istMoment(addDays(today, 1), s);
}

/* ---------- Callback slots (demo buildSlots / slotObj) ---------- */
/** a slot `day` India days after now's day, at `mins` past midnight */
export function slotAt(now: Date, day: number, mins: number): CallbackSlot {
  const date = addDays(istDate(now), day);
  const h = Math.floor(mins / 60), m = mins % 60;
  const dow = new Date(dateUtcMs(date)).getUTCDay();
  const dayEn = day === 0 ? 'Today' : day === 1 ? 'Tomorrow' : DOW[dow] + ' ' + fmtShort(date);
  return { at: istAt(date, mins), date, day, h, m, en: dayEn + ', ' + fmtTime(h, m) };
}
/** up to three times to offer: two hours from now on the half hour if still inside today's window, then
    tomorrow 11:00 and 4:30 PM, the day after 10:30 and 5 PM, keeping those inside the window */
export function buildSlots(now: Date, rules: Pick<Rules, 'callingWindow'>): CallbackSlot[] {
  const w0 = parseHM(rules.callingWindow.start), w1 = parseHM(rules.callingWindow.end);
  const n = istMins(now);
  const out: Array<[number, number]> = [];
  const t = Math.ceil((n + 120) / 30) * 30;
  if (t >= w0 && t <= w1 - 30) out.push([0, t]);
  const cands: Array<[number, number]> = [[1, 11 * 60], [1, 16 * 60 + 30], [2, 10 * 60 + 30], [2, 17 * 60]];
  for (const c of cands) if (c[1] >= w0 && c[1] <= w1 - 30) out.push(c);
  if (!out.length) out.push([1, w0 + 60]);
  return out.slice(0, 3).map(([d, m]) => slotAt(now, d, m));
}
/** "call after 6 pm": 6:30 PM (or half an hour before the window closes), today if there is still time */
export function eveningSlot(now: Date, rules: Pick<Rules, 'callingWindow'>): CallbackSlot {
  const w1 = parseHM(rules.callingWindow.end);
  const want = Math.min(18 * 60 + 30, w1 - 30);
  return slotAt(now, istMins(now) < want - 15 ? 0 : 1, want);
}
/** "tomorrow morning": 10:30 AM, or the window's opening if later */
export function morningSlot(now: Date, rules: Pick<Rules, 'callingWindow'>): CallbackSlot {
  return slotAt(now, 1, Math.max(parseHM(rules.callingWindow.start), 10 * 60 + 30));
}
/** A time the customer named, as a slot: an ISO time, or 'HH:MM' meaning the next such time. Null when it is
    in the past or outside the calling window. */
export function slotFromTime(now: Date, time: string, rules: Pick<Rules, 'callingWindow'>): CallbackSlot | null {
  const w0 = parseHM(rules.callingWindow.start), w1 = parseHM(rules.callingWindow.end);
  let date: string, mins: number;
  const hm = /^(\d{1,2}):(\d{2})$/.exec(time.trim());
  if (hm) {
    mins = Number(hm[1]) * 60 + Number(hm[2]);
    date = istDate(now);
    if (mins <= istMins(now)) date = addDays(date, 1);
  } else {
    const v = Date.parse(time);
    if (!Number.isFinite(v)) return null;
    date = istDate(v); mins = istMins(v);
    if (v <= now.getTime()) return null;
  }
  if (mins < Math.max(w0, LEGAL_WINDOW.start) || mins > Math.min(w1, LEGAL_WINDOW.end) - 30) return null;
  return slotAt(now, diffDays(istDate(now), date), mins);
}
/** 'today, 6:30 PM' style words for a slot are in format.ts (slotWords); this one is the lower-case day */
export function slotDayWords(sl: CallbackSlot): string { return lowerFirst(sl.en.split(',')[0]); }

/* ---------- Call ids ---------- */
/** a call id that stays the same however a list is sorted: 'C-' + India date and time + last five digits of the policy */
export function callIdFor(at: Date | string | number, policyNo: string, taken: readonly string[] = []): string {
  const p = istParts(at);
  const tail = String(policyNo || '').replace(/\D/g, '').slice(-5) || 'X';
  const id = 'C-' + String(p.y).slice(2) + pad(p.mo + 1) + pad(p.d) + '-' + pad(p.h) + pad(p.mi) + '-' + tail;
  let out = id, n = 1;
  while (taken.includes(out)) out = id + '-' + (++n);
  return out;
}
