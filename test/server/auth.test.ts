import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/core/kernel.js';
import { AuthError, createAuth, type Auth } from '../../src/server/auth/index.js';
import { hashPassword, needsRehash, passwordProblem, verifyPassword } from '../../src/server/auth/passwords.js';
import { createBus } from '../../src/server/bus.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { createRunner } from '../../src/server/runner.js';
import { engines, FAST_SCRYPT, FIXED_NOW } from './helpers.js';

const SYS: Actor = { id: 'system', name: 'Automatic', role: 'system' };
const PW = 'correct horse battery';

describe('passwords', () => {
  it('hashes with a salt and the parameters, and verifies in constant time', async () => {
    const a = await hashPassword(PW, FAST_SCRYPT);
    const b = await hashPassword(PW, FAST_SCRYPT);
    expect(a).not.toBe(b);
    expect(a).toMatch(/^scrypt\$1024\$8\$1\$[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+$/);
    expect(await verifyPassword(PW, a)).toBe(true);
    expect(await verifyPassword(PW + 'x', a)).toBe(false);
    expect(await verifyPassword(PW, 'garbage')).toBe(false);
    expect(needsRehash(a)).toBe(true);
    expect(needsRehash(a, FAST_SCRYPT)).toBe(false);
  });

  it('asks for at least 10 characters, not one repeated, not the email', () => {
    expect(passwordProblem('short')).toMatch(/at least 10/);
    expect(passwordProblem('aaaaaaaaaaaa')).toMatch(/repeated/);
    expect(passwordProblem('asha@broker.in', 'Asha@Broker.in')).toMatch(/email/);
    expect(passwordProblem(PW)).toBeUndefined();
  });
});

describe('sign-in and accounts', () => {
  let db: PlatformDb;
  let auth: Auth;
  let clock: Date;
  let admin: Actor;
  const dbs: PlatformDb[] = [];

  beforeEach(async () => {
    db = await engines[0]!.open(); dbs.push(db);
    clock = new Date(FIXED_NOW);
    const runner = createRunner({ db, commands: [], bus: createBus(), now: () => clock });
    auth = createAuth({ db, now: () => clock, record: runner.record, scrypt: FAST_SCRYPT, idleMs: 60 * 60_000, absoluteMs: 8 * 3600_000 });
    const r = await auth.createUser(SYS, { email: 'Asha@Broker.in', name: 'Asha Rao', role: 'admin', password: PW });
    admin = { id: r.user.id, name: r.user.name, role: 'admin' };
  });
  afterAll(async () => { for (const d of dbs) await d.close(); });

  const activity = async () => (await new PgStore(db).listAudit()).map((e) => e.text).reverse();
  const advance = (ms: number) => { clock = new Date(clock.getTime() + ms); };

  it('signs in with the right password and resolves the session to an actor', async () => {
    const { token, session } = await auth.login(' asha@broker.in ', PW, { ip: '10.0.0.5' });
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(session.actor).toEqual(admin);
    const again = await auth.resolve(token);
    expect(again?.actor).toEqual(admin);
    const stored = await db.query<{ token_hash: string }>('SELECT token_hash FROM sessions');
    expect(JSON.stringify(stored.rows)).not.toContain(token);
    expect(await activity()).toContain('Asha Rao signed in.');
  });

  it('refuses a wrong password and an unknown email with the same answer', async () => {
    const wrong = await auth.login('asha@broker.in', 'not the password', {}).catch((e) => e);
    const unknown = await auth.login('nobody@broker.in', PW, {}).catch((e) => e);
    expect(wrong).toBeInstanceOf(AuthError);
    expect(unknown.message).toBe(wrong.message);
    const log = await activity();
    expect(log).toContain('Failed sign-in for Asha Rao (wrong password).');
    expect(log.join(' ')).not.toContain('nobody@broker.in');
    expect(log.join(' ')).not.toContain('not the password');
  });

  it('locks the account after five failures, for longer after each further failure, and unlocks on success', async () => {
    for (let i = 0; i < 4; i++) await expect(auth.login('asha@broker.in', 'wrong password!', {})).rejects.toMatchObject({ code: 'wrong' });
    await expect(auth.login('asha@broker.in', 'wrong password!', {})).rejects.toMatchObject({ code: 'locked', retryAfterSec: 60 });
    // even the right password is refused while locked
    await expect(auth.login('asha@broker.in', PW, {})).rejects.toMatchObject({ code: 'locked' });
    advance(61_000);
    await expect(auth.login('asha@broker.in', 'wrong password!', {})).rejects.toMatchObject({ code: 'locked', retryAfterSec: 120 });
    advance(121_000);
    await expect(auth.login('asha@broker.in', PW, {})).resolves.toBeTruthy();
    await expect(auth.login('asha@broker.in', 'wrong password!', {})).rejects.toMatchObject({ code: 'wrong' });
    expect((await activity()).some((t) => /locked for 2 minutes/.test(t))).toBe(true);
  });

  it('ends a session when idle too long, at its absolute expiry, and at sign-out', async () => {
    const a = await auth.login('asha@broker.in', PW, {});
    advance(59 * 60_000);
    expect(await auth.resolve(a.token)).toBeTruthy();
    advance(59 * 60_000);
    expect(await auth.resolve(a.token)).toBeTruthy(); // the last use renewed it
    advance(61 * 60_000);
    expect(await auth.resolve(a.token)).toBeUndefined();

    const b = await auth.login('asha@broker.in', PW, {});
    for (let i = 0; i < 9; i++) { advance(55 * 60_000); await auth.resolve(b.token); }
    expect(await auth.resolve(b.token)).toBeUndefined(); // past 8 hours, however busy

    const c = await auth.login('asha@broker.in', PW, {});
    await auth.logout(c.token);
    expect(await auth.resolve(c.token)).toBeUndefined();
    expect(await auth.resolve('made-up-token')).toBeUndefined();
    expect(await auth.resolve(undefined)).toBeUndefined();
  });

  it('keeps a switched-off person out and ends their sessions', async () => {
    const { user, password } = await auth.createUser(admin, { email: 'priya@broker.in', name: 'Priya', role: 'posp' });
    expect(password).toMatch(/^[A-Za-z0-9]{20}$/);
    const s = await auth.login('priya@broker.in', password!, {});
    expect(s.session.user.mustChangePassword).toBe(true);
    await auth.setDisabled(admin, user.id, true);
    expect(await auth.resolve(s.token)).toBeUndefined();
    await expect(auth.login('priya@broker.in', password!, {})).rejects.toMatchObject({ code: 'disabled' });
    await auth.setDisabled(admin, user.id, false);
    await expect(auth.login('priya@broker.in', password!, {})).resolves.toBeTruthy();
  });

  it('changes a password, signs out the other sessions, and resets on an administrator\'s request', async () => {
    const one = await auth.login('asha@broker.in', PW, {});
    const two = await auth.login('asha@broker.in', PW, {});
    await expect(auth.changePassword(one.session, 'wrong', 'a new long password')).rejects.toMatchObject({ code: 'bad_request' });
    await expect(auth.changePassword(one.session, PW, 'short')).rejects.toThrow(/at least 10/);
    await auth.changePassword(one.session, PW, 'a new long password');
    expect(await auth.resolve(one.token)).toBeTruthy();
    expect(await auth.resolve(two.token)).toBeUndefined();
    await expect(auth.login('asha@broker.in', PW, {})).rejects.toBeInstanceOf(AuthError);

    const p = await auth.createUser(admin, { email: 'arun@broker.in', name: 'Arun', role: 'desk', password: 'first password 1' });
    const r = await auth.resetPassword(admin, p.user.id);
    expect(r.password).toBeTruthy();
    expect(r.user.mustChangePassword).toBe(true);
    await expect(auth.login('arun@broker.in', r.password!, {})).resolves.toBeTruthy();
    expect((await activity()).join('\n')).not.toContain(r.password!);
  });

  it('keeps at least one active administrator and unique names and emails', async () => {
    await expect(auth.updateUser(admin, admin.id, { role: 'desk' })).rejects.toMatchObject({ code: 'conflict' });
    await expect(auth.setDisabled(admin, admin.id, true)).rejects.toMatchObject({ code: 'conflict' });
    await expect(auth.createUser(admin, { email: 'asha@broker.in', name: 'Other', role: 'desk', password: PW })).rejects.toMatchObject({ code: 'conflict' });
    await expect(auth.createUser(admin, { email: 'other@broker.in', name: 'asha rao', role: 'desk', password: PW })).rejects.toThrow(/name/);
    await expect(auth.createUser(admin, { email: 'not-an-email', name: 'X', role: 'desk', password: PW })).rejects.toMatchObject({ code: 'bad_request' });
    await expect(auth.createUser({ id: 'u9', name: 'Desk', role: 'desk' }, { email: 'x@y.in', name: 'X', role: 'admin', password: PW })).rejects.toMatchObject({ code: 'forbidden' });
  });

  it('never returns a password hash', async () => {
    await auth.createUser(admin, { email: 'priya@broker.in', name: 'Priya', role: 'posp', password: PW });
    const users = await auth.listUsers();
    const s = JSON.stringify(users);
    expect(s).not.toMatch(/scrypt|password_hash|passwordHash/);
    expect(users.map((u) => u.name)).toEqual(['Asha Rao', 'Priya']);
    expect(Object.keys(users[0]!).sort()).toEqual(['createdAt', 'disabled', 'email', 'id', 'mustChangePassword', 'name', 'role']);
  });

  it('creates the first administrator only when none exists', async () => {
    const fresh = await engines[0]!.open(); dbs.push(fresh);
    const runner = createRunner({ db: fresh, commands: [], bus: createBus(), now: () => clock });
    const a = createAuth({ db: fresh, now: () => clock, record: runner.record, scrypt: FAST_SCRYPT });
    expect(await a.ensureAdmin(undefined)).toEqual({ created: false, adminExists: false });
    const r = await a.ensureAdmin({ email: 'boss@broker.in', name: 'Boss' });
    expect(r).toMatchObject({ created: true, email: 'boss@broker.in' });
    expect(r.generatedPassword).toMatch(/^[A-Za-z0-9]{20}$/);
    expect(await a.ensureAdmin({ email: 'second@broker.in', name: 'Second' })).toEqual({ created: false, adminExists: true });
    await expect(a.login('boss@broker.in', r.generatedPassword!, {})).resolves.toBeTruthy();
  });
});
