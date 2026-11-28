/* Tamil speech text for the hosted voice. Ported from the demo's tested
   tools/voice-ta/tamil_text.py, normalize(..., keep_english=True): numbers, rupee amounts,
   percentages, clock times and digit strings become Tamil words (Indian grouping: ஆயிரம்,
   லட்சம், கோடி; adjectival forms before a noun; X-and-a-half as -அரை); English words such as
   WhatsApp or the broker's name stay as written, because Bulbul reads mixed Tamil and English.

   Python's \b and \w treat Tamil letters as word characters; JavaScript's do not, so the word
   boundaries here are written out with Unicode classes to behave the same way. */

const PULLI = '்';
const U_SIGN = 'ு';
const VOWEL_SIGN: Record<string, string> = {
  'அ': '', 'ஆ': 'ா', 'இ': 'ி', 'ஈ': 'ீ', 'உ': 'ு', 'ஊ': 'ூ', 'எ': 'ெ', 'ஏ': 'ே', 'ஐ': 'ை', 'ஒ': 'ொ', 'ஓ': 'ோ', 'ஔ': 'ௌ',
};
const UNITS = ['பூஜ்ஜியம்', 'ஒன்று', 'இரண்டு', 'மூன்று', 'நான்கு', 'ஐந்து', 'ஆறு', 'ஏழு', 'எட்டு', 'ஒன்பது'];
const TEENS = ['பத்து', 'பதினொன்று', 'பன்னிரண்டு', 'பதின்மூன்று', 'பதினான்கு', 'பதினைந்து', 'பதினாறு', 'பதினேழு', 'பதினெட்டு', 'பத்தொன்பது'];
const TENS: Record<number, string> = { 2: 'இருபது', 3: 'முப்பது', 4: 'நாற்பது', 5: 'ஐம்பது', 6: 'அறுபது', 7: 'எழுபது', 8: 'எண்பது', 9: 'தொண்ணூறு' };
const TENS_BASE: Record<number, string> = { 2: 'இருபத்த', 3: 'முப்பத்த', 4: 'நாற்பத்த', 5: 'ஐம்பத்த', 6: 'அறுபத்த', 7: 'எழுபத்த', 8: 'எண்பத்த', 9: 'தொண்ணூற்ற' };
const HUNDREDS: Record<number, string> = { 1: 'நூறு', 2: 'இருநூறு', 3: 'முந்நூறு', 4: 'நானூறு', 5: 'ஐந்நூறு', 6: 'அறுநூறு', 7: 'எழுநூறு', 8: 'எண்ணூறு', 9: 'தொள்ளாயிரம்' };
const HUNDREDS_COMB: Record<number, string> = { 1: 'நூற்று', 2: 'இருநூற்று', 3: 'முந்நூற்று', 4: 'நானூற்று', 5: 'ஐந்நூற்று', 6: 'அறுநூற்று', 7: 'எழுநூற்று', 8: 'எண்ணூற்று', 9: 'தொள்ளாயிரத்து' };
const THOUSAND_FUSED: Record<number, string> = {
  1: 'ஆயிரம்', 2: 'இரண்டாயிரம்', 3: 'மூவாயிரம்', 4: 'நான்காயிரம்', 5: 'ஐந்தாயிரம்', 6: 'ஆறாயிரம்', 7: 'ஏழாயிரம்', 8: 'எட்டாயிரம்',
  9: 'ஒன்பதாயிரம்', 10: 'பத்தாயிரம்', 11: 'பதினோராயிரம்', 12: 'பன்னிரண்டாயிரம்', 13: 'பதின்மூன்றாயிரம்', 14: 'பதினான்காயிரம்',
  15: 'பதினைந்தாயிரம்', 16: 'பதினாறாயிரம்', 17: 'பதினேழாயிரம்', 18: 'பதினெட்டாயிரம்', 19: 'பத்தொன்பதாயிரம்', 20: 'இருபதாயிரம்',
  30: 'முப்பதாயிரம்', 40: 'நாற்பதாயிரம்', 50: 'ஐம்பதாயிரம்', 60: 'அறுபதாயிரம்', 70: 'எழுபதாயிரம்', 80: 'எண்பதாயிரம்', 90: 'தொண்ணூறாயிரம்',
};
const THOUSAND_UNIT: Record<number, string> = { 1: 'ஓராயிரம்', 2: 'இரண்டாயிரம்', 3: 'மூவாயிரம்', 4: 'நான்காயிரம்', 5: 'ஐந்தாயிரம்', 6: 'ஆறாயிரம்', 7: 'ஏழாயிரம்', 8: 'எட்டாயிரம்', 9: 'ஒன்பதாயிரம்' };
const ADJECTIVAL: Array<[string, string]> = [['ஒன்று', 'ஒரு'], ['பதினொன்று', 'பதினொரு']];

/** join a combining base (இருபத்த) with the next word, with vowel sandhi: இருபத்தொன்று, இருபத்து மூன்று */
function join(baseWord: string, word: string): string {
  const first = word[0];
  if (first in VOWEL_SIGN) return baseWord + VOWEL_SIGN[first] + word.slice(1);
  return baseWord + U_SIGN + ' ' + word;
}

function comb(word: string): string {
  return word.endsWith('ம்') ? word.slice(0, -2) + 'த்து' : word;
}

function below100(n: number): string {
  if (n < 10) return UNITS[n];
  if (n < 20) return TEENS[n - 10];
  const t = Math.floor(n / 10), u = n % 10;
  return u === 0 ? TENS[t] : join(TENS_BASE[t], UNITS[u]);
}

function below1000(n: number): string {
  if (n < 100) return below100(n);
  const h = Math.floor(n / 100), r = n % 100;
  return r === 0 ? HUNDREDS[h] : HUNDREDS_COMB[h] + ' ' + below100(r);
}

function thousands(m: number): string {
  if (THOUSAND_FUSED[m]) return THOUSAND_FUSED[m];
  const t = Math.floor(m / 10), u = m % 10;
  return join(TENS_BASE[t], THOUSAND_UNIT[u]);
}

/** cardinal number in Tamil words, Indian grouping */
export function numberToWordsTa(value: number): string {
  let n = Math.floor(value);
  if (n < 0) return 'மைனஸ் ' + numberToWordsTa(-n);
  if (n < 1000) return below1000(n);
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thou = Math.floor(n / 1000); const rest = n % 1000;
  if (crore) parts.push(crore === 1 ? 'ஒரு கோடி' : numberToWordsTa(crore) + ' கோடி');
  if (lakh) parts.push((lakh === 1 ? 'ஒரு' : below100(lakh)) + ' லட்சம்');
  if (thou) parts.push(thousands(thou));
  if (rest) parts.push(below1000(rest));
  return parts.map((p, i) => (i < parts.length - 1 ? (p.endsWith('கோடி') ? p + 'யே' : comb(p)) : p)).join(' ');
}

/** the form used directly before a noun: ஒன்று -> ஒரு */
export function adjectival(words: string): string {
  for (const [full, adj] of ADJECTIVAL) if (words.endsWith(full)) return words.slice(0, -full.length) + adj;
  if (words.endsWith('ொன்று')) return words.slice(0, -'ொன்று'.length) + 'ொரு';
  return words;
}

export function digitsTa(s: string): string {
  return [...s].filter(c => /\d/.test(c)).map(d => UNITS[Number(d)]).join(' ');
}

function withArai(words: string): string {
  return words.endsWith(U_SIGN) ? words.slice(0, -1) + 'ரை' : words + ' அரை';
}

// Python's \w for str patterns: letters and digits of any script, and underscore (not combining marks)
const W = String.raw`[\p{L}\p{N}_]`;
const B = String.raw`(?:(?<=${W})(?!${W})|(?<!${W})(?=${W}))`;
const TAMIL = '[஀-௿]';
const NUM = String.raw`\d{1,3}(?:,\d{2,3})+|\d+`;
const re = (s: string) => new RegExp(s, 'gu');
const toInt = (s: string) => Number(s.replace(/,/g, ''));

export function tamilSpeech(text: string): string {
  let t = text.normalize('NFC');
  t = t.replace(/[‌‍]/g, '').replace(/ /g, ' ');
  t = t.replace(/[“”"«»]/g, '');
  t = t.replace(/’/g, "'").replace(/‘/g, "'").replace(/–/g, '-').replace(/—/g, ', ');

  t = t.replace(re(String.raw`(திருமதி|திரு|செல்வி|டாக்டர்|Dr|Mrs|Mr|Ms)\.\s*`), '$1 ');

  t = t.replace(re(String.raw`(?:₹|Rs\.?|INR|ரூ\.?)\s*((?:${NUM})(?:\.\d+)?)(?:\s*/-)?`), (_, amount: string) => {
    if (amount.includes('.')) {
      const [r, p0] = amount.split('.', 2);
      const p = (p0 + '0').slice(0, 2);
      let w = numberToWordsTa(toInt(r)) + ' ரூபாய்';
      if (Number(p)) w += ' ' + numberToWordsTa(Number(p)) + ' பைசா';
      return w + ' ';
    }
    return numberToWordsTa(toInt(amount)) + ' ரூபாய் ';
  });

  t = t.replace(/(\d+(?:\.\d+)?)\s*%/g, (_, n: string) => {
    if (n.includes('.')) {
      const [a, b] = n.split('.', 2);
      return numberToWordsTa(Number(a)) + ' புள்ளி ' + digitsTa(b) + ' சதவீதம்';
    }
    return numberToWordsTa(Number(n)) + ' சதவீதம்';
  });

  t = t.replace(re(String.raw`${B}(\d{1,2}):(\d{2})${B}`), (_, h: string, mi: string) => {
    const hw = numberToWordsTa(Number(h));
    const m = Number(mi);
    if (m === 0) return adjectival(hw);
    if (m === 30) return withArai(hw);
    return adjectival(hw) + ' மணி ' + numberToWordsTa(m) + ' நிமிடம்';
  });
  // the Tamil lines say காலை / மதியம் / மாலை themselves; an English AM or PM would be read out
  t = t.replace(re(String.raw`\s*${B}(?:AM|am|a\.m\.)(?!\p{L})`), '');
  t = t.replace(re(String.raw`\s*${B}(?:PM|pm|p\.m\.)(?!\p{L})`), '');

  // phone-like groups "044 2345 6789" (7 or more digits in all): digit by digit
  t = t.replace(re(String.raw`(?<![,\d])\d+(?:[ \-]\d+)+${B}`), g => ([...g].filter(c => /\d/.test(c)).length >= 7 ? digitsTa(g) : g));
  // single digits separated by spaces: "6 9 2 4"
  t = t.replace(re(String.raw`${B}\d(?:[ \-]\d${B}){1,}`), g => digitsTa(g));
  // 7+ digit runs or a leading zero: digit by digit
  t = t.replace(re(String.raw`(?<![,\d])(?:0\d+|\d{7,})${B}(?!,\d)`), g => digitsTa(g));
  t = t.replace(re(String.raw`${B}(\d+)\.(\d+)${B}`), (_, a: string, b: string) => numberToWordsTa(Number(a)) + ' புள்ளி ' + digitsTa(b));

  t = t.replace(re('(' + NUM + ')'), (m: string, _g: string, offset: number, whole: string) => {
    const w = numberToWordsTa(toInt(m));
    const next = whole.slice(offset + m.length, offset + m.length + 3);
    return new RegExp(String.raw`^\s*${TAMIL}`, 'u').test(next) ? adjectival(w) : w;
  });

  // a number word + "-ல்" (a registration ending in ...): the locative form
  t = t.replace(re(String.raw`(${TAMIL}+)-ல்`), (_, w: string) => {
    if (w.endsWith('ம்')) return w.slice(0, -2) + 'த்தில்';
    if (w.endsWith(U_SIGN)) return w.slice(0, -1) + 'ில்';
    return w + 'இல்';
  });

  t = t.replace(/\s+([,.!?;:])/g, '$1');
  return t.replace(/\s+/g, ' ').trim();
}

export { PULLI };
