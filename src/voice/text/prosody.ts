/* Pauses and speaking rate (RR-277).

   A line is cut into segments. Each segment is spoken as its own request at its own pace, and
   the silence between segments is inserted by the runtime, so the result does not depend on a
   provider supporting break tags. Pauses go in two places only: before a question that follows
   another sentence, and right after the customer's name. Prices, times, percentages and digit
   strings are spoken slower than the text around them.

   The base pace stays inside 0.95 to 1.05; the slower pace for numbers is a multiplier on top of
   it. Whether the pauses sound natural is a listening check, not something this module can
   decide. */
import { z } from 'zod';
import { splitSentences } from '../loop/chunker.js';

export const ProsodySchema = z.object({
  enabled: z.boolean().default(true),
  /** speaking rate of ordinary text; 0.95 to 1.05 */
  pace: z.number().min(0.95).max(1.05).default(1),
  /** multiplier on the pace for prices, times, percentages and digit strings */
  numberPaceFactor: z.number().min(0.7).max(1).default(0.88),
  questionPauseMs: z.number().int().min(0).max(1000).default(250),
  namePauseMs: z.number().int().min(0).max(1000).default(200),
}).strict();
export type ProsodyConfig = z.infer<typeof ProsodySchema>;

export function parseProsody(input: unknown): ProsodyConfig {
  const r = ProsodySchema.safeParse(input ?? {});
  if (!r.success) throw new RangeError('speech pace and pauses: ' + r.error.issues[0].path.join('.') + ': ' + r.error.issues[0].message);
  return r.data;
}

export interface SpeechSegment {
  /** unprepared text of this segment (SpokenLine.speak wording); the caller prepares it for the voice */
  text: string;
  pauseBeforeMs: number;
  pace: number;
  kind: 'text' | 'number';
}

const NUMBER_SPAN = /(?:₹|Rs\.?|INR)\s?\d[\d,]*(?:\.\d+)?(?:\s?\/-)?|\[\[d:[^\]]+\]\]|\d[\d,]*(?:[:.]\d+)*(?:\s?(?:AM|PM|am|pm|%))?/g;
const hasWord = (s: string) => /[\p{L}\p{N}]/u.test(s);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function splitAfterName(text: string, names: readonly string[]): Array<{ text: string; afterName: boolean }> {
  for (const n of names) {
    if (!n.trim()) continue;
    const m = new RegExp(String.raw`(?<![\p{L}\p{M}\p{N}])${escape(n)}(?![\p{L}\p{M}\p{N}])[,]?`, 'u').exec(text);
    if (!m) continue;
    const end = (m.index ?? 0) + m[0].length;
    const rest = text.slice(end);
    if (!hasWord(rest)) return [{ text, afterName: false }];
    return [{ text: text.slice(0, end), afterName: false }, ...splitAfterName(rest, names).map((p, i) => (i === 0 ? { ...p, afterName: true } : p))];
  }
  return [{ text, afterName: false }];
}

/** cut one line into segments; `names` are words after which a short pause is wanted */
export function planSpeech(speak: string, cfg: ProsodyConfig, names: readonly string[] = []): SpeechSegment[] {
  const out: SpeechSegment[] = [];
  const sentences = splitSentences(speak);
  sentences.forEach((sentence, si) => {
    const isQuestion = /[?？]\s*$/.test(sentence);
    let pendingPause = isQuestion && si > 0 ? cfg.questionPauseMs : 0;
    const push = (text: string, kind: 'text' | 'number', pause: number): void => {
      if (!hasWord(text)) {
        // punctuation alone belongs to what came before it
        if (out.length) out[out.length - 1].text += text;
        return;
      }
      out.push({ text, kind, pauseBeforeMs: pause, pace: kind === 'number' ? cfg.pace * cfg.numberPaceFactor : cfg.pace });
    };
    let at = 0;
    const spans = [...sentence.matchAll(NUMBER_SPAN)];
    const textPart = (t: string): void => {
      for (const piece of splitAfterName(t, names)) {
        const pause = piece.afterName ? cfg.namePauseMs : 0;
        push(piece.text, 'text', pendingPause || pause);
        if (hasWord(piece.text)) pendingPause = 0;
      }
    };
    for (const m of spans) {
      const start = m.index ?? 0;
      if (start > at) textPart(sentence.slice(at, start));
      push(m[0], 'number', pendingPause);
      if (hasWord(m[0])) pendingPause = 0;
      at = start + m[0].length;
    }
    if (at < sentence.length) textPart(sentence.slice(at));
  });
  return out.map(seg => ({ ...seg, text: seg.text.trim() }));
}

/** stable text for the cache key: any change to pace or pauses regenerates the clip */
export function prosodyFingerprint(cfg: ProsodyConfig): string {
  return cfg.enabled ? ['p', cfg.pace, cfg.numberPaceFactor, cfg.questionPauseMs, cfg.namePauseMs].join(':') : 'off';
}
