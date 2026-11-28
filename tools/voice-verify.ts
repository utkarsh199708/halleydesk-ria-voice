/* Listen back to script lines: synthesize each at phone quality, transcribe it, and check
   that the digits match exactly and that no extra words were read out (the check that caught
   phoneme markup being read aloud on 22 November 2026).

     SARVAM_API_KEY=... npx tsx tools/voice-verify.ts lines.json [--max-chars 3000] [--min 0.9] [--dry-run] [--out DIR] [--base-url URL]

   lines.json: an array of { "key"?, "lang", "speak", "text"? } (SpokenLine fields), or
   { "lines": [...] }. "speak" is what the voice receives after speech text; "text" (or
   "speak" without markers) is what the digits are checked against. Exit code 1 when any line
   differs. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { PHONE_AUDIO } from '../src/voice/contracts.js';
import { writeWav } from '../src/voice/audio/index.js';
import { SarvamSpeechToText, SarvamVoice, sttCost, ttsCost } from '../src/voice/providers/sarvam/index.js';
import { findMarkup, speechText } from '../src/voice/text/index.js';

const Line = z.object({ key: z.string().optional(), lang: z.string().min(2), speak: z.string().min(1), text: z.string().optional() });
const File = z.union([z.array(Line), z.object({ lines: z.array(Line) })]);

const UNITS: Record<string, number> = Object.fromEntries('zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ').map((w, i) => [w, i]));
UNITS.oh = 0;
const TENS: Record<string, number> = Object.fromEntries('twenty thirty forty fifty sixty seventy eighty ninety'.split(' ').map((w, i) => [w, (i + 2) * 10]));
const SCALE: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100000, lakhs: 100000, crore: 10000000 };

/** English number words to digits: "thirteen thousand and fifty" -> 13050; "two two nine one" -> 2 2 9 1 */
export function numberRuns(tokens: string[]): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const t = tokens[i];
    if (t in UNITS || t in TENS) {
      let total = 0, cur = 0, last: string | null = null, j = i;
      for (; j < tokens.length; j++) {
        const w = tokens[j];
        if (w in UNITS) { if (last === 'unit' || (last === 'tens' && UNITS[w] >= 10)) break; cur += UNITS[w]; last = 'unit'; }
        else if (w in TENS) { if (last === 'unit' || last === 'tens') break; cur += TENS[w]; last = 'tens'; }
        else if (w in SCALE && last !== null) { if (w === 'hundred') cur *= 100; else { total += cur * SCALE[w]; cur = 0; } last = 'scale'; }
        else if (w === 'and' && last === 'scale' && j + 1 < tokens.length && (tokens[j + 1] in UNITS || tokens[j + 1] in TENS)) continue;
        else break;
      }
      out.push(String(total + cur));
      i = j;
    } else { out.push(t); i++; }
  }
  return out;
}

export function canon(s: string, lang: string): { digits: string; words: string } {
  const b = lang.split('-')[0];
  let t = s.toLowerCase().replace(/[’]/g, "'").replace(/₹/g, ' ').replace(/%/g, ' percent ').replace(/(?<=\d)[,:](?=\d)/g, '');
  if (b !== 'en') return { digits: (t.match(/\d/g) ?? []).join(''), words: t.replace(/[^\p{L}\p{M}]+/gu, '') };
  t = t.replace(/[^a-z0-9' -]+/g, ' ').replace(/-/g, ' ').replace(/'/g, '');
  const toks = numberRuns(t.split(/\s+/).filter(Boolean)).filter(x => !['rupees', 'rupee', 'rs', 'inr'].includes(x));
  return { digits: toks.filter(x => /^\d+$/.test(x)).join(''), words: toks.filter(x => !/^\d+$/.test(x)).join('') };
}

/** 2 * longest common subsequence / total length, like Python's difflib ratio for short strings */
export function ratio(a: string, b: string): number {
  if (!a.length && !b.length) return 1;
  const A = [...a], B = [...b];
  let prev = new Array(B.length + 1).fill(0);
  for (let i = 1; i <= A.length; i++) {
    const cur = new Array(B.length + 1).fill(0);
    for (let j = 1; j <= B.length; j++) cur[j] = A[i - 1] === B[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    prev = cur;
  }
  return (2 * prev[B.length]) / (A.length + B.length);
}

export interface Check { key: string; lang: string; sent: string; heard: string; digitsOk: boolean; extraWords: boolean; risingTone: boolean; similarity: number; markup: string[] }

export function check(key: string, lang: string, expected: string, sent: string, heard: string): Check {
  const e = canon(expected, lang), h = canon(heard, lang);
  const sentWords = sent.split(/\s+/).filter(Boolean).length;
  const heardWords = heard.split(/\s+/).filter(Boolean).length;
  return {
    key, lang, sent, heard,
    digitsOk: e.digits === h.digits,
    extraWords: heardWords > sentWords + 3,
    risingTone: lang.startsWith('en') && (heard.match(/\?/g) ?? []).length > (sent.match(/\?/g) ?? []).length,
    similarity: lang.startsWith('en') ? ratio(e.words, h.words) : 1,
    markup: findMarkup(sent),
  };
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const valued = new Set(['--out', '--max-chars', '--min', '--base-url'].map(arg).filter(Boolean));
  const path = process.argv.slice(2).find(a => !a.startsWith('--') && !valued.has(a));
  if (!path) { console.error('Usage: npx tsx tools/voice-verify.ts lines.json [--max-chars N] [--dry-run] [--out DIR]'); process.exitCode = 2; return; }
  const parsed = File.safeParse(JSON.parse(readFileSync(path, 'utf8')));
  if (!parsed.success) { console.error('lines file: ' + parsed.error.issues.map(i => i.path.join('.') + ' ' + i.message).join('; ')); process.exitCode = 2; return; }
  const lines = Array.isArray(parsed.data) ? parsed.data : parsed.data.lines;
  const key = (process.env.SARVAM_API_KEY ?? '').trim();
  const maxChars = Number(arg('--max-chars') ?? 3000);
  const minSimilarity = Number(arg('--min') ?? 0.9);
  const baseUrl = arg('--base-url');
  const tts = new SarvamVoice({ apiKey: key, baseUrl, timeoutMs: 30000 });
  const stt = new SarvamSpeechToText({ apiKey: key, baseUrl, output: 'both', language: 'hint', timeoutMs: 30000 });

  const plan: Array<{ key: string; lang: string; sent: string; expected: string }> = [];
  let chars = 0;
  for (const [i, l] of lines.entries()) {
    if (!tts.supports(l.lang)) { console.log('skip ' + (l.key ?? i) + ': the voice does not speak ' + l.lang); continue; }
    const sent = speechText(l.speak, l.lang);
    const n = [...sent].length;
    if (chars + n > maxChars) { console.log('stop at line ' + (l.key ?? i) + ': --max-chars ' + maxChars + ' reached'); break; }
    chars += n;
    const expected = (l.text ?? l.speak).replace(/\[\[d:([^\]]+)\]\]/g, '$1');
    plan.push({ key: l.key ?? String(i), lang: l.lang, sent, expected });
  }
  const estSec = plan.reduce((s, p) => s + ([...p.sent].length / 14) * (p.lang.startsWith('en') ? 1 : 2), 0);
  const estTts = plan.reduce((s, p) => s + ttsCost([...p.sent].length, tts.settingsFor(p.lang).model), 0);
  console.log('About to spend: ' + chars + ' characters of voice (Rs ' + estTts.toFixed(2) + ') and about ' + estSec.toFixed(0) + ' s of speech to text (Rs ' + sttCost(estSec).toFixed(2) + '), ' + plan.length + ' lines.');
  if (process.argv.includes('--dry-run')) { console.log('Dry run: nothing sent.'); return; }
  if (!key) { console.error('Set SARVAM_API_KEY in the environment first.'); process.exitCode = 2; return; }
  const out = arg('--out');
  if (out) mkdirSync(out, { recursive: true });

  const bad: Check[] = [];
  for (const p of plan) {
    const s = await tts.synthesize({ text: p.sent, lang: p.lang, format: PHONE_AUDIO });
    if (out) writeFileSync(join(out, p.key.replace(/[^\w.-]+/g, '_') + '.wav'), writeWav(s.audio, PHONE_AUDIO));
    const h = await stt.transcribe(s.audio, PHONE_AUDIO, { langHint: p.lang });
    const c = check(p.key, p.lang, p.expected, p.sent, h.text);
    const ok = c.digitsOk && !c.extraWords && !c.risingTone && c.similarity >= minSimilarity && c.markup.length === 0;
    if (!ok) bad.push(c);
    console.log((ok ? 'ok   ' : 'DIFF ') + p.key + ' [' + p.lang + ']' + (ok ? '' : '\n  sent : ' + p.sent + '\n  heard: ' + h.text +
      '\n  ' + [c.digitsOk ? '' : 'digits differ', c.extraWords ? 'extra words' : '', c.risingTone ? 'question tone the line does not have' : '', c.similarity < minSimilarity ? 'words ' + Math.round(c.similarity * 100) + '% alike' : '', c.markup.length ? 'markup left: ' + c.markup.join(' ') : ''].filter(Boolean).join('; ')));
  }
  console.log('\n' + plan.length + ' lines heard back, ' + bad.length + ' differ.');
  if (bad.length) process.exitCode = 1;
}

if (process.argv[1] && /voice-verify\.ts$/.test(process.argv[1])) main().catch(e => { console.error((e as Error).message); process.exitCode = 1; });
