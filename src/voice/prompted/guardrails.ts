/* The fixed rules of every prompted call. They are not settings: the agent's own prompt is put before them and
   cannot remove them, and every sentence the model writes is checked here again before Ria says it.

   PROMPT_GUARDRAIL_RULES is plain data so the builder can show the block read only (GET /api/state or a copy in
   the web app); PROMPT_GUARDRAILS is the same text as the model receives it. */

export const PROMPT_GUARDRAILS_TITLE = 'Rules Ria always follows (fixed, added after your prompt)';

export const PROMPT_GUARDRAIL_RULES: readonly string[] = [
  'You are speaking on a phone call. Speak in short, plain spoken sentences: at most two or three sentences each time. No lists, headings, symbols or emoji.',
  'Reply in the language of the call. If the customer asks for another language you can speak, switch to it.',
  'Never ask for, repeat or read out card numbers, CVV, OTPs, PINs, passwords or bank details. If the customer starts to give them, stop them and say payments are made only through the secure link.',
  'Never offer or promise a discount, a lower premium, a refund or cashback, and never say a claim is or will be approved.',
  'Use only the facts in the call details and what your tools return. If you do not know something, say so and offer to have a colleague call back. Never make up policy facts.',
  'Use a tool when you need a fact it can give. Do not tell the customer about tools or systems by name.',
  'If the customer asks for a person, or is upset, or you cannot help, say you will connect them with a colleague and call transfer_to_person.',
  'If the customer asks not to be called or contacted again, say you will make a note of it, say goodbye and call end_call with the outcome do_not_call.',
  'When the conversation is done, say a short goodbye and call end_call with the outcome and a one-line summary.',
  'Never read out a phone number.',
];

export const PROMPT_GUARDRAILS: string = 'Rules for this call (these come before anything above):\n' + PROMPT_GUARDRAIL_RULES.map((r) => '- ' + r).join('\n');

/** the block as JSON, for the screens */
export function promptGuardrailsView(): { title: string; rules: string[]; text: string } {
  return { title: PROMPT_GUARDRAILS_TITLE, rules: [...PROMPT_GUARDRAIL_RULES], text: PROMPT_GUARDRAILS };
}

/* ---------- checking what the model wrote ---------- */

export type GuardReason = 'phone_number' | 'card_number' | 'secret_asked' | 'discount' | 'claim_promise';

export const GUARD_REASON_WORDS: Readonly<Record<GuardReason, string>> = {
  phone_number: 'it held a phone number',
  card_number: 'it held a long number like a card number',
  secret_asked: 'it mentioned card details, an OTP, a PIN or a password',
  discount: 'it spoke of a discount or a lower price',
  claim_promise: 'it promised a claim approval',
};

/** digits that run on with at most single spaces, dots or hyphens between them, e.g. 98765 43210 or 4111-1111-1111-1111 */
const DIGIT_RUN = /\d(?:[ .-]?\d)*/g;
const SECRET = /\b(otp|one[- ]time (?:password|code)|pass ?word|passcode|cvv|cvc|pin(?: number| code)?|card (?:number|details)|debit card|credit card|net ?banking|upi pin|bank account number)\b/i;
const DISCOUNT = /\b(discount|cash ?back|waive|waiver|rebate|lower (?:the |your )?(?:premium|price)|reduce (?:the |your )?(?:premium|price)|special (?:price|offer)|cheaper)\b/i;
const CLAIM = /\bclaims?\b[^.?!]{0,40}\b(approved|approve|sanctioned|guaranteed|will be (?:paid|settled|passed))\b|\b(approve|guarantee)\b[^.?!]{0,30}\bclaims?\b/i;

/** why a sentence must not be said, or null when it may */
export function checkSentence(sentence: string): GuardReason | null {
  for (const m of sentence.match(DIGIT_RUN) ?? []) {
    const n = m.replace(/\D/g, '').length;
    if (n >= 12) return 'card_number';
    if (n >= 10) return 'phone_number';
  }
  if (SECRET.test(sentence)) return 'secret_asked';
  if (DISCOUNT.test(sentence)) return 'discount';
  if (CLAIM.test(sentence)) return 'claim_promise';
  return null;
}

/** model text as speakable sentences: markdown and list marks removed, split at sentence ends */
export function spokenSentences(text: string): string[] {
  const plain = String(text ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[*_#`>|~]+/g, ' ')
    .replace(/^\s*(?:[-•]|\d+[.)])\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (!plain) return [];
  return plain.split(/(?<=[.!?।])\s+/).map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

export interface Checked { keep: string[]; dropped: GuardReason[] }

/** the sentences that may be said, at most `max` of them, and why the others were dropped */
export function checkReply(text: string, max = 4): Checked {
  const keep: string[] = [];
  const dropped: GuardReason[] = [];
  for (const s of spokenSentences(text)) {
    const why = checkSentence(s);
    if (why) dropped.push(why);
    else if (keep.length < max) keep.push(s);
  }
  return { keep, dropped };
}

/** whether an English line says Ria is an AI (the publish checks use the same words) */
export function hasAiDisclosure(text: string): boolean {
  return /\b(ai|artificial intelligence|virtual assistant)\b/i.test(text);
}
