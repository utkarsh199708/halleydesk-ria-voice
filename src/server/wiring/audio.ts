/* One audio cache per directory in this process. The file cache keeps its index in memory and rewrites it after
   each change, so the voice runtime, the retention rule and an erasure must use the same instance: a second
   instance would not see the first one's changes and could write removed entries back into the index. */
import { join } from 'node:path';
import { FileAudioCache } from '../../voice/cache/index.js';

const caches = new Map<string, FileAudioCache>();

/** the audio cache under DATA_DIR/audio */
export function audioCacheFor(dataDir: string): FileAudioCache {
  const dir = join(dataDir, 'audio');
  let c = caches.get(dir);
  if (!c) { c = new FileAudioCache(dir); caches.set(dir, c); }
  return c;
}
