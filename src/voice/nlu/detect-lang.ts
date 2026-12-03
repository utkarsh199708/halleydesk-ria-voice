/* Which language the customer spoke, from their words alone. Used where the words come without a reliable
   language: the browser's speech recognition (its locale only says what it listened for, not what was said)
   and typed replies; and to tell Hindi from Hinglish, which speech to text reports as one language (hi-IN).

   - Devanagari -> Hindi; Tamil script -> Tamil; the other Indian scripts -> their language.
   - Roman letters with clear Hindi words ("haan main bol raha hoon", "renew kar do") -> Hinglish ('hg'), or
     Hindi when the call has Hindi but not Hinglish.
   - Roman letters with English words ("yes speaking", "please renew it") -> English.
   - Devanagari made only of English words ("यस प्लीज़ रिन्यू इट", how Google's hi-IN recogniser writes English) is
     read as those English words, so it is English, not Hindi.
   - Anything short or ambiguous ("ok", "yes", "WhatsApp", "haan ji") -> null: not enough to follow.
   Only languages enabled for the call are returned (an empty list means any).

   When English is expected (the call is in English, or the customer asked for it) and the browser still listens in
   hi-IN, English comes out in Devanagari with words that are also Hindi words: "सो टेल मी व्हाट इस थे मैटर" ("so tell
   me what is the matter": थे is Hindi "were" and the hi-IN spelling of "the"). With `expect.english` such words
   (HOMOGRAPHS) count as English, and so do English words the shared table does not have yet; the words are English
   when most of them are English and clear Hindi words are few (readDevanagari).

   Hindi ('hi') and Hinglish ('hg') are one spoken language: the recogniser, not the customer, chooses the script.
   The session never moves between them on the words alone (sameSpokenLanguage); only a request does. */
import type { LangCode } from '../../core/kernel.js';
import { devanagariEnglish, romanizeHindi } from './normalize.js';

/** the call languages that are the same spoken Hindi, told apart only by how Ria's lines are written */
export const HINDI_FAMILY: ReadonlySet<LangCode> = new Set(['hi', 'hg']);

/** true when a and b are the same spoken language (equal, or both Hindi family) */
export function sameSpokenLanguage(a: LangCode, b: LangCode): boolean {
  return a === b || (HINDI_FAMILY.has(a) && HINDI_FAMILY.has(b));
}

/* Hindi words written in Roman letters that are not also everyday English words. Strong words are clear on their
   own; weak ones ("haan", "ji", "acha", "theek", "main") are common in Indian English too, so they count half and
   never decide alone. */
const STRONG_HINDI = new Set([
  'hai', 'hain', 'hoon', 'hun', 'tha', 'thi', 'hoga', 'hogi', 'honge', 'ho',
  'kya', 'kyu', 'kyun', 'kyon', 'kab', 'kaun', 'kon', 'kahan', 'kaise', 'kitna', 'kitni', 'kitne',
  'aap', 'aapka', 'aapki', 'aapke', 'aapko', 'apka', 'apki', 'apko', 'mujhe', 'mujhko', 'mera', 'meri', 'mere', 'maine', 'humne', 'hum', 'hamara',
  'humara', 'tum', 'tumhara', 'yeh', 'ye', 'woh', 'wo', 'iska', 'uska', 'isko', 'usko', 'koi', 'kisi', 'kuch', 'sab',
  'karo', 'karna', 'karni', 'karne', 'karke', 'kariye', 'kijiye', 'kar', 'karunga', 'karungi', 'karenge', 'karwa', 'karwao', 'karao', 'kara', 'karaiye', 'karaao',
  'raha', 'rahi', 'rahe', 'gaya', 'gayi', 'gaye', 'liya', 'diya', 'dena', 'lena', 'dijiye', 'dedo', 'dedijiye', 'rakho', 'rakhiye', 'rakhna',
  'bhej', 'bhejo', 'bhejiye', 'bhejna', 'bhejdo', 'bhejdijiye', 'bhejiyega',
  'nahi', 'nahin', 'nahee', 'mat', 'chahiye', 'chaiye', 'baad', 'baadmein', 'abhi', 'pehle', 'pahle', 'phir', 'fir', 'dobara', 'wapas',
  'bolo', 'boliye', 'bol', 'bolna', 'baat', 'batao', 'bataiye', 'samajh', 'samjha', 'samjhi', 'pata', 'maloom', 'malum',
  'mein', 'pe', 'par', 'se', 'ko', 'tak', 'liye', 'wala', 'wali', 'wale', 'bhi', 'aur', 'lekin', 'magar', 'toh', 'matlab',
  'kal', 'parso', 'aaj', 'subah', 'shaam', 'sham', 'raat', 'dopahar', 'baje', 'der', 'thodi', 'thoda', 'jaldi',
  'zyada', 'jyada', 'bahut', 'kam', 'mehenga', 'mahenga', 'mehnga', 'sasta', 'paisa', 'paise', 'rupaye',
  'gaadi', 'gadi', 'bech', 'becha', 'bechi', 'bechdi', 'insaan', 'aadmi', 'chalega', 'chalo', 'chaliye', 'bilkul', 'zaroor', 'jarur', 'sahi', 'galat',
  'shukriya', 'dhanyavad', 'dhanyavaad', 'namaste', 'namaskar', 'haanji', 'hanji', 'abhee', 'bhai', 'bhaiya',
]);
const WEAK_HINDI = new Set(['haan', 'han', 'haa', 'ji', 'acha', 'accha', 'achha', 'theek', 'thik', 'main', 'ka', 'ki', 'ke', 'na', 'de', 'di', 'lo']);

/* Everyday English words and the words of a renewal call. A Roman reply is English only with these in it, so
   Roman Tamil ("Tamil la pesunga") is not mistaken for English. */
const ENGLISH = new Set([
  'yes', 'yeah', 'yep', 'no', 'not', 'nope', 'ok', 'okay', 'sure', 'fine', 'right', 'correct', 'please', 'thanks', 'thank', 'sorry', 'hello', 'hi',
  'i', 'me', 'my', 'mine', 'you', 'your', 'we', 'us', 'our', 'he', 'she', 'him', 'her', 'his', 'they', 'them', 'their', 'it', 'its', 'this', 'that',
  'these', 'those', 'there', 'here', 'who', 'what', 'when', 'where', 'why', 'how', 'which',
  'a', 'an', 'the', 'and', 'or', 'but', 'so', 'if', 'of', 'to', 'in', 'on', 'at', 'for', 'with', 'from', 'by', 'about', 'after', 'before', 'than', 'into',
  'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'do', 'does', 'did', 'done', 'have', 'has', 'had', 'will', 'would', 'can', 'could', 'should',
  'shall', 'may', 'might', 'must', 'dont', 'cant', 'wont', 'im', 'ive', 'ill', 'id', 'its', 'thats', 'whats',
  'speaking', 'speak', 'talk', 'talking', 'tell', 'say', 'said', 'go', 'going', 'ahead', 'come', 'call', 'calling', 'called', 'back', 'later', 'now',
  'today', 'tomorrow', 'tonight', 'morning', 'evening', 'afternoon', 'night', 'week', 'next', 'time', 'minute', 'moment', 'busy', 'driving', 'meeting',
  'renew', 'renewal', 'renewed', 'policy', 'premium', 'price', 'cost', 'costly', 'expensive', 'cheap', 'cheaper', 'high', 'too', 'much', 'very', 'less',
  'more', 'discount', 'offer', 'link', 'send', 'sent', 'pay', 'payment', 'message', 'text', 'whatsapp', 'sms', 'email', 'details', 'quote', 'option',
  'first', 'second', 'one', 'two', 'three', 'interested', 'interest', 'want', 'need', 'like', 'know', 'think', 'already', 'elsewhere', 'company',
  'sold', 'sell', 'car', 'bike', 'vehicle', 'number', 'wrong', 'person', 'human', 'someone', 'somebody', 'agent', 'real', 'robot', 'machine',
  'stop', 'never', 'again', 'any', 'anymore', 'some', 'other', 'another', 'all', 'just', 'only', 'also', 'still', 'well', 'good', 'great', 'bad',
  'get', 'got', 'give', 'take', 'make', 'let', 'lets', 'use', 'see', 'look', 'check', 'help', 'name', 'home', 'office', 'out', 'up', 'thing',
  'insurance', 'insurer', 'claim', 'card', 'bank', 'otp', 'cover', 'english', 'hindi', 'tamil', 'language', 'pm', 'am', 'oclock', 'six', 'five', 'four',
  'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'skip', 'connect', 'hello', 'great', 'nope', 'quite', 'understand', 'sending',
]);

/* Devanagari words that are Hindi words and also how hi-IN writes an English word ("थे" were / "the", "में" in /
   "me"). They count as English only when English is expected, and as Hindi otherwise. */
const HOMOGRAPHS: Readonly<Record<string, string>> = {
  'थे': 'the', 'दी': 'the', 'में': 'me', 'मे': 'me', 'है': 'hey', 'हे': 'hey', 'इस': 'is', 'इन': 'in', 'सो': 'so', 'से': 'say',
  'ही': 'he', 'नो': 'no', 'आई': 'i', 'वो': 'who', 'हू': 'who',
};
/* English words in Devanagari that come up when a customer talks to Ria in English but are not in the shared table
   (lexicon.ts DEVANAGARI_ENGLISH); detection only */
const MORE_ENGLISH: Readonly<Record<string, string>> = {
  'मैटर': 'matter', 'वेयर': 'where', 'व्हेयर': 'where', 'वेर': 'where', 'लिसन': 'listen', 'लिसनिंग': 'listening', 'एस': 'yes', 'वेट': 'wait',
  'रिपीट': 'repeat', 'स्लो': 'slow', 'स्लोली': 'slowly', 'अंडरस्टैंड': 'understand', 'प्रॉब्लम': 'problem', 'प्रोब्लम': 'problem', 'आर': 'are',
  'व्हाय': 'why', 'वाय': 'why', 'व्हाई': 'why', 'वेन': 'when', 'व्हेन': 'when', 'हाउ': 'how', 'कैन': 'can', 'प्लीज': 'please', 'सॉरी': 'sorry',
  'डोंट': 'dont', 'नीड': 'need', 'वांट': 'want', 'अबाउट': 'about', 'एक्सप्लेन': 'explain', 'ऐनी': 'any', 'थैंक': 'thank', 'थैंक्स': 'thanks',
};
/** a Devanagari spelling that is English whatever the table says: the vowel sign ॉ / ऑ (talk, call, not) or "-ing" */
const LOAN_SHAPE = /[ॉऑ]|िंग$/u;

export interface DevanagariReading {
  /** English words: in the shared table, MORE_ENGLISH, of an English shape, or homographs when English is expected */
  english: number;
  /** homographs among them */
  homographs: number;
  /** Hindi words: strong ones count 1, weak ones ("हाँ", "जी") 0.5 */
  hindiScore: number;
  strongHindi: number;
  /** words that are neither (names: "नेहा", "गुप्ता") */
  unknown: number;
}

/** how English and how Hindi a text with Devanagari words is, reading Roman words as readRoman does */
export function readDevanagari(text: string, expectEnglish: boolean): DevanagariReading {
  const out: DevanagariReading = { english: 0, homographs: 0, hindiScore: 0, strongHindi: 0, unknown: 0 };
  for (const w of wordsOf(text)) {
    if (LATIN_WORD.test(w)) {
      const bare = w.replace(/'/g, '');
      if (STRONG_HINDI.has(bare)) { out.hindiScore += 1; out.strongHindi++; }
      else if (WEAK_HINDI.has(bare)) out.hindiScore += 0.5;
      else if (ENGLISH.has(bare) || ENGLISH.has(w)) out.english++;
      continue;
    }
    if (!/[ऀ-ॿ]/u.test(w)) continue;
    const homograph = HOMOGRAPHS[w] ?? HOMOGRAPHS[w.normalize('NFD').replace(/\u093C/g, '').normalize('NFC')];
    if (homograph !== undefined) {
      if (expectEnglish) { out.english++; out.homographs++; }
      else { out.hindiScore += 1; out.strongHindi++; }
      continue;
    }
    if (devanagariEnglish(w) !== null || MORE_ENGLISH[w] !== undefined) { out.english++; continue; }
    const roman = romanizeHindi(w);
    if (roman !== w) {
      /* a word of the Hindi table, read by its Roman spelling; the table also has English loan words ("वैल्यू" value),
         but a short spelling such as "do" (दो) is the Hindi word */
      const rs = wordsOf(roman);
      if (rs.some((x) => STRONG_HINDI.has(x))) { out.hindiScore += 1; out.strongHindi++; }
      else if (rs.some((x) => WEAK_HINDI.has(x))) out.hindiScore += 0.5;
      else if (rs.length && rs.every((x) => x.length >= 3 && ENGLISH.has(x))) out.english++;
      else { out.hindiScore += 1; out.strongHindi++; }
      continue;
    }
    if (LOAN_SHAPE.test(w)) { if (expectEnglish) out.english++; else out.unknown++; continue; }
    out.unknown++;
  }
  return out;
}

/** English in Devanagari when English is expected: two English words at least, twice as many as the Hindi ones, and
    at most one clear Hindi word */
function devanagariIsEnglish(r: DevanagariReading): boolean {
  return r.english >= 2 && r.english >= 2 * r.hindiScore && r.strongHindi <= 1;
}

/** what the session expects to hear: English (the call is in English, or the customer asked for it) */
export interface LangExpectation { english?: boolean }

/* script ranges, and the call languages each may be (the first one enabled wins) */
const SCRIPTS: Array<[RegExp, LangCode[]]> = [
  [/[ऀ-ॿ]/u, ['hi', 'hg', 'mr']],
  [/[஀-௿]/u, ['ta']],
  [/[ঀ-৿]/u, ['bn', 'as']],
  [/[ఀ-౿]/u, ['te']],
  [/[ಀ-೿]/u, ['kn']],
  [/[ഀ-ൿ]/u, ['ml']],
  [/[઀-૿]/u, ['gu']],
  [/[਀-੿]/u, ['pa']],
  [/[଀-୿]/u, ['or']],
  [/[؀-ۿ]/u, ['ur']],
];
const LATIN_WORD = /^[a-z][a-z']*$/;

function pick(candidates: readonly LangCode[], enabled: readonly LangCode[]): LangCode | null {
  if (!enabled.length) return candidates[0] ?? null;
  return candidates.find(c => enabled.includes(c)) ?? null;
}

/** the words of an utterance, lower case, punctuation and digits dropped */
export function wordsOf(text: string): string[] {
  return String(text ?? '').normalize('NFC').toLowerCase().replace(/[’‘`]/g, "'")
    .split(/[^\p{L}\p{M}']+/u).map(w => w.replace(/^'+|'+$/g, '')).filter(Boolean);
}

export interface RomanReading {
  words: number;
  /** strong Hindi words count 1, weak ones 0.5 */
  hindiScore: number;
  strongHindi: number;
  english: number;
}

/** how Hindi and how English a Roman-letter utterance is */
export function readRoman(text: string): RomanReading {
  const ws = wordsOf(text).filter(w => LATIN_WORD.test(w));
  let hindiScore = 0, strongHindi = 0, english = 0;
  for (const w of ws) {
    const bare = w.replace(/'/g, '');
    if (STRONG_HINDI.has(bare)) { hindiScore += 1; strongHindi++; }
    else if (WEAK_HINDI.has(bare)) hindiScore += 0.5;
    else if (ENGLISH.has(bare) || ENGLISH.has(w)) english++;
  }
  return { words: ws.length, hindiScore, strongHindi, english };
}

/** true when Roman text is clearly Hindi: one strong Hindi word at least, and two Hindi words or 30% of them */
export function isRomanHindi(r: RomanReading): boolean {
  return r.strongHindi >= 1 && r.words >= 2 && (r.hindiScore >= 2 || r.hindiScore / r.words >= 0.3);
}

/** the call language of what the customer said, or null when the words do not say clearly */
export function detectSpokenLang(text: string, enabled: readonly LangCode[] = [], expect: LangExpectation = {}): LangCode | null {
  const said = String(text ?? '').normalize('NFC');
  if (!said.trim()) return null;
  // English expected, and the recogniser wrote it in Devanagari with Hindi look-alikes in it (see the top of the file)
  if (expect.english && /[ऀ-ॿ]/u.test(said) && devanagariIsEnglish(readDevanagari(said, true))) {
    const en = pick(['en'], enabled);
    if (en) return en;
  }
  // English in Devanagari is read as the English words (and is then Roman text below)
  const t = devanagariEnglish(said) ?? said;
  // another script decides at once, even for one word ("हाँ"), unless it is only a word or two among many in
  // Roman letters (a name). Devanagari mixed with Roman English words is how Hinglish is written by speech to
  // text in codemix mode and by people who type it so.
  const ws = wordsOf(t);
  const roman = ws.filter(w => LATIN_WORD.test(w)).length;
  let best: { cands: LangCode[]; n: number } | null = null;
  for (const [re, cands] of SCRIPTS) {
    const n = ws.filter(w => re.test(w)).length;
    if (n && (!best || n > best.n)) best = { cands, n };
  }
  if (best && best.n / (best.n + roman) >= 0.3) {
    if (best.cands[0] === 'hi' && roman) {
      const l = hindiOrHinglish('hi', t, enabled.length ? enabled : ['hi', 'hg']);
      return l && (!enabled.length || enabled.includes(l)) ? l : pick(best.cands, enabled);
    }
    return pick(best.cands, enabled);
  }

  const r = readRoman(t);
  if (r.words < 2) return null;
  if (isRomanHindi(r)) return pick(['hg', 'hi'], enabled);
  if (r.english >= 2 && r.english >= r.words * 0.5) return pick(['en'], enabled);
  return null;
}

/** Whether a switch the words point to is clear enough to follow. Hindi and Hinglish speakers use short English
    phrases all the time ("yes, correct", "SMS please"), so a Hindi or Hinglish call moves to English only on an
    answer of three English words or more with no Hindi word in it ("yes I am speaking", "यस प्लीज़ रिन्यू इट").
    Every other switch the detector reports is clear enough. With `expect.english` (the customer asked for English) a
    Devanagari answer is read with readDevanagari. */
export function clearSwitch(from: LangCode, to: LangCode, text: string, expect: LangExpectation = {}): boolean {
  if (HINDI_FAMILY.has(from) && to === 'en') {
    // the customer asked for English: English in Devanagari with Hindi look-alikes is clear enough to go back to it
    if (expect.english && /[ऀ-ॿ]/u.test(text)) return devanagariIsEnglish(readDevanagari(text, true));
    const r = readRoman(devanagariEnglish(text) ?? text);
    return r.english >= 3 && r.hindiScore === 0;
  }
  return true;
}

/** Hindi as speech to text reports it (Sarvam says hi-IN for Hindi and Hinglish alike), told apart by the
    transcript and the call:
    - a Roman transcript with Hindi words (the browser, or a romanised transcript) is Hinglish;
    - in "codemix" mode Sarvam writes Hindi words in Devanagari and English words in Roman letters, so the share
      of Roman words says how much English the customer mixes in. On a Hinglish call any English word, or a
      short reply, keeps Hinglish (Hinglish speakers say "हाँ जी" too); on a Hindi call it takes half the words in
      English to move to Hinglish; from any other language a quarter.
    Returns `lang` unchanged when it is not Hindi or the call does not have both Hindi and Hinglish. */
export function hindiOrHinglish(lang: LangCode | undefined, transcript: string, enabled: readonly LangCode[], current?: LangCode): LangCode | undefined {
  if (lang !== 'hi') return lang;
  const hasHg = enabled.includes('hg'), hasHi = enabled.includes('hi');
  if (!hasHg) return 'hi';
  if (!hasHi) return 'hg';
  const ws = wordsOf(transcript);
  const deva = ws.filter(w => /[ऀ-ॿ]/u.test(w)).length;
  const roman = ws.filter(w => LATIN_WORD.test(w)).length;
  // no transcript in the customer's script to go by: stay where Hindi already is, else Hinglish (see the Sarvam
  // speech to text for why)
  if (!deva) return roman ? 'hg' : current === 'hi' ? 'hi' : 'hg';
  const share = roman / (roman + deva);
  if (current === 'hg') return roman > 0 || ws.length < 4 ? 'hg' : 'hi';
  if (current === 'hi') return share >= 0.5 ? 'hg' : 'hi';
  return share >= 0.25 ? 'hg' : 'hi';
}
