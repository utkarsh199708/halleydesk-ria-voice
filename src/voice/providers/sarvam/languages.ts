/* Language codes as Sarvam names them. The product uses ISO 639 base codes ('ta', 'or');
   Sarvam uses BCP-47 with -IN and calls Odia 'od'. These lists are the provider's own
   (docs.sarvam.ai, 22 November 2026), not a statement of what Ria speaks: that is decided by
   the language packs.

   Hinglish ('hg', Hindi and English mixed, written in Roman letters) is not a language of its own to Sarvam: it is
   spoken and transcribed as Hindi (hi-IN). Its script lines reach Bulbul in their Devanagari spoken form
   (SpokenLine.speak, built from the pack's speech.speakLines; the transcript keeps the Roman text), as Sarvam's
   guidance asks for Hindi words; a prompted agent's own Roman words are sent as written. Speech to text uses the
   "codemix" mode for it (Hindi words in Devanagari, English words in Roman letters), which is what tells Hinglish from Hindi (see ../../nlu/detect-lang.ts, hindiOrHinglish). */
import type { LangCode } from '../../../core/kernel.js';

/** the product's codes Sarvam takes under another code */
const SARVAM_AS: Readonly<Record<string, string>> = { or: 'od', hg: 'hi' };

/** Bulbul v3 and v4-flash: 11 languages, and Hinglish spoken as Hindi */
export const SARVAM_TTS_LANGS: readonly string[] = ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te', 'hg'];

/** Saaras v4: 22 Indian languages and English, and Hinglish transcribed as Hindi */
export const SARVAM_STT_LANGS: readonly string[] = [
  'en', 'hi', 'hg', 'bn', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te', 'gu', 'as', 'ur', 'ne', 'kok', 'ks', 'sd', 'sa', 'sat', 'mni', 'brx', 'mai', 'doi',
];

export function base(lang: LangCode): string {
  return lang.toLowerCase().split(/[-_]/)[0];
}

/** 'ta' -> 'ta-IN', 'or' -> 'od-IN', 'hg' -> 'hi-IN' */
export function toSarvamCode(lang: LangCode): string {
  const b = base(lang);
  return (SARVAM_AS[b] ?? b) + '-IN';
}

/** 'ta-IN' -> 'ta', 'od-IN' -> 'or'; undefined for anything unrecognised */
export function fromSarvamCode(code: string | null | undefined): LangCode | undefined {
  if (!code) return undefined;
  const m = /^([a-z]{2,3})(?:-[A-Za-z]{2})?$/.exec(code.trim());
  if (!m) return undefined;
  return m[1] === 'od' ? 'or' : m[1];
}

export type NativeMode = 'transcribe' | 'translit' | 'codemix';

/** The mode of the request for the customer's own words. A call in or with Hinglish, or an agent that asks for it,
    uses "codemix", which is what tells Hinglish from Hindi; other Hindi "translit"; any other language its script. */
export function nativeMode(lang: LangCode | undefined, langs: readonly string[], asked?: 'transcribe' | 'codemix'): NativeMode {
  if (asked === 'codemix' || (lang !== undefined && base(lang) === 'hg') || langs.includes('hg')) return 'codemix';
  return lang !== undefined && base(lang) === 'hi' ? 'translit' : 'transcribe';
}
