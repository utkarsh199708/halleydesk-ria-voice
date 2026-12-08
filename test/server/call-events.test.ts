/* The call side channel: named events, per-session filter and missed-event replay. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import type { Actor } from '../../src/core/kernel.js';
import { createAuth } from '../../src/server/auth/index.js';
import { createBus } from '../../src/server/bus.js';
import type { Bus, PhoneVault } from '../../src/server/contracts.js';
import { PgStore } from '../../src/server/db/store.js';
import { cookieFrom, createApp } from '../../src/server/http/app.js';
import { createLogger } from '../../src/server/http/logger.js';
import { createRunner, type PlatformRunner } from '../../src/server/runner.js';
import { createVault } from '../../src/server/vault.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import {
  CallEventLog, isSideEvent, parseOnlyCalls, sessionCallVisible, SIDE_CHANNEL_EVENTS, sideEvent,
} from '../../src/server/http/call-events.js';
import { engines, FAST_SCRYPT, FIXED_NOW, loose, TEST_KEY, testCommands, testConfig, testRules } from './helpers.js';

const ORIGIN = 'http://localhost:8080';
const PW = 'correct horse battery';

describe('side-channel events', () => {
  it('names the six events the Live screen needs', () => {
    expect([...SIDE_CHANNEL_EVENTS]).toEqual([
      'partial_transcript', 'turn_latency', 'slot_updated', 'score_changed', 'card_show', 'call_summary',
    ]);
  });

  it('builds call events and refuses unknown names', () => {
    const e = sideEvent('C1', 'P1', 'slot_updated', { slot: 'time', value: '5 PM' });
    expect(e).toEqual({ type: 'call', callId: 'C1', policyNo: 'P1', event: 'slot_updated', data: { slot: 'time', value: '5 PM' } });
    expect(isSideEvent(e, 'slot_updated')).toBe(true);
    expect(isSideEvent(e, 'score_changed')).toBe(false);
    expect(() => sideEvent('C1', 'P1', 'made_up' as never, {})).toThrow(/Unknown side-channel event/);
    expect(() => sideEvent('', 'P1', 'slot_updated', {})).toThrow(/needs a call id/);
  });

  it('numbers call events and replays only what a call missed', () => {
    const log = new CallEventLog(3);
    expect(log.remember({ type: 'changed' })).toBeUndefined();
    const a = sideEvent('C1', 'P1', 'partial_transcript', { text: 'hello' });
    const b = sideEvent('C1', 'P1', 'turn_latency', { sttMs: 400 });
    const s1 = log.remember(a);
    const s2 = log.remember(b);
    expect(s1).toBe(1);
    expect(s2).toBe(2);
    expect(log.seqOf(a)).toBe(1);
    expect(log.eventsSince('C1', 0).map((l) => l.seq)).toEqual([1, 2]);
    expect(log.eventsSince('C1', 1).map((l) => l.seq)).toEqual([2]);
    expect(log.eventsSince('C2', 0)).toEqual([]);
    // the buffer is bounded per call
    log.remember(sideEvent('C1', 'P1', 'card_show', {}));
    log.remember(sideEvent('C1', 'P1', 'call_summary', {}));
    expect(log.kept('C1')).toBe(3);
    expect(log.eventsSince('C1', 0).map((l) => l.seq)).toEqual([2, 3, 4]);
  });

  it('replays recent events across calls, oldest first and bounded (RR-225)', () => {
    const log = new CallEventLog(10);
    log.remember(sideEvent('C1', 'P1', 'partial_transcript', { n: 1 }));
    log.remember(sideEvent('C2', 'P1', 'partial_transcript', { n: 2 }));
    log.remember(sideEvent('C1', 'P1', 'slot_updated', { n: 3 }));
    expect(log.recent(0).map((l) => l.seq)).toEqual([1, 2, 3]);
    expect(log.recent(2).map((l) => l.event)).toEqual([
      { type: 'call', callId: 'C1', policyNo: 'P1', event: 'slot_updated', data: { n: 3 } },
    ]);
    expect(log.recent(0, 2).map((l) => l.seq)).toEqual([2, 3]);
    expect(log.recent(9)).toEqual([]);
  });

  it('forgets the longest-silent calls, so memory stays bounded over a long day', () => {
    const log = new CallEventLog(10, { calls: 2 });
    log.remember(sideEvent('C1', 'P1', 'card_show', {}));
    log.remember(sideEvent('C2', 'P1', 'card_show', {}));
    log.remember(sideEvent('C1', 'P1', 'card_show', {}));
    log.remember(sideEvent('C3', 'P1', 'card_show', {}));
    expect([log.kept('C1'), log.kept('C2'), log.kept('C3')]).toEqual([2, 0, 1]);
  });

  it('numbers from the given start, so ids stay above those of an earlier server process', () => {
    const log = new CallEventLog(10, { startAt: 5000 });
    expect(log.latest()).toBe(5000);
    expect(log.remember(sideEvent('C1', 'P1', 'card_show', {}))).toBe(5001);
    expect(log.recent(400).map((l) => l.seq)).toEqual([5001]);
  });

  it('parses the per-session filter and applies it', () => {
    expect(parseOnlyCalls(undefined)).toBeUndefined();
    expect(parseOnlyCalls('')).toBeUndefined();
    expect(parseOnlyCalls('C1,C2,C1')).toEqual(['C1', 'C2']);
    expect(parseOnlyCalls(['C1', 'C3'])).toEqual(['C1', 'C3']);
    const e = sideEvent('C1', 'P1', 'card_show', {});
    expect(sessionCallVisible(e, undefined)).toBe(true);
    expect(sessionCallVisible(e, ['C1'])).toBe(true);
    expect(sessionCallVisible(e, ['C2'])).toBe(false);
    expect(sessionCallVisible({ type: 'changed' }, ['C2'])).toBe(true);
  });
});

describe('live updates for one call session', () => {
  let app: FastifyInstance; let db: PlatformDb; let bus: Bus;
  let auth: ReturnType<typeof createAuth>; let runner: PlatformRunner; let vault: PhoneVault;
  let cookie = '';
  beforeAll(async () => {
    db = await engines[0]!.open();
    bus = createBus();
    runner = createRunner({ db, commands: testCommands, bus, now: () => FIXED_NOW, defaultRules: testRules });
    auth = createAuth({ db, now: () => new Date(), record: runner.record, scrypt: FAST_SCRYPT });
    vault = createVault(db, TEST_KEY);
    const sys: Actor = { id: 'system', name: 'Automatic', role: 'system' };
    await auth.createUser(sys, { email: 'asha@broker.in', name: 'Asha', role: 'admin', password: PW });
    await db.query('UPDATE users SET must_change_password = false');
    app = await createApp({
      config: testConfig(), db, runner, vault, bus, auth,
      composition: {
        commands: testCommands, exportsByName: {},
        buildClientState: async () => ({}),
        mayAct: (actor, owner) => actor.role === 'admin' || actor.name === owner,
      },
      logger: createLogger('error', { write: () => undefined }), webRoot: '/nonexistent', heartbeatMs: 40, now: () => FIXED_NOW,
    });
    const store = loose(new PgStore(db));
    await store.put('policy', 'P1', { no: 'P1', agent: 'Asha' });
    const r = await app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'asha@broker.in', password: PW } });
    cookie = 'hd_session=' + cookieFrom(r.headers['set-cookie'], 'hd_session');
  });
  afterAll(async () => { await app.close(); await db.close(); });

  const open = async (url: string, lastEventId?: string) => {
    const ac = new AbortController();
    const headers: Record<string, string> = { cookie };
    if (lastEventId !== undefined) headers['last-event-id'] = lastEventId;
    const r = await app.inject({ method: 'GET', url, headers, payloadAsStream: true, signal: ac.signal });
    expect(r.statusCode).toBe(200);
    let text = '';
    const s = r.stream();
    s.on('data', (c: Buffer) => { text += c.toString(); });
    s.on('error', () => undefined);
    return { read: () => text, close: () => ac.abort() };
  };

  it('streams only the session call with ?onlyCall and replays what a reconnect missed', async () => {
    const one = await open('/api/events?onlyCall=C1');
    await new Promise((r) => setTimeout(r, 20));
    bus.publish(sideEvent('C1', 'P1', 'partial_transcript', { text: 'vanakkam' }));
    bus.publish(sideEvent('C2', 'P1', 'partial_transcript', { text: 'other call' }));
    bus.publish(sideEvent('C1', 'P1', 'slot_updated', { slot: 'time', value: '5 PM' }));
    await new Promise((r) => setTimeout(r, 150));
    const first = one.read();
    one.close();
    expect(first).toContain('event: ready');
    expect(first).toContain('"callId":"C1"');
    expect(first).not.toContain('"callId":"C2"');
    // every call event carries an SSE id now
    expect(first).toMatch(/id: \d+\nevent: call/);
    const lastId = [...first.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1])).pop() ?? 0;

    // something happens while the screen is disconnected...
    bus.publish(sideEvent('C1', 'P1', 'score_changed', { score: 65 }));
    bus.publish(sideEvent('C2', 'P1', 'score_changed', { score: 10 }));
    await new Promise((r) => setTimeout(r, 30));
    // ...and the reconnect gets only what its own session missed
    const two = await open('/api/events?onlyCall=C1', String(lastId));
    await new Promise((r) => setTimeout(r, 150));
    const second = two.read();
    two.close();
    expect(second).toContain('"score":65');
    expect(second).not.toContain('"score":10');
  });

  const idsOf = (text: string) => [...text.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1]));
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

  it('replays to a screen that dropped before it had received any call event', async () => {
    const one = await open('/api/events');
    await wait(100);
    const lastId = idsOf(one.read()).pop();
    one.close();
    expect(lastId).toBeDefined();
    bus.publish(sideEvent('C5', 'P1', 'score_changed', { score: 42 }));
    await wait(30);
    const two = await open('/api/events', String(lastId));
    await wait(150);
    expect(two.read()).toContain('"score":42');
    two.close();
  });

  it('accepts ?lastEventId= from a page that had to open a new EventSource', async () => {
    const one = await open('/api/events');
    await wait(100);
    const lastId = idsOf(one.read()).pop()!;
    one.close();
    bus.publish(sideEvent('C6', 'P1', 'score_changed', { score: 43 }));
    await wait(30);
    const two = await open('/api/events?lastEventId=' + lastId);
    await wait(150);
    expect(two.read()).toContain('"score":43');
    two.close();
  });

  it('replays several calls of one session in the order they happened', async () => {
    const one = await open('/api/events?onlyCall=A1,A2');
    await wait(100);
    const lastId = idsOf(one.read()).pop() ?? 0;
    one.close();
    bus.publish(sideEvent('A2', 'P1', 'score_changed', { n: 'first' }));
    bus.publish(sideEvent('A1', 'P1', 'score_changed', { n: 'second' }));
    await wait(30);
    const two = await open('/api/events?onlyCall=A1,A2', String(lastId));
    await wait(150);
    const text = two.read();
    two.close();
    expect(text.indexOf('"first"')).toBeGreaterThan(-1);
    expect(text.indexOf('"first"')).toBeLessThan(text.indexOf('"second"'));
  });

  it('replays what a full-screen reconnect missed, without ?onlyCall (RR-225)', async () => {
    const one = await open('/api/events');
    await new Promise((r) => setTimeout(r, 20));
    bus.publish(sideEvent('C9', 'P1', 'partial_transcript', { text: 'reconnect me' }));
    await new Promise((r) => setTimeout(r, 150));
    const first = one.read();
    one.close();
    const lastId = [...first.matchAll(/^id: (\d+)$/gm)].map((m) => Number(m[1])).pop() ?? 0;

    // something happens while the screen is disconnected...
    bus.publish(sideEvent('C9', 'P1', 'score_changed', { score: 71 }));
    await new Promise((r) => setTimeout(r, 30));
    // ...and the reconnect gets it even though it listens to everything
    const two = await open('/api/events', String(lastId));
    await new Promise((r) => setTimeout(r, 150));
    const second = two.read();
    two.close();
    expect(second).toContain('"score":71');
  });
});
