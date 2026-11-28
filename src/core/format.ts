/* Formatting for screens, files and messages: Indian digit grouping, rupees, dates and clock times.
   Dates and times are read in India time (see time.ts); nothing here looks at the machine's zone. */
import { istParts, IST_OFFSET_MIN } from './time.js';

export const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;
export const MONL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;
export const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

/** Indian digit grouping: 144170 -> '1,44,170'. Rounds to whole numbers. */
export function grp(n: number): string {
  const r = Math.round(Number(n) || 0);
  const neg = r < 0;
  const s = String(Math.abs(r));
  let last3 = s.slice(-3);
  let rest = s.slice(0, -3);
  if (rest) { last3 = ',' + last3; rest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ','); }
  return (neg ? '-' : '') + rest + last3;
}
/** '₹1,44,170' */
export function inr(n: number): string { return '₹' + grp(n); }

/** '4:05 PM' */
export function fmtTime(h: number, m: number): string {
  const ap = h >= 12 ? 'PM' : 'AM';
  const hh = ((h + 11) % 12) + 1;
  return hh + ':' + String(m).padStart(2, '0') + ' ' + ap;
}
/** a moment's India clock time: '4:05 PM' */
export function fmtClock(at: Date | string | number): string { const p = istParts(at); return fmtTime(p.h, p.mi); }

/** A calendar day: an India date 'YYYY-MM-DD', or a moment read in India time. */
type DayLike = Date | string | number;
function dayParts(d: DayLike): { y: number; mo: number; d: number; dow: number } {
  if (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)) {
    const [y, mo, dd] = d.split('-').map(Number);
    const dow = new Date(Date.UTC(y, mo - 1, dd)).getUTCDay();
    return { y, mo: mo - 1, d: dd, dow };
  }
  const p = istParts(d);
  return { y: p.y, mo: p.mo, d: p.d, dow: p.dow };
}
/** '21 Nov 2026' */
export function fmtDate(d: DayLike): string { const p = dayParts(d); return p.d + ' ' + MON[p.mo] + ' ' + p.y; }
/** '21 Nov' */
export function fmtShort(d: DayLike): string { const p = dayParts(d); return p.d + ' ' + MON[p.mo]; }
/** 'Mon 23 Nov' */
export function fmtDayShort(d: DayLike): string { const p = dayParts(d); return DOW[p.dow] + ' ' + p.d + ' ' + MON[p.mo]; }
/** '21 Nov 2026, 4:05 PM IST' */
export function istLong(at: Date | string | number): string {
  const p = istParts(at);
  return p.d + ' ' + MON[p.mo] + ' ' + p.y + ', ' + fmtTime(p.h, p.mi) + ' ' + tzLabel();
}
/** India time is the only zone the product shows */
export function tzLabel(offsetMin: number = IST_OFFSET_MIN): string { return offsetMin === 330 ? 'IST' : 'UTC' + offsetText(offsetMin); }
/** '+05:30' */
export function offsetText(offsetMin: number = IST_OFFSET_MIN): string {
  const a = Math.abs(offsetMin);
  return (offsetMin < 0 ? '-' : '+') + String(Math.floor(a / 60)).padStart(2, '0') + ':' + String(a % 60).padStart(2, '0');
}

/** 'Deepa Rani' -> 'DR' */
export function initials(name: string): string {
  return String(name || '').trim().split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
}
export function lowerFirst(t: string): string { const s = String(t || ''); return s.charAt(0).toLowerCase() + s.slice(1); }
/** call length: 161 -> '2:41' */
export function mmss(secs: number): string { const s = Math.max(0, Math.round(secs || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
/** a slot inside a sentence: 'today, 6:30 PM', 'tomorrow, 11:00 AM', 'on Mon 23 Nov, 10:30 AM' */
export function slotWords(sl: { day: number; en: string } | null | undefined): string {
  return !sl ? '' : sl.day <= 1 ? lowerFirst(sl.en) : 'on ' + sl.en;
}
/** a script line as written in the transcript: digit markers removed ('[[d:2291]]' -> '2291') */
export function displayText(text: string): string { return String(text).replace(/\[\[d:([^\]]+)\]\]/g, '$1'); }
/** '1:30 PM' style clock, or '10 AM' when on the hour (calling-window words) */
export function fmtHourShort(mins: number): string { return fmtTime(Math.floor(mins / 60), mins % 60).replace(':00', ''); }

/* ---------- Codes ---------- */
/** a small stable hash of a string (demo hashNum): the same input always gives the same number */
export function hashNum(str: string): number {
  let h = 7;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return h;
}
/** the six-character payment link code of a policy (demo linkCode); a later link on the same policy uses
    linkCode(policyNo + '#2') and so on */
export function linkCode(seed: string): string {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let h = hashNum('pay' + seed), c = '';
  for (let i = 0; i < 6; i++) { c += A[h % A.length]; h = Math.floor(h / A.length) + 97 * (i + 1); }
  return c;
}
