/* What stands between a model's words and the voice (RR-264, RR-265, RR-266, RR-268, RR-269).

   - live settings for the model: a small fast model, low temperature, a short token cap
   - dropUnfinishedTail: a reply cut off by the token cap is not spoken as a broken sentence
   - limitSentences: at most two sentences are spoken
   - guardedTts: every sentence passes the claims check and the role check before synthesis; a failing
     sentence is replaced by the safe line
   - styleProblems: lists, symbols and more than one question, for tests and logs */
import type { StreamingTts } from '../loop/streaming.js';
import type { VoiceLogger } from '../providers/http.js';
import type { ClaimsGuard } from './claims.js';

export interface LiveReplySettings {
  /** the model's name at the provider; chosen per deployment (small, fast, good Hindi) */
  model: string;
  temperature: number;
  maxTokens: number;
  maxSentences: number;
  targetWords: number;
}

export const LIVE_REPLY_DEFAULTS: Omit<LiveReplySettings, 'model'> = { temperature: 0.3, maxTokens: 90, maxSentences: 2, targetWords: 25 };

/** Check settings from configuration; the ranges are the ones the voice specification sets. */
export function liveReplySettings(model: string, over: Partial<Omit<LiveReplySettings, 'model'>> = {}): LiveReplySettings {
  const s = { model, ...LIVE_REPLY_DEFAULTS, ...over };
  if (!model.trim()) throw new Error('Name the live reply model');
  if (!(s.temperature >= 0.2 && s.temperature <= 0.4)) throw new Error('Keep the live reply temperature between 0.2 and 0.4');
  if (!(Number.isInteger(s.maxTokens) && s.maxTokens >= 60 && s.maxTokens <= 120)) throw new Error('Keep the live reply token cap between 60 and 120');
  if (!(Number.isInteger(s.maxSentences) && s.maxSentences >= 1 && s.maxSentences <= 2)) throw new Error('Live replies are one or two sentences');
  return s;
}

const END = /[.!?।][)"'”’]*\s*$/u;

/** Pass tokens through, but hold back whatever follows the last sentence end; at the end of the stream that
    tail is dropped unless it ends a sentence. A reply cut by the token cap is never said half finished. */
export async function* dropUnfinishedTail(tokens: AsyncIterable<string>, onDropped?: (tail: string) => void): AsyncIterable<string> {
  let held = '';
  for await (const t of tokens) {
    held += t;
    const cut = lastBoundary(held);
    if (cut > 0) { yield held.slice(0, cut); held = held.slice(cut); }
  }
  if (END.test(held.trim()) && held.trim()) yield held;
  else if (held.trim()) onDropped?.(held.trim());
}

function lastBoundary(s: string): number {
  let at = -1;
  for (const m of s.matchAll(/[.!?।][)"'”’]*(\s)/gu)) at = (m.index ?? 0) + m[0].length - m[1].length;
  return at;
}

/** Stop the stream after `max` sentences. */
export async function* limitSentences(tokens: AsyncIterable<string>, max: number): AsyncIterable<string> {
  let count = 0;
  for await (const t of tokens) {
    let out = '';
    for (const ch of t) {
      out += ch;
      if (/[.!?।]/u.test(ch)) count++;
      if (count >= max) { yield out; return; }
    }
    yield out;
  }
}

/* the model must never say it is a person or talk about its instructions */
const ROLE_BREAK: RegExp[] = [
  /\b(i am|i'm|im) (a |an )?(real )?(human|person|man|woman)\b/i,
  /\b(i am|i'm) not (an? )?(ai|robot|bot|machine|assistant)\b/i,
  /\b(system prompt|my instructions|my prompt|i was told to|i am programmed)\b/i,
  /मैं (एक )?(इंसान|इन्सान|असली) (हूँ|हूं)/u,
  /main (ek )?(insaan|insan) (hoon|hu|hun)/i,
];

export function breaksRole(sentence: string): boolean { return ROLE_BREAK.some(r => r.test(sentence)); }

/** Wrap a voice so every sentence is checked before it is synthesized. */
export function guardedTts(tts: StreamingTts, guard: ClaimsGuard, o: { safeLine: string; log?: VoiceLogger } ): StreamingTts {
  return {
    name: tts.name,
    speak(sentence, opts) {
      let say = guard.check(sentence).say;
      if (say === sentence && breaksRole(sentence)) {
        o.log?.warn?.({ problem: 'role' }, 'sentence blocked: the model spoke out of role; safe line said instead');
        say = o.safeLine;
      }
      return tts.speak(say, opts);
    },
  };
}

/** Written-style text and more than one question: what a spoken reply must not have. */
export function styleProblems(reply: string): string[] {
  const out: string[] = [];
  if (/^\s*([-*•]|\d+[.)])\s/m.test(reply)) out.push('list');
  if (/[*#_|<>{}[\]\\/@&~^]/.test(reply)) out.push('symbol');
  if ((reply.match(/\?/g) ?? []).length > 1) out.push('more than one question');
  const sentences = reply.split(/(?<=[.!?।])\s+/u).filter(s => s.trim());
  if (sentences.length > 2) out.push('more than two sentences');
  if (reply.split(/\s+/).filter(Boolean).length > 35) out.push('too long');
  return out;
}
