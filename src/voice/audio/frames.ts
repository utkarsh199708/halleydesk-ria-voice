/* Byte sizes, durations, frames and silence for an AudioFormat. */
import type { AudioFormat } from '../contracts.js';
import { MULAW_SILENCE } from './mulaw.js';

export function bytesPerSample(format: AudioFormat): number {
  return format.encoding === 'mulaw' ? 1 : 2;
}

export function bytesPerSecond(format: AudioFormat): number {
  return format.sampleRate * bytesPerSample(format);
}

/** duration in milliseconds of `bytes` bytes of audio in this format */
export function durationMs(bytes: number, format: AudioFormat): number {
  return (bytes / bytesPerSecond(format)) * 1000;
}

/** byte length of `ms` milliseconds, rounded down to whole samples */
export function bytesForMs(ms: number, format: AudioFormat): number {
  const samples = Math.floor((ms / 1000) * format.sampleRate);
  return samples * bytesPerSample(format);
}

export function silence(ms: number, format: AudioFormat): Buffer {
  const n = bytesForMs(ms, format);
  return format.encoding === 'mulaw' ? Buffer.alloc(n, MULAW_SILENCE) : Buffer.alloc(n);
}

/**
 * Split audio into frames of `frameMs`. The last frame is shorter unless `pad` is set, in which
 * case it is filled with silence.
 */
export function splitFrames(audio: Buffer, format: AudioFormat, frameMs: number, pad = false): Buffer[] {
  const size = bytesForMs(frameMs, format);
  if (size <= 0) throw new RangeError('frame is shorter than one sample');
  const frames: Buffer[] = [];
  for (let off = 0; off < audio.length; off += size) {
    const f = audio.subarray(off, Math.min(off + size, audio.length));
    if (f.length < size && pad) frames.push(Buffer.concat([f, silence(frameMs, format).subarray(f.length)]));
    else frames.push(f);
  }
  return frames;
}

export function joinFrames(frames: Buffer[]): Buffer {
  return Buffer.concat(frames);
}

export function sameFormat(a: AudioFormat, b: AudioFormat): boolean {
  return a.encoding === b.encoding && a.sampleRate === b.sampleRate;
}

export function describeFormat(f: AudioFormat): string {
  return f.encoding + '/' + f.sampleRate;
}
