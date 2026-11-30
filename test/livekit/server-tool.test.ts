/* tools/livekit/server.mjs without a network or a server: which release fits which computer, and where the
   binary is looked for. Runs in every test run. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findServerBin, LIVEKIT_VERSION, releaseAsset } from '../../tools/livekit/server.mjs';
import { hasLiveKitServer } from './harness.js';

const BASE = 'https://github.com/livekit/livekit/releases/download/v1.11.0/';

describe('the LiveKit server tool', () => {
  const saved = process.env.LIVEKIT_SERVER_BIN;
  afterEach(() => {
    if (saved === undefined) delete process.env.LIVEKIT_SERVER_BIN;
    else process.env.LIVEKIT_SERVER_BIN = saved;
  });

  it('picks the 1.11.0 release asset for each supported computer', () => {
    expect(LIVEKIT_VERSION).toBe('1.11.0');
    expect(releaseAsset('linux', 'x64')).toMatchObject({ url: BASE + 'livekit_1.11.0_linux_amd64.tar.gz', ext: 'tar.gz' });
    expect(releaseAsset('linux', 'arm64')).toMatchObject({ url: BASE + 'livekit_1.11.0_linux_arm64.tar.gz' });
    expect(releaseAsset('win32', 'x64')).toMatchObject({ url: BASE + 'livekit_1.11.0_windows_amd64.zip', ext: 'zip' });
    expect(releaseAsset('win32', 'arm64')).toMatchObject({ url: BASE + 'livekit_1.11.0_windows_arm64.zip' });
    expect(releaseAsset('darwin', 'arm64')).toMatchObject({ url: BASE + 'livekit_1.11.0_darwin_arm64.tar.gz' });
    expect(releaseAsset('linux', 'x64')).toMatchObject({ checksumsUrl: BASE + 'checksums.txt' });
  });

  it('says plainly when there is no build for a computer', () => {
    expect(releaseAsset('freebsd', 'x64')).toEqual({ error: 'LiveKit publishes no server build for freebsd/x64.' });
    expect(releaseAsset('linux', 'ia32').error).toMatch(/no server build/);
  });

  it('uses LIVEKIT_SERVER_BIN when set, and finds nothing when it names a missing file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lk-bin-'));
    try {
      const bin = join(dir, 'my-livekit-server');
      writeFileSync(bin, '');
      process.env.LIVEKIT_SERVER_BIN = bin;
      expect(findServerBin()).toBe(bin);
      process.env.LIVEKIT_SERVER_BIN = join(dir, 'missing');
      expect(findServerBin()).toBeNull();
      // the LiveKit tests skip in that case instead of failing
      expect(hasLiveKitServer()).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
