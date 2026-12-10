/* Turning what the customer said into comparable tokens. */
import { CONTRACTIONS, FILLERS, LANGUAGE_NAMES, NATIVE_WORDS, NUMBER_WORDS, PATTERNS, PHRASES, STOPWORDS, WORDS } from './lexicon.js';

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
