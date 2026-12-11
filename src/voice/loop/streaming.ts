/* Streaming bot loop: STT -> LLM -> TTS with swappable adapters (RR-213).

   The loop streams: language-model tokens become sentences (see chunker.ts) and
   each complete sentence is sent to speech synthesis while the model still writes
   the next one. Providers that can only do one request per turn (the Sarvam REST
   adapters in src/voice/providers) are wrapped so they keep working: they yield a
   single chunk instead of a stream.

   Tool calls the model may make during a turn:
     update_slots  fill the qualification slots from what the customer said
     score_lead    recompute the 0-100 live lead score from the slots so far
     show_card     push a card (plan comparison, payment link) to the Live screen
   Speech-to-speech: when `speechMode` is 'direct', the turn bypasses the text
   pipeline and needs a DirectSpeech provider; without one the turn throws
   NotConfiguredError instead of silently falling back to text. */
import type { ChatModel, Synthesized, TextToSpeech } from '../contracts.js';
import { flushChunk, newChunkState, pushChunk, type ChunkState } from './chunker.js';

/* ---------- streaming adapters ---------- */

export interface StreamingLlm {
  readonly name: string;
  stream(req: { system: string; user: string; maxTokens: number }, signal?: AbortSignal): AsyncIterable<string>;
}

/** A one-request-per-turn model (openai-compatible, sarvam chat) as a stream of one chunk. */
export function restModelAsStream(model: ChatModel): StreamingLlm {
  return {
    name: model.name,
    async *stream(req, signal) {
      if (signal?.aborted) return;
      const out = await model.complete(req);
      if (!signal?.aborted && out.text) yield out.text;
    },
  };
}

export interface StreamingTts {
  readonly name: string;
  /** synthesize one sentence; chunks arrive in sentence order */
  speak(sentence: string, opts: { lang: string; signal?: AbortSignal; pace?: number }): Promise<Synthesized>;
}

/** A one-request-per-turn voice (Sarvam Bulbul) behind the streaming interface. */
export function restTtsAsStream(tts: TextToSpeech): StreamingTts {
  return {
    name: tts.name,
    speak: (sentence, opts) => tts.synthesize({ text: sentence, lang: opts.lang, format: { encoding: 'pcm16', sampleRate: 16000 }, ...(opts.pace !== undefined ? { pace: opts.pace } : {}) }),
  };
}

/** True speech-to-speech (no text in the middle). No such provider exists in this
    checkout; the interface pins what one must implement. */
export interface DirectSpeech {
  readonly name: string;
  respond(audio: Buffer, opts: { lang: string; signal?: AbortSignal }): Promise<{ audio: Buffer; transcript: string }>;
}

export type SpeechMode = 'pipeline' | 'direct';

/* ---------- the streaming turn ---------- */

export interface StreamedSentence {
  /** 0-based order in the reply */
  index: number;
  sentence: string;
  audio: Synthesized;
}

export interface StreamTurnOptions {
  lang: string;
  signal?: AbortSignal;
  /** spoken first as its own sentence while the model starts writing the rest (RR-275) */
  leadIn?: string;
  /** turns each sentence into what is spoken, e.g. toSpokenStyle (RR-275); a sentence that becomes empty is skipped */
  prepare?: (sentence: string) => string;
  /** per-turn pace multiplier passed to the voice (RR-281) */
  pace?: number;
  /** called for every sentence as soon as its audio is ready */
  onSentence?: (s: StreamedSentence) => void;
}

/** Pick the turn path: 'direct' only when a speech-to-speech provider is
    configured, otherwise the streamed text pipeline. A direct turn bypasses
    streamTurn entirely (audio in, audio out, no text in the middle). */
export function chooseTurnMode(direct: DirectSpeech | undefined): SpeechMode {
  return direct ? 'direct' : 'pipeline';
}

/** Run one streamed turn: tokens in, sentence audio out in order. Returns the
    sentences with their audio. Aborting the signal stops synthesis of the rest. */
export async function streamTurn(
  tokens: AsyncIterable<string>,
  tts: StreamingTts,
  opts: StreamTurnOptions,
): Promise<StreamedSentence[]> {
  const out: StreamedSentence[] = [];
  const state: ChunkState = newChunkState();
  let index = 0;
  const speak = async (raw: string): Promise<void> => {
    if (opts.signal?.aborted) return;
    const sentence = opts.prepare ? opts.prepare(raw).trim() : raw;
    if (!sentence) return;
    let audio: Synthesized;
    try {
      audio = await tts.speak(sentence, { lang: opts.lang, signal: opts.signal, ...(opts.pace !== undefined ? { pace: opts.pace } : {}) });
    } catch (err) {
      if (opts.signal?.aborted) return;
      throw err;
    }
    // the caller may have barged in while this sentence was being synthesized
    if (opts.signal?.aborted) return;
    const s = { index: index++, sentence, audio };
    out.push(s);
    opts.onSentence?.(s);
  };
  const it = tokens[Symbol.asyncIterator]();
  // the model starts on the rest of the reply while the lead-in is being synthesized
  let pull = it.next();
  if (opts.leadIn) await speak(opts.leadIn);
  for (;;) {
    const r = await pull;
    if (r.done || opts.signal?.aborted) break;
    for (const sentence of pushChunk(state, r.value)) await speak(sentence);
    pull = it.next();
  }
  if (opts.signal?.aborted) void it.return?.();
  if (!opts.signal?.aborted) {
    const tail = flushChunk(state);
    if (tail !== undefined) await speak(tail);
  }
  return out;
}

/* ---------- tool calls ---------- */

export interface SlotFill { value: string; confidence: number; turn: number }
export type TurnSlots = Record<string, SlotFill>;

export interface ToolContext {
  turn: number;
  slots: TurnSlots;
  /** the side channel the card is pushed to (the Live call screen reads it) */
  showCard: (card: { kind: string; title: string; body: string }) => void;
}

export type BotTool = (ctx: ToolContext, args: Record<string, unknown>) => unknown;

function strArg(args: Record<string, unknown>, name: string): string {
  const v = args[name];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`Tool needs '${name}' as a non-empty string`);
  return v;
}

/** Fill qualification slots from what the customer said; the last value wins. */
export function updateSlots(ctx: ToolContext, args: Record<string, unknown>): TurnSlots {
  const slot = strArg(args, 'slot');
  if (slot in Object.prototype) throw new Error(`'${slot}' cannot be used as a slot name`);
  ctx.slots[slot] = { value: strArg(args, 'value'), confidence: typeof args.confidence === 'number' ? args.confidence : 1, turn: ctx.turn };
  return ctx.slots;
}

/** Recompute the 0-100 live lead score from the slots so far: +30 for a stated
    need, +25 for an agreed callback or quote choice, +20 for a confirmed time,
    +15 for a named budget, capped at 100. Deterministic: the same slots always
    give the same score. */
export function scoreLead(ctx: ToolContext, _args: Record<string, unknown>): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  const has = (s: string) => ctx.slots[s] !== undefined;
  if (has('need')) { score += 30; reasons.push('stated a need'); }
  if (has('quote') || has('callback')) { score += 25; reasons.push('chose a quote or asked for a callback'); }
  if (has('time')) { score += 20; reasons.push('confirmed a time'); }
  if (has('budget')) { score += 15; reasons.push('named a budget'); }
  return { score: Math.min(100, score), reasons };
}

/** Push a card to the Live call screen. */
export function showCard(ctx: ToolContext, args: Record<string, unknown>): { kind: string; title: string; body: string } {
  const card = { kind: strArg(args, 'kind'), title: strArg(args, 'title'), body: strArg(args, 'body') };
  ctx.showCard(card);
  return card;
}

export const BOT_TOOLS: Readonly<Record<'update_slots' | 'score_lead' | 'show_card', BotTool>> = {
  update_slots: updateSlots,
  score_lead: scoreLead,
  show_card: showCard,
};

/** Run one tool call by name; throws for unknown tools so a made-up call is never silent. */
export function runBotTool(ctx: ToolContext, name: string, args: Record<string, unknown>): unknown {
  const tool = Object.hasOwn(BOT_TOOLS, name) ? (BOT_TOOLS as Readonly<Record<string, BotTool>>)[name] : undefined;
  if (!tool) throw new Error(`Unknown bot tool '${name}': the model may only call update_slots, score_lead or show_card`);
  return tool(ctx, args);
}
