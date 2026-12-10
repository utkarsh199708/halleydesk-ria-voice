/* The customer's words as their browser recognised or typed them, held per call until offline speech to text
   asks for them. A message that arrives while nobody waits is kept (up to a limit), so words sent a moment
   before the session's voice-activity detector closes the utterance are not lost. */
import type { HeardMessage, HeardTextBus } from './contracts.js';
import { realClock, type Clock, type TimerId } from '../runtime/clock.js';

/** messages kept per call while nobody reads them; the oldest is dropped beyond this */
export const HEARD_QUEUE_LIMIT = 20;

interface Waiter { resolve: (m: HeardMessage | null) => void; timer: TimerId }
interface PerCall { queue: HeardMessage[]; waiters: Waiter[] }

export class MemoryHeardBus implements HeardTextBus {
  private calls = new Map<string, PerCall>();
  private clock: Clock;
  private readonly limit: number;

  constructor(o: { clock?: Clock; limit?: number } = {}) {
    this.clock = o.clock ?? realClock();
    this.limit = o.limit ?? HEARD_QUEUE_LIMIT;
  }

  publish(callId: string, message: HeardMessage): void {
    const msg: HeardMessage = { ...message, at: this.clock.now() };
    const c = this.entry(callId);
    const w = c.waiters.shift();
    if (w) {
      this.clock.clearTimeout(w.timer);
      w.resolve(msg);
    } else {
      c.queue.push(msg);
      if (c.queue.length > this.limit) c.queue.splice(0, c.queue.length - this.limit);
    }
    this.tidy(callId, c);
  }

  next(callId: string, timeoutMs: number): Promise<HeardMessage | null> {
    const c = this.entry(callId);
    const waiting = c.queue.shift();
    if (waiting) { this.tidy(callId, c); return Promise.resolve(waiting); }
    if (timeoutMs <= 0) { this.tidy(callId, c); return Promise.resolve(null); }
    return new Promise((resolve) => {
      const w: Waiter = {
        resolve,
        timer: this.clock.setTimeout(() => {
          const i = c.waiters.indexOf(w);
          if (i >= 0) c.waiters.splice(i, 1);
          this.tidy(callId, c);
          resolve(null);
        }, timeoutMs),
      };
      c.waiters.push(w);
    });
  }

  clear(callId: string): void {
    const c = this.calls.get(callId);
    if (!c) return;
    this.calls.delete(callId);
    for (const w of c.waiters) { this.clock.clearTimeout(w.timer); w.resolve(null); }
  }

  /** messages waiting for this call (tests and diagnostics) */
  size(callId: string): number { return this.calls.get(callId)?.queue.length ?? 0; }

  private entry(callId: string): PerCall {
    let c = this.calls.get(callId);
    if (!c) { c = { queue: [], waiters: [] }; this.calls.set(callId, c); }
    return c;
  }

  /** nothing held and nobody waiting: forget the call, so finished calls leave nothing behind */
  private tidy(callId: string, c: PerCall): void {
    if (c.queue.length === 0 && c.waiters.length === 0 && this.calls.get(callId) === c) this.calls.delete(callId);
  }
}
