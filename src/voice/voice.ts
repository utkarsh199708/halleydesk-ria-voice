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
import { sameFormat, silence } from './audio/frames.js';
import { mixRoomTone, parseRoomTone } from './audio/room-tone.js';
import { audioKey, validScope } from './cache/key.js';
import type { VoiceLogger } from './providers/http.js';
import { findMarkup, speechText } from './text/index.js';
import { parseProsody, planSpeech, prosodyFingerprint, type ProsodyConfig } from './text/prosody.js';
import { createPronouncer, type PronunciationEntry } from './text/pronunciation.js';
import { toneOf } from '../core/langs/tone.js';

export interface VoiceOptions {
  tts: TextToSpeech;
  cache: AudioCache;
  /** the format every line is produced in; a phone line by default */
  format?: AudioFormat;
  /** SpokenLine.speak -> what the provider receives */
  prepare?: (speak: string, lang: LangCode) => string;
  /** respellings applied to the prepared text (RR-279); they are part of the cache key */
  pronunciations?: readonly PronunciationEntry[];
  /** pauses and pace (RR-277). Absent: each line is one request at the voice's own pace. */
  prosody?: Partial<ProsodyConfig>;
  /** a very light tone mixed under each clip (RR-282); off unless enabled */
  roomTone?: { enabled?: boolean; levelDb?: number };
  /** words after which a short pause is wanted (the customer's name) */
  names?: () => readonly string[];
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
  const basePrepare = o.prepare ?? speechText;
  const pronounce = o.pronunciations?.length ? createPronouncer(o.pronunciations) : undefined;
  const prepare = pronounce ? (speak: string, lang: LangCode) => pronounce(basePrepare(speak, lang), lang) : basePrepare;
  const now = o.now ?? (() => performance.now());
  const prosody = o.prosody ? parseProsody(o.prosody) : undefined;
  const prosodyOn = !!prosody && prosody.enabled;
  const tone = parseRoomTone(o.roomTone);
  const inflight = new Map<string, Promise<Buffer>>();
  const stats: VoiceStats = { synthesizedChars: 0, cachedChars: 0, syntheses: 0, cacheHits: 0, failures: 0 };
  let prewarmChain: Promise<unknown> = Promise.resolve();

  function textFor(line: SpokenLine): string {
    const text = prepare(line.speak, line.lang);
    if (!text.trim()) throw new RangeError('line ' + line.key + ' has no text to speak');
    return text;
  }

  /** what the cache key covers: the text sent plus the pace and pause settings that shape it */
  function keyText(text: string): string {
    const withTone = tone.enabled ? '\u0000tone:' + tone.levelDb : '';
    return (prosodyOn ? text + '\u0000' + prosodyFingerprint(prosody) + '\u0000' + (o.names?.() ?? []).join('|') : text) + withTone;
  }

  function keyFor(line: SpokenLine): string {
    return audioKey(o.tts.voiceId(line.lang, toneOf(line.key)), line.lang, format, keyText(textFor(line)));
  }

  async function render(line: SpokenLine, text: string): Promise<{ audio: Buffer; chars: number }> {
    const lineTone = toneOf(line.key);
    if (!prosodyOn) {
      const out = await o.tts.synthesize({ text, lang: line.lang, format, tone: lineTone });
      return { audio: sameFormat(out.format, format) ? out.audio : convertAudio(out.audio, out.format, format), chars: out.chars };
    }
    const segments = planSpeech(line.speak, prosody, o.names?.() ?? [])
      .map(seg => ({ ...seg, spoken: prepare(seg.text, line.lang) })).filter(seg => seg.spoken.trim());
    // one request per segment, all at once: a line is as slow as its slowest piece
    const parts = await Promise.all(segments.map(seg => o.tts.synthesize({ text: seg.spoken, lang: line.lang, format, pace: seg.pace, tone: lineTone })));
    const pieces: Buffer[] = [];
    let chars = 0;
    parts.forEach((p, i) => {
      if (i > 0 && segments[i].pauseBeforeMs > 0) pieces.push(silence(segments[i].pauseBeforeMs, format));
      pieces.push(sameFormat(p.format, format) ? p.audio : convertAudio(p.audio, p.format, format));
      chars += p.chars;
    });
    return { audio: Buffer.concat(pieces), chars };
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
    const out = await render(line, text);
    const audio = mixRoomTone(out.audio, format, tone);
    if (audio.length === 0) throw new Error('the voice returned no audio for line ' + line.key);
    stats.syntheses++;
    stats.synthesizedChars += out.chars;
    o.logger?.debug?.({ line: line.key, lang: line.lang, chars: out.chars, ms: Math.round(now() - t0) }, 'line synthesized');
    try {
      // the key is asked again: a voice that switched to its backup while synthesizing names the voice that spoke (RR-326)
      await o.cache.put(audioKey(o.tts.voiceId(line.lang, toneOf(line.key)), line.lang, format, keyText(text)), audio, { scope, lang: line.lang, chars: out.chars });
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
    const key = audioKey(o.tts.voiceId(line.lang, toneOf(line.key)), line.lang, format, keyText(text));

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
