import { describe, expect, it } from 'vitest';
import { PHONE_AUDIO } from '../contracts.js';
import type { AudioFormat } from '../contracts.js';
import {
  bytesForMs, convertAudio, createVad, durationMs, joinFrames, linearToMulaw, mulawToLinear, mulawToPcm16,
  normalizePcm16, normalizeSamples, OUTPUT_TARGET_PEAK, peak, pcm16ToMulaw, pcm16ToSamples, readWav, resampleSamples, rms, rmsDb, samplesToPcm16, silence, splitFrames, writeWav,
} from './index.js';

const PCM8: AudioFormat = { encoding: 'pcm16', sampleRate: 8000 };

function tone(freq: number, ms: number, rate: number, amp = 0.5): Int16Array {
  const n = Math.round((ms / 1000) * rate);
  const s = new Int16Array(n);
  for (let i = 0; i < n; i++) s[i] = Math.round(amp * 32767 * Math.sin((2 * Math.PI * freq * i) / rate));
  return s;
}

/** speech-like burst: a few harmonics with a syllable-rate envelope */
function burst(ms: number, rate = 8000, amp = 0.3): Int16Array {
  const n = Math.round((ms / 1000) * rate);
  const s = new Int16Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    const env = 0.6 + 0.4 * Math.sin(2 * Math.PI * 4 * t);
    const v = Math.sin(2 * Math.PI * 180 * t) + 0.5 * Math.sin(2 * Math.PI * 360 * t) + 0.3 * Math.sin(2 * Math.PI * 1100 * t);
    s[i] = Math.round(amp * 32767 * env * v / 1.8);
  }
  return s;
}

/** low background hiss at about -60 dBFS, deterministic */
function hiss(ms: number, rate = 8000): Int16Array {
  const n = Math.round((ms / 1000) * rate);
  const s = new Int16Array(n);
  let x = 12345;
  for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; s[i] = ((x % 61) - 30); }
  return s;
}

const mu = (s: Int16Array) => pcm16ToMulaw(samplesToPcm16(s));

function peakFreqPower(samples: Int16Array, rate: number, freq: number): number {
  let re = 0, im = 0;
  for (let i = 0; i < samples.length; i++) {
    re += samples[i] * Math.cos((2 * Math.PI * freq * i) / rate);
    im += samples[i] * Math.sin((2 * Math.PI * freq * i) / rate);
  }
  return Math.sqrt(re * re + im * im) / samples.length;
}

describe('mu-law', () => {
  it('round trips every byte exactly', () => {
    for (let b = 0; b < 256; b++) {
      const lin = mulawToLinear(b);
      // 0x7f and 0xff both decode to 0; every other byte maps back to itself
      if (lin === 0) continue;
      expect(linearToMulaw(lin)).toBe(b);
    }
  });
  it('keeps linear samples within the companding error', () => {
    for (const v of [0, 1, 50, 300, 1000, 5000, 12000, 30000, -30000, -7, -1234]) {
      const back = mulawToLinear(linearToMulaw(v));
      expect(Math.abs(back - v)).toBeLessThanOrEqual(Math.max(8, Math.abs(v) * 0.07));
    }
  });
  it('converts buffers both ways with matching lengths', () => {
    const s = tone(440, 100, 8000);
    const m = mu(s);
    expect(m.length).toBe(s.length);
    const back = pcm16ToSamples(mulawToPcm16(m));
    expect(back.length).toBe(s.length);
    let err = 0;
    for (let i = 0; i < s.length; i++) err = Math.max(err, Math.abs(back[i] - s[i]));
    expect(err).toBeLessThan(1100);
  });
  it('clips beyond full scale instead of wrapping', () => {
    expect(mulawToLinear(linearToMulaw(40000))).toBeGreaterThan(30000);
    expect(mulawToLinear(linearToMulaw(-40000))).toBeLessThan(-30000);
  });
});

describe('resampling', () => {
  it('keeps length proportional to the rates', () => {
    const s = tone(300, 500, 24000);
    expect(resampleSamples(s, 24000, 8000).length).toBe(4000);
    expect(resampleSamples(tone(300, 500, 8000), 8000, 16000).length).toBe(8000);
    expect(resampleSamples(tone(300, 1000, 22050), 22050, 8000).length).toBe(8000);
  });
  it('keeps a speech-band tone at the same level when going 24k -> 8k -> 16k', () => {
    const s = tone(500, 400, 24000, 0.5);
    const down = resampleSamples(s, 24000, 8000);
    const up = resampleSamples(down, 8000, 16000);
    const pIn = peakFreqPower(s, 24000, 500);
    const pDown = peakFreqPower(down, 8000, 500);
    const pUp = peakFreqPower(up, 16000, 500);
    expect(pDown / pIn).toBeGreaterThan(0.9);
    expect(pDown / pIn).toBeLessThan(1.1);
    expect(pUp / pIn).toBeGreaterThan(0.9);
  });
  it('removes content above the new Nyquist frequency instead of folding it into the speech band', () => {
    // a 6 kHz tone at 24 kHz would alias to 2 kHz at 8 kHz without filtering
    const s = tone(6000, 400, 24000, 0.5);
    const down = resampleSamples(s, 24000, 8000);
    expect(peakFreqPower(down, 8000, 2000)).toBeLessThan(peakFreqPower(s, 24000, 6000) * 0.05);
  });
  it('returns a copy for equal rates', () => {
    const s = tone(300, 20, 8000);
    const r = resampleSamples(s, 8000, 8000);
    expect(Array.from(r)).toEqual(Array.from(s));
    expect(r).not.toBe(s);
  });
  it('converts mu-law 8 kHz to PCM 16 kHz and back', () => {
    const m = mu(tone(400, 200, 8000));
    const wide = convertAudio(m, PHONE_AUDIO, { encoding: 'pcm16', sampleRate: 16000 });
    expect(wide.length).toBe(m.length * 4);
    const back = convertAudio(wide, { encoding: 'pcm16', sampleRate: 16000 }, PHONE_AUDIO);
    expect(back.length).toBe(m.length);
    expect(Math.abs(rmsDb(back, PHONE_AUDIO) - rmsDb(m, PHONE_AUDIO))).toBeLessThan(1);
  });
});

describe('frames, levels, silence', () => {
  it('computes duration and byte sizes per format', () => {
    expect(durationMs(8000, PHONE_AUDIO)).toBe(1000);
    expect(durationMs(32000, { encoding: 'pcm16', sampleRate: 16000 })).toBe(1000);
    expect(bytesForMs(20, PHONE_AUDIO)).toBe(160);
    expect(bytesForMs(20, { encoding: 'pcm16', sampleRate: 24000 })).toBe(960);
  });
  it('splits and joins without losing bytes, padding the last frame on request', () => {
    const m = mu(tone(300, 110, 8000));
    const frames = splitFrames(m, PHONE_AUDIO, 20);
    expect(frames.length).toBe(6);
    expect(frames[5].length).toBe(80);
    expect(joinFrames(frames).equals(m)).toBe(true);
    const padded = splitFrames(m, PHONE_AUDIO, 20, true);
    expect(padded[5].length).toBe(160);
    expect(padded[5][100]).toBe(0xff);
  });
  it('makes silence that measures as silence in both encodings', () => {
    expect(silence(100, PHONE_AUDIO).length).toBe(800);
    expect(rms(silence(100, PHONE_AUDIO), PHONE_AUDIO)).toBe(0);
    expect(rmsDb(silence(100, PCM8), PCM8)).toBe(-100);
  });
  it('measures a half-scale sine near -9 dBFS', () => {
    expect(rmsDb(samplesToPcm16(tone(440, 200, 8000, 0.5)), PCM8)).toBeCloseTo(-9.03, 0);
  });
});

describe('output normalisation (RR-232)', () => {
  it('raises a quiet tone to the target peak without changing its length', () => {
    const s = tone(440, 200, 8000, 0.2);
    expect(peak(samplesToPcm16(s), PCM8)).toBeLessThan(0.25);
    const norm = normalizeSamples(s);
    expect(norm.length).toBe(s.length);
    expect(peak(samplesToPcm16(norm), PCM8)).toBeCloseTo(OUTPUT_TARGET_PEAK, 2);
  });
  it('leaves silence alone and never clips a hot clip', () => {
    const quiet = normalizeSamples(new Int16Array(800));
    expect(quiet.length).toBe(800);
    expect(Array.from(quiet).every(v => v === 0)).toBe(true);
    const hot = new Int16Array(800).fill(32767);
    const norm = normalizeSamples(hot);
    expect(Math.max(...Array.from(norm).map(Math.abs))).toBeLessThanOrEqual(Math.round(OUTPUT_TARGET_PEAK * 32768));
  });
  it('does not blow a near-silent clip up to full level', () => {
    const hiss = new Int16Array(800).fill(3);
    expect(Math.max(...Array.from(normalizeSamples(hiss)))).toBe(30);
  });
  it('normalises PCM16 bytes without touching the input', () => {
    const pcm = samplesToPcm16(tone(440, 100, 8000, 0.2));
    const before = Buffer.from(pcm);
    const norm = normalizePcm16(pcm);
    expect(norm.length).toBe(pcm.length);
    expect(pcm.equals(before)).toBe(true);
    expect(peak(norm, PCM8)).toBeCloseTo(OUTPUT_TARGET_PEAK, 2);
  });
});

describe('WAV', () => {
  it('writes and reads PCM16', () => {
    const data = samplesToPcm16(tone(440, 50, 16000));
    const w = readWav(writeWav(data, { encoding: 'pcm16', sampleRate: 16000 }));
    expect(w).toMatchObject({ encoding: 'pcm16', sampleRate: 16000, channels: 1 });
    expect(w.data.equals(data)).toBe(true);
  });
  it('writes and reads mu-law', () => {
    const data = mu(tone(440, 50, 8000));
    const wav = writeWav(data, PHONE_AUDIO);
    expect(wav.readUInt16LE(20)).toBe(7);
    const w = readWav(wav);
    expect(w.encoding).toBe('mulaw');
    expect(w.data.equals(data)).toBe(true);
  });
  it('skips extra chunks, accepts an unknown data length and mixes stereo to mono', () => {
    const rate = 22050;
    const frames = 100;
    const stereo = Buffer.alloc(frames * 4);
    for (let i = 0; i < frames; i++) { stereo.writeInt16LE(1000, i * 4); stereo.writeInt16LE(3000, i * 4 + 2); }
    const list = Buffer.concat([Buffer.from('LIST'), Buffer.from([3, 0, 0, 0]), Buffer.from('abc'), Buffer.from([0])]);
    const fmt = Buffer.alloc(24);
    fmt.write('fmt '); fmt.writeUInt32LE(16, 4); fmt.writeUInt16LE(1, 8); fmt.writeUInt16LE(2, 10);
    fmt.writeUInt32LE(rate, 12); fmt.writeUInt32LE(rate * 4, 16); fmt.writeUInt16LE(4, 20); fmt.writeUInt16LE(16, 22);
    const dataHdr = Buffer.alloc(8); dataHdr.write('data'); dataHdr.writeUInt32LE(0xffffffff, 4);
    const riff = Buffer.alloc(12); riff.write('RIFF'); riff.writeUInt32LE(0xffffffff, 4); riff.write('WAVE', 8);
    const w = readWav(Buffer.concat([riff, list, fmt, dataHdr, stereo]));
    expect(w.sampleRate).toBe(22050);
    expect(w.channels).toBe(2);
    expect(w.data.length).toBe(frames * 2);
    expect(w.data.readInt16LE(0)).toBe(2000);
  });
  it('refuses what is not a WAV file', () => {
    expect(() => readWav(Buffer.from('{"error":"x"}'))).toThrow(/not a WAV/);
    const noData = writeWav(Buffer.alloc(0), PCM8).subarray(0, 36);
    expect(() => readWav(noData)).toThrow(/no data chunk/);
  });
});

describe('voice-activity detector', () => {
  const feed = (vad: ReturnType<typeof createVad>, audio: Buffer, chunk = 160) => {
    const events = [];
    for (let off = 0; off < audio.length; off += chunk) events.push(...vad.push(audio.subarray(off, off + chunk)));
    return events;
  };

  it('stays quiet on silence and background hiss', () => {
    const vad = createVad({ format: PHONE_AUDIO });
    expect(feed(vad, Buffer.concat([silence(500, PHONE_AUDIO), mu(hiss(2000))]))).toEqual([]);
    expect(vad.speaking).toBe(false);
  });

  it('reports start and end of a burst, with pre-roll and a trimmed tail', () => {
    const vad = createVad({ format: PHONE_AUDIO, preRollMs: 200, hangMs: 600, tailMs: 100, startMs: 100 });
    const audio = Buffer.concat([mu(hiss(1000)), mu(burst(800)), mu(hiss(1500))]);
    const ev = feed(vad, audio, 333); // chunk size unrelated to the frame size
    expect(ev.map(e => e.type)).toEqual(['speech_start', 'speech_end']);
    const start = ev[0];
    expect(start.atMs).toBeGreaterThanOrEqual(980);
    expect(start.atMs).toBeLessThanOrEqual(1040);
    const end = ev[1];
    if (end.type !== 'speech_end') throw new Error('expected speech_end');
    expect(end.reason).toBe('silence');
    // 200 ms pre-roll + 800 ms speech + about 100 ms tail
    expect(end.durationMs).toBeGreaterThanOrEqual(1060);
    expect(end.durationMs).toBeLessThanOrEqual(1160);
    // the pre-roll is the audio just before the burst, so the very first loud frame is inside the utterance
    const firstLoud = end.audio.findIndex((_, i) => i % 160 === 0 && rmsDb(end.audio.subarray(i, i + 160), PHONE_AUDIO) > -30);
    expect(firstLoud).toBeGreaterThanOrEqual(1500);
    expect(firstLoud).toBeLessThanOrEqual(1700);
  });

  it('keeps one utterance across a pause shorter than the hang time', () => {
    const vad = createVad({ format: PHONE_AUDIO, hangMs: 700 });
    const audio = Buffer.concat([mu(hiss(500)), mu(burst(400)), mu(hiss(400)), mu(burst(400)), mu(hiss(1200))]);
    const ev = feed(vad, audio);
    expect(ev.map(e => e.type)).toEqual(['speech_start', 'speech_end']);
  });

  it('splits two utterances separated by more than the hang time', () => {
    const vad = createVad({ format: PHONE_AUDIO, hangMs: 500 });
    const audio = Buffer.concat([mu(hiss(500)), mu(burst(400)), mu(hiss(900)), mu(burst(400)), mu(hiss(900))]);
    expect(feed(vad, audio).map(e => e.type)).toEqual(['speech_start', 'speech_end', 'speech_start', 'speech_end']);
  });

  it('ignores a click shorter than startMs', () => {
    const vad = createVad({ format: PHONE_AUDIO, startMs: 100 });
    expect(feed(vad, Buffer.concat([mu(hiss(500)), mu(burst(40)), mu(hiss(800))]))).toEqual([]);
  });

  it('cuts an utterance at the maximum length', () => {
    const vad = createVad({ format: PHONE_AUDIO, maxUtteranceMs: 1000 });
    const ev = feed(vad, Buffer.concat([mu(hiss(200)), mu(burst(2500))]));
    const end = ev.find(e => e.type === 'speech_end');
    expect(end && end.type === 'speech_end' && end.reason).toBe('max_length');
  });

  it('flushes an utterance in progress', () => {
    const vad = createVad({ format: PHONE_AUDIO });
    feed(vad, Buffer.concat([mu(hiss(300)), mu(burst(500))]));
    expect(vad.speaking).toBe(true);
    const ev = vad.flush();
    expect(ev).toHaveLength(1);
    expect(ev[0].type === 'speech_end' && ev[0].reason).toBe('flush');
    expect(vad.speaking).toBe(false);
    expect(vad.flush()).toEqual([]);
  });

  it('treats steady line noise above the absolute threshold as background, and still hears speech over it', () => {
    const vad = createVad({ format: PHONE_AUDIO });
    // about -44 dBFS of steady noise: louder than thresholdDb, so only the tracked background can reject it
    const noise = (ms: number) => {
      const n = new Int16Array(ms * 8);
      let x = 7;
      for (let i = 0; i < n.length; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; n[i] = (x % 800) - 400; }
      return mu(n);
    };
    expect(feed(vad, noise(3000))).toEqual([]);
    expect(vad.noiseDb).toBeGreaterThan(-45);
    const loud = burst(700, 8000, 0.5);
    const mixed = new Int16Array(loud.length);
    const n2 = pcm16ToSamples(mulawToPcm16(noise(700)));
    for (let i = 0; i < loud.length; i++) mixed[i] = Math.max(-32768, Math.min(32767, loud[i] + n2[i]));
    const ev = feed(vad, Buffer.concat([mu(mixed), noise(1500)]));
    expect(ev.map(e => e.type)).toEqual(['speech_start', 'speech_end']);
  });

  it('works on 16-bit PCM too', () => {
    const vad = createVad({ format: PCM8 });
    const ev = feed(vad, Buffer.concat([samplesToPcm16(hiss(500)), samplesToPcm16(burst(500)), samplesToPcm16(hiss(1200))]), 320);
    expect(ev.map(e => e.type)).toEqual(['speech_start', 'speech_end']);
  });
});
