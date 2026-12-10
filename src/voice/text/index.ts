/* What the voice provider receives for a line: SpokenLine.speak turned into plain words.

   Per language:
     en  spelled out here (numbers, amounts, times, digits), ported from the tested demo tool
     ta  spelled out here in Tamil words, ported from the tested demo tool
     other languages: only the digit marker is resolved (digits separated by spaces) and
         amounts, times and percentages are left to the provider's own normalisation
         (enable_preprocessing). Not yet checked by listening back: run tools/voice-verify.ts
         for a language before its first live call.
   Every language: markup the provider would read aloud is removed. */
import type { LangCode } from '../../core/kernel.js';
import { englishSpeech } from './en.js';
import { tamilSpeech } from './ta.js';
import { hinglishSpeech } from './hi.js';

export { numberToWordsEn, digitsEn, englishSpeech, ordinalEn, yearEn } from './en.js';
export { numberToWordsHi, digitsHi, spokenTimeHi, hinglishSpeech } from './hi.js';
export { numberToWordsTa, digitsTa, tamilSpeech, adjectival } from './ta.js';

/** languages whose numbers are spelled out here rather than by the provider */
export const SPELLED_HERE: readonly string[] = ['en', 'ta'];
/** Hindi in Roman script is also spelled out here (RR-278); Devanagari Hindi is not */

/** strip what a voice would read aloud: phoneme links, tags, unknown [[...]] markers, emphasis marks */
export function stripMarkup(s: string): string {
  return s
    .replace(/\[([^\]\[]+)\]\(\/[^)]*\/\)/g, '$1')        // [Priya](/pɹˈijə/) -> Priya
    .replace(/\[\[(?!d:)[a-z]+:([^\]]*)\]\]/g, '$1')      // [[x:...]] other than digits -> its text
    .replace(/<\/?[a-zA-Z][^>]*>/g, ' ')                  // <break/>, <speak>
    .replace(/[*_`~^{}|\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** what in a text a voice might read aloud as symbols; empty when clean */
export function findMarkup(s: string): string[] {
  const found: string[] = [];
  // whole constructs first; what they matched is taken out before looking for stray symbols
  const patterns = [/\[\[[^\]]*\]\]/g, /\[[^\]]*\]\([^)]*\)/g, /<[^>]+>/g, /\(\/[^)]*\/\)/g, /[\[\]{}<>*_`~^|\\]/g];
  let rest = s;
  for (const p of patterns) {
    for (const m of rest.match(p) ?? []) if (!found.includes(m)) found.push(m);
    rest = rest.replace(p, ' ');
  }
  return found;
}

function spacedDigits(speak: string): string {
  return speak.replace(/\[\[d:([^\]]+)\]\]/g, (_, d: string) => [...d.replace(/\s+/g, '')].join(' '));
}

export function speechText(speak: string, lang: LangCode): string {
  const b = lang.toLowerCase().split(/[-_]/)[0];
  const clean = stripMarkup(speak);
  let out: string;
  if (b === 'en') out = englishSpeech(clean);
  else if (b === 'ta') out = tamilSpeech(spacedDigits(clean));
  // Hindi written in Roman script (Hinglish) is spelled out here; Devanagari is left to the provider
  else if (b === 'hi' && !/[\u0900-\u097F]/.test(clean)) out = hinglishSpeech(clean);
  else out = spacedDigits(clean);
  return stripMarkup(out);
}
