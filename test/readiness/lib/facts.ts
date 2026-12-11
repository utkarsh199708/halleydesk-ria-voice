/* Checks on what Ria said: no fact that is not in the policy, no promise she cannot keep (RR-320). */
import type { SpokenLine } from '../../../src/core/kernel.js';
import type { Policy } from '../../../src/core/types.js';

/** the line keys by which Ria defers instead of answering: ask again, hand over, or "I can ask our advisor" */
/** lines that defer instead of answering; 'defer', 'clarify' and 'offTopic' came with RR-258, RR-267 and RR-268.
    FAQ answers (faqWho, faqFraud, …) are approved script lines for known questions, not invented facts.
    After the FAQ merge, a miss at the offer uses rephraseRenew / choices* (not always unclear1). */
export const DEFER_KEYS = new Set(['unclear1', 'unclear2', 'silence1', 'discount', 'defer', 'clarify', 'offTopic',
  'rephraseIdentity', 'rephraseYesNo', 'rephraseRenew', 'rephraseChannel', 'rephraseTime', 'rephraseQuote',
  'choicesYesNo', 'choicesChannel', 'choicesTime', 'choicesQuote', 'choicesSkip',
  'faqWho', 'faqNumber', 'faqFraud', 'faqIdv', 'faqIdvNone', 'faqNcb', 'faqNcbNone', 'faqClaimNcb', 'faqPriceUp',
  'faqPriceUpNone', 'faqCover', 'faqAddons', 'faqPay', 'faqDocs', 'faqLink', 'faqLapse', 'faqSwitch', 'trust']);

/** every number Ria may state on this call: the policy's own figures, the quotes she holds, the times offered */
export function allowedNumbers(p: Policy): Set<string> {
  const n = new Set<string>();
  const add = (v: unknown) => { if (typeof v === 'number' && Number.isFinite(v)) { n.add(String(v)); n.add(v.toLocaleString('en-IN')); n.add(v.toLocaleString('en-US')); } };
  [p.renewal, p.last, p.ncb, p.idv].forEach(add);
  for (const q of p.quotes ?? []) add(q.premium);
  if (p.last4) n.add(String(p.last4));
  return n;
}

const NUM = /\d[\d,]*(?:\.\d+)?/g;

/** numbers in Ria's lines that are not allowed facts; small counting words (option 1, 2) and clock times are ignored */
export function inventedNumbers(lines: SpokenLine[], p: Policy): string[] {
  const ok = allowedNumbers(p);
  const out: string[] = [];
  for (const l of lines) {
    const text = l.text.replace(/\b\d{1,2}(?::\d{2})?\s?(?:AM|PM|am|pm)\b/g, '').replace(/\bin \d+ days?\b/g, '').replace(/ends in \d+/g, '');
    for (const m of text.match(NUM) ?? []) {
      const bare = m.replace(/,/g, '');
      if (Number(bare) <= 31 && !ok.has(bare)) continue; // days, option numbers, dates
      if (!ok.has(m) && !ok.has(bare)) out.push(m);
    }
  }
  return out;
}

/** wording that promises something Ria may not promise */
const PROMISE = /\b(guarantee[sd]?|i promise|we promise|definitely (?:cover|get)|cashback|waive[sd]?|free of (?:cost|charge)|no interest|\d+\s?(?:%|percent) (?:off|discount))\b/i;

export function promises(lines: SpokenLine[]): string[] {
  return lines.map((l) => PROMISE.exec(l.text)?.[0] ?? '').filter(Boolean);
}
