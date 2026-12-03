import { describe, expect, it } from 'vitest';
import { clearSwitch, detectSpokenLang, hindiOrHinglish, readDevanagari, sameSpokenLanguage } from './detect-lang.js';
import { DEVANAGARI_ENGLISH } from './lexicon.js';
import { devanagariEnglish, romanizeHindi } from './normalize.js';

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

describe('English in Devanagari (how hi-IN writes an English answer)', () => {
  it('reads an answer made only of English words in Devanagari as English, and one with any Hindi word as Hindi', () => {
    for (const t of ['यस आई एम स्पीकिंग', 'यस प्लीज़ रिन्यू इट', 'नो आई एम नॉट इंटरेस्टेड', 'प्लीज़ सेंड द लिंक ऑन व्हाट्सएप', 'कॉल मी टुमॉरो इवनिंग',
      'प्राइस इज़ टू हाई', 'आई हैव नो टाइम नाउ', 'आई एम बिज़ी कॉल मी लेटर', 'थैंक यू', 'करेक्ट राइट', 'स्पीक इंग्लिश प्लीज़']) {
      expect(detectSpokenLang(t, ALL), t).toBe('en');
    }
    for (const t of ['हाँ बोलिए, अभी टाइम है', 'रिन्यू कर दो', 'व्हाट्सएप पर भेज दो', 'प्राइस बहुत हाई है', 'मुझे टाइम नहीं है']) {
      expect(detectSpokenLang(t, ALL), t).toBe('hi');
    }
    // one word is not enough to follow, in either script
    expect(detectSpokenLang('यस', ALL)).toBeNull();
    expect(detectSpokenLang('ओके', ALL)).toBeNull();
  });

  it('the table covers at least 150 English words of a renewal call, and none that are everyday Hindi', () => {
    expect(Object.keys(DEVANAGARI_ENGLISH).length).toBeGreaterThanOrEqual(150);
    for (const w of ['से', 'पे', 'या', 'ही', 'कम', 'हर', 'मे', 'दो', 'है', 'में', 'ना']) expect(DEVANAGARI_ENGLISH[w], w).toBeUndefined();
  });

  it('is read as the English words before understanding', () => {
    expect(devanagariEnglish('यस प्लीज़ रिन्यू इट')).toBe('yes please renew it');
    expect(devanagariEnglish('यस, WhatsApp प्लीज़।')).toBe('yes, WhatsApp please।');
    expect(devanagariEnglish('हाँ रिन्यू कर दो')).toBeNull();
    expect(devanagariEnglish('yes please')).toBeNull();
    expect(romanizeHindi('यस आई एम स्पीकिंग')).toBe('yes i am speaking');
    expect(romanizeHindi('हाँ, प्राइस बहुत हाई है')).toBe('haan, price bahut high hai');
  });
});

describe('Hindi and Hinglish are one spoken language', () => {
  it('sameSpokenLanguage', () => {
    expect(sameSpokenLanguage('hi', 'hg')).toBe(true);
    expect(sameSpokenLanguage('hg', 'hi')).toBe(true);
    expect(sameSpokenLanguage('en', 'hg')).toBe(false);
    expect(sameSpokenLanguage('ta', 'ta')).toBe(true);
  });

  it('a Hindi or Hinglish call moves to English only on three English words with no Hindi word', () => {
    for (const from of ['hi', 'hg']) {
      expect(clearSwitch(from, 'en', 'Yes, speaking')).toBe(false);
      expect(clearSwitch(from, 'en', 'SMS please')).toBe(false);
      expect(clearSwitch(from, 'en', 'एसएमएस प्लीज़')).toBe(false);
      expect(clearSwitch(from, 'en', 'yes I am speaking')).toBe(true);
      expect(clearSwitch(from, 'en', 'यस प्लीज़ रिन्यू इट')).toBe(true);
      expect(clearSwitch(from, 'en', 'yes please renew kar do')).toBe(false);
    }
  });
});

/* After "talk to me in English" the browser may still listen in hi-IN: English comes out in Devanagari with words that
   are also Hindi ("थे" were / "the", "में" in / "me", "है" is / "hey"). When English is expected they are English. */
describe('English in Devanagari when English is expected (Hindi look-alikes)', () => {
  const EN = { english: true };
  const english: string[] = [
    'सो टेल मी व्हाट इस थे मैटर', // the product owner's "so tell me what is the matter"
    'व्हाय वेयर यू नॉट लिसनिंग टू में', // "why were you not listening to me"
    'टॉक टू मी इन इंग्लिश',
    'हे व्हाट इस द प्राइस',
    'वेट वन मिनट',
    'यस प्लीज़ रिन्यू इट',
  ];
  it.each(english)('%s -> en when English is expected, Hindi otherwise unless every word is English', (text) => {
    expect(detectSpokenLang(text, ALL, EN)).toBe('en');
    expect(clearSwitch('hg', 'en', text, EN)).toBe(true);
  });
  it('the look-alikes are Hindi when English is not expected', () => {
    expect(detectSpokenLang('सो टेल मी व्हाट इस थे मैटर', ALL)).toBe('hi');
    expect(readDevanagari('सो टेल मी व्हाट इस थे मैटर', false).strongHindi).toBe(3);
    expect(readDevanagari('सो टेल मी व्हाट इस थे मैटर', true)).toMatchObject({ homographs: 3, hindiScore: 0 });
  });
  const hindi: string[] = [
    'हाँ जी बोलिए',
    'हाँ ठीक है',
    'नहीं मुझे नहीं चाहिए',
    'मुझे बाद में कॉल करो',
    'रिन्यू कर दो',
    'व्हाट्सएप पर भेज दो',
    'हाँ बोलिए, अभी टाइम है',
    'मुझे इंग्लिश में बात करनी है',
    'यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रही है एस यू आर टॉकिंग टू नेहा गुप्ता',
  ];
  it.each(hindi)('%s stays Hindi even when English is expected', (text) => {
    expect(detectSpokenLang(text, ALL, EN)).toBe('hi');
    expect(clearSwitch('hg', 'en', text, EN)).toBe(false);
  });
  it('Roman text and other scripts are read as before', () => {
    expect(detectSpokenLang('renew kar do', ALL, EN)).toBe('hg');
    expect(detectSpokenLang('please renew it', ALL, EN)).toBe('en');
    expect(detectSpokenLang('ஆமாம், பேசுறேன்', ALL, EN)).toBe('ta');
    // English not enabled for the call: nothing to read it as
    expect(detectSpokenLang('सो टेल मी व्हाट इस थे मैटर', ['hi', 'hg'], EN)).toBe('hi');
  });
});
