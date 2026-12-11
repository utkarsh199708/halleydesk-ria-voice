/* The ten objections Ria hears most on a renewal call and the approved answer to each (RR-261). Every
   answer is a script line from the language packs, so it is worded once, reviewed once, and said the same
   way every time; none presses. A second refusal closes the call politely (notInt, soldNo, the advisor
   "no"), and "do not call" is honoured at once. */
import type { LineKey } from '../langs/pack.js';

export interface Objection {
  id: string;
  /** what the customer says, in English (the understanding layer matches meaning, not these words) */
  examples: string[];
  /** the answer option the script engine takes for it */
  intent: string;
  /** the approved line(s) Ria answers with */
  lines: LineKey[];
}

export const OBJECTIONS: readonly Objection[] = [
  { id: 'price', examples: ['That is too high', 'Too expensive', 'Last year it was less'], intent: 'price', lines: ['price1', 'quote', 'priceAsk'] },
  { id: 'discount', examples: ['Can you give a discount?', 'Reduce the price'], intent: 'discount', lines: ['discount'] },
  { id: 'already_renewed', examples: ['I already renewed it', 'Done through my dealer'], intent: 'elsewhere', lines: ['else1'] },
  { id: 'busy', examples: ['I am busy right now', 'I am driving'], intent: 'busy', lines: ['later1'] },
  { id: 'call_later', examples: ['Call me tomorrow', 'Call back in the evening'], intent: 'later', lines: ['later1'] },
  { id: 'think_it_over', examples: ['Send me the details', 'Just send me the quotes'], intent: 'details', lines: ['sendDetails'] },
  { id: 'not_interested', examples: ['Not interested', 'I will renew it myself'], intent: 'notint', lines: ['confirmNotInt'] },
  { id: 'sold', examples: ['I sold that car', 'I do not have that bike anymore'], intent: 'sold', lines: ['sold1'] },
  { id: 'fraud', examples: ['Is this a fraud call?', 'How do I know this is genuine?'], intent: 'faq_fraud', lines: ['faqFraud'] },
  { id: 'annoyed', examples: ['You people keep calling me', 'This is so annoying'], intent: 'angry', lines: ['sorry'] },
];
