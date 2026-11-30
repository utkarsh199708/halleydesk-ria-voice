/* The browser-call routes (GET /api/voice/livekit/join and /settings), with a fake LiveKit carrier: who may join,
   what a call that is not waiting answers, the shape of a join, and that no token reaches the log. */
import { describe, expect, it } from 'vitest';
import type { Actor } from '../../src/core/kernel.js';
import type { Policy } from '../../src/core/types.js';
import type { CallStart } from '../../src/core/types.calls.js';
import { MemoryStore } from '../../src/core/testing/memory-store.js';
import { livekitRoutes, voiceCallSettings, voiceSettingsRoute, type VoiceCallSettings } from '../../src/server/http/livekit-routes.js';
import type { RouteDef } from '../../src/server/contracts.js';
import type { HeardTextBus, LiveKitCalls, LiveKitJoin } from '../../src/voice/livekit/contracts.js';

const ADMIN: Actor = { id: 'u1', name: 'Asha', role: 'admin' };
const DESK: Actor = { id: 'u2', name: 'Arun', role: 'desk' };
const POSP: Actor = { id: 'u3', name: 'Priya', role: 'posp' };
const OTHER_POSP: Actor = { id: 'u4', name: 'Ravi', role: 'posp' };

const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJ2aWRlbyI6eyJyb29tIjoicmlhLWMxIn19.9876543210987654321';
const policy = (no: string, agent: string) => ({ no, name: 'Karthik', agent, owner: agent }) as unknown as Policy;
const ID_OF: Record<string, string> = { Asha: 'u1', Arun: 'u2', Priya: 'u3', Ravi: 'u4' };
const start = (id: string, policyNo: string, by: string, state: CallStart['state'] = 'dialling', o: { byId?: string | null } = {}): CallStart => ({
  id, policyNo, at: '2026-11-30T11:00:00+05:30', by, byRole: 'posp', reason: 'manual', lang: 'en', attempt: 1, state, stoppedBy: null,
  ...(o.byId === null ? {} : { byId: o.byId ?? ID_OF[by] }),
});

const quietBus: HeardTextBus = { publish() {}, next: async () => null, clear() {} };
function fakeCalls(waiting: Set<string>): LiveKitCalls & { asked: string[] } {
  const asked: string[] = [];
  return {
    mode: 'browser', heard: quietBus, asked,
    async joinFor(callId: string): Promise<LiveKitJoin | null> {
      asked.push(callId);
      return waiting.has(callId) ? { url: 'ws://127.0.0.1:7880', token: TOKEN, room: 'ria-' + callId, identity: 'customer', ttlSec: 600 } : null;
    },
  };
}

const SETTINGS: VoiceCallSettings = { livekit: { mode: 'browser', url: 'ws://127.0.0.1:7880' }, speech: 'offline' };

function setup(o: { waiting?: string[]; joinFails?: boolean } = {}) {
  const store = new MemoryStore({
    docs: {
      policy: { P1: policy('P1', 'Priya'), P2: policy('P2', 'Ravi') },
      callStart: {
        c1: start('c1', 'P1', 'Priya'),
        c2: start('c2', 'P1', 'Asha'),
        c3: start('c3', 'P1', 'Priya', 'finished'),
        c4: start('c4', 'P2', 'Priya'),
        // started by an account named like the person asking, but another account
        c5: start('c5', 'P1', 'Priya', 'dialling', { byId: 'u9' }),
        // recorded before the account id was kept: the name decides
        c6: start('c6', 'P1', 'Priya', 'dialling', { byId: null }),
      },
    },
  });
  const calls = fakeCalls(new Set(o.waiting ?? ['c1', 'c2', 'c4', 'c5', 'c6']));
  if (o.joinFails) calls.joinFor = async () => { throw new Error('LiveKit refused the token ' + TOKEN); };
  const logs: string[] = [];
  const routes = livekitRoutes({ calls, read: (fn) => fn(store), settings: SETTINGS, log: { error: (obj, m) => logs.push(JSON.stringify(obj) + ' ' + (m ?? '')) } });
  return { calls, logs, routes };
}

async function get(routes: RouteDef[], path: string, actor: Actor | undefined, query: Record<string, string> = {}) {
  const r = routes.find((x) => x.method === 'GET' && x.path === path);
  if (!r) throw new Error('no route ' + path);
  expect(r.auth).toBe('session');
  const out = await r.handler({ method: 'GET', path, query, headers: {}, body: undefined, ...(actor ? { actor } : {}) });
  return { ...out, json: out.body ? JSON.parse(out.body) : undefined };
}
const join = (routes: RouteDef[], actor: Actor | undefined, callId?: string) =>
  get(routes, '/api/voice/livekit/join', actor, callId === undefined ? {} : { callId });

describe('GET /api/voice/livekit/join', () => {
  it('gives the person who started the call a token for its room', async () => {
    const { routes, calls } = setup();
    const r = await join(routes, POSP, 'c1');
    expect(r.status).toBe(200);
    expect(r.headers?.['cache-control']).toBe('no-store');
    expect(r.json).toEqual({ ok: true, join: { url: 'ws://127.0.0.1:7880', token: TOKEN, room: 'ria-c1', identity: 'customer', ttlSec: 600 } });
    expect(calls.asked).toEqual(['c1']);
  });

  it('keeps the token as it is (no digit run is rewritten as a phone number)', async () => {
    const { routes } = setup();
    expect((await join(routes, POSP, 'c1')).json.join.token).toBe(TOKEN);
  });

  it('refuses a person who may not see the customer, without asking the carrier', async () => {
    const { routes, calls } = setup();
    const r = await join(routes, OTHER_POSP, 'c1');
    expect(r.status).toBe(403);
    expect(r.json.error.code).toBe('forbidden');
    expect(r.body).not.toContain(TOKEN);
    expect(calls.asked).toEqual([]);
  });

  it('refuses a person who sees the customer but did not start the call', async () => {
    const { routes, calls } = setup();
    for (const who of [DESK, ADMIN]) {
      const r = await join(routes, who, 'c1');
      expect(r.status).toBe(403);
      expect(r.json.error.message).toContain('Priya');
    }
    expect(calls.asked).toEqual([]);
    expect((await join(routes, ADMIN, 'c2')).status).toBe(200);
  });

  it('decides who started the call by account id, not by the name shown', async () => {
    const { routes, calls } = setup();
    // same display name, another account
    const r = await join(routes, POSP, 'c5');
    expect(r.status).toBe(403);
    expect(calls.asked).toEqual([]);
    // a namesake account gets no token for Priya's call either
    expect((await join(routes, { id: 'u7', name: 'Priya', role: 'posp' }, 'c1')).status).toBe(403);
    // an older record without the id still works by name
    expect((await join(routes, POSP, 'c6')).status).toBe(200);
  });

  it('refuses a call on a customer who is no longer the starter\'s', async () => {
    const { routes } = setup();
    expect((await join(routes, POSP, 'c4')).status).toBe(403);
  });

  it('answers 404 while the call is not waiting for the browser, and for an ended or unknown call', async () => {
    const { routes } = setup({ waiting: [] });
    const notYet = await join(routes, POSP, 'c1');
    expect(notYet.status).toBe(404);
    expect(notYet.json).toEqual({ ok: false, error: { code: 'not_found', message: 'This call is not ready for your browser yet. Ask again in a moment.' } });
    expect((await join(routes, POSP, 'c3')).json.error.message).toBe('This call has ended.');
    expect((await join(routes, POSP, 'nope')).status).toBe(404);
  });

  it('asks for a call id and a signed-in person', async () => {
    const { routes } = setup();
    expect((await join(routes, POSP)).status).toBe(400);
    expect((await join(routes, POSP, '../../etc')).status).toBe(400);
    expect((await join(routes, undefined, 'c1')).status).toBe(401);
  });

  it('logs a failure of the carrier without the token', async () => {
    const { routes, logs } = setup({ joinFails: true });
    const r = await join(routes, POSP, 'c1');
    expect(r.status).toBe(500);
    expect(r.body).not.toContain(TOKEN);
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('c1');
    expect(logs.join('\n')).not.toContain(TOKEN.split('.')[1]);
    expect(logs[0]).toContain('[token]');
  });
});

describe('GET /api/voice/livekit/settings', () => {
  it('tells the screens the mode, the public address and the speech, and no key', async () => {
    const { routes } = setup();
    const r = await get(routes, '/api/voice/livekit/settings', POSP);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, voiceCall: { livekit: { mode: 'browser', url: 'ws://127.0.0.1:7880' }, speech: 'offline' } });
    expect((await get(routes, '/api/voice/livekit/settings', undefined)).status).toBe(401);
  });

  it('answers null on a server whose calls do not go over LiveKit', async () => {
    const r = await get([voiceSettingsRoute(null)], '/api/voice/livekit/settings', POSP);
    expect(r.status).toBe(200);
    expect(r.json).toEqual({ ok: true, voiceCall: null });
  });

  it('is made from the configuration only when LiveKit is set', () => {
    expect(voiceCallSettings({ speech: 'sarvam' })).toBeNull();
    const s = voiceCallSettings({ livekit: { mode: 'sip', publicUrl: 'wss://lk.example.in' } });
    expect(s).toEqual({ livekit: { mode: 'sip', url: 'wss://lk.example.in' }, speech: 'sarvam' });
    expect(JSON.stringify(s)).not.toMatch(/secret|apiKey/i);
  });
});
