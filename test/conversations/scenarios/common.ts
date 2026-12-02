/* Sample customers and the short answer runs most calls share. */
import type { Scenario } from '../types.js';

/** English, Sedan, Insurer B, WhatsApp consent, two alternative quotes, 20% NCB, ends in 6 days */
export const SURESH = 'HD-MOT-2026-00101';
/** English, MPV, Insurer C, 50% NCB, ends in 10 days (a woman) */
export const REVATHI = 'HD-MOT-2026-00107';
/** English, motorcycle, no WhatsApp consent: links go by SMS */
export const ILAYA = 'HD-MOT-2026-00103';
/** English, hatchback, no NCB, ends in 14 days */
export const DINESH = 'HD-MOT-2026-00110';
/** prefers Hindi (Devanagari) */
export const RAJESH = 'HD-MOT-2026-00121';
/** prefers Hinglish (a woman) */
export const NEHA = 'HD-MOT-2026-00122';
/** prefers Hinglish */
export const AMIT = 'HD-MOT-2026-00123';
/** prefers Tamil (a woman) */
export const PRIYA = 'HD-MOT-2026-00102';
/** prefers Tamil */
export const KARTHIK = 'HD-MOT-2026-00105';

/** identity confirmed and a minute given: the next answer is to the renewal offer */
export const TO_OFFER_EN = ['Yes, speaking', 'Yes, go ahead'];
export const TO_OFFER_HG = ['Haan ji, main hi bol raha hoon', 'Haan boliye'];
export const TO_OFFER_HI = ['हाँ जी, मैं ही हूँ', 'हाँ, बोलिए'];
/** the end of a renewal by WhatsApp, from the offer */
export const RENEW_WA_EN = ['Yes, let us renew it', 'WhatsApp is fine'];
export const RENEW_WA_HG = ['Haan renew kar do', 'WhatsApp pe bhej do'];
export const RENEW_WA_HI = ['हाँ जी, रिन्यू कर दीजिए', 'व्हाट्सएप पर भेज दीजिए'];

/** the lines of a whole renewal, in order */
export const RENEWAL_LINES = ['open1', 'open2', 'confirmed', 'offer1', 'offer2', 'renew1', 'renew2', 'linkDone'];

export function S(s: Omit<Scenario, 'needs'> & { needs?: string[] }): Scenario {
  return { ...s, needs: s.needs ?? [] };
}
