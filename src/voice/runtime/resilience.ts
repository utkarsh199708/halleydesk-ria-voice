/* Timeouts with graceful lines, and backup providers (RR-325, RR-326).

   Wrappers over the provider interfaces in contracts.ts, so the call session and the understanding
   code need no change:

     guardStt / guardChat / guardTts   a service that gives nothing within its limit (speech to text 2 s,
                                       model token 1.5 s, voice audio 1 s) is retried once. At the first miss
                                       `onFiller` is called, so the caller can play a cached filler line. A
                                       second miss throws ServiceTimeout, which the session treats as an
                                       ordinary service failure: understanding says "unclear" (the script
                                       asks again) and a voice failure ends the call with the approved
                                       closing line. Nothing waits for ever.
     A late answer from the first try is dropped: only one result is ever returned, so nothing is spoken twice.

     failoverChat / failoverTts        a second model, and a stock voice, behind the same interface. A failure of
                                       the primary is answered by the backup in the same request and every
                                       switch is reported. The model is only ever asked to pick an intent (it
                                       never words anything), so the backup is checked by the same intent
                                       parser as the primary: an answer that is not one of the offered options is
                                       treated as unclear. While the primary voice is down, voiceId() reports the
                                       stock voice, so its audio is cached under its own key and never mixed with
                                       the cloned voice's.

   All time goes through a Clock, so the tests run on a virtual one. */
import type { LangCode } from '../../core/kernel.js';
import type { AudioFormat, ChatModel, Heard, SpeechToText, StreamingSpeechToText, Synthesized, SynthRequest, TextToSpeech } from '../contracts.js';
import { realClock, type Clock } from './clock.js';
import { errorText } from './log.js';

export type ServiceName = 'speech to text' | 'language model' | 'voice';

/** the limits of the specification: no text in 2 s, no model token in 1.5 s, no voice audio in 1 s */
export const SERVICE_LIMITS_MS = { stt: 2_000, llm: 1_500, tts: 1_000 } as const;

export type ResilienceEvent =
  | { type: 'timeout'; service: ServiceName; attempt: number; limitMs: number }
  | { type: 'retry'; service: ServiceName }
  | { type: 'gave_up'; service: ServiceName; reason: string }
  | { type: 'failover'; service: ServiceName; from: string; to: string; reason: string }
  | { type: 'recovered'; service: ServiceName; primary: string };

export interface ResilienceHooks {
  clock?: Clock;
  /** called at the first miss of a service, to play a cached filler line */
  onFiller?: (service: ServiceName) => void;
  /** every timeout, retry, fallback and failover, for the log */
  onEvent?: (e: ResilienceEvent) => void;
}

export class ServiceTimeout extends Error {
  constructor(public service: ServiceName, public limitMs: number) {
    super(service + ' gave no answer within ' + limitMs + ' ms, twice');
    this.name = 'ServiceTimeout';
  }
}

/** one attempt, or a timeout. The attempt's own late result is ignored by the caller. */
function attempt<T>(clock: Clock, run: () => Promise<T>, ms: number): Promise<{ ok: true; value: T } | { ok: false; timedOut: boolean; error?: unknown }> {
  return new Promise((resolve) => {
    let done = false;
    const timer = clock.setTimeout(() => { if (!done) { done = true; resolve({ ok: false, timedOut: true }); } }, ms);
    let p: Promise<T>;
    try { p = run(); } catch (e) { p = Promise.reject(e); }
    p.then(
      (value) => { if (!done) { done = true; clock.clearTimeout(timer); resolve({ ok: true, value }); } },
      (error) => { if (!done) { done = true; clock.clearTimeout(timer); resolve({ ok: false, timedOut: false, error }); } },
    );
  });
}

/** Run `run` with a time limit; on a miss (or an error) call onFiller once and try one more time. */
export async function withRetry<T>(service: ServiceName, limitMs: number, run: () => Promise<T>, hooks: ResilienceHooks = {}): Promise<T> {
  const clock = hooks.clock ?? realClock();
  let last: unknown;
  for (let n = 1; n <= 2; n++) {
    const r = await attempt(clock, run, limitMs);
    if (r.ok) return r.value;
    last = r.timedOut ? undefined : r.error;
    if (r.timedOut) hooks.onEvent?.({ type: 'timeout', service, attempt: n, limitMs });
    if (n === 1) {
      try { hooks.onFiller?.(service); } catch { /* a filler that cannot play must not stop the retry */ }
      hooks.onEvent?.({ type: 'retry', service });
    }
  }
  const reason = last ? errorText(last) : 'no answer within ' + limitMs + ' ms';
  hooks.onEvent?.({ type: 'gave_up', service, reason });
  throw last instanceof Error ? last : new ServiceTimeout(service, limitMs);
}

export interface GuardLimits { sttMs?: number; llmMs?: number; ttsMs?: number }

/** The streaming connection (openStream) is passed through untouched: it has its own deadlines in the session. */
export function guardStt(stt: SpeechToText, hooks: ResilienceHooks = {}, limits: GuardLimits = {}): SpeechToText {
  const ms = limits.sttMs ?? SERVICE_LIMITS_MS.stt;
  const streaming = stt as Partial<StreamingSpeechToText>;
  return {
    name: stt.name,
    ...(streaming.openStream ? { openStream: streaming.openStream.bind(stt) } : {}),
    transcribe: (audio: Buffer, format: AudioFormat, opts: { langHint?: LangCode; keyterms?: string[] }): Promise<Heard> =>
      withRetry('speech to text', ms, () => stt.transcribe(audio, format, opts), hooks),
  };
}

export function guardChat(model: ChatModel, hooks: ResilienceHooks = {}, limits: GuardLimits = {}): ChatModel {
  const ms = limits.llmMs ?? SERVICE_LIMITS_MS.llm;
  return { name: model.name, complete: (req) => withRetry('language model', ms, () => model.complete(req), hooks) };
}

export function guardTts(tts: TextToSpeech, hooks: ResilienceHooks = {}, limits: GuardLimits = {}): TextToSpeech {
  const ms = limits.ttsMs ?? SERVICE_LIMITS_MS.tts;
  return {
    name: tts.name,
    supports: (l) => tts.supports(l),
    voiceId: (l) => tts.voiceId(l),
    synthesize: (req: SynthRequest): Promise<Synthesized> => withRetry('voice', ms, () => tts.synthesize(req), hooks),
  };
}

/* ---------- backups ---------- */

export interface FailoverOptions extends ResilienceHooks {
  /** after a failure, how long the backup is used without trying the primary again (default 30 s) */
  coolDownMs?: number;
}

/** The backup model answers when the primary fails (error or timeout). It is asked the same question, and its
    answer passes through the same intent parser, so the check on what it may say is the primary's. */
export function failoverChat(primary: ChatModel, backup: ChatModel, o: FailoverOptions = {}): ChatModel {
  const clock = o.clock ?? realClock();
  const coolDown = o.coolDownMs ?? 30_000;
  let downUntil = 0;
  return {
    name: primary.name + ' (backup ' + backup.name + ')',
    async complete(req) {
      if (clock.now() >= downUntil) {
        try {
          const out = await primary.complete(req);
          return out;
        } catch (e) {
          downUntil = clock.now() + coolDown;
          o.onEvent?.({ type: 'failover', service: 'language model', from: primary.name, to: backup.name, reason: errorText(e) });
        }
      }
      return backup.complete(req);
    },
  };
}

/** The stock voice speaks when the clone service fails. voiceId() follows whichever voice is in use. */
export function failoverTts(primary: TextToSpeech, stock: TextToSpeech, o: FailoverOptions = {}): TextToSpeech {
  const clock = o.clock ?? realClock();
  const coolDown = o.coolDownMs ?? 30_000;
  let downUntil = 0;
  const down = () => clock.now() < downUntil;
  return {
    name: primary.name + ' (backup ' + stock.name + ')',
    supports: (l) => primary.supports(l) || stock.supports(l),
    voiceId: (l) => (down() || !primary.supports(l) ? stock.voiceId(l) : primary.voiceId(l)),
    async synthesize(req) {
      if (!down() && primary.supports(req.lang)) {
        try {
          return await primary.synthesize(req);
        } catch (e) {
          downUntil = clock.now() + coolDown;
          o.onEvent?.({ type: 'failover', service: 'voice', from: primary.name, to: stock.name, reason: errorText(e) });
        }
      }
      return stock.synthesize(req);
    },
  };
}
