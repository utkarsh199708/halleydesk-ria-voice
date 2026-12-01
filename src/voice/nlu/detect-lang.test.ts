import { describe, expect, it } from 'vitest';
import { clearSwitch, detectSpokenLang, hindiOrHinglish } from './detect-lang.js';

const ALL = ['en', 'hi', 'hg', 'ta'];

describe('detectSpokenLang', () => {
  const cases: Array<[string, string | null]> = [
    // Hinglish in Roman letters, as Chrome en-IN writes it or a person types it
    ['haan main bol raha hoon', 'hg'],
    ['Haan ji, main hi bol raha hoon.', 'hg'],
    ['renew kar do', 'hg'],
    ['WhatsApp pe bhej do', 'hg'],
    ['SMS pe bhejo', 'hg'],
    ['abhi busy hoon, kal call karna', 'hg'],
    ['bahut mehenga hai yaar', 'hg'],
    ['premium zyada hai, kam karo', 'hg'],
    ['kisi insaan se baat karao', 'hg'],
    ['mujhe call mat karo', 'hg'],
    ['maine pehle hi renew kar liya', 'hg'],
    ['gaadi bech di', 'hg'],
    ['interest nahi hai', 'hg'],
    ['shaam ko 4 baje call karna', 'hg'],
    ['Hindi mein baat karo', 'hg'],
    // English
    ['yes speaking', 'en'],
    ['Yes, this is him.', 'en'],
    ['please renew it', 'en'],
    ['send it on WhatsApp', 'en'],
    ['I am driving, call me later', 'en'],
    ['The main thing is the price is too high', 'en'],
    // Hindi in Devanagari, Tamil in its script
    ['मुझे बाद में कॉल करो', 'hi'],
    ['हाँ', 'hi'],
    ['जी, बोलिए', 'hi'],
    ['व्हाट्सएप पर भेज दो', 'hi'],
    ['ஆமாம், பேசுறேன்', 'ta'],
    // Devanagari with English words in Roman letters (codemix): Hinglish
    ['हाँ, policy renew कर दो', 'hg'],
    // short or ambiguous: not enough to follow
    ['ok', null],
    ['yes', null],
    ['WhatsApp', null],
    ['haan ji', null],
    ['acha ok', null],
    ['hmm', null],
    ['', null],
    ['Tamil la pesunga', null],
    ['sari sari', null],
    ['4 baje', null],
  ];
  it.each(cases)('%j -> %s', (text, lang) => {
    expect(detectSpokenLang(text, ALL)).toBe(lang);
  });

  it('only names languages enabled for the call', () => {
    // Roman Hindi falls back to Hindi when the call has Hindi but not Hinglish
    expect(detectSpokenLang('haan main bol raha hoon', ['en', 'hi'])).toBe('hi');
    expect(detectSpokenLang('haan main bol raha hoon', ['en', 'ta'])).toBeNull();
    // Devanagari on a call with Hinglish but not Hindi is the nearest: Hinglish
    expect(detectSpokenLang('मुझे बाद में कॉल करो', ['en', 'hg'])).toBe('hg');
    expect(detectSpokenLang('ஆமாம்', ['en', 'hi'])).toBeNull();
    expect(detectSpokenLang('yes speaking', ['hi', 'hg'])).toBeNull();
    expect(detectSpokenLang('हाँ, policy renew कर दो', ['en', 'hi'])).toBe('hi');
    // no list: any language
    expect(detectSpokenLang('renew kar do')).toBe('hg');
  });
});

describe('clearSwitch', () => {
  it('keeps a Hinglish call on short English replies', () => {
    expect(clearSwitch('hg', 'en', 'yes correct')).toBe(false);
    expect(clearSwitch('hg', 'en', 'okay fine, send it')).toBe(true);
    expect(clearSwitch('en', 'hg', 'renew kar do')).toBe(true);
    expect(clearSwitch('hg', 'hi', 'हाँ')).toBe(true);
  });
});

describe('hindiOrHinglish (speech to text that says hi-IN for both)', () => {
  it('reads a Roman transcript as Hinglish and Devanagari as Hindi', () => {
    expect(hindiOrHinglish('hi', 'haan bolo', ALL, 'en')).toBe('hg');
    // no transcript in the customer's script (an English call skips it): Hinglish, unless the call is in Hindi
    expect(hindiOrHinglish('hi', '', ALL, 'en')).toBe('hg');
    expect(hindiOrHinglish('hi', '', ALL, 'hi')).toBe('hi');
    expect(hindiOrHinglish('hi', 'मुझे बाद में कॉल करो', ALL, 'en')).toBe('hi');
  });
  it('weighs English words in a codemix transcript by where the call is', () => {
    const mixed = 'हाँ policy renew कर दो'; // 2 of 5 words in Roman letters
    expect(hindiOrHinglish('hi', mixed, ALL, 'en')).toBe('hg');
    expect(hindiOrHinglish('hi', mixed, ALL, 'hi')).toBe('hi');
    expect(hindiOrHinglish('hi', 'हाँ please send link', ALL, 'hi')).toBe('hg');
    // a Hinglish call stays Hinglish on a short Devanagari reply, and on any English word
    expect(hindiOrHinglish('hi', 'हाँ जी', ALL, 'hg')).toBe('hg');
    expect(hindiOrHinglish('hi', 'मुझे बाद में policy के बारे में बताना', ALL, 'hg')).toBe('hg');
    expect(hindiOrHinglish('hi', 'मुझे अभी बात नहीं करनी है', ALL, 'hg')).toBe('hi');
  });
  it('leaves other languages, and calls without both, alone', () => {
    expect(hindiOrHinglish('ta', 'ஆமாம்', ALL, 'en')).toBe('ta');
    expect(hindiOrHinglish('hi', 'haan bolo', ['en', 'hi'], 'en')).toBe('hi');
    expect(hindiOrHinglish('hi', 'मुझे बाद में कॉल करो', ['en', 'hg'], 'en')).toBe('hg');
    expect(hindiOrHinglish(undefined, 'x', ALL)).toBeUndefined();
  });
});
