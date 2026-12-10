/* The voice runtime as configured.

   Demo mode, or VOICE_MODE=simulated: the simulator. Calls the scheduler starts get a seeded
   random customer; a call a person started with `interactive: true` is played by that person
   through the Live call routes. Nobody is dialled.

   VOICE_MODE=native: the live runtime with Sarvam speech to text, the Sarvam voice over the
   audio cache in <DATA_DIR>/audio, understanding by rules and then the configured
   OpenAI-compatible model (or Sarvam's chat model), the configured carrier, and recordings in
   <DATA_DIR>/recordings when RECORD_CALLS is on. The team's number for transfers is the
   carrier account setting transferTo (CARRIER_ACCOUNT_TRANSFER_TO). */
import { join } from 'node:path';
import type { CallRequest, VoiceRuntime } from '../../core/kernel.js';
import { createDialogue } from '../../core/script/index.js';
import { closingLine } from '../../core/langs/index.js';
import type { ChatModel, NativeVoice, VoiceHttp } from '../../voice/contracts.js';
import {
  createNativeVoice, fileRecordings, realClock, SimulatedVoiceRuntime, voiceSelfCheck,
  type CarrierName, type CheckItem, type Clock, type SimCustomer, type VoiceLog,
} from '../../voice/index.js';
import { createNlu } from '../../voice/nlu/index.js';
import { audioCacheFor } from './audio.js';
import { recordedLineSeconds } from './recorded.js';
import { createVoice } from '../../voice/voice.js';
import { OpenAiCompatibleChat, SarvamChat, SarvamSpeechToText, SarvamVoice, type BulbulModel } from '../../voice/providers/index.js';
import type { AppConfig, ServerDeps } from '../contracts.js';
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

export function buildNative(config: AppConfig, log: ServerDeps['log']): BuiltVoice {
  const v = config.voice;
  const logger = { debug: (o: object, m: string) => log.debug(o, m), info: (o: object, m: string) => log.info(o, m), warn: (o: object, m: string) => log.warn(o, m), error: (o: object, m: string) => log.error(o, m) };
  const stt = new SarvamSpeechToText({ apiKey: v.sarvamApiKey, logger });
  const tts = new SarvamVoice({ apiKey: v.sarvamApiKey, logger, voice: { model: v.ttsModel as BulbulModel, speaker: v.ttsSpeaker, pace: v.ttsPace } });
  const voice = createVoice({ tts, cache: audioCacheFor(config.dataDir), logger });
  const model: ChatModel | undefined = v.llm
    ? new OpenAiCompatibleChat({ baseUrl: v.llm.baseUrl, apiKey: v.llm.apiKey, model: v.llm.model, auth: 'bearer', logger })
    : v.sarvamApiKey ? new SarvamChat({ apiKey: v.sarvamApiKey, logger }) : undefined;
  const nlu = createNlu({ ...(model ? { model } : {}), logger });
  const transferTo = v.carrierAccount?.transferTo;
  const native = createNativeVoice({
    carrier: v.carrier as CarrierName,
    carrierAccount: v.carrierAccount,
    publicUrl: config.publicUrl,
    callerId: v.callerId,
    maxConcurrentCalls: v.maxConcurrentCalls,
    recordCalls: v.recordCalls,
    ...(transferTo ? { transferTo } : {}),
  }, {
    voice, stt, nlu, createDialogue, log: voiceLog(log),
    // a call that must end early (a speech or voice service failed) says the approved closing line of its language
    closingLine,
    // connections are opened at start-up and again when a call is dialled after a long idle (RR-287);
    // only with a key, so a keyless dev server makes no outside request
    ...(v.sarvamApiKey ? { warm: [{ name: 'sarvam-stt', warm: () => stt.warm() }, { name: 'sarvam-tts', warm: () => tts.warm() }, ...(model && 'warm' in model ? [{ name: 'language-model', warm: () => (model as OpenAiCompatibleChat).warm() }] : [])] } : {}),
    ...(v.recordCalls ? { saveRecording: fileRecordings(config.dataDir) } : {}),
  });
  const checks = voiceSelfCheck({
    carrier: v.carrier as CarrierName, carrierAccount: v.carrierAccount, publicUrl: config.publicUrl, callerId: v.callerId,
    maxConcurrentCalls: v.maxConcurrentCalls, recordCalls: v.recordCalls,
  }, { stt: v.sarvamApiKey ? stt : null, tts: v.sarvamApiKey ? tts : null, model: model ?? null });
  checks.push(transferTo
    ? { part: 'Transfer to a person', ok: true, detail: 'Live transfers go to the number in CARRIER_ACCOUNT_TRANSFER_TO, when the carrier can transfer.' }
    : { part: 'Transfer to a person', ok: false, detail: 'No transfer number (CARRIER_ACCOUNT_TRANSFER_TO): a customer who asks for a person hears the handover line, the call ends and the team gets the handover.' });
  return { runtime: native.runtime, native, http: native.http, checks };
}
