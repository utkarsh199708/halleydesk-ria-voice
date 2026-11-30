/* The voice runtime as configured.

   Demo mode, or VOICE_MODE=simulated: the simulator. Calls the scheduler starts get a seeded
   random customer; a call a person started with `interactive: true` is played by that person
   through the Live call routes. Nobody is dialled.

   VOICE_MODE=native: the live runtime with Sarvam speech to text, the Sarvam voice over the
   audio cache in <DATA_DIR>/audio, understanding by rules and then the configured
   OpenAI-compatible model (or Sarvam's chat model), the configured carrier, and recordings in
   <DATA_DIR>/recordings when RECORD_CALLS is on. The team's number for transfers is the
   carrier account setting transferTo (CARRIER_ACCOUNT_TRANSFER_TO).

   CARRIER=livekit: the LiveKit carrier runs in this process (one room per call). LIVEKIT_MODE=browser connects
   a person's own browser and dials nobody; LIVEKIT_MODE=sip dials through a LiveKit SIP trunk. SPEECH=offline
   (browser calls only) replaces Sarvam with offline speech: the browser's words and the recorded voice pack. */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CallRequest, VoiceRuntime } from '../../core/kernel.js';
import { createDialogue } from '../../core/script/index.js';
import { closingLine, getPack, hasPack } from '../../core/langs/index.js';
import type { ChatModel, NativeVoice, VoiceHttp } from '../../voice/contracts.js';
import { NotConfiguredError } from '../../voice/contracts.js';
import { displayText } from '../../core/format.js';
import {
  createNativeVoice, fileRecordings, looksLike1600, realClock, SimulatedVoiceRuntime, voiceSelfCheck,
  type CarrierName, type CheckItem, type Clock, type SimCustomer, type VoiceLog,
} from '../../voice/index.js';
import { createNlu } from '../../voice/nlu/index.js';
import { audioCacheFor } from './audio.js';
import { recordedLineSeconds } from './recorded.js';
import { createVoice } from '../../voice/voice.js';
import { OpenAiCompatibleChat, SarvamChat, SarvamSpeechToText, SarvamVoice, type BulbulModel } from '../../voice/providers/index.js';
import type { AppConfig, ServerDeps } from '../contracts.js';
import type { LiveKitCalls } from '../../voice/livekit/contracts.js';
import { createLiveKitSdk, LiveKitCarrier, type LiveKitSdk } from '../../voice/livekit/index.js';
import { createOfflineSpeech, loadPack, offlineLineText, packCoverage, type MissingLine } from '../../voice/offline/index.js';
import { MemoryAudioCache } from '../../voice/cache/memory-cache.js';
import type { CallTracker } from '../scheduler/context.js';

export interface SimulatorOptions {
  /** 'realtime' plays the call out for the Live call screen; 'instant' reports at once (tests) */
  pace?: 'instant' | 'realtime';
  /** the customer of a call the scheduler started; a seeded random customer by default */
  customerFor?: (req: CallRequest) => SimCustomer;
  clock?: Clock;
  seed?: number;
}

export interface BuiltVoice {
  runtime: VoiceRuntime;
  /** CARRIER=livekit: browser join tokens and the browser's words (for the HTTP routes) */
  livekit?: LiveKitCalls;
  simulator?: SimulatedVoiceRuntime;
  native?: NativeVoice;
  http?: VoiceHttp;
  checks: CheckItem[];
}

export function voiceLog(log: ServerDeps['log']): VoiceLog {
  return { info: (o, m) => log.info(o, m), warn: (o, m) => log.warn(o, m), error: (o, m) => log.error(o, m) };
}

export function buildSimulator(config: AppConfig, log: ServerDeps['log'], calls: CallTracker, o: SimulatorOptions = {}): SimulatedVoiceRuntime {
  const seed = o.seed ?? 20261122;
  return new SimulatedVoiceRuntime({
    createDialogue,
    customerFor: (req) => (calls.interactive(req.callId) ? { kind: 'manual' } : o.customerFor?.(req) ?? { kind: 'random', seed }),
    pace: o.pace ?? 'realtime',
    // a call played out for the Live call screen takes as long as its recordings, so the words and the voice stay together
    lineSeconds: (o.pace ?? 'realtime') === 'realtime' ? recordedLineSeconds() : undefined,
    maxConcurrentCalls: config.voice.maxConcurrentCalls,
    clock: o.clock ?? realClock(),
    log: voiceLog(log),
  });
}

/** what tests put in place of the configured parts */
export interface NativeOverrides {
  /** CARRIER=livekit: a LiveKit SDK instead of the real one (no network in tests) */
  livekitSdk?: LiveKitSdk;
}

export function buildNative(config: AppConfig, log: ServerDeps['log'], o: NativeOverrides = {}): BuiltVoice {
  const v = config.voice;
  const logger = { debug: (o: object, m: string) => log.debug(o, m), info: (o: object, m: string) => log.info(o, m), warn: (o: object, m: string) => log.warn(o, m), error: (o: object, m: string) => log.error(o, m) };
  const livekit = v.carrier === 'livekit' ? livekitCarrier(config, log, o) : undefined;
  const offline = v.speech === 'offline';
  if (offline && !(livekit && livekit.mode === 'browser')) throw new NotConfiguredError('CARRIER=livekit with LIVEKIT_MODE=browser (SPEECH=offline works only with it)');
  const packDir = offline ? voicePackDir() : '';
  const speech = offline
    ? createOfflineSpeech({ packDir, heard: livekit!.heard, onMissing: (m) => reportMissingLine(log, m) })
    : {
      stt: new SarvamSpeechToText({ apiKey: v.sarvamApiKey, logger }),
      tts: new SarvamVoice({ apiKey: v.sarvamApiKey, logger, voice: { model: v.ttsModel as BulbulModel, speaker: v.ttsSpeaker, pace: v.ttsPace } }),
    };
  const { stt, tts } = speech;
  /* offline: the voice pack is already on disk, so lines are kept in memory only (a missed line is then reported each
     call, and nothing personal is written to disk); the pack's own words are matched as shown, not as spelled out */
  const voice = offline
    ? createVoice({ tts, cache: new MemoryAudioCache(), logger, prepare: offlineLineText })
    : createVoice({ tts, cache: audioCacheFor(config.dataDir), logger });
  const model: ChatModel | undefined = v.llm
    ? new OpenAiCompatibleChat({ baseUrl: v.llm.baseUrl, apiKey: v.llm.apiKey, model: v.llm.model, auth: 'bearer', logger })
    : v.sarvamApiKey ? new SarvamChat({ apiKey: v.sarvamApiKey, logger }) : undefined;
  const nlu = createNlu({ ...(model ? { model } : {}), logger });
  const transferTo = v.carrierAccount?.transferTo;
  const browserCalls = livekit?.mode === 'browser';
  const native = createNativeVoice({
    carrier: v.carrier as CarrierName,
    carrierAccount: v.carrierAccount,
    publicUrl: config.publicUrl,
    // a browser call dials nobody, so it has no caller id; the runtime still asks for one and the carrier ignores it
    callerId: v.callerId ?? (browserCalls ? BROWSER_CALLER_ID : undefined),
    maxConcurrentCalls: v.maxConcurrentCalls,
    recordCalls: v.recordCalls,
    ...(transferTo ? { transferTo } : {}),
  }, {
    voice, stt, nlu, createDialogue, log: voiceLog(log),
    // a call that must end early (a speech or voice service failed) says the approved closing line of its language
    closingLine,
    ...(v.recordCalls ? { saveRecording: fileRecordings(config.dataDir) } : {}),
    ...(livekit ? { carrier: livekit } : {}),
  });
  if (livekit) {
    // the customer's browser shows what Ria says (captions, and the lines the voice pack has no recording of)
    native.runtime.onEvent((e) => {
      if (e.type !== 'line') return;
      const line = e.data as { text?: unknown; lang?: unknown };
      if (typeof line.text === 'string' && typeof line.lang === 'string') livekit.sendLine(e.callId, { text: displayText(line.text), lang: line.lang });
    });
  }
  const sarvamSet = !offline && !!v.sarvamApiKey;
  const checks = voiceSelfCheck({
    ...(livekit ? {} : { carrier: v.carrier as CarrierName, callerId: v.callerId }),
    carrierAccount: v.carrierAccount, publicUrl: config.publicUrl,
    maxConcurrentCalls: v.maxConcurrentCalls, recordCalls: v.recordCalls,
  }, { stt: sarvamSet || offline ? stt : null, tts: sarvamSet || offline ? tts : null, model: model ?? null });
  const all = livekit ? [...livekitChecks(config), ...checks.filter((c) => c.part !== 'Carrier' && c.part !== 'Caller id')] : checks;
  if (offline) {
    all.push({ part: 'Speech', ok: true, detail: 'Offline: the customer\'s words are recognised or typed in their browser, and Ria speaks from the recorded voice pack. Lines that are not in the pack are shown as text only.' });
    all.push(packCheck(packDir));
  }
  all.push(browserCalls
    ? { part: 'Transfer to a person', ok: true, detail: 'Browser calls are not transferred: a customer who asks for a person hears the handover line, the call ends and the team gets the handover.' }
    : transferTo
      ? { part: 'Transfer to a person', ok: true, detail: 'Live transfers go to the number in CARRIER_ACCOUNT_TRANSFER_TO, when the carrier can transfer.' }
      : { part: 'Transfer to a person', ok: false, detail: 'No transfer number (CARRIER_ACCOUNT_TRANSFER_TO): a customer who asks for a person hears the handover line, the call ends and the team gets the handover.' });
  return { runtime: native.runtime, native, http: native.http, checks: all, ...(livekit ? { livekit } : {}) };
}

/** the start-up line for the recorded voice pack: how many recorded lines it has per language */
export function packCheck(packDir: string): CheckItem {
  const loaded = loadPack(packDir);
  const langs = loaded.ok ? [...loaded.pack.langs.keys()].sort() : [];
  const counts = langs.map((l) => ({ l, n: packCoverage(packDir, l) })).filter((c) => c.n > 0);
  if (!counts.length) return { part: 'Voice pack', ok: false, detail: 'The recorded voice pack at ' + packDir + ' has no recorded lines' + (loaded.ok ? '' : ' (' + loaded.reason + ')') + ': every line is shown as text only.' };
  const name = (l: string): string => (hasPack(l) ? getPack(l).meta.name : l);
  return { part: 'Voice pack', ok: true, detail: 'Recorded lines: ' + counts.map((c) => name(c.l) + ' ' + c.n).join(', ') + '. Lines not in the pack are shown as text only.' };
}

/** a short, stable name for a line in the log, without its words (a personal line holds the customer's details) */
export function lineHash(text: string): string { return createHash('sha256').update(text).digest('hex').slice(0, 10); }

/** whether a line is the first one of a call in its language: the one in which Ria says she is an AI assistant */
export function isOpeningLine(lang: string, text: string): boolean {
  if (!hasPack(lang)) return false;
  const template = getPack(lang).lines.open1;
  if (!template) return false;
  const norm = (x: string): string => x.replace(/\s+/g, ' ').trim();
  const pattern = norm(template).split(/\{\{\w+\}\}/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+?');
  return new RegExp('^' + pattern + '$', 's').test(norm(text));
}

function reportMissingLine(log: ServerDeps['log'], m: MissingLine): void {
  const o = { lang: m.lang, line: lineHash(m.text), reason: m.reason };
  if (isOpeningLine(m.lang, m.text)) log.error(o, 'the first line of the call, in which Ria says she is an AI assistant, has no recording in the voice pack: it is shown as text only');
  else log.warn(o, 'a line has no recording in the voice pack: it is shown as text only');
}

/** what the runtime is given as the caller id of a browser call; never dialled */
export const BROWSER_CALLER_ID = 'browser-call';

function livekitCarrier(config: AppConfig, log: ServerDeps['log'], o: NativeOverrides): LiveKitCarrier {
  const lk = config.voice.livekit;
  if (!lk) throw new NotConfiguredError('The LiveKit server (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET)');
  const sdk = o.livekitSdk ?? createLiveKitSdk({ url: lk.url, apiKey: lk.apiKey, apiSecret: lk.apiSecret });
  return new LiveKitCarrier({
    settings: { ...lk }, sdk, log: voiceLog(log),
    // LiveKit's own limit on a SIP call sits a little above the runtime's ten minutes, as a backstop if this process stops
    maxCallSec: 11 * 60,
    // the browser leaves by itself when Ria leaves; the room is deleted after that
    roomCloseGraceMs: 1500,
  });
}

/** the start-up lines for LiveKit; the LiveKit server itself is reached on the first call, not at start-up */
function livekitChecks(config: AppConfig): CheckItem[] {
  const lk = config.voice.livekit!;
  const out: CheckItem[] = [];
  if (lk.mode === 'browser') {
    out.push({ part: 'Carrier', ok: true, detail: 'LiveKit at ' + lk.url + ', browser calls: a person\'s own browser joins the call and nobody is dialled. The LiveKit server is reached on the first call.' });
    // a page served over https may not open a ws:// connection (except to localhost)
    const insecure = /^(ws|http):\/\//.test(lk.publicUrl) && !/^(ws|http):\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(lk.publicUrl);
    out.push(config.publicUrl.startsWith('https://') && insecure
      ? { part: 'LiveKit address for browsers', ok: false, detail: 'Browsers join at ' + lk.publicUrl + ', but pages from ' + config.publicUrl + ' cannot open an unencrypted connection. Set LIVEKIT_PUBLIC_URL to a wss:// address.' }
      : { part: 'LiveKit address for browsers', ok: true, detail: 'Browsers join at ' + lk.publicUrl + '.' });
    out.push({ part: 'Caller id', ok: true, detail: 'Not used: browser calls dial nobody.' });
  } else {
    out.push({ part: 'Carrier', ok: !!lk.sipTrunkId, detail: lk.sipTrunkId
      ? 'LiveKit at ' + lk.url + ', phone calls through the SIP trunk ' + lk.sipTrunkId + '. The LiveKit server and the trunk are reached on the first call.'
      : 'LiveKit phone calls need the outbound SIP trunk id (LIVEKIT_SIP_TRUNK_ID).' });
    const cid = config.voice.callerId ?? '';
    out.push(!cid
      ? { part: 'Caller id', ok: false, detail: 'No caller id is set. Insurance intermediaries must call from their own 1600-series number.' }
      : looksLike1600(cid)
        ? { part: 'Caller id', ok: true, detail: 'A 1600-series number is set; the SIP trunk must be allowed to send it.' }
        : { part: 'Caller id', ok: false, detail: 'The caller id is set but is not a 1600-series number. Service and transactional calls by insurance intermediaries must come from one (TRAI, from 15 February 2026).' });
  }
  return out;
}

/** the recorded voice pack: built into the web app (src/web/dist/voice) or its source (web-src/voice) */
export function voicePackDir(): string {
  const found = ['../../web/dist/voice', '../../../src/web/dist/voice', '../../../web-src/voice']
    .map((rel) => fileURLToPath(new URL(rel, import.meta.url)))
    .find((dir) => existsSync(join(dir, 'index.json')));
  if (!found) throw new NotConfiguredError('The recorded voice pack (src/web/dist/voice or web-src/voice, made by tools/voice-pack.mjs)');
  return found;
}
