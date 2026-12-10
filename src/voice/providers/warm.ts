/* Warm provider connections (RR-287). The first request to a provider pays for DNS, TCP and TLS.
   A warm-up request made before the call (at start-up, and again when a call is dialled after the
   connection sat idle) moves that cost out of the first turn. Node's fetch keeps connections
   alive and reuses them, so one cheap request per provider is enough; no pooling code is needed
   here. The recogniser's own socket is opened per call at answer and logged when ready. */
import type { Clock } from '../runtime/clock.js';
import type { VoiceLog } from '../runtime/log.js';
import { errorText } from '../runtime/log.js';

export interface Warmable {
  readonly name: string;
  /** open the connection with a request that costs nothing and says nothing about a call */
  warm(): Promise<void>;
}

export class WarmPool {
  private last = new Map<string, number>();
  private inFlight = new Map<string, Promise<void>>();

  constructor(private o: { parts: Warmable[]; clock: Clock; log?: VoiceLog; idleMs?: number }) {}

  /** longest a connection is trusted to stay open without use; most servers close idle
      connections within a few minutes, so this is under that */
  private get idleMs(): number { return this.o.idleMs ?? 4 * 60_000; }

  /** warm every part that was never warmed or has been idle too long; resolves when all are done */
  ensure(reason: string): Promise<void> {
    const now = this.o.clock.now();
    return Promise.all(this.o.parts.map((p) => {
      const at = this.last.get(p.name);
      if (at !== undefined && now - at < this.idleMs) return Promise.resolve();
      const running = this.inFlight.get(p.name);
      if (running) return running;
      const run = this.warmOne(p, at === undefined ? reason : 'idle').finally(() => this.inFlight.delete(p.name));
      this.inFlight.set(p.name, run);
      return run;
    })).then(() => undefined);
  }

  /** a real request just used this part, so its connection counts as warm */
  touch(name: string): void { this.last.set(name, this.o.clock.now()); }

  private async warmOne(p: Warmable, reason: string): Promise<void> {
    const t0 = this.o.clock.now();
    try {
      await p.warm();
      this.last.set(p.name, this.o.clock.now());
      this.o.log?.info({ provider: p.name, reason, ms: this.o.clock.now() - t0 }, 'provider connection warm');
    } catch (e) {
      this.o.log?.warn({ provider: p.name, reason, err: errorText(e) }, 'provider connection could not be warmed; the first request will open it');
    }
  }
}

/** a GET to the provider's address that carries no call data; only the connection matters, so
    any HTTP answer (even 401 or 404) counts as warm */
export async function warmHttp(url: string, fetchFn: typeof globalThis.fetch = globalThis.fetch, timeoutMs = 5000): Promise<void> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { method: 'HEAD', signal: ctl.signal });
    await res.body?.cancel().catch(() => undefined);
  } finally {
    clearTimeout(timer);
  }
}
