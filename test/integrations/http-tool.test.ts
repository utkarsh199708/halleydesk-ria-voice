import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { checkArgs, createHttpExecutor, MAX_RESPONSE_BYTES, pinnedFetch } from '../../src/server/integrations/http-tool.js';
import { connection, executorWith, fakeOpen, json, memoryLog } from './helpers.js';

const PRIVATE = 'This address is on a private network and cannot be called.';

describe('API connection requests: where they may go', () => {
  it.each([
    ['10.0.0.5'], ['172.16.4.4'], ['192.168.1.20'], ['127.0.0.1'], ['169.254.169.254'], ['100.64.1.1'], ['224.0.0.9'],
    ['::1'], ['fd12:3456::1'], ['fe80::2'], ['::ffff:127.0.0.1'], ['::ffff:169.254.169.254'],
  ])('refuses a host name that resolves to %s, without sending anything', async (addr) => {
    const { ex, seen, log } = executorWith(() => json({}), { resolveHost: async () => [addr] });
    const r = await ex.run(connection(), { policy_no: 'P1' });
    expect(r).toMatchObject({ ok: false, status: null, detail: PRIVATE, refused: true });
    expect(seen).toHaveLength(0);
    expect(log.lines.some((l) => l.level === 'warn' && (l.o as { host?: string }).host === 'api.example.in')).toBe(true);
  });

  it('refuses when any one of the resolved addresses is private', async () => {
    const { ex, seen } = executorWith(() => json({}), { resolveHost: async () => ['93.184.216.34', '10.0.0.1'] });
    expect((await ex.run(connection(), { policy_no: 'P1' })).detail).toBe(PRIVATE);
    expect(seen).toHaveLength(0);
  });

  it.each([
    ['https://169.254.169.254/latest/meta-data/'], ['https://127.0.0.1/x'], ['https://[::1]/x'], ['https://[::ffff:7f00:1]/x'],
    ['https://[fd00:ec2::254]/x'], ['https://2130706433/x'], ['https://0x7f.0.0.1/x'], ['https://10.1.1.1:8443/x'],
  ])('refuses the literal address %s without resolving it', async (url) => {
    let resolved = false;
    const { ex, seen } = executorWith(() => json({}), { resolveHost: async () => { resolved = true; return ['93.184.216.34']; } });
    const r = await ex.run(connection({ url }), { policy_no: 'P1' });
    expect(r.detail).toBe(PRIVATE);
    expect(resolved).toBe(false);
    expect(seen).toHaveLength(0);
  });

  it('outside demo mode, refuses http and anything but http(s)', async () => {
    const { ex, seen } = executorWith(() => json({}));
    expect((await ex.run(connection({ url: 'http://api.example.in/p' }), { policy_no: 'P1' })).detail).toMatch(/Only https addresses/);
    expect((await ex.run(connection({ url: 'ftp://api.example.in/p' }), { policy_no: 'P1' })).detail).toBe('Only http and https addresses can be called.');
    expect((await ex.run(connection({ url: 'https://user:pw@api.example.in/p' }), { policy_no: 'P1' })).detail).toMatch(/not in the address/);
    expect(seen).toHaveLength(0);
  });

  it('in demo mode, allows http to a public address', async () => {
    const { ex, seen } = executorWith(() => json({ ok: 1 }), { demo: true });
    expect((await ex.run(connection({ url: 'http://api.example.in/p' }), { policy_no: 'P1' })).ok).toBe(true);
    expect(seen).toHaveLength(1);
  });

  it('does not follow a redirect: a 3xx is reported', async () => {
    const { ex, seen } = executorWith(() => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }));
    const r = await ex.run(connection(), { policy_no: 'P1' });
    expect(r).toMatchObject({ ok: false, status: 302 });
    expect(r.detail).toMatch(/^Answered 302: .*not followed/);
    expect(seen).toHaveLength(1);
  });

  it('asks fetch not to follow redirects', async () => {
    let redirect: RequestInit['redirect'];
    const ex = createHttpExecutor({
      openSecret: fakeOpen, demo: false, resolveHost: async () => ['93.184.216.34'], log: memoryLog().log,
      fetchImpl: (async (_u: unknown, init?: RequestInit) => { redirect = init?.redirect; return json({}); }) as typeof fetch,
    });
    await ex.run(connection(), { policy_no: 'P1' });
    expect(redirect).toBe('manual');
  });

  it('in demo mode, sends the sample endpoint on localhost to the server itself, and nowhere else', async () => {
    const { ex, seen } = executorWith(() => json({ policy: {} }), { demo: true, selfBase: 'http://127.0.0.1:9999', resolveHost: async () => ['127.0.0.1'] });
    const r = await ex.run(connection({ url: 'http://localhost:8080/api/sample/policy-lookup' }), { policy_no: 'P1' });
    expect(r.ok).toBe(true);
    expect(seen[0]!.url).toBe('http://127.0.0.1:9999/api/sample/policy-lookup?policy_no=P1');
    // another path on localhost is still refused
    expect((await ex.run(connection({ url: 'http://localhost:8080/api/state' }), { policy_no: 'P1' })).detail).toBe(PRIVATE);
  });

  it('outside demo mode, the sample endpoint on localhost is refused like any local address', async () => {
    const { ex, seen } = executorWith(() => json({}), { demo: false, selfBase: 'http://127.0.0.1:9999', resolveHost: async () => ['127.0.0.1', '::1'] });
    expect((await ex.run(connection({ url: 'https://localhost/api/sample/policy-lookup' }), { policy_no: 'P1' })).detail).toBe(PRIVATE);
    expect((await ex.run(connection({ url: 'https://127.0.0.1/api/sample/policy-lookup' }), { policy_no: 'P1' })).detail).toBe(PRIVATE);
    expect(seen).toHaveLength(0);
  });

  it('refuses header injection and headers the request owns', async () => {
    const { ex, seen } = executorWith(() => json({}));
    expect((await ex.run(connection({ headers: { 'X-Team': 'a\r\nX-Evil: 1' } }), { policy_no: 'P1' })).detail).toMatch(/line break/);
    expect((await ex.run(connection({ headers: { 'Bad Name': 'x' } }), { policy_no: 'P1' })).detail).toMatch(/not valid/);
    expect((await ex.run(connection({ headers: { Host: 'internal' } }), { policy_no: 'P1' })).detail).toMatch(/set by the server/);
    expect((await ex.run(connection({ auth: { type: 'bearer', headerName: '' }, secretSealed: 'sealed:abc\ndef' }), { policy_no: 'P1' })).detail).toMatch(/key contains a line break/);
    expect(seen).toHaveLength(0);
  });
});

describe('API connection requests: what is sent', () => {
  it('GET puts the arguments in the query string; only declared parameters are sent', async () => {
    const { ex, seen } = executorWith(() => json({ ok: true }));
    await ex.run(connection({ url: 'https://api.example.in/p?v=2' }), { policy_no: 'MOT 1/2', extra: 'not sent' });
    expect(seen[0]!.url).toBe('https://api.example.in/p?v=2&policy_no=MOT+1%2F2');
    expect(seen[0]!.body).toBeUndefined();
  });

  it('POST sends JSON with the checked values', async () => {
    const { ex, seen } = executorWith(() => json({ ok: true }));
    const conn = connection({
      method: 'POST', params: [
        { key: 'policy_no', type: 'string', required: true, description: '' },
        { key: 'year', type: 'number', required: false, description: '' },
        { key: 'renew', type: 'boolean', required: false, description: '' },
      ],
    });
    await ex.run(conn, { policy_no: 'P1', year: '2026', renew: 'yes' });
    expect(JSON.parse(seen[0]!.body!)).toEqual({ policy_no: 'P1', year: 2026, renew: true });
    expect(seen[0]!.headers['content-type']).toBe('application/json');
  });

  it('checks types and required values before sending', () => {
    const params = [
      { key: 'policy_no', type: 'string' as const, required: true, description: '' },
      { key: 'n', type: 'number' as const, required: false, description: '' },
      { key: 'b', type: 'boolean' as const, required: false, description: '' },
    ];
    expect(checkArgs(params, {})).toEqual({ ok: false, detail: 'The value "policy_no" is required.' });
    expect(checkArgs(params, { policy_no: { x: 1 } })).toEqual({ ok: false, detail: 'The value "policy_no" must be text.' });
    expect(checkArgs(params, { policy_no: 'a', n: 'many' })).toEqual({ ok: false, detail: 'The value "n" must be a number.' });
    expect(checkArgs(params, { policy_no: 'a', b: 'maybe' })).toEqual({ ok: false, detail: 'The value "b" must be true or false.' });
    expect(checkArgs(params, { policy_no: 7, n: 2.5, b: false })).toEqual({ ok: true, values: { policy_no: '7', n: 2.5, b: false } });
  });

  it('a missing required value is refused without a request', async () => {
    const { ex, seen } = executorWith(() => json({}));
    expect(await ex.run(connection(), {})).toMatchObject({ ok: false, refused: true, detail: 'The value "policy_no" is required.' });
    expect(seen).toHaveLength(0);
  });

  it('sends the key as bearer, a named header or basic, and the non-secret headers', async () => {
    const { ex, seen } = executorWith(() => json({}));
    await ex.run(connection({ auth: { type: 'bearer', headerName: '' }, secretSealed: 'sealed:tok-1', headers: { 'X-Team': 'renewals' } }), { policy_no: 'P' });
    await ex.run(connection({ auth: { type: 'header', headerName: 'api-subscription-key' }, secretSealed: 'sealed:k-2' }), { policy_no: 'P' });
    await ex.run(connection({ auth: { type: 'basic', headerName: '' }, secretSealed: 'sealed:user:pass' }), { policy_no: 'P' });
    await ex.run(connection({ auth: { type: 'bearer', headerName: '' }, secretSealed: 'sealed:old' }), { policy_no: 'P' }, { plainSecret: 'typed-now' });
    expect(seen[0]!.headers.authorization).toBe('Bearer tok-1');
    expect(seen[0]!.headers['x-team']).toBe('renewals');
    expect(seen[1]!.headers['api-subscription-key']).toBe('k-2');
    expect(seen[1]!.headers.authorization).toBeUndefined();
    expect(seen[2]!.headers.authorization).toBe('Basic ' + Buffer.from('user:pass').toString('base64'));
    expect(seen[3]!.headers.authorization).toBe('Bearer typed-now');
  });

  it('says plainly when the key is missing or cannot be opened', async () => {
    const { ex, seen } = executorWith(() => json({}));
    expect((await ex.run(connection({ auth: { type: 'bearer', headerName: '' } }), { policy_no: 'P' })).detail).toMatch(/^No key is saved/);
    expect((await ex.run(connection({ auth: { type: 'bearer', headerName: '' }, secretSealed: 'v1.garbage' }), { policy_no: 'P' })).detail).toMatch(/could not be opened/);
    expect(seen).toHaveLength(0);
  });

  it('never logs the key, the path, the query or the answer', async () => {
    const { ex, log } = executorWith(() => json({ name: 'Ravi Kumar', secret: 'answer-secret' }));
    await ex.run(connection({ url: 'https://api.example.in/customers/lookup', auth: { type: 'bearer', headerName: '' }, secretSealed: 'sealed:tok-SECRET' }), { policy_no: 'POL-123' });
    const text = log.text();
    expect(text).toContain('api.example.in');
    expect(text).toContain('"status":200');
    for (const s of ['tok-SECRET', 'POL-123', '/customers', 'Ravi', 'answer-secret']) expect(text).not.toContain(s);
  });
});

describe('API connection requests: answers', () => {
  it('parses JSON answers and reports the time', async () => {
    const { ex } = executorWith(() => json({ policy: { status: 'active' } }));
    const r = await ex.run(connection(), { policy_no: 'P1' });
    expect(r).toMatchObject({ ok: true, status: 200, body: { policy: { status: 'active' } } });
    expect(r.detail).toMatch(/^Answered 200 in \d+ ms\.$/);
  });

  it('keeps a text answer as text', async () => {
    const { ex } = executorWith(() => new Response('all good', { status: 200, headers: { 'content-type': 'text/plain' } }));
    expect(await ex.run(connection(), { policy_no: 'P1' })).toMatchObject({ ok: true, body: null, text: 'all good' });
  });

  it.each([
    [401, 'Answered 401: the key was not accepted.'],
    [403, 'Answered 403: the key does not allow this request.'],
    [404, 'Answered 404: nothing was found at this address.'],
    [500, 'Answered 500: the server had a problem with the request.'],
  ])('a %i answer is a failure in plain words', async (status, detail) => {
    const { ex } = executorWith(() => json({ error: 'x' }, status));
    expect(await ex.run(connection(), { policy_no: 'P1' })).toMatchObject({ ok: false, status, detail });
  });

  it('stops waiting after the connection\'s time limit', async () => {
    const { ex } = executorWith((_req, signal) => new Promise<Response>((_resolve, reject) => {
      signal?.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })));
    }));
    const r = await ex.run(connection({ timeoutMs: 100 }), { policy_no: 'P1' });
    expect(r).toMatchObject({ ok: false, status: null, detail: 'The server did not answer within 0.1 s.' });
    const r3 = await executorWith((_req, signal) => new Promise<Response>((_r, reject) => { signal?.addEventListener('abort', () => reject(new Error('aborted'))); }))
      .ex.run(connection({ timeoutMs: 200 }), { policy_no: 'P1' });
    expect(r3.detail).toBe('The server did not answer within 0.2 s.');
  });

  it('the time limit also covers an answer that keeps coming slowly', async () => {
    const { ex } = executorWith((_req, signal) => {
      const body = new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(new TextEncoder().encode('{"a":'));
          signal?.addEventListener('abort', () => c.error(new Error('aborted')));
        },
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const r = await ex.run(connection({ timeoutMs: 100 }), { policy_no: 'P1' });
    expect(r).toMatchObject({ ok: false, status: 200, detail: 'The server did not answer within 0.1 s.' });
  });

  it('reads at most 64 KB and says the answer was cut', async () => {
    let pulled = 0;
    const { ex } = executorWith(() => {
      const chunk = new Uint8Array(16 * 1024).fill(97);
      const body = new ReadableStream<Uint8Array>({ pull(c) { pulled++; if (pulled > 1000) c.close(); else c.enqueue(chunk); } });
      return new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });
    });
    const r = await ex.run(connection(), { policy_no: 'P1' });
    expect(r.ok).toBe(true);
    expect(r.truncated).toBe(true);
    expect(r.text.length).toBe(MAX_RESPONSE_BYTES);
    expect(r.body).toBeNull();
    expect(r.detail).toMatch(/longer than 64 KB and was cut/);
    expect(pulled).toBeLessThan(10);
  });

  it('a host that cannot be found, or a refused connection, is said plainly', async () => {
    const notFound = executorWith(() => json({}), { resolveHost: async () => { throw Object.assign(new Error('x'), { code: 'ENOTFOUND' }); } });
    expect((await notFound.ex.run(connection(), { policy_no: 'P1' })).detail).toBe('The address api.example.in could not be found.');
    const refused = executorWith(() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); });
    expect((await refused.ex.run(connection(), { policy_no: 'P1' })).detail).toBe('The server refused the connection.');
  });
});

describe('the real transport connects only to the checked addresses', () => {
  let server: Server;
  let port = 0;
  const hosts: string[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      hosts.push(String(req.headers.host));
      if (req.url === '/redirect') { res.writeHead(301, { location: 'http://169.254.169.254/' }); res.end(); return; }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ path: req.url }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('a name that does not exist reaches the pinned address, with the name kept as Host', async () => {
    const f = pinnedFetch(['127.0.0.1']);
    const res = await f(`http://no-such-host.invalid:${port}/x?y=1`, { method: 'GET', headers: { accept: 'application/json' }, redirect: 'manual' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ path: '/x?y=1' });
    expect(hosts.at(-1)).toBe(`no-such-host.invalid:${port}`);
  });

  it('a redirect comes back as it is', async () => {
    const res = await pinnedFetch(['127.0.0.1'])(`http://pinned.invalid:${port}/redirect`, { method: 'GET', redirect: 'manual' });
    expect(res.status).toBe(301);
    expect(res.headers.get('location')).toBe('http://169.254.169.254/');
  });
});
