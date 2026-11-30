/* The strict reading of rupee amounts from a renewal list. */
import { grp } from '../format.js';

export type RupeeReading = { ok: true; value: number; paise: boolean } | { ok: false; err: string };

/** A rupee amount, strictly: digits with optional commas, up to 2 decimals, an optional Rs/INR/₹ in
    front and /- behind. Paise are rounded to the rupee and reported. */
export function parseRupees(raw: unknown, min?: number, max?: number): RupeeReading {
  const s = String(raw ?? '').trim();
  if (!s) return { ok: false, err: 'blank' };
  const t = s.replace(/^(rs\.?|inr|₹)\s*/i, '').replace(/\s+/g, '').replace(/\/-$/, '');
  if (/^[-(]/.test(t)) return { ok: false, err: 'negative' };
  if (/^[\d.,]*\d[eE][+-]?\d+$/.test(t)) return { ok: false, err: 'written as ' + s + ' (scientific notation)' };
  if (!/^\d[\d,]*(\.\d+)?$/.test(t)) return { ok: false, err: 'not a number (' + s.slice(0, 20) + ')' };
  const parts = t.replace(/,/g, '').split('.');
  if (parts[0].replace(/^0+(?=\d)/, '').length > 8) return { ok: false, err: 'too long (' + parts[0].length + ' digits)' };
  if (parts[1] && parts[1].length > 2) return { ok: false, err: 'has more than 2 decimal places (' + s.slice(0, 20) + ')' };
  const v = Number(parts[0] + (parts[1] ? '.' + parts[1] : ''));
  if (!Number.isFinite(v)) return { ok: false, err: 'not a number' };
  if (min != null && v < min) return { ok: false, err: 'below ₹' + grp(min) + ' (' + s.slice(0, 20) + ')' };
  if (max != null && v > max) return { ok: false, err: 'above ₹' + grp(max) + ' (' + s.slice(0, 20) + ')' };
  const r = Math.round(v);
  return { ok: true, value: r, paise: r !== v };
}
