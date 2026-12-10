/* RR-284: stopping playback, and knowing which words were heard. */
import { describe, expect, it } from 'vitest';
import type { MediaStream } from '../contracts.js';
import { PHONE_AUDIO } from '../contracts.js';
import { bytesForMs, durationMs } from '../audio/frames.js';
import { estimateWordTimings, heardText, wordsHeard } from '../audio/word-timing.js';
import { VirtualClock } from '../runtime/clock.js';
import { speechClip } from '../telephony/loopback.js';
import { heardWordPrefix } from './caller-cues.js';
import { Player } from './player.js';
import { SESSION_DEFAULTS } from './types.js';

/** a carrier that plays queued frames in real time, so what is audible at any moment is known */
class CarrierModel implements MediaStream {
  readonly format = PHONE_AUDIO;
  queue: Array<{ frame: Buffer; queuedAt: number }> = [];
  audibleBytes = 0;
  clears = 0;
  playsAfterClear = 0;
  private cleared = false;
  private playedUntil: number;
  constructor(private clock: VirtualClock) { this.playedUntil = clock.now(); }
  onAudio(): void {}
  play(frame: Buffer): void {
    if (this.cleared) this.playsAfterClear++;
    const start = Math.max(this.playedUntil, this.clock.now());
    this.queue.push({ frame, queuedAt: start });
    this.playedUntil = start + durationMs(frame.length, this.format);
  }
  clear(): void {
    this.clears++;
    this.cleared = true;
    // what has not started playing yet is dropped; what is audible now stays audible
    const now = this.clock.now();
    this.queue = this.queue.filter(q => q.queuedAt < now);
    this.playedUntil = now;
  }
  /** audible milliseconds after `t` */
  audibleAfter(t: number): number {
    return this.queue.reduce((n, q) => n + Math.max(0, q.queuedAt + durationMs(q.frame.length, this.format) - Math.max(t, q.queuedAt)), 0);
  }
  onClose(): void {}
  close(): void {}
  drained(): Promise<void> { return new Promise(() => {}); }
}

const opts = (clock: VirtualClock, stream: MediaStream) => ({ stream, clock, frameMs: 20, leadMs: SESSION_DEFAULTS.leadMs, drainGraceMs: SESSION_DEFAULTS.drainGraceMs });

describe('interruptible playback (RR-284)', () => {
  it('queues at most 150 ms ahead, so a stop silences the line within 150 ms', async () => {
    expect(SESSION_DEFAULTS.leadMs).toBeLessThanOrEqual(150);
    const clock = new VirtualClock();
    const stream = new CarrierModel(clock);
    const player = new Player(opts(clock, stream));
    const clip = speechClip(3000, PHONE_AUDIO);
    const played = player.play(clip, PHONE_AUDIO);
    await clock.advance(1000);
    const stopAt = clock.now();
    player.interrupt();
    const result = await played;
    expect(result.kind).toBe('interrupted');
    // the audio still to be heard after the stop, i.e. the time the customer could still hear Ria
    expect(stream.audibleAfter(stopAt)).toBeLessThanOrEqual(150);
    await clock.advance(5000);
    expect(stream.audibleAfter(stopAt + 150)).toBe(0);
  });
  it('clears the carrier buffer once and sends nothing more afterwards', async () => {
    const clock = new VirtualClock();
    const stream = new CarrierModel(clock);
    const player = new Player(opts(clock, stream));
    const played = player.play(speechClip(3000, PHONE_AUDIO), PHONE_AUDIO);
    await clock.advance(500);
    const queuedBefore = stream.queue.length;
    player.interrupt();
    await played;
    await clock.advance(10_000);
    expect(stream.clears).toBe(1);
    expect(stream.playsAfterClear).toBe(0);
    expect(stream.queue.length).toBeLessThanOrEqual(queuedBefore);
    expect(player.playing).toBe(false);
  });
  it('reports what was played for a cached clip exactly as for a fresh one', async () => {
    // a cached clip reaches the player as a Buffer like any other: same tracking
    const clock = new VirtualClock();
    const stream = new CarrierModel(clock);
    const player = new Player(opts(clock, stream));
    const cached = Buffer.from(speechClip(2000, PHONE_AUDIO));
    const played = player.play(cached, PHONE_AUDIO);
    await clock.advance(1000);
    player.interrupt();
    const r = await played;
    expect(r.kind).toBe('interrupted');
    expect(r.playedMs).toBeGreaterThan(850);
    expect(r.playedMs).toBeLessThan(1000);
    expect(bytesForMs(r.playedMs, PHONE_AUDIO)).toBeLessThan(cached.length);
  });
  it('reports only the words that were fully played', () => {
    const text = 'Your premium is twelve thousand five hundred rupees, shall I send it?';
    const total = 5000;
    const timings = estimateWordTimings(text, total);
    expect(timings).toHaveLength(12);
    expect(timings[0].startMs).toBe(0);
    expect(timings[timings.length - 1].endMs).toBeLessThanOrEqual(total);
    // monotonic, no overlaps
    for (let i = 1; i < timings.length; i++) expect(timings[i].startMs).toBeGreaterThanOrEqual(timings[i - 1].endMs);
    const at = timings[4].endMs + 1; // five words played
    expect(wordsHeard(timings, at)).toEqual(['Your', 'premium', 'is', 'twelve', 'thousand']);
    expect(heardText(text, total, at)).toBe('Your premium is twelve thousand…');
    // stopped in the middle of a word: that word is not claimed
    expect(wordsHeard(timings, (timings[4].startMs + timings[4].endMs) / 2)).toHaveLength(4);
    expect(heardText(text, total, total)).toBe(text);
    expect(heardText(text, total, 0)).toBe('');
  });
  it('uses real word timestamps when a provider returns them', () => {
    const real = [{ word: 'Hello', startMs: 0, endMs: 400 }, { word: 'there', startMs: 500, endMs: 900 }, { word: 'friend', startMs: 1000, endMs: 1500 }];
    expect(heardText('Hello there friend', 1500, 950, real)).toBe('Hello there…');
    expect(heardWordPrefix('one two three four', 0.5)).toBe('one two…');
  });
});
