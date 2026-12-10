/* Reading a preferred-language cell. This is only a table of how people write language names
   in a renewal list; which languages Ria can speak is decided by the language packs and the
   enabled list in Rules, which the caller passes in. */
import type { LangCode } from '../kernel.js';

/** ISO 639-1 code to the names a list may use for it (English name, short forms, own script). Hinglish has no
    ISO code; 'hg' is unassigned and is the product's code for it. */
const NAMES: Record<string, string[]> = {
  en: ['english', 'eng'],
  hi: ['hindi', 'hin', 'हिन्दी', 'हिंदी'],
  hg: ['hinglish', 'hindi english', 'hindi-english', 'hing', 'hinglish (hindi + english)'],
  ta: ['tamil', 'tam', 'தமிழ்', 'தமிழ'],
  te: ['telugu', 'tel', 'తెలుగు'],
  kn: ['kannada', 'kan', 'ಕನ್ನಡ'],
  ml: ['malayalam', 'mal', 'മലയാളം'],
  mr: ['marathi', 'mar', 'मराठी'],
  bn: ['bengali', 'bangla', 'ben', 'বাংলা'],
  gu: ['gujarati', 'guj', 'ગુજરાતી'],
  pa: ['punjabi', 'panjabi', 'pan', 'ਪੰਜਾਬੀ'],
  or: ['odia', 'oriya', 'ori', 'ଓଡ଼ିଆ'],
  as: ['assamese', 'asm', 'অসমীয়া'],
  ur: ['urdu', 'urd', 'اردو'],
};

/** The English name of a language code, for messages ('Tamil'); the code itself when unknown. */
export function languageName(code: LangCode): string {
  const n = NAMES[code]?.[0];
  return n ? n.charAt(0).toUpperCase() + n.slice(1) : code;
}

/** The code a cell names, if any: 'Tamil', 'ta', 'TAM' and 'தமிழ்' all give 'ta'. */
export function languageCodeOf(raw: string, extraNames: Readonly<Record<LangCode, readonly string[]>> = {}): LangCode | null {
  const v = String(raw ?? '').normalize('NFC').trim();
  const k = v.toLowerCase();
  if (!v) return null;
  if (/^[a-z]{2}$/.test(k) && (NAMES[k] || extraNames[k])) return k;
  for (const table of [extraNames, NAMES]) {
    for (const [code, names] of Object.entries(table)) if (names.some((n) => n.normalize('NFC').toLowerCase() === k)) return code;
  }
  return null;
}

export interface LangReading { lang: LangCode; warn?: string }

/** A preferred-language cell against the languages Ria may speak. Blank is the default language; a
    language she cannot speak loads as the default, with a warning. */
export function readLanguage(raw: string, available: readonly LangCode[], fallback: LangCode, extraNames?: Readonly<Record<LangCode, readonly string[]>>): LangReading {
  const v = String(raw ?? '').normalize('NFC').trim();
  if (!v) return { lang: fallback };
  const code = languageCodeOf(v, extraNames);
  if (code && available.includes(code)) return { lang: code };
  return { lang: fallback, warn: 'Language "' + v.slice(0, 20) + '" is not a call language yet, so the call will be in ' + languageName(fallback) };
}
