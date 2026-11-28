/* What a page receives after a change (GET /api/state/delta): only the touched policies the person may see, or
   could see before the change; the same records the whole state would give; the whole-list figures recomputed. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/core/kernel.js';
import { leadFor } from '../../src/core/people/fixtures.js';
import type { Policy } from '../../src/core/types.js';
import { clientDelta, clientState } from '../../src/server/state/index.js';
import { ChangeLog, MAX_DELTA_POLICIES, Touches } from '../../src/server/changes.js';
import { ADMIN, DESK, POSP, importList, world, type World } from '../ops/helpers.js';

const EXTRA = { demo: false, status: [] };
const OTHER_POSP: Actor = { id: 'u-vasanth', name: 'Vasanth Raj', role: 'posp' };

let w: World;
beforeEach(async () => {
  w = await world();
  await importList(w, [
    { no: 'DEEPA-1', name: 'Kavitha Selvam', phone: '9876500001', expiresInDays: 10, agent: 'Deepa Rani' },
    { no: 'ARUN-1', name: 'Mohan Das', phone: '9876500002', expiresInDays: 12, agent: 'Arun Kumar Pandian' },
    { no: 'ARUN-2', name: 'Revathi Iyer', phone: '9876500003', expiresInDays: 14, agent: 'Arun Kumar Pandian' },
  ]);
});
afterEach(async () => { await w.close(); });

const log = () => w.bus.changes!;
async function delta(actor: Actor, since: number, auditAfter = 0) {
  const s = log().since(since, log().epoch);
  if (s.full) throw new Error('expected a delta, got full: ' + s.why);
  const d = await w.runner.read((store, rules) => clientDelta(store, rules, actor, w.clock.now(), EXTRA, { policies: s.policies, auditAfter }));
  if (!d) throw new Error('expected a delta');
  return d;
}
const full = (actor: Actor) => w.runner.read((store, rules) => clientState(store, rules, actor, w.clock.now(), EXTRA));
const topAudit = async (actor: Actor) => Math.max(0, ...(await full(actor)).audit.map((e) => Number(e.id)));

describe('the change log', () => {
  it('numbers each command and names the policies it touched', async () => {
    const v = log().version;
    await w.runner.run('dnc.add', { policyNo: 'ARUN-1' }, DESK);
    expect(log().version).toBe(v + 1);
    const s = log().since(v, log().epoch);
    expect(s.full).toBe(false);
    expect(s.full ? [] : [...s.policies.keys()]).toEqual(['ARUN-1']);
    expect(w.events.at(-1)).toEqual({ type: 'changed', policyNo: 'ARUN-1', version: v + 1 });
  });

  it('sends the page back to the whole state after a rules change, a restart or when too far behind', async () => {
    const v = log().version;
    await w.runner.run('rules.update', { maxAttempts: 2 }, ADMIN);
    expect(log().since(v, log().epoch)).toMatchObject({ full: true });
    expect(log().since(log().version, 'other-epoch')).toMatchObject({ full: true, why: 'the server restarted' });
    expect(log().since(log().version + 1, log().epoch)).toMatchObject({ full: true });
    const small = new ChangeLog(3);
    for (let i = 0; i < 5; i++) small.add({ policyNo: 'P' + i });
    expect(small.since(1, small.epoch)).toMatchObject({ full: true, why: 'too far behind' });
    expect(small.since(2, small.epoch)).toMatchObject({ full: false });
  });

  it('a small import is a delta with the new policies; a long one sends the whole state', async () => {
    const v = log().version;
    await importList(w, [{ no: 'NEW-1', name: 'Asha', phone: '9876500009', expiresInDays: 9 }]);
    expect((await delta(DESK, v)).groups.map((g) => g.policyNo)).toEqual(['NEW-1']);
    const big = new Touches();
    for (let i = 0; i <= MAX_DELTA_POLICIES; i++) big.doc('policy', 'B' + i, 'B' + i, []);
    const v2 = log().version;
    log().add(big);
    expect(log().since(v2, log().epoch)).toMatchObject({ full: true });
  });
});

describe('a POSP through the delta', () => {
  it('learns nothing of a change to a customer who was never theirs: not the record, not its number, not its Activity entry', async () => {
    const v = log().version;
    const after = await topAudit(POSP);
    await w.runner.run('dnc.add', { policyNo: 'DEEPA-1', note: 'asked on the phone' }, DESK);
    const d = await delta(POSP, v, after);
    expect(d.groups).toEqual([]);
    expect(d.audit).toEqual([]);
    const text = JSON.stringify(d);
    expect(text).not.toContain('DEEPA-1');
    expect(text).not.toContain('Kavitha');
    expect(d.score.order.sort()).toEqual(['ARUN-1', 'ARUN-2']);
  });

  it('gets their own customer exactly as the whole state has it', async () => {
    const v = log().version;
    await w.runner.run('dnc.add', { policyNo: 'ARUN-1' }, DESK);
    const d = await delta(POSP, v);
    expect(d.groups.map((g) => g.policyNo)).toEqual(['ARUN-1']);
    const whole = await full(POSP);
    expect(d.groups[0]!.policy).toEqual(whole.policies.find((p) => p.no === 'ARUN-1'));
    expect(d.dashboard).toEqual(whole.dashboard);
    expect(d.tasks).toEqual(whole.tasks);
    expect(d.score).toEqual(whole.score);
    expect(d.audit.map((e) => e.text)).toContain(whole.audit[0]!.text);
  });

  it('is told a customer moved away (and gets no record of it), and the new owner gets it whole', async () => {
    const p = (await w.store.get('policy', 'ARUN-2')) as Policy;
    await w.store.put('lead', 'L-ARUN-2', { ...leadFor(p, 'callback_requested'), id: 'L-ARUN-2' });
    const v = log().version;
    await w.runner.run('leads.reassign', { leadId: 'L-ARUN-2', to: 'Vasanth Raj' }, DESK);
    const was = await delta(POSP, v);
    expect(was.groups).toEqual([{ policyNo: 'ARUN-2', policy: null, leads: [], calls: [], handovers: [], inbound: [], complaints: [], consentLog: [] }]);
    expect(JSON.stringify(was)).not.toContain('Revathi');
    const now = await delta(OTHER_POSP, v);
    expect(now.groups[0]!.policy).toMatchObject({ no: 'ARUN-2', agent: 'Vasanth Raj' });
    expect(now.groups[0]!.leads.map((l) => l.id)).toEqual(['L-ARUN-2']);
    // a third person who never had it hears nothing
    const third = await delta({ id: 'u-x', name: 'Someone Else', role: 'posp' }, v);
    expect(third.groups).toEqual([]);
  });

  it('the desk and the administrator get every touched policy', async () => {
    const v = log().version;
    await w.runner.run('dnc.add', { policyNo: 'DEEPA-1' }, DESK);
    await w.runner.run('dnc.add', { policyNo: 'ARUN-1' }, ADMIN);
    for (const a of [ADMIN, DESK]) expect((await delta(a, v)).groups.map((g) => g.policyNo).sort()).toEqual(['ARUN-1', 'DEEPA-1']);
  });
});

describe('GET /api/state/delta', () => {
  it('catches a page up, falls back to the whole state when it cannot, and compresses what it sends', async () => {
    const { appWorld, ORIGIN } = await import('./app-world.js');
    const a = await appWorld();
    try {
      const h = { cookie: a.cookie.desk, origin: ORIGIN, 'x-requested-with': 'fetch' };
      const st = await a.app.inject({ method: 'GET', url: '/api/state', headers: h });
      const sync = st.json().sync as { version: number; epoch: string };
      expect(sync.epoch).toBe(a.w.bus.changes!.epoch);
      await importList(a.w, [{ no: 'HTTP-1', name: 'Asha', phone: '9876500019', expiresInDays: 9 }]);
      const d = await a.app.inject({ method: 'GET', url: `/api/state/delta?since=${sync.version}&epoch=${sync.epoch}&audit=0`, headers: h });
      expect(d.statusCode).toBe(200);
      expect(d.json().delta.groups.map((g: { policyNo: string }) => g.policyNo)).toEqual(['HTTP-1']);
      expect(d.json().sync.version).toBeGreaterThan(sync.version);
      const old = await a.app.inject({ method: 'GET', url: `/api/state/delta?since=${sync.version}&epoch=not-this-one`, headers: h });
      expect(old.json().delta).toEqual({ full: true, why: 'the server restarted' });
      const bad = await a.app.inject({ method: 'GET', url: '/api/state/delta?since=x&epoch=e', headers: h });
      expect(bad.statusCode).toBe(400);
      const z = await a.app.inject({ method: 'GET', url: '/api/state', headers: { ...h, 'accept-encoding': 'gzip, deflate, br' } });
      expect(z.headers['content-encoding']).toBe('br');
      const { brotliDecompressSync } = await import('node:zlib');
      expect(JSON.parse(brotliDecompressSync(z.rawPayload).toString()).ok).toBe(true);
      const g = await a.app.inject({ method: 'GET', url: '/api/state', headers: { ...h, 'accept-encoding': 'gzip' } });
      expect(g.headers['content-encoding']).toBe('gzip');
      const none = await a.app.inject({ method: 'GET', url: '/api/me', headers: { ...h, 'accept-encoding': 'gzip' } });
      expect(none.headers['content-encoding']).toBeUndefined(); // too small to be worth it
    } finally { await a.w.close(); }
  });
});
