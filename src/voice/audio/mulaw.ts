/* G.711 mu-law <-> 16-bit linear PCM (ITU-T G.711, the encoding every Indian carrier stream uses). */

const BIAS = 0x84;
const CLIP = 32635;

/** decode table: one entry per mu-law byte */
const DECODE = new Int16Array(256);
for (let i = 0; i < 256; i++) {
  const u = ~i & 0xff;
  const sign = u & 0x80;
  const exponent = (u >> 4) & 0x07;
  const mantissa = u & 0x0f;
  let sample = (((mantissa << 3) + BIAS) << exponent) - BIAS;
  if (sign) sample = -sample;
  DECODE[i] = sample;
}

/** one linear sample (-32768..32767) to one mu-law byte */
export function linearToMulaw(sample: number): number {
  let s = Math.max(-32768, Math.min(32767, Math.round(sample)));
  const sign = s < 0 ? 0x80 : 0;
  if (sign) s = -s;
  if (s > CLIP) s = CLIP;
  s += BIAS;
  let exponent = 7;
  for (let mask = 0x4000; (s & mask) === 0 && exponent > 0; mask >>= 1) exponent--;
  const mantissa = (s >> (exponent + 3)) & 0x0f;
  return ~(sign | (exponent << 4) | mantissa) & 0xff;
}

export function mulawToLinear(byte: number): number {
  return DECODE[byte & 0xff];
}

/** mu-law bytes -> 16-bit little-endian PCM bytes (twice the length) */
export function mulawToPcm16(mulaw: Buffer): Buffer {
  const out = Buffer.alloc(mulaw.length * 2);
  for (let i = 0; i < mulaw.length; i++) out.writeInt16LE(DECODE[mulaw[i]], i * 2);
  return out;
}

/** 16-bit little-endian PCM bytes -> mu-law bytes (half the length; an odd trailing byte is dropped) */
export function pcm16ToMulaw(pcm: Buffer): Buffer {
  const n = pcm.length >> 1;
  const out = Buffer.alloc(n);
  for (let i = 0; i < n; i++) out[i] = linearToMulaw(pcm.readInt16LE(i * 2));
  return out;
}

/** the mu-law byte for digital silence */
export const MULAW_SILENCE = 0xff;
