/* The loopback carrier keeps real time: its frames are timed from the start of the stream. */
import { describe, expect, it } from 'vitest';
import type { MediaStream } from '../contracts.js';
import { VirtualClock, type Clock } from '../runtime/clock.js';
import { LoopbackCarrier } from './loopback.js';

/** a clock whose timers each fire `lateMs` after they were due, as Node's timers do under load */
function lateClock(inner: VirtualClock, lateMs: number): Clock {
  return { now: () => inner.now(), setTimeout: (fn, ms) => inner.setTimeout(fn, ms + lateMs), clearTimeout: (id) => inner.clearTimeout(id) };
}

async function framesIn(seconds: number, lateMs: number, frameMs = 20): Promise<{ frames: number; streamAt: number; endAt: number }> {
  const vc = new VirtualClock();
  const carrier = new LoopbackCarrier({ clock: lateClock(vc, lateMs), frameMs, script: () => ({ answerAfterMs: 100 }) });
  let stream: MediaStream | null = null;
  let frames = 0;
  let streamAt = 0;
  carrier.connect({ progress: () => undefined, stream: (_id, s) => { stream = s; streamAt = vc.now(); s.onAudio(() => { frames++; }); } });
  await carrier.placeCall({ callId: 'C1', to: '+910000000000', from: '1600000000', ringSec: 30 });
  await vc.run(() => stream !== null);
  await vc.advance(seconds * 1000);
  const endAt = vc.now();
  (stream as MediaStream | null)?.close();
  return { frames, streamAt, endAt };
}

describe('loopback timing', () => {
  it('sends one frame every 20 ms of clock time even when every timer fires late', async () => {
    const r = await framesIn(10, 1);
    const expected = (r.endAt - r.streamAt) / 20;
    // a fixed 20 ms after a late timer would fall about 5 percent behind here (476 frames instead of 500)
    expect(Math.abs(r.frames - expected)).toBeLessThanOrEqual(1);
  });

  it('keeps the pace when timers are on time', async () => {
    const r = await framesIn(5, 0);
    expect(Math.abs(r.frames - (r.endAt - r.streamAt) / 20)).toBeLessThanOrEqual(1);
  });

  it('keeps the pace with timers late by most of a frame', async () => {
    const r = await framesIn(3, 7, 10);
    expect(Math.abs(r.frames - (r.endAt - r.streamAt) / 10)).toBeLessThanOrEqual(1);
  });

  it('sends overdue frames at once when timers are later than a whole frame', async () => {
    // every timer 50 ms late: one frame per timer would run at less than a third of real time
    const r = await framesIn(4, 50);
    expect(Math.abs(r.frames - (r.endAt - r.streamAt) / 20)).toBeLessThanOrEqual(3);
  });
});
