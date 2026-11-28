/* In-memory audio cache for tests and the simulator. */
import type { LangCode } from '../../core/kernel.js';
import type { AudioCache } from '../contracts.js';
import { validScope } from './key.js';

interface Entry { audio: Buffer; scope: string; lang: LangCode; chars: number }

export class MemoryAudioCache implements AudioCache {
  private readonly entries = new Map<string, Entry>();

  async get(key: string): Promise<Buffer | undefined> {
    const e = this.entries.get(key);
    return e ? Buffer.from(e.audio) : undefined;
  }

  async put(key: string, audio: Buffer, meta: { scope: string; lang: LangCode; chars: number }): Promise<void> {
    if (!validScope(meta.scope)) throw new RangeError('audio cache scope must be "shared" or "policy:<number>"');
    this.entries.set(key, { audio: Buffer.from(audio), scope: meta.scope, lang: meta.lang, chars: meta.chars });
  }

  async removeScope(scope: string): Promise<number> {
    let n = 0;
    for (const [k, e] of this.entries) if (e.scope === scope) { this.entries.delete(k); n++; }
    return n;
  }

  get size(): number { return this.entries.size; }

  scopeOf(key: string): string | undefined { return this.entries.get(key)?.scope; }
}
