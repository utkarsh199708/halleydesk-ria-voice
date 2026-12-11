/* The customer's words for a demo without a speech-provider key: the customer's browser recognises the
   speech (or the person types or clicks a reply) and sends the words over LiveKit; the carrier puts them on
   the HeardTextBus.

   On a LiveKit browser call the words drive the turn: the session takes a final result as the customer's answer the
   moment it arrives and asks for its words with `ready` (they are on the bus already, so nothing is waited for).
   Elsewhere (a session that cuts utterances from the call audio itself) this waits briefly for the words after the
   utterance ended (2.5 s by default: a spoken final result can lag behind the audio). No words means an empty result,
   which the session does not take as an answer: it listens on (most often the utterance was noise, or Ria's own voice
   from the customer's speakers, which the browser recognised as nothing or dropped as her echo).

   The browser recognises in the language it was set to and does not translate, so for a customer speaking
   Tamil, Hindi or Hinglish `english` holds the same words; the understanding rules read Hinglish and Hindi
   (Devanagari) words themselves.

   Which language the customer spoke (Heard.lang) comes from the words (detectSpokenLang), not from the browser:
   its recognizer's locale says only what it listened for, and en-IN writes Hinglish in Roman letters just as it
   writes English. Devanagari is Hindi (Hindi and Hinglish calls listen in hi-IN, which writes Hindi in Devanagari),
   except Devanagari made only of English words ("यस प्लीज़ रिन्यू इट"), which is English; Roman words with clear
   Hindi in them are Hinglish, English words are English. When the words do not say clearly ("ok", "WhatsApp", a typed "yes") the call's current language is
   reported, so Ria does not switch on them.

   Words that are too old for this utterance are dropped, so a stray result is not joined into the next answer:
   - spoken words come from the same microphone audio the session cut the utterance from, and the browser reports
     them after they were said, so a spoken result from more than SPEECH_LEAD_MS before the utterance began is
     not part of it (most often Ria's own voice picked up by the microphone while she spoke, or words the
     session did not hear);
   - typed words make their own short stretch of audio when they arrive (see the LiveKit carrier), but may wait
     while Ria finishes a line that cannot be interrupted, so they are kept for TYPED_GRACE_MS before it. That
     line may be one the browser speaks itself (not in the voice pack), which lasts up to 20 seconds.
   The utterance began about its own length ago (the session asks for its words as soon as it ends), or at `spokenAt`
   when the session says so: an utterance heard during a line Ria does not let the customer interrupt is transcribed
   only after that line. */
import type { LangCode } from '../../core/kernel.js';
import type { AudioFormat, Heard, SpeechToText } from '../contracts.js';
import type { HeardMessage, HeardTextBus } from '../livekit/contracts.js';
import { durationMs } from '../audio/index.js';
import { realClock, type Clock } from '../runtime/clock.js';
import { detectSpokenLang } from '../nlu/detect-lang.js';

export interface BrowserHeardSttOptions {
  /** how long to wait for the browser's words after an utterance ends, ms (default 2500, at most 10000) */
  waitMs?: number;
  /** the clock the bus stamps messages with (the carrier's); the machine's clock by default */
  clock?: Clock;
}

/** the name of this speech to text: the call session knows by it that the customer's words come from their browser */
export const BROWSER_STT_NAME = 'offline-browser';

/** how long before the utterance began a spoken result may have arrived and still belong to it */
export const SPEECH_LEAD_MS = 1_000;
/** how long before the utterance began a typed reply may have arrived and still belong to it: the longest line
    that cannot be interrupted (a line the browser speaks lasts up to 20 s, see browserSpeechMs) and a little more */
export const TYPED_GRACE_MS = 25_000;

/** the most messages joined into one reply, and the longest reply kept: a page cannot flood understanding */
const MAX_JOIN = 20;
const MAX_CHARS = 1000;
const LANG = /^[a-z]{2,3}$/;

export class BrowserHeardStt implements SpeechToText {
  readonly name = BROWSER_STT_NAME;
  private readonly waitMs: number;
  private readonly clock: Clock;

  constructor(private readonly heard: HeardTextBus, o: BrowserHeardSttOptions = {}) {
    this.clock = o.clock ?? realClock();
    const w = o.waitMs ?? 2500;
    this.waitMs = Number.isFinite(w) ? Math.max(0, Math.min(10_000, Math.round(w))) : 2500;
  }

  /** `ready`: the words have arrived already (the session took them as the turn), so none are waited for */
  async transcribe(audio: Buffer, format: AudioFormat, opts: { langHint?: LangCode; callId?: string; langs?: LangCode[]; spokenAt?: number; ready?: boolean }): Promise<Heard> {
    const t0 = performance.now();
    const audioSec = audio.length ? durationMs(audio.length, format) / 1000 : 0;
    const result = (text: string, lang: LangCode | undefined): Heard => ({
      text, english: text, ...(lang ? { lang } : {}), audioSec, ms: Math.round(performance.now() - t0),
    });
    if (!opts.callId) return result('', opts.langHint);

    const got: HeardMessage[] = [];
    const now = this.clock.now();
    /* the utterance began about its own length ago, or earlier when the session says so (one heard while Ria could not
       be interrupted waits for the end of her line) */
    const sinceLength = now - (audio.length ? durationMs(audio.length, format) : 0);
    const began = typeof opts.spokenAt === 'number' && Number.isFinite(opts.spokenAt) ? Math.min(sinceLength, opts.spokenAt) : sinceLength;
    // a message without a time (another bus) is taken as before
    const fresh = (m: HeardMessage): boolean => typeof m.at !== 'number'
      || m.at >= began - (m.source === 'typed' ? TYPED_GRACE_MS : SPEECH_LEAD_MS);
    try {
      const deadline = now + (opts.ready ? 0 : this.waitMs);
      for (;;) {
        const m = await this.heard.next(opts.callId, got.length ? 0 : Math.max(0, deadline - this.clock.now()));
        if (!m) break;
        if (!fresh(m)) continue;
        got.push(m);
        // the browser may have sent its words in pieces; take whatever else is already waiting
        if (got.length >= MAX_JOIN) break;
      }
    } catch {
      // a failing bus is the same as not hearing anything: the session listens on
      return result('', opts.langHint);
    }

    const parts = got.map((m) => (typeof m?.text === 'string' ? m.text.replace(/\s+/g, ' ').trim() : '')).filter(Boolean);
    const text = [...parts.join(' ')].slice(0, MAX_CHARS).join('');
    const said = detectSpokenLang(text, opts.langs ?? []);
    return result(text, said && LANG.test(said) ? said : opts.langHint);
  }
}
