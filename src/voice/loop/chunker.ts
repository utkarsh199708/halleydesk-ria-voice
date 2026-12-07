/* Sentence chunker for the streaming bot loop (RR-213): as language-model tokens
   arrive, complete sentences are sent to speech synthesis while the model still
   writes the next one, instead of waiting for the whole reply.

   A boundary is `.`, `!`, `?` or the Devanagari danda `।` followed by space or
   the end of the text. Abbreviations and digit marks (`[[d:2291]]`) never split:
   a boundary needs a letter on its left and whitespace or the end on its right. */
const BOUNDARY = new Set(['.', '!', '?', '।']);

export interface ChunkState {
  /** tokens held back: an incomplete sentence tail */
  pending: string;
  /** sentences already released, in order */
  released: string[];
}

/** Feed one more token chunk; returns the sentences that completed. */
export function pushChunk(state: ChunkState, token: string): string[] {
  state.pending += token;
  const done: string[] = [];
  let start = 0;
  for (let i = 0; i < state.pending.length; i++) {
    const c = state.pending[i]!;
    if (!BOUNDARY.has(c)) continue;
    const left = i > 0 ? state.pending[i - 1]! : '';
    const right = i + 1 < state.pending.length ? state.pending[i + 1]! : '';
    if (!isLetter(left)) continue;
    // a boundary ends the sentence only when the text continues after whitespace
    // (or ends here); "16.600" and "2291" stay whole
    if (right !== '' && !isSpace(right)) continue;
    const sentence = state.pending.slice(start, i + 1).trim();
    if (sentence) { done.push(sentence); state.released.push(sentence); }
    start = i + 1;
  }
  state.pending = state.pending.slice(start);
  return done;
}

/** Release whatever is left (the reply ended mid-sentence). */
export function flushChunk(state: ChunkState): string | undefined {
  const tail = state.pending.trim();
  state.pending = '';
  if (tail) { state.released.push(tail); return tail; }
  return undefined;
}

export function newChunkState(): ChunkState {
  return { pending: '', released: [] };
}

/** Split a whole reply at once (non-streaming providers and tests). */
export function splitSentences(text: string): string[] {
  const state = newChunkState();
  const done = pushChunk(state, text);
  const tail = flushChunk(state);
  return tail === undefined ? done : [...done, tail];
}

function isLetter(c: string): boolean {
  return c !== '' && !isSpace(c) && !BOUNDARY.has(c) && !/[\d[\]]/.test(c);
}

function isSpace(c: string): boolean {
  return c === ' ' || c === '\t' || c === '\n' || c === '\r';
}
