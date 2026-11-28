import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { englishSpeech, findMarkup, numberToWordsEn, numberToWordsTa, speechText, stripMarkup, tamilSpeech } from './index.js';

const golden = JSON.parse(readFileSync(new URL('./fixtures/golden.json', import.meta.url), 'utf8')) as {
  en: Array<{ speak: string; expected: string }>; ta: Array<{ speak: string; expected: string }>;
};

describe('English speech text', () => {
  it('reads amounts in lakh and thousand', () => {
    expect(numberToWordsEn(16600)).toBe('sixteen thousand six hundred');
    expect(numberToWordsEn(144170)).toBe('one lakh forty-four thousand one hundred and seventy');
    expect(numberToWordsEn(1050)).toBe('one thousand and fifty');
    expect(numberToWordsEn(23500000)).toBe('two crore thirty-five lakh');
    expect(speechText('The premium is ₹16,600.', 'en')).toBe('The premium is sixteen thousand six hundred rupees.');
  });
  it('reads marked digits one by one, and clock times and percentages', () => {
    expect(speechText('ending [[d:2291]]', 'en')).toBe('ending two two nine one');
    expect(speechText('at 10:30 AM or 4:05 PM', 'en')).toBe('at ten thirty AM or four oh five PM');
    expect(speechText('at 12:00 PM', 'en')).toBe('at twelve PM');
    expect(speechText('NCB of 20%', 'en')).toBe('NCB of twenty percent');
  });
  it('matches the demo tool on every English line the demo can speak', () => {
    for (const g of golden.en) expect(englishSpeech(g.speak), g.speak).toBe(g.expected);
    expect(golden.en.length).toBeGreaterThan(150);
  });
});

describe('Tamil speech text', () => {
  it('spells numbers the Tamil way', () => {
    expect(numberToWordsTa(16600)).toBe('பதினாறாயிரத்து அறுநூறு');
    expect(numberToWordsTa(21)).toBe('இருபத்தொன்று');
    expect(numberToWordsTa(144170)).toBe('ஒரு லட்சத்து நாற்பத்து நான்காயிரத்து நூற்று எழுபது');
  });
  it('reads marked digits one by one with the locative suffix', () => {
    expect(speechText('பதிவு எண் [[d:2291]]-ல் முடியும்', 'ta')).toBe('பதிவு எண் இரண்டு இரண்டு ஒன்பது ஒன்றில் முடியும்');
  });
  it('turns half hours and adjectival numbers into speech', () => {
    expect(speechText('மாலை 4:30 மணிக்கு', 'ta')).toBe('மாலை நான்கரை மணிக்கு');
    expect(speechText('இன்னும் 21 நாட்களில்', 'ta')).toBe('இன்னும் இருபத்தொரு நாட்களில்');
  });
  it('matches the demo tool on every Tamil line the demo can speak', () => {
    for (const g of golden.ta) expect(tamilSpeech(g.speak.replace(/\[\[d:([^\]]+)\]\]/g, (_, d: string) => [...d.replace(/\s/g, '')].join(' '))), g.speak).toBe(g.expected);
    expect(golden.ta.length).toBeGreaterThan(150);
  });
  it('leaves English words as written', () => {
    expect(speechText('WhatsApp-ல் லிங்க் அனுப்புகிறேன்', 'ta')).toBe('WhatsApp-ல் லிங்க் அனுப்புகிறேன்');
  });
});

describe('other languages and markup', () => {
  it('leaves amounts to the provider but still resolves the digit marker', () => {
    expect(speechText('प्रीमियम ₹16,600 है, नंबर [[d:2291]]', 'hi')).toBe('प्रीमियम ₹16,600 है, नंबर 2 2 9 1');
  });
  it('never sends phoneme markup or tags (the 22 November bug)', () => {
    const s = speechText('Am I speaking with Miz [Priya](/pɹˈijə/) [Iyer](/ˈIjəɹ/)?', 'en');
    expect(s).toBe('Am I speaking with Miz Priya Iyer?');
    expect(findMarkup(s)).toEqual([]);
    expect(stripMarkup('Hello <break time="1s"/> there')).toBe('Hello there');
    expect(speechText('Hi [[x:there]]', 'hi')).toBe('Hi there');
  });
  it('finds markup left in a text', () => {
    expect(findMarkup('Say [Priya](/p/) and [[d:12]]')).toEqual(expect.arrayContaining(['[[d:12]]', '[Priya](/p/)']));
    expect(findMarkup('Plain words, ₹16,600.')).toEqual([]);
  });
  it('leaves no markup in any line of the demo in either language', () => {
    for (const g of golden.en) expect(findMarkup(speechText(g.speak, 'en'))).toEqual([]);
    for (const g of golden.ta) expect(findMarkup(speechText(g.speak, 'ta'))).toEqual([]);
  });
});
