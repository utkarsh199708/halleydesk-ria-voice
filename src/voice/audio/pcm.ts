/* 16-bit PCM sample access and levels. PCM in this product is always mono little-endian. */
import type { AudioFormat } from '../contracts.js';
import { mulawToLinear, mulawToPcm16, pcm16ToMulaw } from './mulaw.js';

/** PCM16 bytes -> samples. Copies, so the Buffer's byte offset does not need to be aligned. */
export function pcm16ToSamples(pcm: Buffer): Int16Array {
  const n = pcm.length >> 1;
  const out = new Int16Array(n);
  for (let i = 0; i < n; i++) out[i] = pcm.readInt16LE(i * 2);
  return out;
}

export function samplesToPcm16(samples: ArrayLike<number>): Buffer {
  const out = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) {
    out.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(samples[i]))), i * 2);
  }
  return out;
}

/** decode any supported encoding to samples */
export function toSamples(audio: Buffer, format: AudioFormat): Int16Array {
  if (format.encoding === 'mulaw') {
    const out = new Int16Array(audio.length);
    for (let i = 0; i < audio.length; i++) out[i] = mulawToLinear(audio[i]);
    return out;
  }
  return pcm16ToSamples(audio);
}

/** encode samples in the given encoding */
export function fromSamples(samples: ArrayLike<number>, encoding: AudioFormat['encoding']): Buffer {
  const pcm = samplesToPcm16(samples);
  return encoding === 'mulaw' ? pcm16ToMulaw(pcm) : pcm;
}

/** change only the encoding (same sample rate) */
export function reencode(audio: Buffer, from: AudioFormat['encoding'], to: AudioFormat['encoding']): Buffer {
  if (from === to) return audio;
  return from === 'mulaw' ? mulawToPcm16(audio) : pcm16ToMulaw(audio);
}

/** root mean square level, 0 (silence) to 1 (full scale) */
export function rms(audio: Buffer, format: AudioFormat): number {
  const s = toSamples(audio, format);
  if (s.length === 0) return 0;
  let sum = 0;
  for (let i = 0; i < s.length; i++) sum += s[i] * s[i];
  return Math.sqrt(sum / s.length) / 32768;
}

/** level in dB relative to full scale; silence is -100 */
export function rmsDb(audio: Buffer, format: AudioFormat): number {
  return levelToDb(rms(audio, format));
}

export function levelToDb(level: number): number {
  return level <= 1e-5 ? -100 : 20 * Math.log10(level);
}
