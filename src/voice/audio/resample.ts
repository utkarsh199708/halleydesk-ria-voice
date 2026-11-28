/* Sample-rate conversion for speech: a windowed-sinc low-pass interpolator. Good enough for
   8/16/24 kHz telephone and voice audio (and 22.05 kHz provider output); not a mastering tool. */

const HALF_TAPS = 12; // zero crossings each side at the lower of the two rates

function blackman(x: number, half: number): number {
  // x in [-half, half]
  const n = (x + half) / (2 * half);
  return 0.42 - 0.5 * Math.cos(2 * Math.PI * n) + 0.08 * Math.cos(4 * Math.PI * n);
}

function sinc(x: number): number {
  if (x === 0) return 1;
  const px = Math.PI * x;
  return Math.sin(px) / px;
}

/** resample samples from one rate to another (any positive integer rates) */
export function resampleSamples(input: Int16Array, fromRate: number, toRate: number): Int16Array {
  if (!(fromRate > 0) || !(toRate > 0)) throw new RangeError('sample rates must be positive');
  if (fromRate === toRate || input.length === 0) return Int16Array.from(input);
  const ratio = toRate / fromRate;
  const outLen = Math.max(1, Math.round(input.length * ratio));
  const out = new Int16Array(outLen);
  // cut off a little below the lower Nyquist frequency so downsampling does not alias
  const cutoff = Math.min(1, ratio) * 0.95;
  const half = HALF_TAPS / cutoff; // window half-width in input samples
  for (let i = 0; i < outLen; i++) {
    const t = i / ratio; // position in input samples
    const lo = Math.max(0, Math.ceil(t - half));
    const hi = Math.min(input.length - 1, Math.floor(t + half));
    let acc = 0;
    let norm = 0;
    for (let j = lo; j <= hi; j++) {
      const d = t - j;
      const w = cutoff * sinc(cutoff * d) * blackman(d, half);
      acc += input[j] * w;
      norm += w;
    }
    // normalising by the kernel sum keeps the gain at 1 near the edges of the buffer
    const v = norm !== 0 ? acc / norm : 0;
    out[i] = Math.max(-32768, Math.min(32767, Math.round(v)));
  }
  return out;
}
