/* Which words of a line were heard when playback stopped part-way (RR-284).

   Word times are estimated from the text and the length of the audio: each word's share of the
   time follows its letters, and a comma, full stop or question mark adds a short pause after the
   word it follows. When a provider returns real word timestamps, pass those in instead: the
   same functions then use them. Either way, a word counts as heard only if all of it was played,
   so the transcript never claims more than the customer could have heard. */
export interface WordTiming { word: string; startMs: number; endMs: number }

const PAUSE_WEIGHT: Record<string, number> = { ',': 2, ';': 2, ':': 2, '.': 4, '?': 4, '!': 4, '।': 4, '…': 4 };

/** words with their estimated start and end in a clip of `totalMs` */
export function estimateWordTimings(text: string, totalMs: number): WordTiming[] {
  const words = [...text.matchAll(/\S+/gu)].map(m => m[0]);
  if (!words.length || totalMs <= 0) return [];
  const spans = words.map(w => {
    const letters = [...w].filter(c => /[\p{L}\p{N}]/u.test(c)).length;
    const tail = w[w.length - 1];
    return { word: w, spoken: Math.max(1, letters), pause: PAUSE_WEIGHT[tail] ?? 0 };
  });
  const total = spans.reduce((n, s) => n + s.spoken + s.pause, 0);
  let t = 0;
  return spans.map(s => {
    const startMs = (t / total) * totalMs;
    t += s.spoken;
    const endMs = (t / total) * totalMs;
    t += s.pause;
    return { word: s.word, startMs, endMs };
  });
}

/** the words fully played by `playedMs` */
export function wordsHeard(timings: readonly WordTiming[], playedMs: number): string[] {
  return timings.filter(w => w.endMs <= playedMs + 1e-6).map(w => w.word);
}

/** the text up to the last fully played word, with an ellipsis when the line was cut */
export function heardText(text: string, totalMs: number, playedMs: number, timings: readonly WordTiming[] = estimateWordTimings(text, totalMs)): string {
  if (playedMs >= totalMs - 1) return text;
  const heard = wordsHeard(timings, playedMs);
  if (!heard.length) return '';
  const matches = [...text.matchAll(/\S+/gu)];
  const last = matches[heard.length - 1];
  const end = (last.index ?? 0) + last[0].length;
  return text.slice(0, end).trimEnd() + (heard.length < matches.length ? '…' : '');
}
