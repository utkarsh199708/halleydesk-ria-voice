/* One renewal call over a real LiveKit server, as the server wires it: the native runtime (createNativeVoice) over
   the LiveKit carrier and the real SDK wrapper, the real script engine with a sample policy, the rule-based
   understanding, and fake speech providers (nothing leaves this machine). The test plays the customer with a
   BotCustomer that joins with the token the carrier hands out for the browser. */
import type { CallReport, CallRequest, LangCode } from '../../src/core/kernel.js';
import { defaultRules, type Policy } from '../../src/core/types.js';
import { buildDialogueInput } from '../../src/core/calls/index.js';
import { samplePolicies } from '../../src/core/sample/index.js';
import { createDialogue } from '../../src/core/script/index.js';
import { MemoryStore } from '../../src/core/testing/memory-store.js';
import { durationMs } from '../../src/voice/audio/index.js';
import { MemoryAudioCache } from '../../src/voice/cache/index.js';
import type { Heard, NativeVoice, SpeechToText, Synthesized, SynthRequest, TextToSpeech } from '../../src/voice/contracts.js';
import { createNativeVoice, type VoiceEvent } from '../../src/voice/index.js';
import { LIVEKIT_AUDIO, LiveKitCarrier, createLiveKitSdk } from '../../src/voice/livekit/index.js';
import { createNlu } from '../../src/voice/nlu/index.js';
import { speechClip } from '../../src/voice/telephony/loopback.js';
import { createVoice } from '../../src/voice/voice.js';
import { BotCustomer, type LiveKitServer } from './harness.js';

/** a fixed day inside calling hours, so nothing depends on today's date */
export const FIXED_NOW = new Date('2026-11-30T11:00:00+05:30');

/** the customer's answers on an ordinary renewal call, in order, and the intents they should be understood as */
export const RENEWAL_REPLIES = [
  { intent: 'me', text: 'Yes, speaking.' },
  { intent: 'go', text: 'Yes, go ahead.' },
  { intent: 'renew', text: 'Yes, I want to renew.' },
  { intent: 'wa', text: 'WhatsApp is fine.' },
] as const;

/* Ria's fake voice speaks faster than a person (40 characters a second, at most 2.5 s a line) so one test call
   takes about half a minute; the audio is the same synthetic speech the loopback carrier uses. */
const FAKE_CHARS_PER_SEC = 40;
const FAKE_MAX_LINE_MS = 2500;

export class FakeTts implements TextToSpeech {
  readonly name = 'fake-tts';
  synthesized = 0;
  supports(_lang: LangCode): boolean { return true; }
  voiceId(lang: LangCode): string { return 'fake|test|' + lang; }
  async synthesize(req: SynthRequest): Promise<Synthesized> {
    const chars = [...req.text].length;
    const ms = Math.min(FAKE_MAX_LINE_MS, Math.max(600, Math.round((chars / FAKE_CHARS_PER_SEC) * 1000)));
    this.synthesized++;
    return { audio: speechClip(ms, req.format), format: req.format, chars, ms: 0 };
  }
}

/** hears the scripted replies in order, one per utterance (like the loopback tool's --fake) */
export class ScriptedStt implements SpeechToText {
  readonly name = 'scripted-stt';
  heard: string[] = [];
  private i = 0;
  constructor(private replies: readonly { text: string }[]) {}
  async transcribe(audio: Buffer, format: Parameters<SpeechToText['transcribe']>[1]): Promise<Heard> {
    const r = this.replies[this.i++];
    const text = r?.text ?? '';
    this.heard.push(text);
    return { text, english: text, lang: 'en', audioSec: durationMs(audio.length, format) / 1000, ms: 0 };
  }
}

/** reads the customer's words from the carrier's bus, as offline speech does (SPEECH=offline) */
export class BusStt implements SpeechToText {
  readonly name = 'bus-stt';
  heard: (string | null)[] = [];
  constructor(private carrier: () => LiveKitCarrier, private waitMs = 3000) {}
  async transcribe(audio: Buffer, format: Parameters<SpeechToText['transcribe']>[1], opts: { callId?: string }): Promise<Heard> {
    const m = await this.carrier().heard.next(opts.callId ?? '', this.waitMs);
    this.heard.push(m?.text ?? null);
    const text = m?.text ?? '';
    return { text, english: text, lang: m?.lang ?? 'en', audioSec: durationMs(audio.length, format) / 1000, ms: 0 };
  }
}

export interface TimedEvent extends VoiceEvent { t: number }

export interface CallRig {
  carrier: LiveKitCarrier;
  native: NativeVoice;
  callId: string;
  policy: Policy;
  events: TimedEvent[];
  /** resolves with the call's report */
  report: Promise<CallReport>;
  /** start the call (dials: opens the room and waits for the browser) */
  start(): Promise<void>;
  /** the first event matching, waiting up to timeoutMs; null when none came */
  waitEvent(pred: (e: TimedEvent) => boolean, timeoutMs: number, fromIndex?: number): Promise<TimedEvent | null>;
  /** join as the customer's browser would: ask the carrier for a token, then join with it */
  joinBot(opts?: { mic?: boolean }): Promise<BotCustomer>;
  close(): Promise<void>;
}

let seq = 0;

/** a call ready to start; stt is built with access to the carrier (for BusStt) */
export async function callRig(lk: LiveKitServer, o: { stt: (carrier: () => LiveKitCarrier) => SpeechToText; ringSec?: number; tag: string }): Promise<CallRig> {
  const settings = { url: lk.url, apiKey: lk.apiKey, apiSecret: lk.apiSecret, publicUrl: lk.url, mode: 'browser' as const };
  const carrier = new LiveKitCarrier({ settings, sdk: createLiveKitSdk({ url: lk.url, apiKey: lk.apiKey, apiSecret: lk.apiSecret }) });
  const policies = samplePolicies(FIXED_NOW);
  const policy = policies.find((p) => !p.dnc && (p as Policy & { lang?: string }).lang === 'en') ?? policies.find((p) => !p.dnc)!;
  const rules = defaultRules();
  const store = new MemoryStore({ rules, docs: { policy: { [policy.no]: policy } } });
  const callId = 'E2E-' + o.tag + '-' + process.pid + '-' + ++seq;
  const input = await buildDialogueInput({ store, rules, now: FIXED_NOW }, policy, { callId, lang: 'en' });
  const voice = createVoice({ tts: new FakeTts(), cache: new MemoryAudioCache(), format: LIVEKIT_AUDIO });
  const native = createNativeVoice(
    // the carrier is passed ready-made, so the configured name is not used to build one
    { carrier: 'loopback', publicUrl: '', callerId: 'browser', maxConcurrentCalls: 2, ...(o.ringSec ? { ringSec: o.ringSec } : {}) },
    { voice, stt: o.stt(() => carrier), nlu: createNlu({}), createDialogue, carrier },
  );
  const events: TimedEvent[] = [];
  const waiters: (() => void)[] = [];
  native.runtime.onEvent((e) => {
    events.push({ ...(e as VoiceEvent), t: performance.now() });
    // captions for the browser, as the server's wiring sends them
    const line = e.data as { text?: unknown; lang?: unknown };
    if (e.type === 'line' && typeof line.text === 'string' && typeof line.lang === 'string') carrier.sendLine(e.callId, { text: line.text, lang: line.lang });
    for (const w of waiters.splice(0)) w();
  });
  const report = new Promise<CallReport>((resolve) => native.runtime.onFinished(async (r) => { resolve(r); }));
  const bots: BotCustomer[] = [];

  const waitEvent: CallRig['waitEvent'] = async (pred, timeoutMs, fromIndex = 0) => {
    const end = performance.now() + timeoutMs;
    for (;;) {
      const hit = events.slice(fromIndex).find(pred);
      if (hit) return hit;
      const left = end - performance.now();
      if (left <= 0) return null;
      await new Promise<void>((r) => { waiters.push(r); setTimeout(r, Math.min(100, left)); });
    }
  };

  return {
    carrier, native, callId, policy, events, report, waitEvent,
    async start() {
      const req: CallRequest = { callId, policyNo: policy.no, to: '+910000000000', input };
      await native.runtime.start(req);
    },
    async joinBot(opts = {}) {
      const join = await carrier.joinFor(callId);
      if (!join) throw new Error('the carrier gave no join for ' + callId + ' (the call is not waiting for a browser)');
      const bot = await BotCustomer.join(join.url, join.token, { mic: opts.mic ?? true });
      bots.push(bot);
      return bot;
    },
    async close() {
      for (const b of bots) await b.leave();
      await native.close();
    },
  };
}

/** what the script engine sets on every correct, ordinary call (the loopback tool's guardrail list) */
export function guardrailProblems(r: CallReport): string[] {
  const f = r.flags;
  if (!f) return ['no guardrail flags'];
  const need = ['dnc', 'window', 'ai', 'rec', 'id', 'nopay'] as const;
  return need.filter((k) => f[k] !== true).map((k) => 'not met: ' + k);
}
