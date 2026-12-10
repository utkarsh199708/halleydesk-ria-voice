/* tools/livekit/server.mjs without a network or a server: which release fits which computer, and where the
   binary is looked for. Runs in every test run. */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { spawnSync } from 'node:child_process';
import { checkDownload, findServerBin, LIVEKIT_VERSION, releaseAsset } from '../../tools/livekit/server.mjs';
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

  it('installs a download only when the published checksum matches, unless --no-verify is given', () => {
    const name = 'livekit_1.11.0_linux_amd64.tar.gz';
    const good = 'a'.repeat(64);
    const sums = 'b'.repeat(64) + '  livekit_1.11.0_linux_arm64.tar.gz\n' + good + '  ' + name + '\n';
    expect(checkDownload({ sums, name, actual: good, verify: true })).toEqual({ ok: true, message: 'Checksum matches the published one (sha256 ' + good + ').' });
    // a listed checksum that differs is refused, with or without --no-verify
    for (const verify of [true, false]) {
      const r = checkDownload({ sums, name, actual: 'c'.repeat(64), verify });
      expect(r.ok).toBe(false);
      expect(r.message).toMatch(/does not match the published checksum.*Nothing was installed/);
    }
    // no list, or no entry for this archive: refused, and the message names --no-verify
    const noList = checkDownload({ sums: null, name, actual: good, verify: true });
    expect(noList.ok).toBe(false);
    expect(noList.message).toMatch(/^The published checksum list could not be downloaded, so the download could not be checked\. Nothing was installed\. .*--no-verify/);
    const notListed = checkDownload({ sums: 'b'.repeat(64) + '  other.tar.gz\n', name, actual: good, verify: true });
    expect(notListed.ok).toBe(false);
    expect(notListed.message).toMatch(/does not list livekit_1\.11\.0_linux_amd64\.tar\.gz/);
    // with --no-verify both are installed, saying so
    expect(checkDownload({ sums: null, name, actual: good, verify: false })).toMatchObject({ ok: true, message: expect.stringMatching(/installed without checking, because of --no-verify/) });
    expect(checkDownload({ sums: '', name, actual: good, verify: false }).ok).toBe(true);
  });

  it('fetch accepts only --no-verify', () => {
    const r = spawnSync(process.execPath, ['tools/livekit/server.mjs', 'fetch', '--skip-checks'], { encoding: 'utf8' });
    expect(r.status).toBe(2);
    expect(r.stderr).toMatch(/fetch takes only --no-verify/);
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
