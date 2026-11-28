/* Time for the live call. Everything in the voice runtime reads time and sets timers through a
   Clock, so tests can run a three-minute call in milliseconds with VirtualClock. */

export type TimerId = number;

export interface Clock {
  /** milliseconds since the epoch */
  now(): number;
  setTimeout(fn: () => void, ms: number): TimerId;
  clearTimeout(id: TimerId): void;
}

/** the machine's clock */
export function realClock(): Clock {
  const handles = new Map<TimerId, ReturnType<typeof setTimeout>>();
  let next = 1;
  return {
    now: () => Date.now(),
    setTimeout(fn, ms) {
      const id = next++;
      handles.set(id, setTimeout(() => { handles.delete(id); fn(); }, Math.max(0, ms)));
      return id;
    },
    clearTimeout(id) {
      const h = handles.get(id);
      if (h !== undefined) { clearTimeout(h); handles.delete(id); }
    },
  };
}

interface VirtualTimer { id: TimerId; at: number; seq: number; fn: () => void }

/** lets promise callbacks queued by the code under test run before virtual time moves on */
async function settle(rounds = 4): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise<void>((r) => setImmediate(r));
}

/**
 * A clock that only moves when told to. `run()` fires timers in time order, letting pending
 * promise work settle between them, until nothing is left to do or a condition holds.
 */
export class VirtualClock implements Clock {
  private t: number;
  private seq = 0;
  private nextId = 1;
  private timers: VirtualTimer[] = [];

  constructor(startMs = Date.UTC(2026, 10, 23, 5, 0, 0)) { this.t = startMs; }

  now(): number { return this.t; }

  setTimeout(fn: () => void, ms: number): TimerId {
    const id = this.nextId++;
    this.timers.push({ id, at: this.t + Math.max(0, ms), seq: this.seq++, fn });
    return id;
  }

  clearTimeout(id: TimerId): void { this.timers = this.timers.filter((x) => x.id !== id); }

  pending(): number { return this.timers.length; }

  /** move time forward by ms, firing every timer that falls due on the way */
  async advance(ms: number): Promise<void> {
    const until = this.t + ms;
    await settle();
    for (;;) {
      const nextT = this.peek();
      if (!nextT || nextT.at > until) break;
      this.fire(nextT);
      await settle();
    }
    this.t = until;
    await settle();
  }

  /**
   * Fire timers in order until `done()` is true or no timer is left. Throws when more than
   * `maxMs` of virtual time pass, so a call that never ends fails the test instead of hanging.
   */
  async run(done: () => boolean = () => false, maxMs = 60 * 60_000): Promise<void> {
    const limit = this.t + maxMs;
    await settle();
    while (!done()) {
      const nextT = this.peek();
      if (!nextT) break;
      if (nextT.at > limit) throw new Error('virtual clock passed its limit with work still pending');
      this.fire(nextT);
      await settle();
    }
  }

  private peek(): VirtualTimer | undefined {
    let best: VirtualTimer | undefined;
    for (const x of this.timers) if (!best || x.at < best.at || (x.at === best.at && x.seq < best.seq)) best = x;
    return best;
  }

  private fire(x: VirtualTimer): void {
    this.timers = this.timers.filter((y) => y.id !== x.id);
    this.t = Math.max(this.t, x.at);
    x.fn();
  }
}
