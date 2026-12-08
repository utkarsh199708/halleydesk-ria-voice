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

/** peak sample magnitude, 0 (silence) to 1 (full scale) */
export function peak(audio: Buffer, format: AudioFormat): number {
  const s = toSamples(audio, format);
  let top = 0;
  for (let i = 0; i < s.length; i++) top = Math.max(top, Math.abs(s[i]));
  return top / 32768;
}

/** peak of one provider clip, so every line plays at the same level (RR-232) */
export const OUTPUT_TARGET_PEAK = 0.89; // -1 dBFS: clear of clipping after mu-law encoding

/** at most +20 dB: a clip that is all but silent is hiss, not a quiet line, and stays quiet */
const MAX_GAIN = 10;

/** scale samples so their peak lands on targetPeak (gain capped); silence passes through unchanged */
export function normalizeSamples(samples: Int16Array, targetPeak = OUTPUT_TARGET_PEAK): Int16Array {
  let top = 0;
  for (let i = 0; i < samples.length; i++) top = Math.max(top, Math.abs(samples[i]));
  if (top === 0) return samples.slice();
  const peakNow = top / 32768;
  if (Math.abs(peakNow - targetPeak) <= targetPeak * 0.01) return samples.slice();
  const gain = Math.min(MAX_GAIN, (targetPeak * 32768) / top);
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = Math.max(-32768, Math.min(32767, Math.round(samples[i] * gain)));
  }
  return out;
}

/** PCM16 bytes in, the same length out, peak-normalised (a copy; the input is untouched) */
export function normalizePcm16(pcm: Buffer, targetPeak = OUTPUT_TARGET_PEAK): Buffer {
  return samplesToPcm16(normalizeSamples(pcm16ToSamples(pcm), targetPeak));
}

export function levelToDb(level: number): number {
  return level <= 1e-5 ? -100 : 20 * Math.log10(level);
}
