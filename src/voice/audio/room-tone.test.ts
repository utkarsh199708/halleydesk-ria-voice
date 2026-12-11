import { describe, expect, it } from 'vitest';
import type { AudioFormat } from '../contracts.js';
import { PHONE_AUDIO } from '../contracts.js';
import { Listener } from '../session/listener.js';
import { SESSION_DEFAULTS } from '../session/types.js';
import { VirtualClock } from '../runtime/clock.js';
import { speechClip } from '../telephony/loopback.js';
import { silence } from './frames.js';
import { createLocalVad } from './local-vad.js';
import { levelToDb, rms, toSamples } from './pcm.js';
import { createVad } from './vad.js';
import { mixRoomTone, parseRoomTone, roomToneSamples } from './room-tone.js';

const pcm16k: AudioFormat = { encoding: 'pcm16', sampleRate: 16000 };
const on = parseRoomTone({ enabled: true });

describe('room tone (RR-282)', () => {
  it('fills silence with a very light tone at the configured level', () => {
    const quiet = silence(2000, PHONE_AUDIO);
    const mixed = mixRoomTone(quiet, PHONE_AUDIO, on);
    expect(mixed.equals(quiet)).toBe(false);
    const db = levelToDb(rms(mixed, PHONE_AUDIO));
    expect(db).toBeLessThan(-58);
    expect(db).toBeGreaterThan(-72);
    expect(mixed.length).toBe(quiet.length);
  });
  it('is deterministic and does not change the voice beyond the tone', () => {
    const voice = speechClip(1000, pcm16k);
    const a = mixRoomTone(voice, pcm16k, on, 5), b = mixRoomTone(voice, pcm16k, on, 5);
    expect(a.equals(b)).toBe(true);
    const sv = toSamples(voice, pcm16k), sm = toSamples(a, pcm16k);
    let diff = 0, sig = 0;
    for (let i = 0; i < sv.length; i++) { diff += (sm[i] - sv[i]) ** 2; sig += sv[i] ** 2; }
    // the tone sits far below the voice: a signal-to-tone ratio of at least 30 dB, so recognition is unaffected
    expect(10 * Math.log10(sig / diff)).toBeGreaterThan(30);
  });
  it('can be switched off in config', () => {
    const audio = silence(500, PHONE_AUDIO);
    expect(mixRoomTone(audio, PHONE_AUDIO, parseRoomTone({}))).toBe(audio);
    expect(mixRoomTone(audio, PHONE_AUDIO, parseRoomTone({ enabled: false }))).toBe(audio);
  });
  it('refuses a level loud enough to be noticed by the detector', () => {
    expect(() => parseRoomTone({ enabled: true, levelDb: -40 })).toThrow(/-58/);
  });
  it('is not taken for speech by the energy detector, on speakers or a phone line', () => {
    for (const format of [PHONE_AUDIO, pcm16k]) {
      const vad = createVad({ format });
      const events = vad.push(mixRoomTone(silence(8000, format), format, on)).concat(vad.flush());
      expect(events).toEqual([]);
      expect(vad.speaking).toBe(false);
    }
  });
  it('is not taken for speech by the Silero detector', async () => {
    const { vad, backend } = await createLocalVad({ format: pcm16k, frameMs: 32, startMs: 200, hangMs: 600, preRollMs: 250, startThreshold: 0.5, endThreshold: 0.35 });
    expect(backend).toBe('silero');
    const tone = mixRoomTone(silence(8000, pcm16k), pcm16k, parseRoomTone({ enabled: true, levelDb: -58 }));
    expect(vad.push(tone).concat(vad.flush())).toEqual([]);
    vad.close?.();
  }, 60_000);
  it('does not start barge-in in the listener while Ria is playing over it', () => {
    let speech = 0;
    const l = new Listener(pcm16k, new VirtualClock(), { ...SESSION_DEFAULTS, vadBackend: 'energy' }, { onSpeech() { speech++; }, onUtterance() {}, onMachine() {}, onBlip() {} }, 20);
    l.push(mixRoomTone(silence(5000, pcm16k), pcm16k, on));
    expect(speech).toBe(0);
    l.close();
  });
  it('produces tone of the requested length', () => {
    expect(roomToneSamples(800, -64).length).toBe(800);
  });
});

describe('room tone in the voice facade (RR-282)', () => {
  it('is mixed into clips only when enabled, and changes the cache key', async () => {
    const { createVoice } = await import('../voice.js');
    const { MemoryAudioCache } = await import('../cache/memory-cache.js');
    const { FakeTts } = await import('../providers/fake-tts.js');
    const line = { key: 'k', lang: 'en', text: 'Hello.', speak: 'Hello.', personal: false } as never;
    const off = createVoice({ tts: new FakeTts('v'), cache: new MemoryAudioCache() });
    const onV = createVoice({ tts: new FakeTts('v'), cache: new MemoryAudioCache(), roomTone: { enabled: true } });
    expect(off.keyFor(line)).not.toBe(onV.keyFor(line));
    const a = await off.lineAudio(line, 'shared'), b = await onV.lineAudio(line, 'shared');
    expect(a.audio.equals(b.audio)).toBe(false);
  });
});
