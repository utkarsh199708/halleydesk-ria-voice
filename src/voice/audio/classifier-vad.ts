/* Shared framing and utterance bookkeeping for model-backed VAD runtimes.
   The classifier owns the speech decision; this adapter owns hysteresis,
   pre-roll, minimum speech duration, hang time, and emitted PCM. */
import type { AudioFormat } from '../contracts.js';
import { bytesForMs, durationMs } from './frames.js';
import { levelToDb, rms } from './pcm.js';
import type { Vad, VadEvent } from './vad.js';

export interface ClassifierVadOptions {
  format: AudioFormat;
  frameMs: number;
  startMs: number;
  hangMs: number;
  preRollMs: number;
  tailMs?: number;
  maxUtteranceMs?: number;
}

export type FrameClassifier = (frame: Buffer, continuing: boolean) => boolean;

export interface ClassifierLifecycle {
  reset?(): void;
  close?(): void;
}

export function createClassifierVad(options: ClassifierVadOptions, classify: FrameClassifier, lifecycle: ClassifierLifecycle = {}): Vad {
  const o = { tailMs: 200, maxUtteranceMs: 20_000, ...options };
  if (o.frameMs <= 0 || o.startMs < o.frameMs || o.hangMs < o.frameMs) {
    throw new RangeError('frameMs must be positive and startMs/hangMs must be at least one frame');
  }
  const frameBytes = bytesForMs(o.frameMs, o.format);
  if (frameBytes <= 0) throw new RangeError('frameMs is shorter than one sample');
  const preRollFrames = Math.ceil(o.preRollMs / o.frameMs);
  const startFrames = Math.ceil(o.startMs / o.frameMs);
  let hangFrames = Math.ceil(o.hangMs / o.frameMs);
  const tailFrames = Math.ceil(o.tailMs / o.frameMs);
  const maxFrames = Math.max(1, Math.floor(o.maxUtteranceMs / o.frameMs));

  let pending = Buffer.alloc(0);
  let elapsedFrames = 0;
  let speaking = false;
  let ring: Buffer[] = [];
  let candidate: Buffer[] = [];
  let utter: Buffer[] = [];
  let silentRun = 0;
  let startFrame = 0;
  let levelDb = -100;

  function endUtterance(reason: 'silence' | 'max_length' | 'flush'): VadEvent {
    const dropFrames = reason === 'silence' ? Math.max(0, silentRun - tailFrames) : 0;
    const audio = Buffer.concat(utter.slice(0, utter.length - dropFrames));
    const event: VadEvent = {
      type: 'speech_end',
      atMs: (elapsedFrames - dropFrames) * o.frameMs,
      audio,
      durationMs: durationMs(audio.length, o.format),
      reason,
    };
    speaking = false;
    ring = utter.slice(Math.max(0, utter.length - Math.min(silentRun, preRollFrames)));
    utter = [];
    silentRun = 0;
    candidate = [];
    return event;
  }

  function processFrame(frame: Buffer, out: VadEvent[]): void {
    levelDb = levelToDb(rms(frame, o.format));
    elapsedFrames++;
    const active = classify(frame, speaking);
    if (!speaking) {
      if (active) {
        candidate.push(frame);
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
        ring.push(...candidate, frame);
        candidate = [];
        if (ring.length > preRollFrames) ring = ring.slice(ring.length - preRollFrames);
      }
      return;
    }

    utter.push(frame);
    if (active) silentRun = 0;
    else silentRun++;
    if (silentRun >= hangFrames) out.push(endUtterance('silence'));
    else if (elapsedFrames - startFrame >= maxFrames) out.push(endUtterance('max_length'));
  }

  const detector: Vad = {
    push(audio: Buffer): VadEvent[] {
      const out: VadEvent[] = [];
      const input = pending.length ? Buffer.concat([pending, audio]) : audio;
      let offset = 0;
      for (; offset + frameBytes <= input.length; offset += frameBytes) {
        processFrame(input.subarray(offset, offset + frameBytes), out);
      }
      pending = Buffer.from(input.subarray(offset));
      return out;
    },
    flush(): VadEvent[] {
      if (!speaking) { candidate = []; pending = Buffer.alloc(0); return []; }
      if (pending.length) { utter.push(pending); pending = Buffer.alloc(0); }
      return [endUtterance('flush')];
    },
    reset(): void {
      lifecycle.reset?.();
      pending = Buffer.alloc(0);
      elapsedFrames = 0;
      speaking = false;
      ring = [];
      candidate = [];
      utter = [];
      silentRun = 0;
      levelDb = -100;
    },
    close(): void { lifecycle.close?.(); },
    setHangMs(ms: number): void {
      if (!Number.isFinite(ms) || ms < o.frameMs) throw new RangeError('hangMs must be at least one frame');
      hangFrames = Math.ceil(ms / o.frameMs);
    },
    get speaking() { return speaking; },
    get levelDb() { return levelDb; },
    get noiseDb() { return -100; },
  };
  return detector;
}
