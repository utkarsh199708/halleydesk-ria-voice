/* The page's Content-Security-Policy and Permissions-Policy when calls are taken in the browser over LiveKit:
   the LiveKit address (and only it) is added to connect-src, the microphone stays allowed for this site only (as on
   every server, for the call screen's microphone check), and everything else stays as strict as without LiveKit. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { createAuth } from '../../src/server/auth/index.js';
import { createBus } from '../../src/server/bus.js';
import type { AppConfig } from '../../src/server/contracts.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { browserCallPolicy, contentSecurityPolicy, livekitSources, securityHeaders } from '../../src/server/http/security.js';
import { createRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import { engines, FIXED_NOW, TEST_KEY, testCommands, testConfig, testRules } from './helpers.js';

const directive = (csp: string, name: string): string => csp.split('; ').find((d) => d.startsWith(name + ' ')) ?? '';

function livekitVoice(mode: 'browser' | 'sip', publicUrl = 'wss://lk.example.in'): AppConfig['voice'] {
  return {
    ...testConfig().voice, mode: 'native', carrier: 'livekit', speech: 'offline',
    livekit: { url: 'ws://10.0.0.5:7880', apiKey: 'APIkey', apiSecret: 'very-secret', publicUrl, mode },
  };
}

describe('the LiveKit address in the Content-Security-Policy', () => {
  it('allows both forms of the one address', () => {
    expect(livekitSources('wss://lk.example.in')).toEqual(['wss://lk.example.in', 'https://lk.example.in']);
    expect(livekitSources('https://lk.example.in/')).toEqual(['wss://lk.example.in', 'https://lk.example.in']);
    expect(livekitSources('ws://127.0.0.1:7880')).toEqual(['ws://127.0.0.1:7880', 'http://127.0.0.1:7880']);
    expect(livekitSources('http://localhost:7880/rtc')).toEqual(['ws://localhost:7880', 'http://localhost:7880']);
  });

  it('adds nothing for a missing or odd address', () => {
    expect(livekitSources(undefined)).toEqual([]);
    expect(livekitSources('not a url')).toEqual([]);
    expect(livekitSources('ftp://lk.example.in')).toEqual([]);
    expect(livekitSources("wss://a.in; script-src 'unsafe-inline'")).toEqual([]);
  });

  it('puts it in connect-src only, and leaves every other directive as it was', () => {
    const plain = contentSecurityPolicy(true);
    const lk = contentSecurityPolicy(true, { livekitUrl: 'wss://lk.example.in' });
    expect(directive(lk, 'connect-src')).toBe("connect-src 'self' wss://lk.example.in https://lk.example.in");
    expect(directive(plain, 'connect-src')).toBe("connect-src 'self'");
    const others = (csp: string) => csp.split('; ').filter((d) => !d.startsWith('connect-src '));
    expect(others(lk)).toEqual(others(plain));
    expect(directive(lk, 'script-src')).toBe("script-src 'self'");
    expect(directive(lk, 'worker-src')).toBe("worker-src 'self'");
  });

  it('allows the microphone for this site only, with or without calls taken in the browser, and never the camera', () => {
    // every server: the call screen's microphone check (RR-228) asks for it there
    expect(securityHeaders(false)['permissions-policy']).toContain('microphone=(self)');
    const lk = securityHeaders(false, { livekitUrl: 'ws://127.0.0.1:7880' });
    expect(lk['permissions-policy']).toBe(securityHeaders(false)['permissions-policy']);
    expect(lk['permissions-policy']).toContain('camera=()');
  });

  it('is applied only for CARRIER=livekit with LIVEKIT_MODE=browser and real voice', () => {
    expect(browserCallPolicy(testConfig())).toEqual({});
    expect(browserCallPolicy(testConfig({ voice: livekitVoice('sip') }))).toEqual({});
    expect(browserCallPolicy(testConfig({ voice: { ...livekitVoice('browser'), mode: 'simulated' } }))).toEqual({});
    expect(browserCallPolicy(testConfig({ voice: livekitVoice('browser') }))).toEqual({ livekitUrl: 'wss://lk.example.in' });
  });
});

describe('the headers the server sends with LiveKit browser calls', () => {
  let db: PlatformDb;
  let app: FastifyInstance;
  beforeAll(async () => {
    db = await engines[0]!.open();
    const bus = createBus();
    const runner = createRunner({ db, commands: testCommands, bus, now: () => FIXED_NOW, defaultRules: testRules });
    const auth = createAuth({ db, now: () => FIXED_NOW, record: runner.record });
    app = await createApp({
      config: testConfig({ voice: livekitVoice('browser', 'ws://127.0.0.1:7880') }), db, runner, vault: createVault(db, TEST_KEY), bus, auth,
      composition: { commands: testCommands, exportsByName: {}, buildClientState: async () => ({}), mayAct: () => true },
      logger: createLogger('error'), webRoot: '/nonexistent', now: () => FIXED_NOW,
    });
  });
  afterAll(async () => { await app.close(); await db.close(); });

  it('names the public LiveKit address, never the server-side one or the key', async () => {
    const r = await app.inject({ method: 'GET', url: '/healthz' });
    const csp = String(r.headers['content-security-policy']);
    expect(directive(csp, 'connect-src')).toBe("connect-src 'self' ws://127.0.0.1:7880 http://127.0.0.1:7880");
    expect(csp).not.toContain('10.0.0.5');
    expect(csp).not.toContain('very-secret');
    expect(String(r.headers['permissions-policy'])).toContain('microphone=(self)');
  });
});
