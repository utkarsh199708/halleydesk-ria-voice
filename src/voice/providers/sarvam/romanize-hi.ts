/* Render Hindi realtime partials in Latin script. The provider applies its more accurate `translit`
   mode to phrase finals; these short live updates are provisional and are replaced by that final. */
const VOWELS: Record<string, string> = {
  'अ': 'a', 'आ': 'aa', 'इ': 'i', 'ई': 'ee', 'उ': 'u', 'ऊ': 'oo', 'ऋ': 'ri', 'ए': 'e', 'ऐ': 'ai', 'ओ': 'o', 'औ': 'au', 'ऑ': 'o',
};
const MATRAS: Record<string, string> = {
  'ा': 'aa', 'ि': 'i', 'ी': 'ee', 'ु': 'u', 'ू': 'oo', 'ृ': 'ri', 'े': 'e', 'ै': 'ai', 'ो': 'o', 'ौ': 'au', 'ॅ': 'e', 'ॉ': 'o',
};
const CONSONANTS: Record<string, string> = {
  'क': 'k', 'ख': 'kh', 'ग': 'g', 'घ': 'gh', 'ङ': 'ng', 'च': 'ch', 'छ': 'chh', 'ज': 'j', 'झ': 'jh', 'ञ': 'ny',
  'ट': 't', 'ठ': 'th', 'ड': 'd', 'ढ': 'dh', 'ण': 'n', 'त': 't', 'थ': 'th', 'द': 'd', 'ध': 'dh', 'न': 'n',
  'प': 'p', 'फ': 'ph', 'ब': 'b', 'भ': 'bh', 'म': 'm', 'य': 'y', 'र': 'r', 'ल': 'l', 'व': 'v', 'श': 'sh', 'ष': 'sh', 'स': 's', 'ह': 'h',
};
const NUKTA: Record<string, string> = { 'क': 'q', 'ख': 'kh', 'ग': 'gh', 'ज': 'z', 'ड': 'r', 'ढ': 'rh', 'फ': 'f', 'य': 'y' };
const DIGITS = '0123456789';
const DEVANAGARI_DIGITS = '०१२३४५६७८९';
const VIRAMA = '्';
const NUKTA_MARK = '़';
const BOUNDARY = /^[\s।॥,.;:!?()[\]{}"'“”‘’—–-]$/u;

export function romanizeHindiPartial(text: string): string {
  const chars = [...text];
  let out = '';
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i];
    const next = chars[i + 1];
    if (VOWELS[ch]) { out += VOWELS[ch]; continue; }
    if (CONSONANTS[ch]) {
      const nukta = next === NUKTA_MARK;
      const stem = nukta ? (NUKTA[ch] ?? CONSONANTS[ch]) : CONSONANTS[ch];
      let j = i + (nukta ? 2 : 1);
      out += stem;
      if (MATRAS[chars[j]]) { out += MATRAS[chars[j]]; i = j; continue; }
      if (chars[j] === VIRAMA) { i = j; continue; }
      if (j >= chars.length || BOUNDARY.test(chars[j])) continue;
      out += 'a';
      continue;
    }
    if (ch === VIRAMA || ch === NUKTA_MARK || ch === '‍' || ch === '‌') continue;
    if (ch === 'ं' || ch === 'ँ') { out += 'n'; continue; }
    if (ch === 'ः') { out += 'h'; continue; }
    const digit = DEVANAGARI_DIGITS.indexOf(ch);
    if (digit >= 0) { out += DIGITS[digit]; continue; }
    out += ch === '।' || ch === '॥' ? ' ' : ch;
  }
  return out.replace(/\s+/g, ' ').trim();
}
