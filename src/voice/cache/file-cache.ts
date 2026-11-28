/* Audio cache in a directory on disk.

   - File names come from a hash of the key only (no policy number, no text in a file name).
   - Writes are atomic: data goes to a temporary file that is renamed into place, so a reader
     never sees half a clip and a crash leaves at most a stray temporary file.
   - A small JSON index records each clip's scope, language and characters, so everything of
     one policy can be deleted (retention, or the customer asked to be forgotten). The index is
     rewritten atomically after each change, one change at a time. A clip on disk that is not
     in the index (the process stopped between the two writes) is still served; removeScope
     cannot see it, so `put` writes the index before the clip for personal scopes. */
import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { LangCode } from '../../core/kernel.js';
import type { AudioCache } from '../contracts.js';
import { validScope } from './key.js';

interface IndexEntry { scope: string; lang: LangCode; chars: number; bytes: number }
interface IndexFile { version: 1; entries: Record<string, IndexEntry> }

const INDEX = 'index.json';

export class FileAudioCache implements AudioCache {
  private index: IndexFile | undefined;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {
    if (!dir) throw new RangeError('audio cache directory is required');
  }

  private fileFor(key: string): string {
    if (!key) throw new RangeError('audio cache key is empty');
    return createHash('sha256').update(key, 'utf8').digest('hex') + '.audio';
  }

  /** run index changes one at a time */
  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  private async load(): Promise<IndexFile> {
    if (this.index) return this.index;
    await mkdir(this.dir, { recursive: true });
    try {
      const raw = JSON.parse(await readFile(join(this.dir, INDEX), 'utf8')) as unknown;
      if (raw && typeof raw === 'object' && (raw as IndexFile).version === 1 && typeof (raw as IndexFile).entries === 'object') {
        this.index = raw as IndexFile;
      } else {
        this.index = { version: 1, entries: {} };
      }
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT' && !(e instanceof SyntaxError)) throw e;
      this.index = { version: 1, entries: {} };
    }
    return this.index;
  }

  private async atomicWrite(name: string, data: Buffer | string): Promise<void> {
    const tmp = join(this.dir, '.' + name + '.' + randomBytes(6).toString('hex') + '.tmp');
    await writeFile(tmp, data);
    await rename(tmp, join(this.dir, name));
  }

  private saveIndex(idx: IndexFile): Promise<void> {
    return this.atomicWrite(INDEX, JSON.stringify(idx));
  }

  async get(key: string): Promise<Buffer | undefined> {
    const name = this.fileFor(key);
    try {
      return await readFile(join(this.dir, name));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw e;
    }
  }

  async put(key: string, audio: Buffer, meta: { scope: string; lang: LangCode; chars: number }): Promise<void> {
    if (!validScope(meta.scope)) throw new RangeError('audio cache scope must be "shared" or "policy:<number>"');
    const name = this.fileFor(key);
    await this.serial(async () => {
      const idx = await this.load();
      idx.entries[name] = { scope: meta.scope, lang: meta.lang, chars: meta.chars, bytes: audio.length };
      // index first: a personal clip is never on disk without a record that lets it be deleted
      await this.saveIndex(idx);
      await this.atomicWrite(name, audio);
    });
  }

  async removeScope(scope: string): Promise<number> {
    return this.serial(async () => {
      const idx = await this.load();
      const names = Object.entries(idx.entries).filter(([, e]) => e.scope === scope).map(([n]) => n);
      for (const n of names) {
        await rm(join(this.dir, n), { force: true });
        delete idx.entries[n];
      }
      if (names.length) await this.saveIndex(idx);
      return names.length;
    });
  }

  /** counts per scope kind, for the operator screen */
  async stats(): Promise<{ clips: number; bytes: number; shared: number; personal: number }> {
    const idx = await this.serial(() => this.load());
    let bytes = 0, shared = 0, personal = 0;
    for (const e of Object.values(idx.entries)) { bytes += e.bytes; if (e.scope === 'shared') shared++; else personal++; }
    return { clips: shared + personal, bytes, shared, personal };
  }
}
