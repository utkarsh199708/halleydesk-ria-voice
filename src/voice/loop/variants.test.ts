import { describe, expect, it } from 'vitest';
import { en } from '../../core/langs/en.js';
import { ta } from '../../core/langs/ta.js';
import { checkVariant, checkVariantBank, createRotator, reaskWording, UNREVIEWED_VARIANTS, VARIANT_BANK, withVariants } from './variants.js';

describe('varied phrasing (RR-280)', () => {
  it('five calls in a row use more than one greeting and more than one closing', () => {
    const rot = createRotator();
    const greetings = new Set<string>(), closings = new Set<string>();
    let lastGreeting = '';
    for (let i = 0; i < 5; i++) {
      const p = withVariants(en, VARIANT_BANK, rot);
      expect(p.lines.open1).not.toBe(lastGreeting);
      lastGreeting = p.lines.open1;
      greetings.add(p.lines.open1);
      closings.add(p.lines.laterClose);
    }
    expect(greetings.size).toBeGreaterThan(1);
    expect(closings.size).toBeGreaterThan(1);
  });
  it('words a re-ask differently the second time', () => {
    expect(reaskWording(en, VARIANT_BANK, 'askTime', 1)).not.toBe(reaskWording(en, VARIANT_BANK, 'askTime', 0));
    expect(reaskWording(en, VARIANT_BANK, 'askTime', 2)).toBe(reaskWording(en, VARIANT_BANK, 'askTime', 0));
  });
  it('every variant passes the checks that a program can make', () => {
    expect(checkVariantBank(VARIANT_BANK, { en, ta })).toEqual([]);
  });
  it('refuses wordings with a discount, a guarantee, another placeholder or no AI disclosure', () => {
    const o = en.lines.open1;
    expect(checkVariant('open1', o, '{{greeting}}, this is {{agent}}, calling from {{broker}}.').join()).toMatch(/AI assistant/);
    expect(checkVariant('open1', o, '{{greeting}}, {{agent}}, an AI assistant from {{broker}} with a discount.').join()).toMatch(/discount/);
    expect(checkVariant('laterClose', en.lines.laterClose, 'Thank you {{name}}.').join()).toMatch(/placeholders/);
    expect(checkVariant('linkDone', en.lines.linkDone, 'Done. Your renewal is guaranteed.').join()).toMatch(/guarantee/);
  });
  it('keeps a language without variants unchanged, and flags the new wording as unreviewed', () => {
    expect(withVariants(ta, VARIANT_BANK, createRotator())).toBe(ta);
    for (const k of Object.keys(VARIANT_BANK.en ?? {})) expect(UNREVIEWED_VARIANTS).toContain(k);
  });
  it('leaves the recording notice and confirmation of identity alone', () => {
    const p = withVariants(en, VARIANT_BANK, createRotator(1));
    expect(p.lines.open2).toBe(en.lines.open2);
  });
});
