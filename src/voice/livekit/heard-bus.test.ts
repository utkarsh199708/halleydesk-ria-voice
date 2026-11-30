import { describe, expect, it } from 'vitest';
import { VirtualClock } from '../runtime/clock.js';
import { MemoryHeardBus } from './heard-bus.js';

describe('the heard-text bus', () => {
  it('returns a waiting message at once, oldest first, per call', async () => {
    const bus = new MemoryHeardBus({ clock: new VirtualClock() });
    bus.publish('A', { text: 'yes', source: 'speech' });
    bus.publish('A', { text: 'renew', source: 'typed' });
    bus.publish('B', { text: 'later', source: 'speech', lang: 'ta' });
    expect(await bus.next('A', 0)).toMatchObject({ text: 'yes', source: 'speech' });
    expect(await bus.next('B', 0)).toMatchObject({ text: 'later', source: 'speech', lang: 'ta' });
    expect(await bus.next('A', 0)).toMatchObject({ text: 'renew', source: 'typed' });
    expect(await bus.next('A', 0)).toBeNull();
  });

  it('hands a message that arrives within the wait to the one waiting, and null after the wait', async () => {
    const clock = new VirtualClock();
    const bus = new MemoryHeardBus({ clock });
    let got: unknown = 'pending';
    void bus.next('A', 2_000).then((m) => { got = m; });
    await clock.advance(500);
    expect(got).toBe('pending');
    bus.publish('A', { text: 'yes', source: 'speech' });
    await clock.advance(0);
    expect(got).toMatchObject({ text: 'yes', source: 'speech' });
    // the message went to the waiter, not into the queue
    expect(bus.size('A')).toBe(0);

    let late: unknown = 'pending';
    void bus.next('A', 1_000).then((m) => { late = m; });
    await clock.advance(999);
    expect(late).toBe('pending');
    await clock.advance(1);
    expect(late).toBeNull();
    // a message after the wait ended is kept for the next reader
    bus.publish('A', { text: 'stop', source: 'typed' });
    expect(await bus.next('A', 0)).toMatchObject({ text: 'stop', source: 'typed' });
  });

  it('stamps each message with the time it arrived, whatever the sender put in it', async () => {
    const clock = new VirtualClock();
    const bus = new MemoryHeardBus({ clock });
    const t0 = clock.now();
    bus.publish('A', { text: 'yes', source: 'speech', at: 1 });
    await clock.advance(1_500);
    bus.publish('A', { text: 'no', source: 'typed' });
    expect((await bus.next('A', 0))?.at).toBe(t0);
    expect((await bus.next('A', 0))?.at).toBe(t0 + 1_500);
  });

  it('keeps only the newest messages when nobody reads them', async () => {
    const bus = new MemoryHeardBus({ clock: new VirtualClock(), limit: 3 });
    for (let i = 1; i <= 5; i++) bus.publish('A', { text: 'm' + i, source: 'speech' });
    expect(bus.size('A')).toBe(3);
    expect((await bus.next('A', 0))?.text).toBe('m3');
  });

  it('clear drops what is held and ends a wait with null', async () => {
    const clock = new VirtualClock();
    const bus = new MemoryHeardBus({ clock });
    bus.publish('A', { text: 'yes', source: 'speech' });
    bus.clear('A');
    expect(bus.size('A')).toBe(0);
    let got: unknown = 'pending';
    void bus.next('A', 5_000).then((m) => { got = m; });
    bus.clear('A');
    await clock.advance(0);
    expect(got).toBeNull();
    expect(clock.pending()).toBe(0);
    // other calls are not touched
    bus.publish('B', { text: 'no', source: 'speech' });
    bus.clear('A');
    expect(bus.size('B')).toBe(1);
  });
});
