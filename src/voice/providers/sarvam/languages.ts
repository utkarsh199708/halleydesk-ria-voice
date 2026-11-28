/* Language codes as Sarvam names them. The product uses ISO 639 base codes ('ta', 'or');
   Sarvam uses BCP-47 with -IN and calls Odia 'od'. These lists are the provider's own
   (docs.sarvam.ai, 22 November 2026), not a statement of what Ria speaks: that is decided by
   the language packs. */
import type { LangCode } from '../../../core/kernel.js';

/** Bulbul v3 and v4-flash: 11 languages */
export const SARVAM_TTS_LANGS: readonly string[] = ['en', 'hi', 'bn', 'gu', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te'];

/** Saaras v4: 22 Indian languages and English */
export const SARVAM_STT_LANGS: readonly string[] = [
  'en', 'hi', 'bn', 'kn', 'ml', 'mr', 'or', 'pa', 'ta', 'te', 'gu', 'as', 'ur', 'ne', 'kok', 'ks', 'sd', 'sa', 'sat', 'mni', 'brx', 'mai', 'doi',
];

export function base(lang: LangCode): string {
  return lang.toLowerCase().split(/[-_]/)[0];
}

export function toSarvamCode(lang: LangCode): string {
  const b = base(lang);
  return (b === 'or' ? 'od' : b) + '-IN';
}

/** 'ta-IN' -> 'ta', 'od-IN' -> 'or'; undefined for anything unrecognised */
export function fromSarvamCode(code: string | null | undefined): LangCode | undefined {
  if (!code) return undefined;
  const m = /^([a-z]{2,3})(?:-[A-Za-z]{2})?$/.exec(code.trim());
  if (!m) return undefined;
  return m[1] === 'od' ? 'or' : m[1];
}
