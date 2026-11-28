/* The web app is served by @fastify/static. The version must be the fixed line the security review named (10.1.12 or
   later: path traversal and route-guard bypass advisories), and the upgrade must still serve the app as before. */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, gzipSync, brotliDecompressSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createAuth } from '../../src/server/auth/index.js';
import { createBus } from '../../src/server/bus.js';
import { createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { createRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { engines, FIXED_NOW, TEST_KEY, testCommands, testConfig, testRules } from './helpers.js';

const atLeast = (v: string, min: [number, number, number]): boolean => {
  const p = v.split('.').map((x) => parseInt(x, 10));
  for (let i = 0; i < 3; i++) { if ((p[i] ?? 0) !== min[i]) return (p[i] ?? 0) > min[i]!; }
  return true;
};

describe('@fastify/static', () => {
  it('is 10.1.12 or later', () => {
    const v = (createRequire(import.meta.url)('@fastify/static/package.json') as { version: string }).version;
    expect(atLeast(v, [10, 1, 12]), v).toBe(true);
  });

  let dir = '';
  let db: PlatformDb;
  let app: FastifyInstance;
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'hd-web-'));
    await mkdir(join(dir, 'web', 'js'), { recursive: true });
    await writeFile(join(dir, 'web', 'index.html'), '<!doctype html><title>app</title>');
    await writeFile(join(dir, 'web', 'js', 'app.js'), 'console.log(1)');
    await writeFile(join(dir, 'web', 'app.js'), 'console.log(2)');
    await writeFile(join(dir, 'web', 'app.js.br'), brotliCompressSync(Buffer.from('console.log(2)')));
    await writeFile(join(dir, 'web', 'app.js.gz'), gzipSync(Buffer.from('console.log(2)')));
    await writeFile(join(dir, 'secret.txt'), 'outside the web root');
    db = await engines[0]!.open();
    const bus = createBus();
    const runner = createRunner({ db, commands: testCommands, bus, now: () => FIXED_NOW, defaultRules: testRules });
    app = await createApp({
      config: testConfig(), db, runner, vault: createVault(db, TEST_KEY), bus, auth: createAuth({ db, now: () => new Date(), record: runner.record }),
      composition: { commands: testCommands, exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
      logger: createLogger('error', { write: () => {} }), webRoot: join(dir, 'web'), now: () => FIXED_NOW,
    });
  });
  afterAll(async () => { await app.close(); await db.close(); await rm(dir, { recursive: true, force: true }); });

  it('serves the app and its files with the same cache headers', async () => {
    const home = await app.inject({ method: 'GET', url: '/' });
    expect(home.statusCode).toBe(200);
    expect(home.body).toContain('<title>app</title>');
    expect(home.headers['cache-control']).toBe('no-cache');
    const js = await app.inject({ method: 'GET', url: '/js/app.js' });
    expect([js.statusCode, js.headers['cache-control']]).toEqual([200, 'public, max-age=3600']);
  });

  it('sends the file compressed at build time to a browser that accepts it, and keeps a hashed copy for a year', async () => {
    const br = await app.inject({ method: 'GET', url: '/app.js?v=0123456789ab', headers: { 'accept-encoding': 'gzip, br' } });
    expect(br.headers['content-encoding']).toBe('br');
    expect(brotliDecompressSync(br.rawPayload).toString()).toBe('console.log(2)');
    expect(br.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    const plain = await app.inject({ method: 'GET', url: '/app.js' });
    expect([plain.body, plain.headers['content-encoding'], plain.headers['cache-control']]).toEqual(['console.log(2)', undefined, 'public, max-age=3600']);
    const home = await app.inject({ method: 'GET', url: '/' });
    expect(home.headers.etag).toBeTruthy();
    const again = await app.inject({ method: 'GET', url: '/', headers: { 'if-none-match': String(home.headers.etag) } });
    expect(again.statusCode).toBe(304);
  });

  it('never serves a file outside the web root, however the path is written', async () => {
    for (const url of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/js/..%2f..%2fsecret.txt', '/js%2f..%2f..%2fsecret.txt', '/%2e%2e%5csecret.txt']) {
      const r = await app.inject({ method: 'GET', url });
      expect(r.body, url).not.toContain('outside the web root');
    }
  });
});
