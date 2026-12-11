/* createNativeVoice: the live voice runtime with its carrier, as the server wires it, plus the
   start-up self-check that says plainly what is configured and what is missing. */
import type { CreateDialogue, LangCode, SpokenLine } from '../../core/kernel.js';
import type { ChatModel, NativeVoice, Nlu, SpeechToText, TelephonyProvider, TextToSpeech, Voice } from '../contracts.js';
import { NotConfiguredError } from '../contracts.js';
import type { SaveRecording } from '../session/recorder.js';
import type { SessionTuning } from '../session/types.js';
import { createCarrier, missingAccountKeys, type CarrierName } from '../telephony/index.js';
import type { LoopbackScript } from '../telephony/loopback.js';
import type { FetchFn } from '../telephony/types.js';
import { realClock, type Clock } from './clock.js';
import type { VoiceLog } from './log.js';
import { NativeVoiceRuntime, type RuntimeOptions } from './native.js';
import { logSink, TurnLatencyLog, type TurnLogSink } from './turn-log.js';
import { WarmPool, type Warmable } from '../providers/warm.js';

export interface NativeVoiceConfig {
  carrier: CarrierName;
  /** the carrier account settings (see CARRIER_ACCOUNT_KEYS and docs/TELEPHONY.md) */
  carrierAccount?: Record<string, string>;
  /** this deployment's public https address; carriers call it back */
  publicUrl: string;
  /** the broker's caller id: for insurance intermediaries, their own 1600-series number */
  callerId?: string;
  maxConcurrentCalls: number;
  ringSec?: number;
  /** the broker team's number for transfers to a person */
  transferTo?: string;
  recordCalls?: boolean;
  /** ask the carrier to detect answering machines (default on) */
  machineDetection?: boolean;
  /** hard limit on one call, in minutes (default 10) */
  maxCallMin?: number;
  session?: Partial<SessionTuning>;
}

/** per-agent parts (see RuntimeOptions): the agent's voice and speech to text, and what prompted agents need */
export type AgentDeps = Pick<RuntimeOptions, 'voiceFor' | 'sttFor' | 'loadConnections' | 'chatFor' | 'toolRunner'>;

export interface NativeVoiceDeps extends AgentDeps {
  voice: Voice;
  stt: SpeechToText;
  nlu: Nlu;
  createDialogue: CreateDialogue;
  clock?: Clock;
  log?: VoiceLog;
  fetch?: FetchFn;
  /** required when recordCalls is on (see fileRecordings) */
  saveRecording?: SaveRecording;
  /** the closing line said when a call must end early */
  closingLine?: (lang: LangCode) => SpokenLine | undefined;
  /** a ready carrier adapter instead of the configured one (tests, a scripted loopback) */
  carrier?: TelephonyProvider;
  loopbackScript?: (callId: string) => LoopbackScript;
  /** where turn latency records go (RR-285); default: the runtime log */
  turnLatencySink?: TurnLogSink;
  /** providers to keep connected: opened before the first call and re-opened after idle (RR-287) */
  warm?: Warmable[];
}

export function createNativeVoice(config: NativeVoiceConfig, deps: NativeVoiceDeps): NativeVoice {
  const clock = deps.clock ?? realClock();
  const maxCallMin = config.maxCallMin ?? 10;
  if (config.recordCalls && !deps.saveRecording) throw new NotConfiguredError('Storage for call recordings');
  const carrier = deps.carrier ?? createCarrier(config.carrier, config.carrierAccount ?? {}, {
    publicUrl: config.publicUrl, clock, ...(deps.fetch ? { fetch: deps.fetch } : {}),
    machineDetection: config.machineDetection ?? true,
    // the carrier's own limit sits a little above ours, as a backstop if this process dies mid-call
    timeLimitSec: maxCallMin * 60 + 60,
    ...(deps.loopbackScript ? { loopbackScript: deps.loopbackScript } : {}),
  });
  const pool = deps.warm?.length ? new WarmPool({ parts: deps.warm, clock, ...(deps.log ? { log: deps.log } : {}) }) : null;
  const runtime = new NativeVoiceRuntime({
    carrier, voice: deps.voice, stt: deps.stt, nlu: deps.nlu, createDialogue: deps.createDialogue, clock,
    // the greeting is rendered from a throwaway preview while the phone rings, so its audio is
    // ready at answer (RR-223); the call's own dialogue is still built only once audio connects
    previewGreeting: (input) => deps.createDialogue(input).start().say,
    callerId: config.callerId ?? '', maxConcurrentCalls: config.maxConcurrentCalls,
    session: { maxCallMs: maxCallMin * 60_000, ...config.session },
    ...(config.ringSec ? { ringSec: config.ringSec } : {}),
    ...(config.transferTo ? { transferTo: config.transferTo } : {}),
    ...(config.recordCalls && deps.saveRecording ? { saveRecording: deps.saveRecording } : {}),
    ...(deps.closingLine ? { closingLine: deps.closingLine } : {}),
    ...(deps.log ? { log: deps.log } : {}),
    ...(pool ? { warm: () => pool.ensure('call') } : {}),
    ...(deps.voiceFor ? { voiceFor: deps.voiceFor } : {}),
    ...(deps.sttFor ? { sttFor: deps.sttFor } : {}),
    ...(deps.loadConnections ? { loadConnections: deps.loadConnections } : {}),
    ...(deps.chatFor ? { chatFor: deps.chatFor } : {}),
    ...(deps.toolRunner ? { toolRunner: deps.toolRunner } : {}),
  });
  const sink = deps.turnLatencySink ?? (deps.log ? logSink(deps.log) : null);
  const turnLog = sink ? new TurnLatencyLog({ clock, sink }) : null;
  if (turnLog) runtime.onEvent((e) => turnLog.handle(e));
  if (pool) void pool.ensure('startup');
  return { runtime, http: runtime.http, close: async () => { await runtime.close(); turnLog?.flushAll(); } };
}

export interface CheckItem { part: string; ok: boolean; detail: string }

/** what the person placing the call is asked to use (RR-232): shown at start-up and on the Live call screen */
export const HEADSET_NOTE = 'Ria’s voice is level-normalised. For the clearest call, use a wired headset and keep speakerphone off.';

/** a 1600-series number as written in India: 1600 followed by six digits, with or without +91 or a leading 0 */
export function looksLike1600(n: string): boolean {
  const d = n.replace(/[^\d]/g, '').replace(/^91(?=1600)/, '').replace(/^0(?=1600)/, '');
  return /^1600\d{6}$/.test(d);
}

/** what the voice runtime has and lacks, in the words the start-up log and /readyz show */
export function voiceSelfCheck(config: Partial<NativeVoiceConfig>, deps: {
  stt?: SpeechToText | null; tts?: TextToSpeech | null; voice?: Voice | null; model?: ChatModel | null; nlu?: Nlu | null;
}): CheckItem[] {
  const out: CheckItem[] = [];
  const carrier = config.carrier;
  if (!carrier) out.push({ part: 'Carrier', ok: false, detail: 'No carrier is set. Calls cannot be placed.' });
  else if (carrier === 'loopback') out.push({ part: 'Carrier', ok: true, detail: 'Loopback (in this process): nobody is dialled. For trying the product only.' });
  else {
    const missing = missingAccountKeys(carrier, config.carrierAccount);
    out.push(missing.length
      ? { part: 'Carrier', ok: false, detail: carrier + ' is set, but these account settings are missing: ' + missing.join(', ') + '.' }
      : { part: 'Carrier', ok: true, detail: carrier + ' account settings are present. They are checked on the first call.' });
    out.push(/^https:\/\//.test(config.publicUrl ?? '')
      ? { part: 'Public address', ok: true, detail: 'Carriers call back ' + config.publicUrl + '/voice/' + carrier + '/.' }
      : { part: 'Public address', ok: false, detail: 'Carriers need a public https address to call back. None is set.' });
  }
  const cid = config.callerId ?? '';
  if (!cid) out.push({ part: 'Caller id', ok: false, detail: 'No caller id is set. Insurance intermediaries must call from their own 1600-series number.' });
  else if (carrier !== 'loopback' && !looksLike1600(cid)) out.push({ part: 'Caller id', ok: false, detail: 'The caller id is set but is not a 1600-series number. Service and transactional calls by insurance intermediaries must come from one (TRAI, from 15 February 2026).' });
  else out.push({ part: 'Caller id', ok: true, detail: carrier === 'loopback' ? 'Set (not used by the loopback carrier).' : 'A 1600-series number is set.' });
  out.push(deps.stt ? { part: 'Speech to text', ok: true, detail: deps.stt.name + ' is set.' } : { part: 'Speech to text', ok: false, detail: 'Not connected. Live calls cannot hear the customer.' });
  out.push(deps.tts || deps.voice ? { part: 'Voice', ok: true, detail: (deps.tts?.name ?? 'Voice') + ' is set.' } : { part: 'Voice', ok: false, detail: 'Not connected. Ria cannot speak on live calls.' });
  out.push(deps.model ? { part: 'Language model', ok: true, detail: deps.model.name + ' is set; it is asked only when the rules cannot decide.' }
    : { part: 'Language model', ok: true, detail: 'Not connected. Answers the rules cannot place are treated as unclear.' });
  if (config.recordCalls) out.push({ part: 'Recording', ok: true, detail: 'Calls are recorded. Ria says so at the start of every call.' });
  out.push({ part: 'Listening setup', ok: true, detail: HEADSET_NOTE });
  out.push({ part: 'Calls at once', ok: (config.maxConcurrentCalls ?? 0) > 0, detail: 'Up to ' + (config.maxConcurrentCalls ?? 0) + ' calls at the same time.' });
  return out;
}
