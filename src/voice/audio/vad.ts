/* A small energy-based voice-activity detector for phone audio.

   The call session feeds it every frame it receives while Ria listens (and while she speaks,
   to notice an interruption). It reports when speech starts and, after a hang time of
   silence, hands back the whole utterance with a short pre-roll so the first syllable that
   came before the detector was sure is not lost. Trailing silence beyond `tailMs` is cut off,
   because speech to text bills every second it is sent. */
import type { AudioFormat } from '../contracts.js';
import { bytesForMs, durationMs } from './frames.js';
import { levelToDb, rms } from './pcm.js';

export interface VadOptions {
  format: AudioFormat;
  /** analysis frame length */
  frameMs?: number;
  /** a frame is speech only when louder than this (dBFS) ... */
  thresholdDb?: number;
  /** ... and at least this far above the tracked background level */
  marginDb?: number;
  /** speech must last this long before `speech_start` is reported */
  startMs?: number;
  /** this much silence ends the utterance */
  hangMs?: number;
  /** audio kept from before speech was confirmed */
  preRollMs?: number;
  /** silence kept at the end of an utterance */
  tailMs?: number;
  /** an utterance is cut here even if the customer keeps talking (the provider's REST cap is 30 s) */
  maxUtteranceMs?: number;
  /** the background level is the quietest frame in this window (speech always has gaps; line noise does not) */
  noiseWindowMs?: number;
}

export type VadEvent =
  | { type: 'speech_start'; atMs: number }
  | { type: 'speech_end'; atMs: number; audio: Buffer; durationMs: number; reason: 'silence' | 'max_length' | 'flush' };

export interface Vad {
  /** feed audio of any length in the detector's format */
  push(audio: Buffer): VadEvent[];
  /** end an utterance in progress now (for example when the listening window closes) */
  flush(): VadEvent[];
  reset(): void;
  /** change the silence endpoint without losing speech already buffered */
  setHangMs(ms: number): void;
  /** release backend resources when the call listener is closed */
  close?(): void;
  readonly speaking: boolean;
  /** level of the last frame, dBFS */
  readonly levelDb: number;
  /** tracked background level, dBFS */
  readonly noiseDb: number;
}

export const VAD_DEFAULTS = {
  frameMs: 20,
  thresholdDb: -55,
  marginDb: 12,
  startMs: 200,
  hangMs: 600,
  preRollMs: 250,
  tailMs: 200,
  maxUtteranceMs: 20000,
  noiseWindowMs: 2000,
} as const;

export function createVad(options: VadOptions): Vad {
  const o = { ...VAD_DEFAULTS, ...options };
  if (o.hangMs < o.frameMs || o.startMs < o.frameMs) throw new RangeError('startMs and hangMs must be at least one frame');
  const frameBytes = bytesForMs(o.frameMs, o.format);
  if (frameBytes <= 0) throw new RangeError('frameMs is shorter than one sample');
  const preRollFrames = Math.ceil(o.preRollMs / o.frameMs);
  const startFrames = Math.ceil(o.startMs / o.frameMs);
  let hangFrames = Math.ceil(o.hangMs / o.frameMs);
  const tailFrames = Math.ceil(o.tailMs / o.frameMs);
  const maxFrames = Math.floor(o.maxUtteranceMs / o.frameMs);

  let pending = Buffer.alloc(0);
  let elapsedFrames = 0;
  let speaking = false;
  let ring: Buffer[] = [];        // recent non-speech frames before a candidate
  let candidate: Buffer[] = [];   // loud frames not yet confirmed as speech
  let utter: Buffer[] = [];
  let silentRun = 0;
  let startFrame = 0;
  let levelDb = -100;
  const initialNoise = o.thresholdDb - o.marginDb;
  let noiseDb = initialNoise;
  const windowFrames = Math.max(5, Math.ceil(o.noiseWindowMs / o.frameMs));
  let history: number[] = [];

  function isSpeech(db: number, continuing: boolean): boolean {
    // a little hysteresis: once speaking, a slightly quieter frame still counts
    const slack = continuing ? 3 : 0;
    return db > o.thresholdDb - slack && db > noiseDb + o.marginDb - slack;
  }

  function trackNoise(db: number): void {
    // minimum statistics: speech has gaps between syllables, so the quietest recent frame is
    // the line's own background, whether or not someone is talking
    history.push(db);
    if (history.length > windowFrames) history.shift();
    if (history.length < 3) return;
    let min = Infinity;
    for (const h of history) if (h < min) min = h;
    noiseDb = Math.max(-90, min);
  }

  function endUtterance(reason: 'silence' | 'max_length' | 'flush'): VadEvent {
    const dropFrames = reason === 'silence' ? Math.max(0, silentRun - tailFrames) : 0;
    const keep = utter.slice(0, utter.length - dropFrames);
    const audio = Buffer.concat(keep);
    const ev: VadEvent = { type: 'speech_end', atMs: (elapsedFrames - dropFrames) * o.frameMs, audio, durationMs: durationMs(audio.length, o.format), reason };
    speaking = false;
    // frames of the hang time become the pre-roll of the next utterance
    ring = utter.slice(Math.max(0, utter.length - Math.min(silentRun, preRollFrames)));
    utter = [];
    silentRun = 0;
    candidate = [];
    return ev;
  }

  function frame(f: Buffer, out: VadEvent[]): void {
    levelDb = levelToDb(rms(f, o.format));
    elapsedFrames++;
    trackNoise(levelDb);
    if (!speaking) {
      if (isSpeech(levelDb, false)) {
        candidate.push(f);
        if (candidate.length >= startFrames) {
          speaking = true;
          startFrame = elapsedFrames - candidate.length;
          utter = [...ring, ...candidate];
          ring = [];
          candidate = [];
          silentRun = 0;
          out.push({ type: 'speech_start', atMs: startFrame * o.frameMs });
        }
      } else {
        // a click shorter than startMs is background: keep it in the pre-roll
        ring.push(...candidate, f);
        candidate = [];
        if (ring.length > preRollFrames) ring = ring.slice(ring.length - preRollFrames);
      }
      return;
    }
    utter.push(f);
    if (isSpeech(levelDb, true)) silentRun = 0;
    else silentRun++;
    if (silentRun >= hangFrames) out.push(endUtterance('silence'));
    else if (elapsedFrames - startFrame >= maxFrames) out.push(endUtterance('max_length'));
  }

  return {
    push(audio: Buffer): VadEvent[] {
      const out: VadEvent[] = [];
      let buf = pending.length ? Buffer.concat([pending, audio]) : audio;
      let off = 0;
      for (; off + frameBytes <= buf.length; off += frameBytes) frame(buf.subarray(off, off + frameBytes), out);
      pending = Buffer.from(buf.subarray(off));
      buf = Buffer.alloc(0);
      return out;
    },
    flush(): VadEvent[] {
      if (!speaking) { candidate = []; return []; }
      if (pending.length) { utter.push(pending); pending = Buffer.alloc(0); }
      return [endUtterance('flush')];
    },
    reset(): void {
      pending = Buffer.alloc(0); elapsedFrames = 0; speaking = false; ring = []; candidate = []; utter = []; silentRun = 0;
      levelDb = -100; noiseDb = initialNoise; history = [];
    },
    setHangMs(ms: number): void {
      if (!Number.isFinite(ms) || ms < o.frameMs) throw new RangeError('hangMs must be at least one frame');
      hangFrames = Math.ceil(ms / o.frameMs);
    },
    get speaking() { return speaking; },
    get levelDb() { return levelDb; },
    get noiseDb() { return noiseDb; },
  };
}
