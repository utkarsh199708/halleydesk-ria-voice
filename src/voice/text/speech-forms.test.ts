/* RR-278: prices, times, numbers, percentages, phone numbers and dates in Hinglish and English. */
import { describe, expect, it } from 'vitest';
import { numberToWordsHi, ordinalEn, speechText, yearEn } from './index.js';

describe('Hinglish speech text (RR-278)', () => {
  it('reads a rupee amount with Indian grouping', () => {
    expect(speechText('₹12,500', 'hi')).toBe('barah hazaar paanch sau rupaye');
    expect(speechText('Rs. 1,44,170', 'hi')).toBe('ek lakh chauntaalees hazaar ek sau sattar rupaye');
    expect(speechText('₹1,000', 'hi')).toBe('ek hazaar rupaye');
  });
  it('reads clock times the Hindi way', () => {
    expect(speechText('5:30 PM', 'hi')).toBe('shaam saadhe paanch baje');
    expect(speechText('10:00 AM', 'hi')).toBe('subah das baje');
    expect(speechText('1:30 PM', 'hi')).toBe('dopahar derh baje');
    expect(speechText('2:30 PM', 'hi')).toBe('dopahar dhai baje');
    expect(speechText('4:15 PM', 'hi')).toBe('shaam savaa chaar baje');
    expect(speechText('4:45 PM', 'hi')).toBe('shaam paune paanch baje');
    expect(speechText('7:10 PM', 'hi')).toBe('shaam saat baj kar das minute');
    expect(speechText('9:00 PM', 'hi')).toBe('raat nau baje');
  });
  it('reads percentages, phone numbers and dates', () => {
    expect(speechText('20% discount', 'hi')).toBe('bees pratishat discount');
    expect(speechText('2.5%', 'hi')).toBe('do point paanch pratishat');
    expect(speechText('98765 43210', 'hi')).toBe('nau aath saat chhah paanch chaar teen do ek zero');
    expect(speechText('12/03/2026', 'hi')).toBe('barah March do hazaar chhabbees');
    expect(speechText('15 January', 'hi')).toBe('pandrah January');
  });
  it('knows the irregular numbers below 100', () => {
    expect(numberToWordsHi(99)).toBe('ninyaanave');
    expect(numberToWordsHi(100)).toBe('sau');
    expect(numberToWordsHi(250)).toBe('do sau pachaas');
    expect(numberToWordsHi(23500000)).toBe('do crore paintees lakh');
  });
  it('leaves Devanagari Hindi to the provider', () => {
    expect(speechText('प्रीमियम ₹12,500 है', 'hi')).toBe('प्रीमियम ₹12,500 है');
  });
});

describe('English speech text forms (RR-278)', () => {
  it('speaks the English forms in English mode', () => {
    expect(speechText('₹12,500', 'en')).toBe('twelve thousand five hundred rupees');
    expect(speechText('5:30 PM', 'en')).toBe('five thirty PM');
  });
  it('reads phone numbers digit by digit, with or without +91', () => {
    expect(speechText('call 98765 43210', 'en')).toBe('call nine eight seven six five four three two one zero');
    expect(speechText('+91 9876543210', 'en')).toBe('plus nine one nine eight seven six five four three two one zero');
  });
  it('reads dates and decimal percentages', () => {
    expect(speechText('on 12/03/2026', 'en')).toBe('on twelfth of March twenty twenty-six');
    expect(speechText('21 March 2026', 'en')).toBe('twenty-first of March twenty twenty-six');
    expect(speechText('99.5%', 'en')).toBe('ninety-nine point five percent');
    expect(ordinalEn(30)).toBe('thirtieth');
    expect(yearEn(2005)).toBe('two thousand five');
  });
});
