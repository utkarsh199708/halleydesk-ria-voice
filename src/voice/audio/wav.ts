/* WAV (RIFF) writer and reader for mono 16-bit PCM and G.711 mu-law. */
import type { AudioFormat } from '../contracts.js';
import { pcm16ToMulaw } from './mulaw.js';

const WAVE_FORMAT_PCM = 1;
const WAVE_FORMAT_MULAW = 7;
const WAVE_FORMAT_EXTENSIBLE = 0xfffe;

export function writeWav(data: Buffer, format: AudioFormat): Buffer {
  const mulaw = format.encoding === 'mulaw';
  const bits = mulaw ? 8 : 16;
  const blockAlign = bits / 8;
  // mu-law WAV needs a fact chunk and an 18-byte fmt chunk (cbSize = 0)
  const fmtSize = mulaw ? 18 : 16;
  const factSize = mulaw ? 12 : 0;
  const header = Buffer.alloc(12 + 8 + fmtSize + factSize + 8);
  let o = 0;
  header.write('RIFF', o); o += 4;
  header.writeUInt32LE(header.length - 8 + data.length, o); o += 4;
  header.write('WAVE', o); o += 4;
  header.write('fmt ', o); o += 4;
  header.writeUInt32LE(fmtSize, o); o += 4;
  header.writeUInt16LE(mulaw ? WAVE_FORMAT_MULAW : WAVE_FORMAT_PCM, o); o += 2;
  header.writeUInt16LE(1, o); o += 2;
  header.writeUInt32LE(format.sampleRate, o); o += 4;
  header.writeUInt32LE(format.sampleRate * blockAlign, o); o += 4;
  header.writeUInt16LE(blockAlign, o); o += 2;
  header.writeUInt16LE(bits, o); o += 2;
  if (mulaw) {
    header.writeUInt16LE(0, o); o += 2;
    header.write('fact', o); o += 4;
    header.writeUInt32LE(4, o); o += 4;
    header.writeUInt32LE(data.length, o); o += 4;
  }
  header.write('data', o); o += 4;
  header.writeUInt32LE(data.length, o);
  return Buffer.concat([header, data]);
}

export interface WavAudio {
  encoding: 'pcm16' | 'mulaw';
  /** any rate the file declares (22050 is common from providers); convert before use */
  sampleRate: number;
  /** channels in the file; data is always returned as mono */
  channels: number;
  /** mono samples in `encoding` */
  data: Buffer;
}

export class WavError extends Error {
  constructor(message: string) { super(message); this.name = 'WavError'; }
}

export function isWav(buf: Buffer): boolean {
  return buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WAVE';
}

/**
 * Read a WAV file. Accepts PCM 16-bit, PCM 8-bit unsigned (converted to 16-bit), mu-law, the
 * extensible header, extra chunks, and the "unknown length" data size some streaming encoders
 * write (0 or 0xFFFFFFFF), in which case the rest of the file is the data.
 */
export function readWav(buf: Buffer): WavAudio {
  if (!isWav(buf)) throw new WavError('not a WAV file');
  let off = 12;
  let fmt: { tag: number; channels: number; rate: number; bits: number } | undefined;
  let data: Buffer | undefined;
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4);
    let size = buf.readUInt32LE(off + 4);
    const body = off + 8;
    if (id === 'data') {
      if (size === 0 || size === 0xffffffff || body + size > buf.length) size = buf.length - body;
      data = buf.subarray(body, body + size);
      break;
    }
    if (body + size > buf.length) throw new WavError('WAV chunk runs past the end of the file');
    if (id === 'fmt ') {
      if (size < 16) throw new WavError('WAV fmt chunk is too short');
      let tag = buf.readUInt16LE(body);
      if (tag === WAVE_FORMAT_EXTENSIBLE && size >= 40) tag = buf.readUInt16LE(body + 24);
      fmt = { tag, channels: buf.readUInt16LE(body + 2), rate: buf.readUInt32LE(body + 4), bits: buf.readUInt16LE(body + 14) };
    }
    off = body + size + (size & 1);
  }
  if (!fmt) throw new WavError('WAV file has no fmt chunk');
  if (!data) throw new WavError('WAV file has no data chunk');
  if (fmt.channels < 1 || fmt.rate < 1000) throw new WavError('WAV header is not valid');
  if (fmt.tag === WAVE_FORMAT_MULAW && fmt.bits === 8) {
    return { encoding: 'mulaw', sampleRate: fmt.rate, channels: fmt.channels, data: monoMulaw(data, fmt.channels) };
  }
  if (fmt.tag === WAVE_FORMAT_PCM && fmt.bits === 16) {
    return { encoding: 'pcm16', sampleRate: fmt.rate, channels: fmt.channels, data: monoPcm16(data, fmt.channels) };
  }
  if (fmt.tag === WAVE_FORMAT_PCM && fmt.bits === 8) {
    const mono = monoU8(data, fmt.channels);
    const out = Buffer.alloc(mono.length * 2);
    for (let i = 0; i < mono.length; i++) out.writeInt16LE((mono[i] - 128) << 8, i * 2);
    return { encoding: 'pcm16', sampleRate: fmt.rate, channels: fmt.channels, data: out };
  }
  throw new WavError('WAV encoding ' + fmt.tag + '/' + fmt.bits + ' bit is not supported');
}

function monoPcm16(data: Buffer, channels: number): Buffer {
  const frames = Math.floor(data.length / (2 * channels));
  if (channels === 1) return Buffer.from(data.subarray(0, frames * 2));
  const out = Buffer.alloc(frames * 2);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += data.readInt16LE((i * channels + c) * 2);
    out.writeInt16LE(Math.round(sum / channels), i * 2);
  }
  return out;
}

function monoU8(data: Buffer, channels: number): Buffer {
  if (channels === 1) return data;
  const frames = Math.floor(data.length / channels);
  const out = Buffer.alloc(frames);
  for (let i = 0; i < frames; i++) {
    let sum = 0;
    for (let c = 0; c < channels; c++) sum += data[i * channels + c];
    out[i] = Math.round(sum / channels);
  }
  return out;
}

function monoMulaw(data: Buffer, channels: number): Buffer {
  if (channels === 1) return Buffer.from(data);
  // mixing mu-law needs linear samples; keep the first channel (phone audio is mono anyway)
  const frames = Math.floor(data.length / channels);
  const out = Buffer.alloc(frames);
  for (let i = 0; i < frames; i++) out[i] = data[i * channels];
  return out;
}

/** a PCM16 WAV's data as mu-law, for tests and tools */
export function wavToMulaw(buf: Buffer): Buffer {
  const w = readWav(buf);
  return w.encoding === 'mulaw' ? w.data : pcm16ToMulaw(w.data);
}
