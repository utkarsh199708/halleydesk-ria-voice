/* Small deterministic cues that do not need a language model. */
import { heardText } from '../audio/word-timing.js';

const ACKS = new Set([
  'um', 'uh', 'umm', 'uhh', 'hmm', 'hm', 'er', 'ah', 'oh', 'mm', 'mmm',
  'haan', 'han', 'ha', 'ji', 'achha', 'accha', 'acha', 'theek', 'thik', 'hai',
  'okay', 'ok', 'right', 'uhhuh', 'uh-huh', 'sari', 'seri',
]);

function words(text: string): string[] {
  return text.normalize('NFC').toLowerCase().match(/[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*/gu) ?? [];
}

export function realWordCount(text: string): number {
  return words(text).filter((word) => !ACKS.has(word)).length;
}

export function isBackchannel(text: string): boolean {
  const tokens = words(text);
  return tokens.length > 0 && tokens.every((word) => ACKS.has(word));
}

const HOLD_REQUESTS = new Set([
  'hold', 'hold on', 'please hold', 'please hold on', 'hold a minute', 'hold one minute',
  'one minute', 'give me a minute', 'give me one minute', 'one moment', 'just a moment',
  'one second', 'give me a second', 'ek minute', 'ek min', 'ek minute hold karo',
  'hold karo', 'hold kijiye', 'zara rukiye',
]);

export function isHoldRequest(text: string): boolean {
  const normalized = words(text).join(' ');
  return HOLD_REQUESTS.has(normalized);
}

/** Keep a word-boundary prefix when the audio stopped part-way through a line. A word counts as
    heard only when all of it was played; word times follow the letters of each word (RR-284). */
export function heardWordPrefix(text: string, fraction: number): string {
  if (fraction >= 0.995) return text;
  const total = 1000;
  return heardText(text, total, Math.max(0, fraction) * total);
}
