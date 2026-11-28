/* Test doubles for carrier adapters: a WebSocket the test drives, and a fetch that records
   requests and answers from a list. */
import type { WebSocketLike } from '../contracts.js';
import type { FetchFn } from './types.js';

export class FakeSocket implements WebSocketLike {
  readonly sent: Record<string, unknown>[] = [];
  closedWith: number | null = null;
  private cbs: { message: ((d: Buffer | string) => void)[]; close: (() => void)[]; error: ((e: Error) => void)[] } = { message: [], close: [], error: [] };
  /** answer each mark we are sent, as the carrier does once the audio has played */
  echoMarks: ((m: Record<string, unknown>) => Record<string, unknown> | null) | null = null;

  on(event: 'message', cb: (data: Buffer | string, isBinary?: boolean) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: Error) => void): void;
  on(event: 'message' | 'close' | 'error', cb: ((d: Buffer | string) => void) | (() => void) | ((e: Error) => void)): void {
    (this.cbs[event] as unknown[]).push(cb);
  }

  send(data: string | Buffer): void {
    const m = JSON.parse(String(data)) as Record<string, unknown>;
    this.sent.push(m);
    const echo = this.echoMarks?.(m);
    if (echo) queueMicrotask(() => this.emit(echo));
  }

  close(code?: number): void {
    if (this.closedWith !== null) return;
    this.closedWith = code ?? 1000;
    for (const cb of this.cbs.close) cb();
  }

  /** a message from the carrier */
  emit(msg: Record<string, unknown>): void {
    for (const cb of this.cbs.message) cb(Buffer.from(JSON.stringify(msg)));
  }

  /** the carrier hangs up */
  farClose(): void { this.close(1000); }

  events(name: string): Record<string, unknown>[] { return this.sent.filter((m) => m.event === name); }
}

export interface Recorded { url: string; method: string; headers: Record<string, string>; body?: string }

export function fakeFetch(replies: { status?: number; body: string }[] | ((r: Recorded) => { status?: number; body: string })) {
  const requests: Recorded[] = [];
  const fn: FetchFn = async (url, init) => {
    const r: Recorded = { url, method: init.method, headers: init.headers, ...(init.body !== undefined ? { body: init.body } : {}) };
    requests.push(r);
    const rep = typeof replies === 'function' ? replies(r) : (replies.shift() ?? { status: 200, body: '{}' });
    const status = rep.status ?? 200;
    return { status, ok: status >= 200 && status < 300, text: async () => rep.body };
  };
  return { fn, requests };
}
