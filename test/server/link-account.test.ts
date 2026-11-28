/* Giving an account to a renewal owner first named in a list: one request, one Activity entry, customers kept. */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { StaffMember } from '../../src/core/types.people.js';
import { appWorld, ORIGIN, type AppWorld } from './app-world.js';
import { importList } from '../ops/helpers.js';

let a: AppWorld;
beforeEach(async () => {
  a = await appWorld();
  await a.w.runner.run('team.add', { name: 'Lalitha Sekar', role: 'admin' }, { id: 'system', name: 'Automatic', role: 'system' });
  await importList(a.w, [
    { no: 'OWN-1', name: 'Ravi Kumar', phone: '9876500031', expiresInDays: 10, agent: 'Meena Owner' },
    { no: 'OWN-2', name: 'Latha Rao', phone: '9876500032', expiresInDays: 11, agent: 'Meena Owner' },
  ]);
});
afterEach(async () => { await a.w.close(); });

const post = (url: string, payload: unknown) => a.app.inject({ method: 'POST', url, headers: { cookie: a.cookie.admin, origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: payload as object });
const meena = async () => (await a.w.store.list('teamMember')).find((m: StaffMember) => m.name === 'Meena Owner' && m.active);

describe('POST /api/users/link', () => {
  it('makes the account under the same name, moves the team entry to it and keeps the customers, with one Activity entry', async () => {
    const before = await meena();
    expect(before).toBeTruthy();
    const seq = (await a.w.store.listAudit({ limit: 1 }))[0]?.id ?? '0';
    const r = await post('/api/users/link', { memberId: before!.id, email: 'meena@broker.in' });
    expect(r.statusCode).toBe(201);
    expect(r.json().password).toEqual(expect.any(String));
    const after = await meena();
    expect(after!.id).toBe(r.json().user.id);
    expect([after!.away, after!.title]).toEqual([false, '']);
    expect(await a.w.store.get('teamMember', before!.id)).toBeUndefined();
    expect((await a.w.store.list('policy')).filter((p) => p.agent === 'Meena Owner').map((p) => p.no).sort()).toEqual(['OWN-1', 'OWN-2']);
    const entries = (await a.w.store.listAudit({ limit: 50 })).filter((e) => Number(e.id) > Number(seq));
    expect(entries.map((e) => e.text)).toEqual(['Gave Meena Owner an account to sign in with, as POSP. Their 2 customers stay with them.']);
    // the new account signs in
    const login = await a.app.inject({ method: 'POST', url: '/api/login', headers: { origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { email: 'meena@broker.in', password: r.json().password } });
    expect(login.statusCode).toBe(200);
  });

  it('makes no account when the email belongs to someone else', async () => {
    const m = await meena();
    const users = (await a.app.inject({ method: 'GET', url: '/api/users', headers: { cookie: a.cookie.admin } })).json().users.length;
    const r = await post('/api/users/link', { memberId: m!.id, email: 'desk@broker.in' });
    expect(r.statusCode).toBe(409);
    expect((await a.app.inject({ method: 'GET', url: '/api/users', headers: { cookie: a.cookie.admin } })).json().users.length).toBe(users);
    expect((await meena())!.id).toBe(m!.id);
  });

  it('links an account already made for the same person instead of making a second one', async () => {
    const m = await meena();
    const made = await post('/api/users', { email: 'meena2@broker.in', name: 'Meena Owner', role: 'posp' });
    expect(made.statusCode).toBe(201);
    const r = await post('/api/users/link', { memberId: m!.id, email: 'meena2@broker.in' });
    expect([r.statusCode, r.json().linked]).toEqual([200, true]);
    expect((await meena())!.id).toBe(made.json().user.id);
  });

  it('is for administrators only', async () => {
    const m = await meena();
    const r = await a.app.inject({ method: 'POST', url: '/api/users/link', headers: { cookie: a.cookie.desk, origin: ORIGIN, 'x-requested-with': 'fetch' }, payload: { memberId: m!.id, email: 'x@broker.in' } });
    expect(r.statusCode).toBe(403);
  });
});
