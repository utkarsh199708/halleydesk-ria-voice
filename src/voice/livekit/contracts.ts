/* Shared contract for calls over LiveKit (written first, so the carrier, the browser screen, offline speech and
   the end-to-end tests can be built in parallel against it).

   One call = one LiveKit room named roomName(callId). Ria's side is a server participant (identity RIA_IDENTITY)
   that the LiveKit carrier runs in this process; the customer is CUSTOMER_IDENTITY: a browser (mode 'browser')
   or a phone line joined through a SIP trunk (mode 'sip').

   The carrier bridges audio both ways into the native runtime's MediaStream, so the existing CallSession
   (voice activity, speech to text, understanding, the approved lines, barge-in, recordings) runs unchanged. */
import type { LangCode } from '../../core/kernel.js';

export type LiveKitMode = 'browser' | 'sip';

export interface LiveKitSettings {
  /** where this server reaches LiveKit: ws://, wss://, http:// or https:// */
  url: string;
  apiKey: string;
  apiSecret: string;
  /** where browsers reach LiveKit (the same as url unless set) */
  publicUrl: string;
  mode: LiveKitMode;
  /** mode 'sip': the outbound trunk (lk sip outbound create) */
  sipTrunkId?: string;
}

export const RIA_IDENTITY = 'ria';
export const CUSTOMER_IDENTITY = 'customer';
/** the data topic on which the customer's browser sends the words it recognised or the person typed. A message is a
    FINAL result: in offline speech the call session takes it as the customer's turn at once. */
export const HEARD_TOPIC = 'ria.heard';
/** the data topic on which Ria's side tells the browser what she is saying (for captions) */
export const LINE_TOPIC = 'ria.line';
/** the data topic on which the customer's browser says when it starts and stops speaking one of Ria's lines itself
    (offline speech: a line with no recording). The server waits for 'done' before it listens, and does not hear the
    customer's microphone while the browser speaks (it would hear Ria's voice from the speakers). */
export const VOICE_TOPIC = 'ria.voice';
/** LiveKit room names allow letters, digits, '-' and '_' */
export const roomName = (callId: string): string => 'ria-' + callId.replace(/[^A-Za-z0-9_-]/g, '_');

/** what the customer's browser sends on HEARD_TOPIC, JSON-encoded */
export interface HeardMessage {
  text: string;
  /** recognised language, when the browser knows it */
  lang?: LangCode;
  /** 'speech': recognised by the browser from the microphone; 'typed': the person typed or clicked it */
  source: 'speech' | 'typed';
  /** when the bus received it, ms since the epoch on the carrier's clock; set by the bus, never by the browser */
  at?: number;
}

/** what Ria's side sends on LINE_TOPIC, JSON-encoded. `voiced: false` (offline speech only): Ria's side had no
    recording of the line and sends silence, so the browser speaks the words itself; absent means voiced.
    `text` is the caption (the transcript's words). `speak`, when present, is what the browser's voice should say
    instead (Hinglish: the line in Devanagari, plain words with digits spaced out), in the voice of `speakLang`
    (a BCP-47 locale such as 'hi-IN'); absent means the caption is spoken. */
export interface LineMessage {
  text: string; lang: LangCode; voiced?: boolean; speak?: string; speakLang?: string;
  /** set by the carrier on every line it sends, unique in the call: the browser names the line by it on VOICE_TOPIC */
  key?: string;
  /** set by the carrier with the key: 1, 2, 3 ... in the order the lines are sent in the call. All the unvoiced lines of
      a turn are sent at once; the browser says them in seq order, back to back (see VoiceMessage). */
  seq?: number;
}

/** what the customer's browser sends on VOICE_TOPIC, JSON-encoded: it started ('speaking') or finished ('done')
    speaking a line itself. `key` is the LineMessage's key when the browser has it; `at` is the browser's own clock
    (ms since the epoch), for diagnostics only. The browser may report every line, or only 'speaking' for the first of
    the lines it has queued and 'done' for the last: 'done' with the key of the last line sent means all are spoken.
    'stopped': the customer spoke over the line `key` and the browser stopped it there and dropped the lines queued
    behind it (barge-in); the customer's words follow on HEARD_TOPIC and are the answer. */
export interface VoiceMessage { state: 'speaking' | 'done' | 'stopped'; key?: string; at?: number }

/** what the browser needs to join a call */
export interface LiveKitJoin {
  url: string;
  token: string;
  room: string;
  identity: string;
  /** seconds the token is valid */
  ttlSec: number;
}

/** the customer's words as their browser recognised or typed them, per call (offline speech reads these) */
export interface HeardTextBus {
  /** keep a message for this call, stamped with the time it arrived (`at`) */
  publish(callId: string, msg: HeardMessage): void;
  /** the next message for this call that arrives within timeoutMs (or one already waiting); null when none came */
  next(callId: string, timeoutMs: number): Promise<HeardMessage | null>;
  /** drop everything held for this call */
  clear(callId: string): void;
}

/** what the server's HTTP layer may ask of the LiveKit carrier */
export interface LiveKitCalls {
  readonly mode: LiveKitMode;
  /** a token for the browser of the person who started this call; null when the call is not waiting for a browser
      (once a browser has joined, the call is live and no further token is given) */
  joinFor(callId: string): Promise<LiveKitJoin | null>;
  /** the browser's words for offline speech (always present, empty when nothing is sent) */
  readonly heard: HeardTextBus;
}
