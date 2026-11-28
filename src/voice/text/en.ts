/* English speech text for the hosted voice: numbers, rupee amounts, clock times and digit
   strings spelled out the way an Indian English speaker reads them (lakh and crore). Ported
   from the demo's tools/voice/normalize_en.py, which produced the English lines checked by
   listening back on 22 November 2026; the phoneme markup of the demo's local voice is not
   ported, because the hosted voice reads it aloud. */

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve',
  'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function under100(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10), o = n % 10;
  return TENS[t] + (o ? '-' + ONES[o] : '');
}

function under1000(n: number): string {
  const h = Math.floor(n / 100), r = n % 100;
  if (!h) return under100(r);
  return ONES[h] + ' hundred' + (r ? ' and ' + under100(r) : '');
}

/** Indian convention: 31990 -> "thirty-one thousand nine hundred and ninety"; 144170 -> "one lakh forty-four thousand ..." */
export function numberToWordsEn(value: number): string {
  let n = Math.floor(Math.abs(value));
  if (n === 0) return 'zero';
  const parts: string[] = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1000); n %= 1000;
  if (crore) parts.push(numberToWordsEn(crore) + ' crore');
  if (lakh) parts.push(under100(lakh) + ' lakh');
  if (thousand) parts.push(under100(thousand) + ' thousand');
  if (n) parts.push((parts.length && n < 100 ? 'and ' : '') + under1000(n));
  return (value < 0 ? 'minus ' : '') + parts.join(' ');
}

function spokenTime(h: string, m: string, ap: string): string {
  const hh = Number(h), mm = Number(m);
  const mins = mm === 0 ? '' : mm < 10 ? ' oh ' + ONES[mm] : ' ' + under100(mm);
  return ONES[hh] + mins + ' ' + ap.toUpperCase();
}

/** '6924' -> 'six nine two four'; groups split by spaces become comma-separated phrases */
export function digitsEn(s: string): string {
  return s.trim().split(/\s+/).filter(Boolean)
    .map(g => [...g].map(c => (/\d/.test(c) ? ONES[Number(c)] : c)).join(' '))
    .join(', ');
}

const num = (s: string) => Number(s.replace(/,/g, ''));

export function englishSpeech(raw: string): string {
  let t = raw;
  t = t.replace(/\[\[d:([^\]]+)\]\]/g, (_, d: string) => digitsEn(d));
  t = t.replace(/₹\s?([\d,]+)/g, (_, a: string) => numberToWordsEn(num(a)) + ' rupees');
  t = t.replace(/\b(\d{1,2}):(\d{2})\s?(AM|PM|am|pm)\b/g, (_, h: string, m: string, ap: string) => spokenTime(h, m, ap));
  t = t.replace(/(\d+)\s?%/g, '$1 percent');
  t = t.replace(/\b\d[\d,]*\b/g, m => numberToWordsEn(num(m)));
  t = t.replace(/\bMr\.(?=\s)/g, 'Mister');
  t = t.replace(/\bMrs\.(?=\s)/g, 'Missus');
  t = t.replace(/\bMs\.(?=\s)/g, 'Miz');
  t = t.replace(/\bDr\.(?=\s)/g, 'Doctor');
  return t.replace(/\s+/g, ' ').trim();
}
