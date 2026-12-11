/* =====================================================================================
   Shared contracts for every part of the product. Owned by the lead: do not edit this
   file; if you need a change, say so in your report and work around it for now.

   The product has one domain core (src/core, pure TypeScript, no IO) and shells around
   it (src/server: HTTP, database, scheduler, providers; src/voice: the live call
   runtime). The shells talk to the core only through what is declared here and in
   types.ts.
   ===================================================================================== */
import type { z } from 'zod';
import type {
  CallFlags, CallResult, DialogueInput, OutcomeCode, Rules, TranscriptItem,
} from './types.js';

/* ---------- Who is acting ---------- */
export type Role = 'admin' | 'desk' | 'posp';
export type ActorKind = Role | 'system' | 'ai' | 'customer';
export interface Actor { id: string; name: string; role: ActorKind }
export const SYSTEM: Actor = { id: 'system', name: 'Automatic', role: 'system' };
export const RIA: Actor = { id: 'ria', name: 'Ria', role: 'ai' };

/* ---------- Languages ----------
   A language is its ISO 639 base code in lower case: 'en', 'hi', 'ta', 'te', 'kn', 'ml',
   'mr', 'bn', 'gu', 'pa', 'or', 'as', 'ur' ... Which languages Ria can speak is decided
   by the language packs in src/core/langs (one pack per language) and by the voice
   provider; nothing else in the code may hard-code a language list. */
export type LangCode = string;

/* ---------- Storage as the core sees it ----------
   A document store. Every kind of record is a JSON document with a string id. The
   server implements this on PostgreSQL (one unit of work = one transaction); tests use
   the in-memory implementation in src/core/testing/memory-store.ts.

   Each area adds its record kinds to DocKinds by declaration merging:
     declare module '../kernel.js' { interface DocKinds { policy: Policy } }          */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type
export interface DocKinds {}
export type Kind = keyof DocKinds & string;
export interface Query {
  /** equality on top-level fields, all must match */
  where?: Record<string, string | number | boolean | null>;
  /** top-level field to sort by */
  orderBy?: string;
  desc?: boolean;
  limit?: number;
}
export interface AuditEntry {
  id: string;
  at: string;            // ISO time with +05:30
  who: string;           // actor name
  role: ActorKind;
  action: string;        // short machine word, e.g. 'call', 'note', 'rule', 'import', 'role'
  text: string;          // plain sentence shown on the Activity screen
  policyNo?: string;
}
export interface Store {
  get<K extends Kind>(kind: K, id: string): Promise<DocKinds[K] | undefined>;
  list<K extends Kind>(kind: K, q?: Query): Promise<DocKinds[K][]>;
  put<K extends Kind>(kind: K, id: string, doc: DocKinds[K]): Promise<void>;
  remove<K extends Kind>(kind: K, id: string): Promise<void>;
  /** the one Rules document of this deployment */
  rules(): Promise<Rules>;
  saveRules(r: Rules): Promise<void>;
  /** monotonic counters, e.g. nextId('lead') -> 1, 2, 3 ... */
  nextId(seq: string): Promise<number>;
  /** append-only activity log */
  appendAudit(e: Omit<AuditEntry, 'id'>): Promise<AuditEntry>;
  listAudit(q?: { policyNo?: string; who?: string; limit?: number; before?: string }): Promise<AuditEntry[]>;
}

/* ---------- Side effects ----------
   The core never calls a provider. A command that needs the outside world records an
   effect; the server stores effects in the same transaction as the data change (an
   outbox) and the scheduler carries them out and retries them. */
export type Effect =
  | { type: 'send_message'; channel: 'whatsapp' | 'sms'; policyNo: string; template: string; lang: LangCode; vars: Record<string, string>; reason: string }
  | { type: 'create_payment_link'; policyNo: string; linkId: string; amount: number; insurer: string }
  | { type: 'schedule_call'; policyNo: string; at: string; reason: 'cadence' | 'retry' | 'callback' | 'manual' }
  | { type: 'cancel_scheduled'; policyNo: string; reason: string }
  | { type: 'notify'; to: string; kind: 'handover' | 'task' | 'complaint'; policyNo?: string; text: string }
  | { type: 'transfer_call'; callId: string; to: string }
  | { type: 'start_call'; policyNo: string; callId: string; lang?: LangCode; reason: 'manual' | 'queue';
      /** true when the person who started it will play the customer themselves (only honoured by the simulator) */
      interactive?: boolean;
      /** the agent to run (absent: the default agent for renewals, or the built-in script) and whether to use its draft (test call) */
      agentId?: string; useDraft?: boolean };

/* ---------- Commands ----------
   Everything a person or the system can change goes through a command. The HTTP layer
   exposes each one as POST /api/cmd/<name>; the web app calls them by name.            */
export interface Ctx {
  now: Date;
  actor: Actor;
  store: Store;
  rules: Rules;
  /** demo mode with calls taken in a person's own browser (CARRIER=livekit, LIVEKIT_MODE=browser): nobody is
      dialled, so the calling hours do not stop a call a person starts (the call record still says when it was
      outside them). Never set otherwise. */
  browserDemo?: boolean;
  /** seals and opens secrets (API connection keys) with the server's key; absent in pure unit tests that do not need it */
  secrets?: { seal(plain: string): string; open(sealed: string): string };
  /** record an Activity entry (who and when are filled in) */
  audit(action: string, text: string, policyNo?: string): void;
  effect(e: Effect): void;
}
export type CommandErrorCode = 'bad_request' | 'forbidden' | 'not_found' | 'conflict' | 'blocked';
export class CommandError extends Error {
  constructor(public code: CommandErrorCode, message: string, public details?: unknown) { super(message); this.name = 'CommandError'; }
}
export interface CommandDef<A = unknown, R = unknown> {
  /** stable name used by the API and the web app: area.verb, e.g. 'leads.addNote' */
  name: string;
  summary: string;
  /** roles that may call it; 'any' = every signed-in person. 'system' and 'ai' actors are always allowed. */
  allow: Role[] | 'any';
  schema: z.ZodType<A>;
  run(ctx: Ctx, args: A): Promise<R>;
}
export function defineCommand<A, R>(def: CommandDef<A, R>): CommandDef<A, R> { return def; }

/* ---------- The conversation (implemented in src/core/script by the Call core) ----------
   The script engine is deterministic: Ria only ever says lines from the approved script
   of the language pack. The live voice runtime and the simulator both drive it through
   this interface and know nothing else about the script.                                */
export interface SpokenLine {
  /** line id in the script, e.g. 'greet', 'offer1', 'quote' */
  key: string;
  lang: LangCode;
  /** as written in the transcript: '₹16,600', '2291' */
  text: string;
  /** as given to the voice: digits to be read one by one are marked [[d:2291]]; amounts stay as ₹16,600 */
  speak: string;
  /** true when the line contains this customer's details (never share its audio between customers) */
  personal: boolean;
}
export interface IntentOption {
  /** intent id the engine understands at this point, e.g. 'yes', 'no', 'price_high', 'call_later', 'human', 'stop' */
  id: string;
  /** short label for the simulator and the transcript: 'Yes, renew' */
  label: string;
  /** one English sentence describing what the customer means, for the language model */
  hint: string;
  /** a few English phrasings a customer might use (translated speech is matched in English) */
  examples: string[];
  /** extra value this intent carries, if any */
  takes?: 'callback_slot' | 'quote_choice' | 'time' | 'language';
}
export interface IntentData {
  text?: string; slotIndex?: number; quoteIndex?: number; time?: string; lang?: LangCode;
  /** a second answer in the same words ("yes, renew it, send it on WhatsApp"): the script applies it where the
      next question would ask for it, instead of asking */
  then?: { id: string; data?: IntentData };
  /** how sure the understanding was of this answer (0 to 1), when it says; the script confirms an answer that would
      end the call (vehicle sold, renewed elsewhere) before acting on it when this is below 0.8 */
  confidence?: number;
}
export interface Turn {
  say: SpokenLine[];
  /** what the customer may answer; empty when the call is over */
  expect: IntentOption[];
  /** set when the conversation has ended */
  end?: { outcome: OutcomeCode; hangup: 'ria' | 'customer' | 'transfer' };
  /** how long to wait for the customer before treating it as silence (ms) */
  listenMs: number;
  /** false while Ria must not be interrupted (the disclosure sentences) */
  bargeIn: boolean;
}
export interface Dialogue {
  readonly lang: LangCode;
  start(): Turn;
  /** the customer answered with one of turn.expect */
  handle(intentId: string, data?: IntentData): Turn;
  /** the customer said something that matched nothing */
  unclear(heard?: string): Turn;
  /** the customer said nothing in listenMs */
  silence(): Turn;
  /** the line went to voicemail / an answering machine */
  voicemail(): Turn;
  /** the customer hung up */
  hangup(): void;
  /** switch the speaking language (a pack must exist); returns false if it does not */
  setLang(lang: LangCode): boolean;
  transcript(): TranscriptItem[];
  flags(): CallFlags;
  /** valid once a Turn with `end` was returned or hangup() was called */
  result(): CallResult;
  /** the lines Ria would say if the customer answered intentId now, without changing the
      conversation (transcript, flags and state stay as they are); empty when that answer is not on offer */
  peek?(intentId: string, data?: IntentData): SpokenLine[];
  /** ids of the answers worth preparing for at this point, most likely first; empty when the call is over */
  likely?(): string[];
  /** prompted agents only: the customer said `heard`; the dialogue decides (with its language model and tools)
      what Ria says next. When present, the call session calls this instead of understanding + handle(). */
  respond?(heard: { text: string; english: string; lang?: LangCode }): Promise<Turn>;
}
export type CreateDialogue = (input: DialogueInput) => Dialogue;

/* ---------- The voice runtime as the server sees it (implemented in src/voice) ---------- */
export interface CallRequest {
  callId: string;
  policyNo: string;
  /** full number in E.164, e.g. +919876543210. Never logged, never stored by the voice runtime. */
  to: string;
  input: DialogueInput;
}
export interface CallUsage {
  telephonySec: number;
  sttSec: number;
  ttsChars: number;        // characters sent to the voice provider on this call
  ttsCachedChars: number;  // characters served from the audio cache (not billed)
  llmCalls: number;
}
export interface CallReport {
  callId: string;
  policyNo: string;
  status: 'completed' | 'no_answer' | 'busy' | 'failed' | 'voicemail';
  startedAt: string;
  answeredAt?: string;
  endedAt: string;
  durationSec: number;
  langsUsed: LangCode[];
  /** from Dialogue.result(); absent when the call never connected */
  result?: CallResult;
  transcript: TranscriptItem[];
  flags?: CallFlags;
  recordingRef?: string;
  usage: CallUsage;
  failure?: string;
}
export interface VoiceRuntime {
  readonly name: string;
  /** dial and run the conversation; resolves when dialling has started */
  start(req: CallRequest): Promise<void>;
  /** called exactly once per started call */
  onFinished(cb: (r: CallReport) => Promise<void>): void;
  /** live transcript lines and state changes, for the Live call screen */
  onEvent(cb: (e: { callId: string; type: 'ringing' | 'answered' | 'line' | 'heard' | 'partial' | 'speech_start' | 'speech_end' | 'stt_final' | 'barge_in' | 'audio_played' | 'state' | 'ended'; data: unknown }) => void): void;
  active(): number;
  /** ask a live call to end (operator pressed stop) */
  stop(callId: string): Promise<void>;
  /** mute or unmute what the customer says (RR-225); false when the call has no live audio to mute */
  mute?(callId: string, muted: boolean): Promise<boolean>;
}
