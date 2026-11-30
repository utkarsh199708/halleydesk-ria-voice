#!/usr/bin/env node
/* The LiveKit server for local runs and tests: fetch the release binary for this computer, and start
   it in development mode on this computer only.

     node tools/livekit/server.mjs fetch            download LiveKit server 1.11.0 into tools/livekit/bin/
     node tools/livekit/server.mjs start [--port 7880]
     node tools/livekit/server.mjs which            print the binary that start and the tests would use

   The binary is looked up in this order: the LIVEKIT_SERVER_BIN environment variable, then
   tools/livekit/bin/livekit-server (livekit-server.exe on Windows), then livekit-server on the PATH
   (LiveKit publishes no macOS build on GitHub; on a Mac, `brew install livekit` puts it on the PATH).

   Development mode uses the fixed keys devkey / secret and listens on 127.0.0.1 only. It is for a
   laptop demo and tests, never for a server other people can reach.

   Plain Node, no dependencies. The download uses curl when it is installed (it follows the proxy
   settings of the environment; Windows 10 and later ship curl.exe) and Node's own fetch otherwise. */
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const LIVEKIT_VERSION = '1.11.0';
export const DEV_API_KEY = 'devkey';
export const DEV_API_SECRET = 'secret';

const HERE = dirname(fileURLToPath(import.meta.url));
export const BIN_DIR = join(HERE, 'bin');
const EXE = process.platform === 'win32' ? 'livekit-server.exe' : 'livekit-server';

/** the release asset for this computer, or an explanation of why there is none */
export function releaseAsset(platform = process.platform, arch = process.arch) {
  const os = platform === 'win32' ? 'windows' : platform === 'darwin' ? 'darwin' : platform === 'linux' ? 'linux' : null;
  const cpu = arch === 'x64' ? 'amd64' : arch === 'arm64' ? 'arm64' : null;
  if (!os || !cpu) return { error: 'LiveKit publishes no server build for ' + platform + '/' + arch + '.' };
  const ext = os === 'windows' ? 'zip' : 'tar.gz';
  const name = 'livekit_' + LIVEKIT_VERSION + '_' + os + '_' + cpu + '.' + ext;
  const base = 'https://github.com/livekit/livekit/releases/download/v' + LIVEKIT_VERSION + '/';
  return { os, arch: cpu, ext, name, url: base + name, checksumsUrl: base + 'checksums.txt' };
}

function onPath(exe) {
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    const p = join(dir, exe);
    try { if (statSync(p).isFile()) return p; } catch { /* not in this folder */ }
  }
  return null;
}

/** the server binary to use, or null when there is none */
export function findServerBin() {
  const fromEnv = (process.env.LIVEKIT_SERVER_BIN ?? '').trim();
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  const local = join(BIN_DIR, EXE);
  if (existsSync(local)) return local;
  return onPath(EXE);
}

/** the version line the binary prints, or null when it does not run */
export function serverVersion(bin) {
  const r = spawnSync(bin, ['--version'], { encoding: 'utf8', timeout: 15_000, windowsHide: true });
  if (r.status !== 0) return null;
  return (r.stdout || r.stderr || '').trim() || null;
}

/* ---------- fetch ---------- */

function hasCurl() {
  const r = spawnSync('curl', ['--version'], { stdio: 'ignore', windowsHide: true });
  return r.status === 0;
}

/** download url to file; returns false on HTTP 404 so the caller can explain */
async function download(url, file) {
  if (hasCurl()) {
    const r = spawnSync('curl', ['-fL', '--retry', '3', '--silent', '--show-error', '-o', file, '-w', '%{http_code}', url], { encoding: 'utf8', windowsHide: true });
    if (r.status === 0) return true;
    if ((r.stdout ?? '').trim() === '404') return false;
    throw new Error('curl could not download ' + url + ': ' + (r.stderr || 'exit code ' + r.status).trim());
  }
  const res = await fetch(url, { redirect: 'follow' });
  if (res.status === 404) return false;
  if (!res.ok) throw new Error('Downloading ' + url + ' failed with HTTP ' + res.status + '.');
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  return true;
}

function sha256(file) { return createHash('sha256').update(readFileSync(file)).digest('hex'); }

function extract(archive, ext, into) {
  const r = ext === 'zip'
    ? spawnSync('powershell', ['-NoProfile', '-NonInteractive', '-Command',
      'Expand-Archive -LiteralPath $env:LK_ARCHIVE -DestinationPath $env:LK_DEST -Force'],
    { stdio: 'inherit', windowsHide: true, env: { ...process.env, LK_ARCHIVE: archive, LK_DEST: into } })
    : spawnSync('tar', ['-xzf', archive, '-C', into], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('Unpacking ' + archive + ' failed (' + (ext === 'zip' ? 'PowerShell Expand-Archive' : 'tar') + ' exit code ' + r.status + ').');
}

function findFile(dir, name) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isFile() && e.name === name) return p;
    if (e.isDirectory()) { const f = findFile(p, name); if (f) return f; }
  }
  return null;
}

/**
 * Whether a downloaded archive may be installed. `sums` is the text of the release's checksums.txt, or null when
 * it could not be fetched. Without `verify` (--no-verify) a missing list or entry is allowed with a warning; a
 * checksum that is listed and differs is refused either way.
 */
export function checkDownload({ sums, name, actual, verify }) {
  const line = sums === null ? undefined : sums.split(/\r?\n/).find((l) => l.trim().endsWith(' ' + name) || l.trim().endsWith(' *' + name));
  const expected = line ? line.trim().split(/\s+/)[0].toLowerCase() : null;
  if (expected && expected !== actual) {
    return { ok: false, message: 'The download does not match the published checksum (expected ' + expected + ', got ' + actual + '). Nothing was installed.' };
  }
  if (expected) return { ok: true, message: 'Checksum matches the published one (sha256 ' + actual + ').' };
  const why = sums === null ? 'The published checksum list could not be downloaded' : 'The published checksum list does not list ' + name;
  if (verify) return { ok: false, message: why + ', so the download could not be checked. Nothing was installed. Try again later, or run with --no-verify to install it unchecked (sha256 ' + actual + ').' };
  return { ok: true, message: why + '; installed without checking, because of --no-verify (sha256 ' + actual + ').' };
}

export async function fetchServer({ verify = true } = {}) {
  const asset = releaseAsset();
  if (asset.error) { console.error(asset.error); return 1; }
  mkdirSync(BIN_DIR, { recursive: true });
  const target = join(BIN_DIR, EXE);
  if (existsSync(target)) {
    const v = serverVersion(target);
    if (v && v.includes(LIVEKIT_VERSION)) { console.log('Already here: ' + target + ' (' + v + ').'); return 0; }
  }
  const work = join(BIN_DIR, '.fetch-' + randomBytes(4).toString('hex'));
  mkdirSync(work);
  try {
    const archive = join(work, asset.name);
    console.log('Downloading ' + asset.url);
    if (!(await download(asset.url, archive))) {
      console.error('There is no LiveKit server ' + LIVEKIT_VERSION + ' download for ' + asset.os + '/' + asset.arch + ' on GitHub.');
      if (asset.os === 'darwin') console.error('On a Mac, install it with Homebrew instead: brew install livekit. It is then found on the PATH; nothing else is needed.');
      return 1;
    }
    const sumsFile = join(work, 'checksums.txt');
    let sums = null;
    try {
      if (await download(asset.checksumsUrl, sumsFile)) sums = readFileSync(sumsFile, 'utf8');
    } catch (e) { console.warn('The checksum list could not be downloaded (' + e.message + ').'); }
    const verdict = checkDownload({ sums, name: asset.name, actual: sha256(archive), verify });
    if (!verdict.ok) { console.error(verdict.message); return 1; }
    (verify ? console.log : console.warn)(verdict.message);
    const out = join(work, 'unpacked');
    mkdirSync(out);
    extract(archive, asset.ext, out);
    const found = findFile(out, EXE);
    if (!found) throw new Error('The archive has no ' + EXE + ' in it.');
    rmSync(target, { force: true });
    renameSync(found, target);
    if (process.platform !== 'win32') chmodSync(target, 0o755);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
  const v = serverVersion(target);
  if (!v) { console.error(target + ' was installed but does not run on this computer.'); return 1; }
  console.log('Installed ' + target + ' (' + v + ').');
  return 0;
}

/* ---------- start ---------- */

function portFree(port, host) {
  return new Promise((resolve) => {
    const s = createServer();
    s.once('error', () => resolve(false));
    s.listen(port, host, () => s.close(() => resolve(true)));
  });
}

export async function startDev(port) {
  const bin = findServerBin();
  if (!bin) {
    console.error('No LiveKit server found. Run: npm run livekit:fetch' + (process.platform === 'darwin' ? ' (on a Mac: brew install livekit)' : '') + ', or set LIVEKIT_SERVER_BIN to its path.');
    return 1;
  }
  const host = '127.0.0.1';
  // dev mode takes the next two ports for media (TCP port+1, UDP port+2)
  for (const p of [port, port + 1]) {
    if (!(await portFree(p, host))) {
      console.error('Port ' + p + ' on ' + host + ' is in use. If a LiveKit server is already running there, use it; otherwise pick another port with --port.');
      return 1;
    }
  }
  const config = 'port: ' + port + '\nrtc:\n  tcp_port: ' + (port + 1) + '\n  udp_port: ' + (port + 2) + '\n';
  const url = 'ws://' + host + ':' + port;
  console.log('LiveKit server ' + (serverVersion(bin) ?? bin) + ', development mode, this computer only.');
  console.log('  URL ' + url + '   key ' + DEV_API_KEY + '   secret ' + DEV_API_SECRET);
  console.log('  For .env:  LIVEKIT_URL=' + url + '  LIVEKIT_API_KEY=' + DEV_API_KEY + '  LIVEKIT_API_SECRET=' + DEV_API_SECRET);
  console.log('  Press Ctrl+C to stop.\n');
  const child = spawn(bin, ['--dev', '--bind', host, '--node-ip', host, '--config-body', config], { stdio: 'inherit', windowsHide: true });
  const stop = () => { if (child.exitCode === null) child.kill('SIGTERM'); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  return await new Promise((resolve) => {
    child.on('error', (e) => { console.error('The LiveKit server did not start: ' + e.message); resolve(1); });
    child.on('exit', (code, signal) => resolve(signal ? 0 : code ?? 0));
  });
}

/* ---------- command line ---------- */

async function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'fetch') {
    const unknown = rest.filter((a) => a !== '--no-verify');
    if (unknown.length) { console.error('fetch takes only --no-verify (install even when the published checksum cannot be checked).'); return 2; }
    return fetchServer({ verify: !rest.includes('--no-verify') });
  }
  if (cmd === 'which') {
    const bin = findServerBin();
    if (!bin) { console.error('No LiveKit server found.'); return 1; }
    console.log(bin + '  (' + (serverVersion(bin) ?? 'does not run') + ')');
    return 0;
  }
  if (cmd === 'start') {
    let port = 7880;
    const i = rest.indexOf('--port');
    if (i >= 0) port = Number(rest[i + 1]);
    if (!Number.isInteger(port) || port < 1 || port > 65533) { console.error('--port takes a port number, for example 7880.'); return 2; }
    return startDev(port);
  }
  console.error('Usage: node tools/livekit/server.mjs fetch [--no-verify] | start [--port 7880] | which');
  return 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e instanceof Error ? e.message : String(e)); process.exitCode = 1; });
}
