import { describe, expect, it } from 'vitest';
import { VirtualClock } from '../runtime/clock.js';
import { speechClip } from '../telephony/loopback.js';
import { Listener } from '../session/listener.js';
import { SESSION_DEFAULTS } from '../session/types.js';
import { createLocalVad } from './local-vad.js';

const format = { encoding: 'pcm16' as const, sampleRate: 16000 as const };
const options = { format, frameMs: 32, startMs: 200, hangMs: 600, preRollMs: 250, startThreshold: 0.5, endThreshold: 0.35 };
const events = { onSpeech() {}, onUtterance() {}, onMachine() {}, onBlip() {} };

describe('local voice-activity detection', () => {
  it('loads Silero, and a closed detector can be closed again and replaced', async () => {
    const a = await createLocalVad(options);
    expect(a.backend).toBe('silero');
    a.vad.close!();
    a.vad.close!();
    expect(a.vad.push(Buffer.alloc(3200))).toEqual([]); // a late frame does not touch the released model
    const b = await createLocalVad(options);
    expect(b.backend).toBe('silero');
    expect(b.vad.push(Buffer.alloc(32_000))).toEqual([]);
    b.vad.close!();
  }, 60_000);

  it('ignores audio and end-of-speech signals after the listener is closed', () => {
    const l = new Listener(format, new VirtualClock(), { ...SESSION_DEFAULTS, vadBackend: 'energy' }, events, 20);
    l.close();
    expect(() => { l.push(speechClip(500, format)); l.endSpeech(); l.setEndPauseMs(400); l.close(); }).not.toThrow();
  });

  it('times speech from the audio it saw, even when the stream had a gap', () => {
    const clock = new VirtualClock();
    const heard: number[] = [];
    const l = new Listener(format, clock, { ...SESSION_DEFAULTS, vadBackend: 'energy' },
      { ...events, onUtterance: (u) => heard.push(u.speechMs) }, 20);
    const real = clock.now.bind(clock);
    let skew = 0;
    clock.now = () => real() + skew;
    l.push(Buffer.alloc(3200));
    skew = 10_000; // ten seconds in which no audio arrived
    const audio = Buffer.concat([speechClip(800, format), Buffer.alloc(32_000)]);
    for (let i = 0; i < audio.length; i += 640) { l.push(audio.subarray(i, i + 640)); skew += 20; }
    expect(heard).toHaveLength(1);
    expect(heard[0]).toBeLessThan(2_000);
    l.close();
  });
});
