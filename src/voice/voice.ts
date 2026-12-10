/* The one place the call session gets a line's audio: speech text, cache and provider.

   - Fixed lines (personal === false) are cached under 'shared' and paid for once.
   - Personal lines are cached under 'policy:<number>' so they can be deleted with the policy,
     and are never stored under 'shared' (a personal clip must not reach another customer).
   - Asking for the same audio twice at once makes one request to the provider.
   - Characters sent to the provider and characters served from the cache are counted. */
import type { LangCode, SpokenLine } from '../core/kernel.js';
import { PHONE_AUDIO } from './contracts.js';
import type { AudioCache, AudioFormat, LineAudio, TextToSpeech, Voice } from './contracts.js';
import { convertAudio } from './audio/convert.js';
import { sameFormat } from './audio/frames.js';
import { audioKey, validScope } from './cache/key.js';
import type { VoiceLogger } from './providers/http.js';
import { findMarkup, speechText } from './text/index.js';

export interface VoiceOptions {
  tts: TextToSpeech;
  cache: AudioCache;
  /** the format every line is produced in; a phone line by default */
  format?: AudioFormat;
  /** SpokenLine.speak -> what the provider receives */
  prepare?: (speak: string, lang: LangCode) => string;
  logger?: VoiceLogger;
  now?: () => number;
}

export interface VoiceStats {
  /** characters sent to the provider (billed) */
  synthesizedChars: number;
  /** characters served from the cache or from a request already in flight (not billed) */
  cachedChars: number;
  syntheses: number;
  cacheHits: number;
  failures: number;
}

export interface VoiceFacade extends Voice {
  stats(): VoiceStats;
  /** the exact text the provider receives for a line */
  textFor(line: SpokenLine): string;
  /** the cache key of a line's audio */
  keyFor(line: SpokenLine): string;
}

export function createVoice(o: VoiceOptions): VoiceFacade {
  const format = o.format ?? PHONE_AUDIO;
  const prepare = o.prepare ?? speechText;
  const now = o.now ?? (() => performance.now());
  const inflight = new Map<string, Promise<Buffer>>();
  const stats: VoiceStats = { synthesizedChars: 0, cachedChars: 0, syntheses: 0, cacheHits: 0, failures: 0 };
  let prewarmChain: Promise<unknown> = Promise.resolve();

  function textFor(line: SpokenLine): string {
    const text = prepare(line.speak, line.lang);
    if (!text.trim()) throw new RangeError('line ' + line.key + ' has no text to speak');
    return text;
  }

  function keyFor(line: SpokenLine): string {
    return audioKey(o.tts.voiceId(line.lang), line.lang, format, textFor(line));
  }

  function scopeFor(line: SpokenLine, scope: string): string {
    if (!validScope(scope)) throw new RangeError('audio scope must be "shared" or "policy:<number>"');
    if (line.personal && scope === 'shared') {
      throw new Error('line ' + line.key + ' contains customer details and cannot be stored as shared audio');
    }
    // a fixed line is the same for everyone: one shared copy is enough
    return line.personal ? scope : 'shared';
  }

  async function synthesize(key: string, line: SpokenLine, text: string, scope: string): Promise<Buffer> {
    const t0 = now();
    const out = await o.tts.synthesize({ text, lang: line.lang, format });
    const audio = sameFormat(out.format, format) ? out.audio : convertAudio(out.audio, out.format, format);
    if (audio.length === 0) throw new Error('the voice returned no audio for line ' + line.key);
    stats.syntheses++;
    stats.synthesizedChars += out.chars;
    o.logger?.debug?.({ line: line.key, lang: line.lang, chars: out.chars, ms: Math.round(now() - t0) }, 'line synthesized');
    try {
      // the key is asked again: a voice that switched to its backup while synthesizing names the voice that spoke (RR-326)
      await o.cache.put(audioKey(o.tts.voiceId(line.lang), line.lang, format, text), audio, { scope, lang: line.lang, chars: out.chars });
    } catch (e) {
      // the call goes on with the audio in hand; the next call pays for it again
      o.logger?.warn?.({ line: line.key, err: (e as Error).message }, 'audio cache write failed');
    }
    return audio;
  }

  async function lineAudio(line: SpokenLine, scope: string): Promise<LineAudio> {
    if (!o.tts.supports(line.lang)) throw new RangeError('the voice does not speak ' + line.lang);
    const s = scopeFor(line, scope);
    const text = textFor(line);
    const leftover = findMarkup(text);
    if (leftover.length) o.logger?.warn?.({ line: line.key, lang: line.lang, marks: leftover.length }, 'line still has markup after preparation');
    const chars = [...text].length;
    const key = audioKey(o.tts.voiceId(line.lang), line.lang, format, text);

    const pending = inflight.get(key);
    if (pending) {
      const audio = await pending;
      stats.cachedChars += chars;
      stats.cacheHits++;
      return { audio, format, cached: true, chars };
    }
    let hit: Buffer | undefined;
    try {
      hit = await o.cache.get(key);
    } catch (e) {
      o.logger?.warn?.({ line: line.key, err: (e as Error).message }, 'audio cache read failed');
    }
    if (hit && hit.length) {
      stats.cachedChars += chars;
      stats.cacheHits++;
      return { audio: hit, format, cached: true, chars };
    }
    // a second request may have started while the cache was being read
    const raced = inflight.get(key);
    if (raced) {
      const audio = await raced;
      stats.cachedChars += chars;
      stats.cacheHits++;
      return { audio, format, cached: true, chars };
    }
    const p = synthesize(key, line, text, s);
    inflight.set(key, p);
    try {
      const audio = await p;
      return { audio, format, cached: false, chars };
    } catch (e) {
      stats.failures++;
      throw e;
    } finally {
      inflight.delete(key);
    }
  }

  return {
    lineAudio,
    prewarm(lines: SpokenLine[], scope: string): void {
      // one after another: a burst of parallel requests would spend the provider's per-minute limit
      for (const line of lines) {
        prewarmChain = prewarmChain.then(() => lineAudio(line, scope)).catch(() => undefined);
      }
    },
    supports: (lang: LangCode) => o.tts.supports(lang),
    stats: () => ({ ...stats }),
    textFor,
    keyFor,
  };
}
