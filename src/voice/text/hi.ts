/* Hindi and Hinglish speech text in Roman script (RR-278): amounts, clock times, percentages,
   dates, phone numbers and plain numbers spelled the way an Indian speaker says them
   ("barah hazaar paanch sau rupaye", "shaam saadhe paanch baje").

   Only text written in Roman script comes here. Devanagari lines keep going to the provider's
   own normalisation, which has not been checked by listening back. */

const BELOW_100 = [
  'shunya', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhah', 'saat', 'aath', 'nau',
  'das', 'gyarah', 'barah', 'terah', 'chaudah', 'pandrah', 'solah', 'satrah', 'atharah', 'unnees',
  'bees', 'ikkees', 'baees', 'teis', 'chaubees', 'pachchees', 'chhabbees', 'sattaees', 'atthaees', 'untees',
  'tees', 'ikatees', 'battees', 'taintees', 'chauntees', 'paintees', 'chhattees', 'saintees', 'adtees', 'untaalees',
  'chaalees', 'iktaalees', 'bayaalees', 'taintaalees', 'chauntaalees', 'paintaalees', 'chhiyaalees', 'saintaalees', 'adtaalees', 'unchaas',
  'pachaas', 'ikyaavan', 'baavan', 'tirpan', 'chauvan', 'pachpan', 'chhappan', 'sattaavan', 'atthaavan', 'unsath',
  'saath', 'iksath', 'baasath', 'tirsath', 'chausath', 'painsath', 'chhiyaasath', 'sadsath', 'adsath', 'unhattar',
  'sattar', 'ikhattar', 'bahattar', 'tihattar', 'chauhattar', 'pachhattar', 'chhihattar', 'satattar', 'athhattar', 'unaasi',
  'assi', 'ikyaasi', 'bayaasi', 'tiraasi', 'chauraasi', 'pachaasi', 'chhiyaasi', 'sattaasi', 'atthaasi', 'navaasi',
  'nabbe', 'ikyaanave', 'baanave', 'tiraanave', 'chauraanave', 'pachaanave', 'chhiyaanave', 'sattaanave', 'atthaanave', 'ninyaanave',
];
const DIGIT_WORDS = ['zero', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhah', 'saat', 'aath', 'nau'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** Indian grouping: 12500 -> "barah hazaar paanch sau", 144170 -> "ek lakh chauvaalis hazaar ek sau sattar" */
export function numberToWordsHi(value: number): string {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return BELOW_100[0];
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1000); n %= 1000;
  const hundred = Math.floor(n / 100); n %= 100;
  if (crore) parts.push(numberToWordsHi(crore) + ' crore');
  if (lakh) parts.push(BELOW_100[lakh] + ' lakh');
  if (thousand) parts.push(BELOW_100[thousand] + ' hazaar');
  if (hundred) parts.push(hundred === 1 && !parts.length && !n ? 'sau' : BELOW_100[hundred] + ' sau');
  if (n) parts.push(BELOW_100[n]);
  return (value < 0 ? 'minus ' : '') + parts.join(' ');
}

export function digitsHi(s: string): string {
  return [...s].filter(c => /\d/.test(c)).map(c => DIGIT_WORDS[Number(c)]).join(' ');
}

/** the part of the day a Hindi speaker names before the hour */
function dayPart(h24: number): string {
  if (h24 >= 4 && h24 < 12) return 'subah';
  if (h24 >= 12 && h24 < 16) return 'dopahar';
  if (h24 >= 16 && h24 < 20) return 'shaam';
  return 'raat';
}

function hourWord(h12: number): string { return BELOW_100[h12]; }

export function spokenTimeHi(h: number, m: number, ap?: string): string {
  let h24 = h;
  if (ap) {
    const pm = /^p/i.test(ap);
    h24 = h % 12 + (pm ? 12 : 0);
  }
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const next12 = (h12 % 12) + 1;
  const part = ap || h24 >= 13 || h === 0 ? dayPart(h24) + ' ' : '';
  if (m === 0) return part + hourWord(h12) + ' baje';
  if (m === 30) {
    if (h12 === 1) return part + 'derh baje';
    if (h12 === 2) return part + 'dhai baje';
    return part + 'saadhe ' + hourWord(h12) + ' baje';
  }
  if (m === 15) return part + 'savaa ' + hourWord(h12) + ' baje';
  if (m === 45) return part + 'paune ' + hourWord(next12) + ' baje';
  return part + hourWord(h12) + ' baj kar ' + BELOW_100[m] + ' minute';
}

const NUM = String.raw`\d{1,3}(?:,\d{2,3})+|\d+`;
const toInt = (s: string) => Number(s.replace(/,/g, ''));

function amountWords(amount: string): string {
  if (amount.includes('.')) {
    const [r, p0] = amount.split('.', 2);
    const p = Number((p0 + '0').slice(0, 2));
    return numberToWordsHi(toInt(r)) + ' rupaye' + (p ? ' ' + numberToWordsHi(p) + ' paise' : '');
  }
  return numberToWordsHi(toInt(amount)) + ' rupaye';
}

export function hinglishSpeech(raw: string): string {
  let t = raw;
  t = t.replace(/\[\[d:([^\]]+)\]\]/g, (_, d: string) => digitsHi(d));
  // phone numbers first, so their digits are not read as amounts: +91 98765 43210, 98765-43210, 9876543210
  t = t.replace(/(\+91[\s-]?)?(?<![\d,])[6-9]\d{4}[\s-]?\d{5}(?!\d)/g, (m: string, cc?: string) => (cc ? 'plus nau ek ' : '') + digitsHi(m.replace(/^\+91/, '')));
  t = t.replace(/(?:₹|Rs\.?|INR)\s*((?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d+)?)(?:\s*\/-)?/g, (_, a: string) => amountWords(a));
  t = t.replace(/(?<!\d)(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?!\d)/g, (_, d: string, mo: string, y: string) => {
    const month = MONTHS[Number(mo) - 1];
    return month ? numberToWordsHi(Number(d)) + ' ' + month + ' ' + numberToWordsHi(Number(y)) : _;
  });
  t = t.replace(new RegExp(String.raw`(?<!\d)(\d{1,2})\s(${MONTHS.join('|')})(?:\s(\d{4}))?(?!\d)`, 'g'),
    (_, d: string, mo: string, y?: string) => numberToWordsHi(Number(d)) + ' ' + mo + (y ? ' ' + numberToWordsHi(Number(y)) : ''));
  t = t.replace(/(?<!\d)(\d{1,2}):(\d{2})\s?(AM|PM|am|pm)(?![\p{L}])/gu, (_, h: string, m: string, ap: string) => spokenTimeHi(Number(h), Number(m), ap));
  t = t.replace(/(?<![\d:])([01]?\d|2[0-3]):([0-5]\d)(?![\d:])/g, (_, h: string, m: string) => spokenTimeHi(Number(h), Number(m)));
  t = t.replace(/(\d+)\.(\d+)\s?%/g, (_, a: string, b: string) => numberToWordsHi(Number(a)) + ' point ' + digitsHi(b) + ' pratishat');
  t = t.replace(/(\d+)\s?%/g, (_, n: string) => numberToWordsHi(Number(n)) + ' pratishat');
  t = t.replace(/(?<![\d,])(\d+)\.(\d+)(?!\d)/g, (_, a: string, b: string) => numberToWordsHi(Number(a)) + ' point ' + digitsHi(b));
  t = t.replace(/(?<![\d,])(?:0\d+|\d{8,})(?!\d)/g, g => digitsHi(g));
  t = t.replace(new RegExp(NUM, 'g'), m => numberToWordsHi(toInt(m)));
  t = t.replace(/\bMr\.(?=\s)/g, 'Mister').replace(/\bMrs\.(?=\s)/g, 'Missus').replace(/\bMs\.(?=\s)/g, 'Miss').replace(/\bDr\.(?=\s)/g, 'Doctor');
  return t.replace(/\s+/g, ' ').trim();
}
