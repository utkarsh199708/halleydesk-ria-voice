/* =====================================================================================
   Contracts inside the voice runtime (src/voice). Owned by the lead: do not edit; ask for
   changes in your report.

   Two owners build against this file:
     Voice IO owner   : providers (speech to text, voice, model), understanding (nlu),
                        audio helpers, audio cache, speech text, the `Voice` facade, tools
     Voice call owner : the call session (turn taking), telephony adapters, the runtime
                        that implements kernel.VoiceRuntime, the simulator and loopback

   Cost rules both owners must keep:
     - customer audio goes to speech to text only while Ria is listening
     - a line's audio is taken from the cache when it is there; fixed lines are shared by
       every call, personal lines are cached per policy
     - personal lines are synthesized one step ahead (while the previous line plays),
       never before the call is answered
     - the language model is called only when rules cannot decide
     - every call counts what it used (kernel.CallUsage)
   ===================================================================================== */
import type { IntentData, IntentOption, LangCode, SpokenLine, VoiceRuntime } from '../core/kernel.js';

/* ---------- Audio ---------- */
export type AudioEncoding = 'mulaw' | 'pcm16'; // G.711 mu-law (8 bit) or 16-bit little-endian PCM, always mono
export interface AudioFormat { encoding: AudioEncoding; sampleRate: 8000 | 16000 | 24000 }
/** what a phone line carries */
export const PHONE_AUDIO: AudioFormat = { encoding: 'mulaw', sampleRate: 8000 };

/* ---------- Speech to text ---------- */
export interface Heard {
  /** the customer's words in their own language and script */
  text: string;
  /** the same in English (equal to text when the customer spoke English) */
  english: string;
  /** detected language, when the provider reports it */
  lang?: LangCode;
  /** confidence in the transcript text; separate from the provider's language identification score */
  transcriptConfidence?: number;
  /** confidence that the detected language is correct */
  languageConfidence?: number;
  /** legacy language confidence alias retained for existing providers */
  confidence?: number;
  /** optional per-token recognition confidence for the live transcript; providers may omit it */
  wordConfidence?: Array<{ text: string; confidence?: number }>;
  /** seconds of audio sent for this utterance (what is billed) */
  audioSec: number;
  ms: number;
}
export interface SpeechToText {
  readonly name: string;
  /** one complete utterance in, words out. The session cuts utterances with its own voice-activity detection. */
  transcribe(audio: Buffer, format: AudioFormat, opts: {
    /** the language the call is in now */
    langHint?: LangCode;
    /** domain words to bias recognition, scoped to this call (never customer data: see runtime/native.ts sttKeyterms) */
    keyterms?: string[];
    /** the call the utterance belongs to */
    callId?: string;
    /** the languages enabled for the call, to tell which one the customer spoke (Hindi or Hinglish) */
    langs?: LangCode[];
    /** when the customer began the utterance, on the session's clock (ms): an utterance heard while Ria could not
        be interrupted is transcribed only after her line, long after it was said */
    spokenAt?: number;
  }): Promise<Heard>;
}

/** A call-scoped recognizer which accepts short audio chunks and yields partial and phrase-final text. */
export interface SpeechRecognitionStream {
  /** Resolves when the provider is ready, or rejects when the initial connection fails. */
  readonly ready: Promise<void>;
  /** Cumulative seconds billed to this stream, across all recognition modes. */
  readonly audioSecSent: number;
  sendAudio(frame: Buffer): void;
  /** send the final sub-100 ms chunk after local VAD has found the utterance boundary */
  flushAudio(): void;
  /** The next completed phrase, or null if no final arrived before the deadline. */
  nextFinal(timeoutMs: number): Promise<Heard | null>;
  onPartial(cb: (partial: { text: string; lang?: LangCode; atMs: number; speechStartedAtMs: number }) => void): void;
  onProgress(cb: (event: SpeechStreamProgress) => void): void;
  onGap(cb: (gapMs: number) => void): void;
  setLanguage?(lang: LangCode): void;
  /** Forget finals not yet read; they belong to a turn that is over. The connection stays. */
  discard?(): void;
  /** Drop out-of-date results and establish a fresh connection for the next phrase. */
  restart(): void;
  close(): void;
}

/** Timing markers from server VAD and transcription, measured on the provider connection's monotonic clock. */
export type SpeechStreamProgress =
  | { type: 'speech_start' | 'speech_end'; atMs: number; speechStartedAtMs: number }
  | { type: 'partial'; atMs: number; speechStartedAtMs: number; text: string; lang?: LangCode }
  | { type: 'final'; atMs: number; speechStartedAtMs: number; heard: Heard };

/** Optional streaming extension; REST-only providers continue to use transcribe(). */
export interface StreamingSpeechToText extends SpeechToText {
  /** langs: the languages enabled for the call, as for transcribe() */
  openStream(format: AudioFormat, opts: { langHint?: LangCode; keyterms?: string[]; langs?: LangCode[] }): SpeechRecognitionStream;
}

/* ---------- Voice (text to speech) ---------- */
export interface SynthRequest {
  text: string; lang: LangCode; format: AudioFormat;
  /** speaking-rate multiplier for this request only (RR-277); absent: the voice's configured pace */
  pace?: number;
}
export interface Synthesized { audio: Buffer; format: AudioFormat; chars: number; ms: number }
export interface TextToSpeech {
  readonly name: string;
  /** can this provider speak the language */
  supports(lang: LangCode): boolean;
  /** stable id of provider + model + speaker + pace for the language: part of every cache key */
  voiceId(lang: LangCode): string;
  synthesize(req: SynthRequest): Promise<Synthesized>;
}

/* ---------- Language model (only for understanding, never for wording) ---------- */
export interface ChatModel {
  readonly name: string;
  complete(req: { system: string; user: string; maxTokens: number }): Promise<{ text: string; ms: number }>;
}

/* ---------- Understanding ---------- */
export interface NluInput {
  heard: Heard;
  /** the intents the script expects right now (from Turn.expect) */
  options: IntentOption[];
  /** language Ria is speaking */
  lang: LangCode;
  /** the last line Ria said, in English, for context */
  lastLineEnglish: string;
}
export interface NluResult {
  /** id of one of the options, or null when unclear */
  intent: string | null;
  confidence: number;
  data?: IntentData;
  source: 'rules' | 'model';
  ms: number;
}
export interface Nlu { classify(input: NluInput): Promise<NluResult> }

/* ---------- Audio cache ---------- */
export interface AudioCache {
  get(key: string): Promise<Buffer | undefined>;
  put(key: string, audio: Buffer, meta: { scope: string; lang: LangCode; chars: number }): Promise<void>;
  /** delete everything cached for one scope, e.g. 'policy:HD-MOT-2026-00102' (retention, or the customer asked to be forgotten) */
  removeScope(scope: string): Promise<number>;
}

/* ---------- One call to get a line's audio: cache, speech text and provider behind it ---------- */
export interface LineAudio { audio: Buffer; format: AudioFormat; cached: boolean; chars: number }
export interface Voice {
  /** scope is 'shared' for lines with personal === false, otherwise 'policy:<policy number>' */
  lineAudio(line: SpokenLine, scope: string): Promise<LineAudio>;
  /** synthesize ahead of need; errors are swallowed and surface on the later lineAudio call */
  prewarm(lines: SpokenLine[], scope: string): void;
  supports(lang: LangCode): boolean;
}

/* ---------- Telephony ---------- */
export interface WebSocketLike {
  send(data: string | Buffer): void;
  close(code?: number): void;
  on(event: 'message', cb: (data: Buffer | string, isBinary?: boolean) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: Error) => void): void;
}
/** the two-way audio of one live call, in the carrier's own frame size */
export interface MediaStream {
  readonly format: AudioFormat;
  onAudio(cb: (frame: Buffer) => void): void;
  /** queue audio for the customer to hear */
  play(audio: Buffer): void;
  /** drop audio that is queued but not yet heard (the customer interrupted) */
  clear(): void;
  /** resolves when everything queued so far has been played out */
  drained(): Promise<void>;
  onClose(cb: () => void): void;
  /** the link dropped but the call may still be picked up again (RR-225): the stream is not closed;
      the runtime may hand the call a new stream, or the session closes this one after its grace time.
      Streams that cannot reconnect leave this out and a drop is a close. */
  onDrop?(cb: () => void): void;
  close(): void;
}
export type CallProgress =
  | { type: 'ringing' }
  | { type: 'answered'; machine?: boolean }
  | { type: 'no_answer' }
  | { type: 'busy' }
  | { type: 'failed'; reason: string }
  | { type: 'ended'; durationSec?: number };
export interface PlaceCall {
  callId: string;
  /** E.164. Never log. */
  to: string;
  /** the broker's caller id */
  from: string;
  ringSec: number;
}
export interface HttpIn { method: string; path: string; query: Record<string, string>; headers: Record<string, string>; body: unknown; rawBody?: string }
export interface HttpOut { status: number; headers?: Record<string, string>; body?: string }
export interface TelephonyProvider {
  readonly name: string;
  placeCall(req: PlaceCall): Promise<{ providerCallId: string }>;
  hangup(providerCallId: string): Promise<void>;
  /** blind transfer of the live call to a person; absent when the carrier cannot do it */
  transfer?(providerCallId: string, to: string): Promise<void>;
  /** carrier webhooks and answer documents under /voice/<name>/... */
  http(req: HttpIn, onProgress: (callId: string, p: CallProgress) => void): Promise<HttpOut>;
  /** the carrier opened its audio WebSocket under /voice/<name>/stream; resolves once the carrier has said which call it is */
  attach(socket: WebSocketLike, query: Record<string, string>): Promise<{ callId: string; stream: MediaStream }>;
}

/* ---------- What the server mounts ---------- */
export interface VoiceHttp {
  /** mount on every method of /voice/* */
  http(req: HttpIn): Promise<HttpOut>;
  /** mount on WebSocket upgrades of /voice/*  */
  socket(path: string, query: Record<string, string>, socket: WebSocketLike): void;
}
export interface NativeVoice { runtime: VoiceRuntime; http: VoiceHttp; close(): Promise<void> }

/* ---------- Errors ---------- */
/** thrown when a provider is used without its account, key or number being configured */
export class NotConfiguredError extends Error {
  constructor(public what: string) { super(what + ' is not configured'); this.name = 'NotConfiguredError'; }
}
export type { IntentData, IntentOption };
