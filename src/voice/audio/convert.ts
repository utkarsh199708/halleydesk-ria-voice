/* One call to change encoding and sample rate together. */
import type { AudioFormat } from '../contracts.js';
import { fromSamples, pcm16ToSamples, reencode, toSamples } from './pcm.js';
import { resampleSamples } from './resample.js';

export function convertAudio(audio: Buffer, from: AudioFormat, to: AudioFormat): Buffer {
  if (from.sampleRate === to.sampleRate) return reencode(audio, from.encoding, to.encoding);
  const samples = resampleSamples(toSamples(audio, from), from.sampleRate, to.sampleRate);
  return fromSamples(samples, to.encoding);
}

/** PCM16 at any rate (for example 22050 Hz from a provider) to a product format */
export function convertPcm16FromRate(pcm: Buffer, fromRate: number, to: AudioFormat): Buffer {
  const samples = resampleSamples(pcm16ToSamples(pcm), fromRate, to.sampleRate);
  return fromSamples(samples, to.encoding);
}
