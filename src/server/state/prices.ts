/* Provider list prices used to price each call's measured usage on the Dashboard.

   These are the published or measured prices of 22 November 2026 (docs/COSTS-AND-PRICING.md),
   before GST. They price what a call actually used (telephony seconds, speech-to-text seconds,
   characters synthesized, model calls); they are never used as a stand-in for usage. The
   carrier's own rate is not known until the broker's carrier account is set up, so telephony
   is priced at the upper end of the published Vobiz and Plivo rates, and the source line says
   so beside the figure. */
import type { PriceTable } from '../../core/dashboard/index.js';

export const LIST_PRICES: PriceTable = {
  telephonyPerMinute: 0.65,
  sttPerMinute: 0.49,
  ttsPer1000Chars: 3,
  llmPerCall: 0.05,
  source: 'list prices of 22 Nov 2026 before GST (speech to text ₹0.49 a minute, voice ₹3 per 1,000 characters, telephony at the upper published carrier rate of ₹0.65 a minute until your carrier\'s rate is known)',
};
