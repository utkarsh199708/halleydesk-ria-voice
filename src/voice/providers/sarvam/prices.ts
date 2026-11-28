/* Sarvam pay-as-you-go list prices in rupees, excluding GST, as published on
   docs.sarvam.ai/api/getting-started/pricing and measured on a real account on 22 November
   2026. Used by the tools to say what a run will cost before it spends anything. The product's
   own cost figures come from measured usage and the broker's plan, not from this table. */
export const SARVAM_PRICES_NOV_2026 = {
  ttsPer1000Chars: { 'bulbul:v3': 3, 'bulbul:v4-flash': 2 } as Record<string, number>,
  sttPerMinute: 0.49,
  /** sarvam-105b and sarvam-105b-conversations, introductory pricing to the end of 2026 */
  chatPerMillionTokens: { input: 10, output: 25 },
} as const;

export function ttsCost(chars: number, model: string): number {
  return (chars / 1000) * (SARVAM_PRICES_NOV_2026.ttsPer1000Chars[model] ?? 3);
}
export function sttCost(seconds: number): number {
  return (seconds / 60) * SARVAM_PRICES_NOV_2026.sttPerMinute;
}
export function chatCost(inputTokens: number, outputTokens: number): number {
  const p = SARVAM_PRICES_NOV_2026.chatPerMillionTokens;
  return (inputTokens * p.input + outputTokens * p.output) / 1e6;
}
/** rough token count for an estimate: about four characters a token for English */
export function roughTokens(text: string): number {
  return Math.ceil(text.length / 4);
}
