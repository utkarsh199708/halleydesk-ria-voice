/* The listening-back comparison used by tools/voice-verify.ts. */
import { describe, expect, it } from 'vitest';
import { canon, check, numberRuns, ratio } from '../../../tools/voice-verify.js';

describe('voice-verify comparison', () => {
  it('reads English number words back as digits', () => {
    expect(numberRuns('thirteen thousand and fifty rupees'.split(' '))).toEqual(['13050', 'rupees']);
    expect(canon('ending two two nine one', 'en').digits).toBe('2291');
    expect(canon('₹16,600', 'en').digits).toBe('16600');
    expect(canon('sixteen thousand six hundred rupees', 'en').digits).toBe('16600');
  });
  it('passes a faithful reading and flags wrong digits', () => {
    const sent = 'Your car ending two two nine one costs sixteen thousand six hundred rupees.';
    expect(check('a', 'en', 'Your car ending 2291 costs ₹16,600.', sent, 'Your car ending 2291 costs ₹16,600.')).toMatchObject({ digitsOk: true, extraWords: false });
    expect(check('a', 'en', 'Your car ending 2291 costs ₹16,600.', sent, 'Your car ending 2 2 9 9 1 costs 16,600 rupees.').digitsOk).toBe(false);
  });
  it('flags extra words read aloud, like phoneme markup (the 22 November bug)', () => {
    const expected = 'Am I speaking with Mister Vignesh Iyer?';
    const heard = 'Am I speaking with Mr. Vignesh by Vignesh by Iyer by Ezhayyar by bracket slash?';
    const c = check('n', 'en', expected, expected, heard);
    expect(c.extraWords).toBe(true);
    expect(c.similarity).toBeLessThan(0.9);
    expect(check('m', 'en', 'Hi', 'Hi [Priya](/p/)', 'Hi Priya').markup).toEqual(['[Priya](/p/)']);
  });
  it('flags a question tone the line does not have', () => {
    expect(check('w', 'en', 'Sent on WhatsApp.', 'Sent on WhatsApp.', 'Sent on what? Sap.').risingTone).toBe(true);
  });
  it('compares Tamil by digits only', () => {
    expect(check('t', 'ta', 'பதிவு எண் 2291-ல்', 'பதிவு எண் இரண்டு இரண்டு ஒன்பது ஒன்றில்', 'பதிவு எண் 2291 ல').digitsOk).toBe(true);
    expect(check('t', 'ta', 'பதிவு எண் 2291-ல்', 'x', 'பதிவு எண் 2219 ல').digitsOk).toBe(false);
  });
  it('measures similarity like difflib', () => {
    expect(ratio('abcd', 'abcd')).toBe(1);
    expect(ratio('abcd', 'abxd')).toBeCloseTo(0.75);
  });
});
