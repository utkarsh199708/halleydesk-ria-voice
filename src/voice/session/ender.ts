/* One place that knows whether the call has ended and why. Every wait in the session races
   against it, so a hang-up, a stop or a time limit ends the turn loop wherever it is. */

export type EndReason =
  | { kind: 'customer_hangup' }
  | { kind: 'stream_closed' }
  | { kind: 'operator' }
  | { kind: 'shutdown' }
  | { kind: 'time_limit' }
  | { kind: 'machine' };

export class CallEnded extends Error {
  constructor(public reason: EndReason) { super('call ended: ' + reason.kind); this.name = 'CallEnded'; }
}

export class Ender {
  private reasonValue: EndReason | null = null;
  private rejectAll!: (e: CallEnded) => void;
  /** rejects once the call has ended; never resolves */
  readonly ended: Promise<never>;
  private listeners: ((r: EndReason) => void)[] = [];

  constructor() {
    this.ended = new Promise<never>((_, reject) => { this.rejectAll = reject; });
    // the session may finish without anyone racing against this promise
    this.ended.catch(() => undefined);
  }

  get reason(): EndReason | null { return this.reasonValue; }

  /** the first reason wins; later calls are ignored */
  end(reason: EndReason): void {
    if (this.reasonValue) return;
    this.reasonValue = reason;
    this.rejectAll(new CallEnded(reason));
    for (const l of this.listeners) l(reason);
  }

  onEnd(cb: (r: EndReason) => void): void {
    if (this.reasonValue) cb(this.reasonValue);
    else this.listeners.push(cb);
  }

  /** wait for p unless the call ends first */
  race<T>(p: Promise<T>): Promise<T> {
    if (this.reasonValue) return Promise.reject(new CallEnded(this.reasonValue));
    return Promise.race([p, this.ended]);
  }
}
