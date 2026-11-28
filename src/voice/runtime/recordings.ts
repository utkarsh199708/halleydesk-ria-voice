/* Where call recordings go: a folder under the server's data directory. */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { SaveRecording } from '../session/recorder.js';

/** saves each recording as <dir>/<callId>.wav and returns 'recordings/<callId>.wav' */
export function fileRecordings(dataDir: string): SaveRecording {
  const dir = join(dataDir, 'recordings');
  return async (name, wav) => {
    if (!/^[\w.-]+$/.test(name)) throw new Error('recording name not allowed');
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, name), wav);
    return 'recordings/' + name;
  };
}
