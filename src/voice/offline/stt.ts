/* The customer's words for a demo without a speech-provider key: the customer's browser recognises the
   speech (or the person types or clicks a reply) and sends the words over LiveKit; the carrier puts them on
   the HeardTextBus. When the session has cut an utterance from the call audio, this waits briefly for those
   words. No words means an empty result, which the session treats as not understood and asks again.

   The browser recognises in the language it was set to and does not translate, so for a customer speaking
   Tamil or Hindi `english` holds the same non-English words; the rules that understand replies may not
   recognise them. */
import type { LangCode } from '../../core/kernel.js';
import type { AudioFormat, Heard, SpeechToText } from '../contracts.js';
import type { HeardMessage, HeardTextBus } from '../livekit/contracts.js';
import { durationMs } from '../audio/index.js';
import { baseLang } from './pack.js';

export interface BrowserHeardSttOptions {
  /** how long to wait for the browser's words after an utterance ends, ms (default 2500, at most 10000) */
  waitMs?: number;
}

/** the most messages joined into one reply, and the longest reply kept: a page cannot flood understanding */
const MAX_JOIN = 20;
const MAX_CHARS = 1000;
const LANG = /^[a-z]{2,3}$/;

export class BrowserHeardStt implements SpeechToText {
  readonly name = 'offline-browser';
  private readonly waitMs: number;

  constructor(private readonly heard: HeardTextBus, o: BrowserHeardSttOptions = {}) {
    const w = o.waitMs ?? 2500;
    this.waitMs = Number.isFinite(w) ? Math.max(0, Math.min(10_000, Math.round(w))) : 2500;
  }

  async transcribe(audio: Buffer, format: AudioFormat, opts: { langHint?: LangCode; callId?: string }): Promise<Heard> {
    const t0 = performance.now();
    const audioSec = audio.length ? durationMs(audio.length, format) / 1000 : 0;
    const result = (text: string, lang: LangCode | undefined): Heard => ({
      text, english: text, ...(lang ? { lang } : {}), audioSec, ms: Math.round(performance.now() - t0),
    });
    if (!opts.callId) return result('', opts.langHint);

    const got: HeardMessage[] = [];
    try {
      const first = await this.heard.next(opts.callId, this.waitMs);
      if (first) {
        got.push(first);
        // the browser may have sent its words in pieces; take whatever else is already waiting
        while (got.length < MAX_JOIN) {
          const more = await this.heard.next(opts.callId, 0);
          if (!more) break;
          got.push(more);
        }
      }
    } catch {
      // a failing bus is the same as not hearing anything: the session asks again
      return result('', opts.langHint);
    }

    const parts = got.map((m) => (typeof m?.text === 'string' ? m.text.replace(/\s+/g, ' ').trim() : '')).filter(Boolean);
    const text = [...parts.join(' ')].slice(0, MAX_CHARS).join('');
    const said = got.map((m) => (typeof m?.lang === 'string' ? baseLang(m.lang) : '')).find((l) => LANG.test(l));
    return result(text, said ?? opts.langHint);
  }
}
