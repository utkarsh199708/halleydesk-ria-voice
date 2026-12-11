/* Start the understanding request on a stable partial transcript (RR-289, optional).

   When the recogniser's partial text has not changed for `stableAfter` consecutive partials, the
   request starts before the final arrives. When the final matches, its result is used and the
   wait is shorter. When the final differs, the early request is aborted and its result is thrown
   away: nothing from it is spoken or acted on.

   The early request must be free of effects. It returns what it would do; tool calls and audio
   happen only after `settle` accepts the result, through `once`, which runs each call a single
   time per turn. So a cancelled request can neither play audio nor call a tool.

   This is the controller and its rules. The call session does not use it yet: see the report on
   RR-289 for what wiring it needs. */

const norm = (s: string): string => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

export interface EarlyOptions<T> {
  /** run the request; must honour the signal and have no side effects */
  start: (text: string, signal: AbortSignal) => Promise<T>;
  /** identical partials in a row before the request starts (default 2) */
  stableAfter?: number;
  /** fewest words worth starting on (default 2) */
  minWords?: number;
}

export interface Settled<T> { value: T; early: boolean }

export class EarlyRequest<T> {
  private last = '';
  private same = 0;
  private running: { text: string; ctl: AbortController; promise: Promise<T> } | null = null;
  private done = new Set<string>();
  /** requests started, and aborted because the final differed, for the latency report */
  started = 0;
  cancelled = 0;

  constructor(private o: EarlyOptions<T>) {}

  /** feed each partial transcript of the turn */
  onPartial(text: string): void {
    const n = norm(text);
    if (!n) return;
    this.same = n === this.last ? this.same + 1 : 1;
    this.last = n;
    if (this.running && this.running.text !== n) this.cancel();
    const need = Math.max(1, this.o.stableAfter ?? 2);
    const words = n.split(' ').length;
    if (!this.running && this.same >= need && words >= (this.o.minWords ?? 2)) {
      const ctl = new AbortController();
      const promise = this.o.start(text, ctl.signal);
      // an aborted request ends in a rejection nobody awaits
      promise.catch(() => undefined);
      this.running = { text: n, ctl, promise };
      this.started++;
    }
  }

  /** the final words arrived: the early result when it asked about the same words, else null
      (the caller then makes its normal request) */
  async settle(finalText: string): Promise<Settled<T> | null> {
    const r = this.running;
    this.running = null;
    this.last = '';
    this.same = 0;
    if (!r) return null;
    if (r.text !== norm(finalText)) {
      r.ctl.abort();
      this.cancelled++;
      return null;
    }
    try { return { value: await r.promise, early: true }; } catch { return null; }
  }

  /** drop the early request, for example when the caller keeps talking or hangs up */
  cancel(): void {
    if (!this.running) return;
    this.running.ctl.abort();
    this.running = null;
    this.cancelled++;
  }

  /** run an effect (a tool call, a card) once for this turn key; later calls return the first result */
  private results = new Map<string, unknown>();
  once<R>(key: string, fn: () => R): R {
    if (this.done.has(key)) return this.results.get(key) as R;
    this.done.add(key);
    const v = fn();
    this.results.set(key, v);
    return v;
  }

  /** start the next turn clean */
  reset(): void {
    this.cancel();
    this.done.clear();
    this.results.clear();
    this.last = '';
    this.same = 0;
  }
}
