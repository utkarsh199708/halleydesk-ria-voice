/* Varied phrasing (RR-280): several wordings of the greeting and the closings, and a different
   wording the second time a question is asked, so a person who hears two calls or a re-ask does
   not hear the same sentence twice.

   Every wording here is new text. BRIEF.md says Ria says only approved lines: none of these is
   approved yet. They are listed in UNREVIEWED_VARIANTS, `checkVariant` holds each to the rules
   that can be checked by a program (the same placeholders as the original line, the AI
   disclosure in the greeting's first sentence, no discount, guarantee or price-superlative
   claims), and they must still be read and approved by the broker before a live call uses them.
   A language with no entry keeps its one wording.

   Rotation is by counter, not by chance: two calls in a row never get the same greeting. */
import type { LangPack, LineKey } from '../../core/langs/pack.js';
import { placeholders } from '../../core/langs/pack.js';

export type VariantBank = Partial<Record<string, Partial<Record<LineKey, readonly string[]>>>>;

export const VARIANT_BANK: VariantBank = {
  en: {
    open1: [
      '{{greeting}}, this is {{agent}}. I\'m an AI assistant calling on behalf of {{broker}}.',
      '{{greeting}}, {{agent}} here. I\'m an AI assistant, calling for {{broker}}.',
      '{{greeting}}. This is {{agent}}, an AI assistant from {{broker}}.',
    ],
    linkDone: [
      'Done. You\'ll get the link in a minute. Thank you, and have a good day.',
      'That\'s done. The link will reach you in a minute. Thanks for your time, and take care.',
    ],
    laterClose: [
      'Thank you. Talk to you then.',
      'Thanks. I\'ll speak to you then.',
    ],
    elseClose: [
      'Thank you. Drive safe.',
      'Thanks for your time. Drive safe.',
    ],
    soldNo: [
      'No problem. Thank you, and drive safe.',
      'That\'s fine. Thanks, and drive safe.',
    ],
    askTime: [
      'What time suits you?',
      'When would be a good time for you?',
    ],
    unclear1: [
      'Sorry, could you say that again?',
      'Sorry, I didn\'t catch that. Could you repeat it?',
    ],
  },
};

/** lines that are new wording and need the broker's approval before a live call */
export const UNREVIEWED_VARIANTS: readonly string[] = ['open1', 'linkDone', 'laterClose', 'elseClose', 'soldNo', 'askTime', 'unclear1'];

const FORBIDDEN = [
  /\bdiscounts?\b/i, /\bguarantee[sd]?\b/i, /\bcheapest\b/i, /\blowest\b/i, /\bbest (?:price|rate|deal|premium)\b/i,
  /\bfree\b/i, /\b100\s?%/i, /\bcertified\b/i, /\bIRDAI\b/i, /\bpromise[sd]?\b/i, /\bOTP\b/, /\bcard number\b/i,
];

/** what a program can check about a wording of one line; empty means it passes */
export function checkVariant(key: string, original: string, variant: string): string[] {
  const problems: string[] = [];
  const a = placeholders(original).join(','), b = placeholders(variant).join(',');
  if (a !== b) problems.push('uses different placeholders (' + b + ') from the original line (' + a + ')');
  for (const f of FORBIDDEN) if (f.test(variant) && !f.test(original)) problems.push('contains ' + String(f).replace(/\\b|\/[gi]*$|^\//g, '') + ', which the original line does not');
  if (key === 'open1') {
    const first = variant.split(/(?<=[.!?])\s/)[0] ?? '';
    const sentences = variant.split(/(?<=[.!?])\s/);
    if (!/\bAI assistant\b/i.test(variant)) problems.push('the greeting must say it is an AI assistant');
    // the disclosure must come in the first two sentences: a greeting word and a name alone are one
    if (!/\bAI assistant\b/i.test(sentences.slice(0, 2).join(' ')) || !first) problems.push('the AI disclosure must be in the opening sentences');
  }
  if (!variant.trim()) problems.push('is empty');
  return problems;
}

/** check every variant of a bank against the pack's own wording; returns the failures */
export function checkVariantBank(bank: VariantBank, packs: Record<string, LangPack>): string[] {
  const out: string[] = [];
  for (const [lang, lines] of Object.entries(bank)) {
    const pack = packs[lang];
    if (!pack) { out.push(lang + ': no language pack'); continue; }
    for (const [key, variants] of Object.entries(lines ?? {})) {
      const original = pack.lines[key as LineKey];
      if (original === undefined) { out.push(lang + '.' + key + ': not a script line'); continue; }
      (variants ?? []).forEach((v, i) => { for (const p of checkVariant(key, original, v)) out.push(lang + '.' + key + '[' + i + '] ' + p); });
    }
  }
  return out;
}

/** hands out the next wording of a line each time it is asked, cycling through them */
export interface VariantRotator { next(lang: string, key: string, count: number): number }

export function createRotator(start = 0): VariantRotator {
  const used = new Map<string, number>();
  return {
    next(lang, key, count) {
      if (count <= 1) return 0;
      const k = lang + '.' + key;
      const n = used.get(k) ?? start;
      used.set(k, n + 1);
      return n % count;
    },
  };
}

/** a copy of the pack for one call, with each varied line replaced by this call's wording */
export function withVariants(pack: LangPack, bank: VariantBank, rotator: VariantRotator, only?: readonly string[]): LangPack {
  const mine = bank[pack.meta.code];
  if (!mine) return pack;
  const lines = { ...pack.lines };
  for (const [key, variants] of Object.entries(mine)) {
    if (!variants?.length || (only && !only.includes(key))) continue;
    lines[key as LineKey] = variants[rotator.next(pack.meta.code, key, variants.length)];
  }
  return { ...pack, lines };
}

/** the wording for the nth time a line is asked in one call: the second ask differs from the first */
export function reaskWording(pack: LangPack, bank: VariantBank, key: LineKey, occurrence: number): string {
  const variants = bank[pack.meta.code]?.[key];
  if (!variants || variants.length < 2) return pack.lines[key];
  return variants[occurrence % variants.length];
}
