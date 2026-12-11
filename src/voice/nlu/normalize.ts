/* Turning what the customer said into comparable tokens. */
import { CONTRACTIONS, DEVANAGARI_ENGLISH, DEVANAGARI_WORDS, FILLERS, LANGUAGE_NAMES, NATIVE_WORDS, NUMBER_WORDS, PATTERNS, PHRASES, STOPWORDS, WORDS } from './lexicon.js';

export interface Tokens {
  /** lower-cased English with contractions expanded and punctuation removed */
  clean: string;
  /** content tokens: concepts ('#price'), canonical words and numbers ('n2') */
  tokens: string[];
  /** true when nothing but fillers was said */
  empty: boolean;
}

const PHRASE_RES: Array<[RegExp, string]> = PHRASES.map(([p, r]) => [new RegExp('(?<![a-z#])' + p.replace(/ /g, '\\s+') + '(?![a-z])', 'g'), ' ' + r + ' ']);
/** a bare "one" is a number only after these words (otherwise "the cheaper one" would read as option 1) */
const ONE_AFTER = new Set(['option', 'number', 'plan', 'quote', 'choice', 'slot', 'no', 'insurer']);

/** a Devanagari word as the table is keyed: no nukta, chandrabindu read as anusvara */
function devaKey(w: string): string {
  return w.normalize('NFD').replace(/\u093C/g, '').replace(/\u0901/g, '\u0902').normalize('NFC');
}
/* English words in Devanagari ("यस", "प्लीज़") are read as the English words; where a spelling is in both tables the
   Hindi reading wins (the English table leaves such words out anyway) */
const DEVA_EN = new Map<string, string>(Object.entries(DEVANAGARI_ENGLISH).map(([k, v]) => [devaKey(k), v]));
const DEVA = new Map<string, string>([...DEVA_EN, ...Object.entries(DEVANAGARI_WORDS).map(([k, v]) => [devaKey(k), v] as [string, string])]);
const DEVA_DIGITS = '०१२३४५६७८९';
export const HAS_DEVANAGARI = /[\u0900-\u097F]/u;

/** Hindi in Devanagari with the words of a renewal call in Roman letters, so the Hinglish phrases and words read it;
    other words, Roman words and punctuation stay as they were */
/* A few Tamil-script words a customer says at the identity and callback questions, read through the Roman spellings
   the rules already know ("அவங்க வீட்டில் இல்லை" -> "avanga veettil illai", "ஆறு மணிக்கு மேல" -> "6 baje ke baad") */
const TAMIL_WORDS: Readonly<Record<string, string>> = {
  'அவங்க': 'avanga', 'அவர்': 'avar', 'அவள்': 'aval', 'வீட்டில்': 'veettil', 'வீட்ல': 'veetla', 'வீட்டுல': 'veetla', 'இல்லை': 'illai', 'இல்ல': 'illa',
  'இல்லைங்க': 'illainga', 'வெளியே': 'veliye', 'வெளியில': 'veliye', 'சாயங்காலம்': 'saayangalam', 'சாயந்திரம்': 'saayangalam', 'மாலை': 'maalai',
  'காலை': 'morning', 'காலையில': 'morning', 'காலையில்': 'morning', 'மதியம்': 'afternoon', 'நாளைக்கு': 'tomorrow', 'நாளை': 'tomorrow', 'இன்னைக்கு': 'today',
  'ஒன்று': '1', 'ஒரு': '1', 'இரண்டு': '2', 'ரெண்டு': '2', 'மூணு': '3', 'மூன்று': '3', 'நாலு': '4', 'நான்கு': '4', 'அஞ்சு': '5', 'ஐந்து': '5',
  'ஆறு': '6', 'ஏழு': '7', 'எட்டு': '8', 'ஒன்பது': '9', 'பத்து': '10', 'மணிக்கு': 'baje', 'மணி': 'baje', 'மேல': 'ke baad', 'மேல்': 'ke baad',
  'அப்புறம்': 'later', 'பிறகு': 'later', 'கூப்பிடுங்க': 'call', 'கால்': 'call', 'பண்ணுங்க': 'karo',
};
const HAS_TAMIL = /[\u0B80-\u0BFF]/u;
function romanizeTamil(text: string): string {
  if (!HAS_TAMIL.test(text)) return text;
  return text.normalize('NFC').replace(/[\u0B80-\u0BFF]+/gu, (w) => TAMIL_WORDS[w] ?? w);
}

export function romanizeHindi(text: string): string {
  text = romanizeTamil(text);
  if (!HAS_DEVANAGARI.test(text)) return text;
  return text.normalize('NFC')
    .replace(/[०-९]/gu, (d) => String(DEVA_DIGITS.indexOf(d)))
    .replace(/[\u0900-\u097F]+/gu, (w) => {
      const k = devaKey(w.replace(/[।॥]/gu, ''));
      const r = DEVA.get(k);
      return r === undefined ? w : w.replace(/[^।॥]+/u, r);
    });
}

/** The text with its Devanagari words read as English when every Devanagari word in it is an English word
    written in Devanagari ("यस आई एम स्पीकिंग" -> "yes i am speaking"); null when any of them is not (Hindi), or
    there is no Devanagari. Roman words are kept as they are. */
export function devanagariEnglish(text: string): string | null {
  const t = String(text ?? '').normalize('NFC');
  if (!HAS_DEVANAGARI.test(t)) return null;
  let all = true;
  const out = t.replace(/[\u0900-\u097F]+/gu, (w) => {
    const bare = w.replace(/[।॥]/gu, '');
    if (!bare) return w;
    const r = DEVA_EN.get(devaKey(bare));
    if (r === undefined) { all = false; return w; }
    return w.replace(/[^।॥]+/u, r);
  });
  return all ? out : null;
}

export function stem(w: string): string {
  if (w.length > 5 && w.endsWith('ing')) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith('ed')) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

export function cleanEnglish(text: string): string {
  let t = text.toLowerCase().normalize('NFC').replace(/[’‘`]/g, "'");
  for (const [re, rep] of CONTRACTIONS) t = t.replace(re, rep);
  // keep letters of any script, digits, '#', ':' between digits (times), and '₹'
  t = t.replace(/(\d):(\d)/g, '$1§$2').replace(/(\d),(\d)/g, '$1$2');
  t = t.replace(/[^\p{L}\p{M}\p{N}#§₹\s-]/gu, ' ').replace(/§/g, ':').replace(/(?<!\p{L})-|-(?!\p{L})/gu, ' ');
  return t.replace(/\s+/g, ' ').trim();
}

export function tokenize(english: string, native = ''): Tokens {
  const clean = cleanEnglish(english);
  let t = ' ' + clean + ' ';
  for (const [re, rep] of PATTERNS) t = t.replace(re, rep);
  for (const [re, rep] of PHRASE_RES) t = t.replace(re, rep);
  const words = t.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let meaningful = 0;
  words.forEach((w, i) => {
    if (!FILLERS.has(w)) meaningful++;
    if (w.startsWith('#')) { out.push(w); return; }
    const mapped = WORDS[w] ?? WORDS[stem(w)] ?? nearWord(w);
    if (mapped) { out.push(mapped); return; }
    // "Insurer A", "option B": a single letter after these words is a name, not an article
    if (/^[a-z]$/.test(w) && ONE_AFTER.has(words[i - 1] ?? '')) { out.push(w); return; }
    if (LANGUAGE_NAMES.some(([re]) => re.test(w))) { out.push('#lang'); return; }
    if (w === 'one') {
      if (ONE_AFTER.has(words[i - 1] ?? '') || words.length === 1) out.push('n1');
      return;
    }
    if (w in NUMBER_WORDS) { out.push('n' + NUMBER_WORDS[w]); return; }
    if (/^\d+$/.test(w)) { out.push('n' + Number(w)); return; }
    if (STOPWORDS.has(w) || FILLERS.has(w)) return;
    if (/^\p{L}/u.test(w) && !/^[a-z]/.test(w)) return; // native-script words are read below
    out.push(stem(w));
  });
  for (const w of native.normalize('NFC').split(/[\s,.!?।]+/u).filter(Boolean)) {
    if (LANGUAGE_NAMES.some(([re]) => re.test(w))) { out.push('#lang'); meaningful++; continue; }
    for (const [re, tok] of NATIVE_WORDS) if (re.test(w)) { out.push(tok); meaningful++; break; }
  }
  return { clean, tokens: out, empty: meaningful === 0 };
}

/* Speech to text gets a letter wrong now and then ("renewl", "whatsaap"). A long word that is one edit away
   from exactly one lexicon word is read as that word (RR-256). Short words are left alone: at four letters
   one edit turns too many words into others. */
const LONG_WORDS = Object.keys(WORDS).filter(k => k.length >= 6);
const nearCache = new Map<string, string | undefined>();
function nearWord(w: string): string | undefined {
  // a held or doubled letter ("yesss", "okk") is the same word
  const single = w.replace(/(.)\1+/g, '$1');
  if (single !== w && WORDS[single]) return WORDS[single];
  if (w.length < 6 || !/^[a-z]+$/.test(w)) return undefined;
  if (nearCache.has(w)) return nearCache.get(w);
  const hits = new Set(LONG_WORDS.filter(k => Math.abs(k.length - w.length) <= 1 && k[0] === w[0] && editDistance(k, w) === 1).map(k => WORDS[k]));
  const out = hits.size === 1 ? [...hits][0] : undefined;
  if (nearCache.size < 5000) nearCache.set(w, out);
  return out;
}

export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = up;
    }
  }
  return prev[b.length];
}

/** concept and number tokens matter more than plain words */
export function weight(tok: string): number {
  if (tok.startsWith('#')) return 2;
  if (/^n\d+$/.test(tok)) return 1.5;
  return 1;
}
