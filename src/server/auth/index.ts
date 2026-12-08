/* Sign-in, sessions and accounts.

   - Accounts: email, name, role (admin, desk, posp), scrypt password hash.
   - Failed sign-ins lock the account after LOCK_AFTER attempts, for a time that doubles
     with each further failure (1, 2, 4 ... minutes, at most an hour).
   - Sessions are random 256-bit tokens; only their SHA-256 is stored. A session ends when
     it has been idle too long, at its absolute expiry, at sign-out, or when the account is
     switched off or its password is reset.
   - Every sign-in, failed sign-in, password change and account change is written to the
     Activity log, never with a password or token. */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Actor, AuditEntry, Role } from '../../core/kernel.js';
import { CommandError } from '../../core/kernel.js';
import type { PlatformDb } from '../db/index.js';
import { asDate } from '../db/index.js';
import { istIso } from '../db/time.js';
import { DEFAULT_SCRYPT, generatePassword, HashBusyError, HashGate, hashPassword as hashPasswordRaw, needsRehash, passwordProblem, verifyPassword as verifyPasswordRaw, type ScryptParams } from './passwords.js';

export { HashBusyError };

export const ROLES: readonly Role[] = ['admin', 'desk', 'posp'];
const ROLE_WORD: Record<Role, string> = { admin: 'administrator', desk: 'renewal desk', posp: 'POSP' };

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  disabled: boolean;
  mustChangePassword: boolean;
  lockedUntil?: string;
  lastLoginAt?: string;
  createdAt: string;
}

/** on a session made by the Halley Desk shared sign-in (./hd-session.ts) */
export interface SharedSession { sub: string; sid: string; checkAgainAt: Date; checkTriedAt?: Date }
/** what the shared sign-in stores with a session it starts; the two tokens arrive already encrypted */
export interface SharedSessionStart { sub: string; sid: string; refreshTokenSealed: string; idTokenSealed: string; identity: unknown; checkAgainAt: Date }

export interface Session { actor: Actor; user: AuthUser; tokenHash: string; expiresAt: string; shared?: SharedSession }

export class AuthError extends Error {
  constructor(public code: 'wrong' | 'locked' | 'disabled' | 'signed_out', message: string, public retryAfterSec?: number) {
    super(message); this.name = 'AuthError';
  }
}

export interface AuthOptions {
  db: PlatformDb;
  now: () => Date;
  /** writes one Activity entry (the runner's record) */
  record: (actor: Pick<Actor, 'name' | 'role'>, action: string, text: string) => Promise<AuditEntry>;
  scrypt?: ScryptParams;
  idleMs?: number;
  absoluteMs?: number;
  lockAfter?: number;
  /** password hashes running at once, and waiting; more are refused as busy */
  hashGate?: HashGate;
  /** wrong current passwords in a row on one session before that session is ended */
  changeAttempts?: number;
  /** Set when the Halley Desk shared sign-in is on (HD_SSO=on). Without it no shared session is started or
      accepted. `only`: sessions made with a password are not accepted either (HD_SSO_ONLY=on). A shared session
      ends after `idleMs` without a request (60 minutes) and `absoluteMs` in all (12 hours), or sooner when the
      product's own limits are stricter. */
  shared?: { only?: boolean; idleMs?: number; absoluteMs?: number };
}

export interface Auth {
  login(email: string, password: string, meta?: { ip?: string; userAgent?: string }): Promise<{ token: string; session: Session }>;
  resolve(token: string | undefined, opts?: { touch?: boolean }): Promise<Session | undefined>;
  logout(token: string | undefined): Promise<void>;
  /** start a session without a password, for a person the identity service has just vouched for (./hd-session.ts only) */
  startShared(userId: string, shared: SharedSessionStart, meta?: { ip?: string; userAgent?: string }): Promise<{ token: string; session: Session }>;
  changePassword(session: Session, current: string, next: string): Promise<void>;
  /** `recorded: false` when the caller writes the one Activity entry for what it does with the account (team.linkAccount) */
  createUser(by: Actor, input: { email: string; name: string; role: Role; password?: string }, o?: { recorded?: boolean }): Promise<{ user: AuthUser; password?: string }>;
  updateUser(by: Actor, id: string, input: { name?: string; role?: Role }): Promise<AuthUser>;
  setDisabled(by: Actor, id: string, disabled: boolean): Promise<AuthUser>;
  resetPassword(by: Actor, id: string, password?: string): Promise<{ user: AuthUser; password?: string }>;
  listUsers(): Promise<AuthUser[]>;
  getUser(id: string): Promise<AuthUser | undefined>;
  /** create the first administrator when there is none; returns the generated password once */
  ensureAdmin(admin: { email: string; name: string; password?: string } | undefined): Promise<{ created: boolean; email?: string; generatedPassword?: string; adminExists: boolean }>;
}

export const emailSchema = z.string().trim().toLowerCase().max(254).email('Enter a valid email address');
export const nameSchema = z.string().trim().min(1, 'Enter a name').max(80, 'Use at most 80 characters for the name')
  // eslint-disable-next-line no-control-regex
  .refine((s) => !/[\u0000-\u001f\u007f]/.test(s), 'The name cannot contain control characters');
export const roleSchema = z.enum(['admin', 'desk', 'posp'], { errorMap: () => ({ message: 'Choose admin, desk or posp as the role' }) });

function valid<T>(schema: z.ZodType<T, z.ZodTypeDef, unknown>, v: unknown): T {
  const r = schema.safeParse(v);
  if (!r.success) throw new CommandError('bad_request', r.error.issues[0]?.message ?? 'Please check the request.');
  return r.data;
}

interface UserRow {
  id: string; email: string; name: string; role: Role; password_hash: string; disabled: boolean; must_change_password: boolean;
  failed_attempts: number; locked_until: unknown; last_login_at: unknown; created_at: unknown;
}
const USER_COLS = 'id, email, name, role, password_hash, disabled, must_change_password, failed_attempts, locked_until, last_login_at, created_at';

function toUser(r: UserRow): AuthUser {
  const locked = asDate(r.locked_until);
  const last = asDate(r.last_login_at);
  return {
    id: r.id, email: r.email, name: r.name, role: r.role, disabled: !!r.disabled, mustChangePassword: !!r.must_change_password,
    ...(locked ? { lockedUntil: istIso(locked) } : {}),
    ...(last ? { lastLoginAt: istIso(last) } : {}),
    createdAt: istIso(asDate(r.created_at) ?? new Date(0)),
  };
}

export const hashToken = (token: string) => createHash('sha256').update(token, 'utf8').digest('hex');
const SYSTEM_WHO = { name: 'Automatic', role: 'system' as const };
const WRONG = 'The email or password is wrong.';
const lockedMessage = (sec: number) => `Too many failed attempts. Try again in ${Math.ceil(sec / 60)} minute${sec > 60 ? 's' : ''}.`;

/** failed sign-ins for addresses no account has, kept in memory so they lock like real accounts */
class UnknownFailures {
  private m = new Map<string, { n: number; lockedUntil: number }>();
  constructor(private max = 10_000) {}
  get(email: string) { return this.m.get(email); }
  fail(email: string, lockAfter: number, lockMinutes: (n: number) => number, now: number): { n: number; lockedUntil: number } {
    const prev = this.m.get(email);
    const n = (prev?.n ?? 0) + 1;
    const e = { n, lockedUntil: n >= lockAfter ? now + lockMinutes(n) * 60_000 : 0 };
    this.m.delete(email);
    this.m.set(email, e);
    // Map order is insertion order: drop the oldest when full
    while (this.m.size > this.max) this.m.delete(this.m.keys().next().value!);
    return e;
  }
}

export function createAuth(o: AuthOptions): Auth {
  const params = o.scrypt ?? DEFAULT_SCRYPT;
  const idleMs = o.idleMs ?? 4 * 3600_000;
  const absoluteMs = o.absoluteMs ?? 12 * 3600_000;
  /* a shared session lasts 12 hours and 60 idle minutes at most, or less where the product's own limits are stricter */
  const sharedIdleMs = Math.min(idleMs, o.shared?.idleMs ?? 60 * 60_000);
  const sharedAbsoluteMs = Math.min(absoluteMs, o.shared?.absoluteMs ?? 12 * 3600_000);
  const lockAfter = o.lockAfter ?? 5;
  const changeAttempts = o.changeAttempts ?? 5;
  const db = o.db;
  const gate = o.hashGate ?? new HashGate();
  const hashPassword = (pw: string, p: ScryptParams) => gate.run(() => hashPasswordRaw(pw, p));
  const verifyPassword = (pw: string, stored: string) => gate.run(() => verifyPasswordRaw(pw, stored));
  // compared against when the email is unknown or the account is locked, so the answer takes as long either way
  const dummyHash = hashPasswordRaw(generatePassword(), params);
  const unknown = new UnknownFailures();
  const wrongCurrent = new Map<string, number>();

  const lockMinutes = (failures: number) => Math.min(60, 2 ** Math.max(0, failures - lockAfter));

  async function findByEmail(email: string): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(`SELECT ${USER_COLS} FROM users WHERE email = $1`, [email]);
    return rows[0];
  }
  async function findById(id: string): Promise<UserRow | undefined> {
    const { rows } = await db.query<UserRow>(`SELECT ${USER_COLS} FROM users WHERE id = $1`, [id]);
    return rows[0];
  }
  async function activeAdminCount(): Promise<number> {
    const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE role = 'admin' AND NOT disabled`);
    return Number(rows[0]?.n ?? 0);
  }
  async function revokeAll(userId: string, except?: string): Promise<void> {
    await db.query('UPDATE sessions SET revoked_at = $2::timestamptz, hd_refresh_token = NULL, hd_id_token = NULL WHERE user_id = $1 AND revoked_at IS NULL AND token_hash <> $3',
      [userId, o.now().toISOString(), except ?? '']);
  }
  function requireAdmin(by: Actor): void {
    if (by.role !== 'admin' && by.role !== 'system') throw new CommandError('forbidden', 'Only an administrator can manage accounts.');
  }
  function checkPassword(pw: string, email: string): void {
    const p = passwordProblem(pw, email);
    if (p) throw new CommandError('bad_request', p);
  }
  async function mustFind(id: string): Promise<UserRow> {
    const u = await findById(id);
    if (!u) throw new CommandError('not_found', 'There is no account with this id.');
    return u;
  }
  function conflictOnDuplicate(err: unknown): never {
    const msg = String((err as { message?: string })?.message ?? '');
    const code = (err as { code?: string })?.code;
    if (code === '23505' || /duplicate key|unique/i.test(msg)) {
      throw new CommandError('conflict', /users_name/.test(msg) ? 'Another account already has this name. Names must differ, because records name their owner.' : 'Another account already uses this email address.');
    }
    throw err;
  }

  async function newSession(user: UserRow, meta: { ip?: string; userAgent?: string }, shared?: SharedSessionStart): Promise<{ token: string; session: Session }> {
    const token = randomBytes(32).toString('base64url');
    const now = o.now();
    const expires = new Date(now.getTime() + (shared ? sharedAbsoluteMs : absoluteMs));
    const th = hashToken(token);
    await db.query(
      `INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, ip, user_agent,
         hd_sub, hd_sid, hd_refresh_token, hd_id_token, hd_identity, check_again_at)
       VALUES ($1, $2, $3::timestamptz, $3::timestamptz, $4::timestamptz, $5, $6, $7, $8, $9, $10, $11::jsonb, $12::timestamptz)`,
      [th, user.id, now.toISOString(), expires.toISOString(), meta.ip?.slice(0, 64) ?? null, meta.userAgent?.slice(0, 300) ?? null,
        shared?.sub ?? null, shared?.sid ?? null, shared?.refreshTokenSealed ?? null, shared?.idTokenSealed ?? null,
        shared ? JSON.stringify(shared.identity) : null, shared?.checkAgainAt.toISOString() ?? null]);
    const u = toUser(user);
    return {
      token,
      session: {
        actor: { id: u.id, name: u.name, role: u.role }, user: u, tokenHash: th, expiresAt: istIso(expires),
        ...(shared ? { shared: { sub: shared.sub, sid: shared.sid, checkAgainAt: shared.checkAgainAt } } : {}),
      },
    };
  }

  const api: Auth = {
    async login(emailIn, password, meta = {}) {
      const email = String(emailIn ?? '').trim().toLowerCase();
      const user = email ? await findByEmail(email) : undefined;
      const now = o.now();
      /* An address no account has gets the same answers as a real account, in the same time,
         including the lock after repeated failures: neither the reply nor its timing tells
         whether an account exists. */
      if (!user) {
        await verifyPassword(String(password ?? ''), await dummyHash);
        const prior = email ? unknown.get(email) : undefined;
        if (prior && prior.lockedUntil > now.getTime()) {
          const sec = Math.ceil((prior.lockedUntil - now.getTime()) / 1000);
          throw new AuthError('locked', lockedMessage(sec), sec);
        }
        // the typed address is not recorded: people sometimes type a password into it
        await o.record(SYSTEM_WHO, 'signin', 'Failed sign-in: no account has the email address that was typed.');
        if (email) {
          const f = unknown.fail(email, lockAfter, lockMinutes, now.getTime());
          if (f.lockedUntil) { const mins = lockMinutes(f.n); throw new AuthError('locked', `Too many failed attempts. Try again in ${mins} minute${mins > 1 ? 's' : ''}.`, mins * 60); }
        }
        throw new AuthError('wrong', WRONG);
      }
      const lockedUntil = asDate(user.locked_until);
      if (lockedUntil && lockedUntil > now) {
        await verifyPassword(String(password ?? ''), await dummyHash);
        const sec = Math.ceil((lockedUntil.getTime() - now.getTime()) / 1000);
        await o.record({ name: user.name, role: user.role }, 'signin', `Sign-in refused for ${user.name}: the account is locked after repeated failed attempts.`);
        throw new AuthError('locked', lockedMessage(sec), sec);
      }
      const ok = await verifyPassword(String(password ?? ''), user.password_hash);
      if (!ok) {
        const { rows } = await db.query<{ n: number }>('UPDATE users SET failed_attempts = failed_attempts + 1 WHERE id = $1 RETURNING failed_attempts AS n', [user.id]);
        const n = Number(rows[0]?.n ?? 0);
        if (n >= lockAfter) {
          const mins = lockMinutes(n);
          await db.query('UPDATE users SET locked_until = $2::timestamptz WHERE id = $1', [user.id, new Date(now.getTime() + mins * 60_000).toISOString()]);
          await o.record({ name: user.name, role: user.role }, 'signin', `Failed sign-in for ${user.name} (wrong password, ${n} in a row). The account is locked for ${mins} minute${mins > 1 ? 's' : ''}.`);
          throw new AuthError('locked', `Too many failed attempts. Try again in ${mins} minute${mins > 1 ? 's' : ''}.`, mins * 60);
        }
        await o.record({ name: user.name, role: user.role }, 'signin', `Failed sign-in for ${user.name} (wrong password).`);
        throw new AuthError('wrong', WRONG);
      }
      if (user.disabled) {
        await o.record({ name: user.name, role: user.role }, 'signin', `Sign-in refused for ${user.name}: the account is switched off.`);
        throw new AuthError('disabled', 'This account is switched off. Ask your administrator.');
      }
      return db.tx(async () => {
        const rehash = needsRehash(user.password_hash, params) ? await hashPassword(String(password), params) : null;
        await db.query(
          `UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = $2::timestamptz,
             password_hash = COALESCE($3, password_hash) WHERE id = $1`,
          [user.id, now.toISOString(), rehash]);
        const s = await newSession({ ...user, last_login_at: now, locked_until: null, failed_attempts: 0 }, meta);
        await o.record({ name: user.name, role: user.role }, 'signin', `${user.name} signed in.`);
        return s;
      });
    },

    async resolve(token, opts = {}) {
      if (!token || token.length > 200) return undefined;
      const th = hashToken(token);
      const { rows } = await db.query<UserRow & { last_seen_at: unknown; expires_at: unknown; revoked_at: unknown; hd_sub: string | null; hd_sid: string | null; check_again_at: unknown; check_tried_at: unknown }>(
        `SELECT ${USER_COLS.split(', ').map((c) => 'u.' + c).join(', ')}, s.last_seen_at, s.expires_at, s.revoked_at,
                s.hd_sub, s.hd_sid, s.check_again_at, s.check_tried_at
         FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1`, [th]);
      const r = rows[0];
      if (!r || r.revoked_at || r.disabled) return undefined;
      /* a session made by the shared sign-in counts only while that sign-in is on (nobody would check it again
         otherwise); a session made with a password does not count once the product's own sign-in is switched off */
      const isShared = r.hd_sub !== null && r.hd_sub !== undefined;
      if (isShared ? !o.shared : o.shared?.only) return undefined;
      const now = o.now();
      const expires = asDate(r.expires_at)!;
      const seen = asDate(r.last_seen_at)!;
      if (expires <= now || now.getTime() - seen.getTime() > (isShared ? sharedIdleMs : idleMs)) return undefined;
      // written at most once a minute, so a busy screen does not write on every request
      if (opts.touch !== false && now.getTime() - seen.getTime() > 60_000) {
        await db.query('UPDATE sessions SET last_seen_at = $2::timestamptz WHERE token_hash = $1', [th, now.toISOString()]);
      }
      if (isShared) {
        // the person did not use a password, so a password someone else set does not hold them up
        const u = toUser({ ...r, must_change_password: false });
        const tried = asDate(r.check_tried_at);
        return {
          actor: { id: u.id, name: u.name, role: u.role }, user: u, tokenHash: th, expiresAt: istIso(expires),
          shared: { sub: r.hd_sub!, sid: r.hd_sid ?? '', checkAgainAt: asDate(r.check_again_at) ?? new Date(0), ...(tried ? { checkTriedAt: tried } : {}) },
        };
      }
      const u = toUser(r);
      return { actor: { id: u.id, name: u.name, role: u.role }, user: u, tokenHash: th, expiresAt: istIso(expires) };
    },

    async startShared(userId, shared, meta = {}) {
      if (!o.shared) throw new Error('The shared sign-in is switched off (HD_SSO); no shared session can be started.');
      const user = await findById(userId);
      if (!user || user.disabled) throw new AuthError('disabled', 'This account is switched off. Ask your administrator.');
      const now = o.now();
      return db.tx(async () => {
        await db.query('UPDATE users SET last_login_at = $2::timestamptz WHERE id = $1', [user.id, now.toISOString()]);
        const s = await newSession({ ...user, last_login_at: now, must_change_password: false }, meta, shared);
        await o.record({ name: user.name, role: user.role }, 'signin', `${user.name} signed in with Halley Desk.`);
        return s;
      });
    },

    async logout(token) {
      if (!token) return;
      const th = hashToken(token);
      const { rows } = await db.query<{ name: string; role: Role }>(
        `UPDATE sessions s SET revoked_at = $2::timestamptz, hd_refresh_token = NULL, hd_id_token = NULL FROM users u
         WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND u.id = s.user_id RETURNING u.name, u.role`, [th, o.now().toISOString()]);
      if (rows[0]) await o.record(rows[0], 'signin', `${rows[0].name} signed out.`);
    },

    async changePassword(session, current, next) {
      const user = await mustFind(session.user.id);
      if (!(await verifyPassword(String(current ?? ''), user.password_hash))) {
        /* someone holding a session must not be able to guess the password behind it without limit */
        const n = (wrongCurrent.get(session.tokenHash) ?? 0) + 1;
        if (n >= changeAttempts) {
          wrongCurrent.delete(session.tokenHash);
          await db.query('UPDATE sessions SET revoked_at = $2::timestamptz WHERE token_hash = $1 AND revoked_at IS NULL', [session.tokenHash, o.now().toISOString()]);
          await o.record({ name: user.name, role: user.role }, 'password', `${user.name} gave a wrong current password ${n} times in a row while changing their password; that session was signed out.`);
          throw new AuthError('signed_out', 'The current password was wrong too many times. Sign in again.');
        }
        if (wrongCurrent.size > 10_000) wrongCurrent.clear();
        wrongCurrent.set(session.tokenHash, n);
        await o.record({ name: user.name, role: user.role }, 'password', `${user.name} tried to change their password but the current password was wrong.`);
        throw new CommandError('bad_request', 'The current password is wrong.');
      }
      wrongCurrent.delete(session.tokenHash);
      checkPassword(next, user.email);
      if (await verifyPassword(next, user.password_hash)) throw new CommandError('bad_request', 'Choose a password different from the current one.');
      const hash = await hashPassword(next, params);
      await db.tx(async () => {
        await db.query(`UPDATE users SET password_hash = $2, must_change_password = false, password_changed_at = $3::timestamptz, updated_at = $3::timestamptz WHERE id = $1`,
          [user.id, hash, o.now().toISOString()]);
        await revokeAll(user.id, session.tokenHash);
        await o.record({ name: user.name, role: user.role }, 'password', `${user.name} changed their password. Their other sessions were signed out.`);
      });
    },

    async createUser(by, input, co = {}) {
      requireAdmin(by);
      const email = valid(emailSchema, input.email);
      const name = valid(nameSchema, input.name);
      const role = valid(roleSchema, input.role);
      const generated = input.password === undefined ? generatePassword() : undefined;
      const password = input.password ?? generated!;
      checkPassword(password, email);
      const hash = await hashPassword(password, params);
      const id = randomUUID();
      const nowIso = o.now().toISOString();
      try {
        await db.tx(async () => {
          await db.query(
            `INSERT INTO users (id, email, name, role, password_hash, must_change_password, password_changed_at, created_at, updated_at)
             VALUES ($1, $2, $3, $4, $5, true, $6::timestamptz, $6::timestamptz, $6::timestamptz)`,
            [id, email, name, role, hash, nowIso]);
          if (co.recorded !== false) await o.record(by, 'user', `${by.name} created an account for ${name} (${ROLE_WORD[role]}).`);
        });
      } catch (err) { conflictOnDuplicate(err); }
      return { user: toUser((await findById(id))!), ...(generated ? { password: generated } : {}) };
    },

    async updateUser(by, id, input) {
      requireAdmin(by);
      const user = await mustFind(id);
      const name = input.name === undefined ? user.name : valid(nameSchema, input.name);
      const role = input.role === undefined ? user.role : valid(roleSchema, input.role);
      if (name === user.name && role === user.role) return toUser(user);
      try {
        await db.tx(async () => {
          if (user.role === 'admin' && role !== 'admin' && !user.disabled && (await activeAdminCount()) <= 1) {
            throw new CommandError('conflict', 'At least one administrator must stay active. Make someone else an administrator first.');
          }
          await db.query('UPDATE users SET name = $2, role = $3, updated_at = $4::timestamptz WHERE id = $1', [id, name, role, o.now().toISOString()]);
          const changes: string[] = [];
          if (name !== user.name) changes.push(`renamed ${user.name} to ${name}`);
          if (role !== user.role) changes.push(`changed the role of ${name} from ${ROLE_WORD[user.role]} to ${ROLE_WORD[role]}`);
          await o.record(by, 'role', `${by.name} ${changes.join(' and ')}.`);
        });
      } catch (err) { if (err instanceof CommandError) throw err; conflictOnDuplicate(err); }
      return toUser((await findById(id))!);
    },

    async setDisabled(by, id, disabled) {
      requireAdmin(by);
      const user = await mustFind(id);
      if (user.disabled === disabled) return toUser(user);
      if (disabled && by.id === id) throw new CommandError('conflict', 'You cannot switch off your own account.');
      await db.tx(async () => {
        if (disabled && user.role === 'admin' && (await activeAdminCount()) <= 1) {
          throw new CommandError('conflict', 'At least one administrator must stay active.');
        }
        await db.query('UPDATE users SET disabled = $2, updated_at = $3::timestamptz WHERE id = $1', [id, disabled, o.now().toISOString()]);
        if (disabled) await revokeAll(id);
        await o.record(by, 'user', disabled ? `${by.name} switched off the account of ${user.name}. Their sessions were signed out.` : `${by.name} switched the account of ${user.name} back on.`);
      });
      return toUser((await findById(id))!);
    },

    async resetPassword(by, id, password) {
      requireAdmin(by);
      const user = await mustFind(id);
      const generated = password === undefined ? generatePassword() : undefined;
      const pw = password ?? generated!;
      checkPassword(pw, user.email);
      const hash = await hashPassword(pw, params);
      await db.tx(async () => {
        await db.query(
          `UPDATE users SET password_hash = $2, must_change_password = true, failed_attempts = 0, locked_until = NULL,
             password_changed_at = $3::timestamptz, updated_at = $3::timestamptz WHERE id = $1`, [id, hash, o.now().toISOString()]);
        await revokeAll(id);
        await o.record(by, 'password', `${by.name} reset the password of ${user.name}. ${user.name} must choose a new one at the next sign-in.`);
      });
      return { user: toUser((await findById(id))!), ...(generated ? { password: generated } : {}) };
    },

    async listUsers() {
      const { rows } = await db.query<UserRow>(`SELECT ${USER_COLS} FROM users ORDER BY lower(name)`);
      return rows.map(toUser);
    },

    async getUser(id) {
      const u = await findById(id);
      return u ? toUser(u) : undefined;
    },

    async ensureAdmin(admin) {
      const { rows } = await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM users WHERE role = 'admin'`);
      if (Number(rows[0]?.n ?? 0) > 0) return { created: false, adminExists: true };
      if (!admin) return { created: false, adminExists: false };
      const generated = admin.password === undefined ? generatePassword() : undefined;
      const r = await api.createUser({ id: 'system', name: 'Automatic', role: 'system' } as Actor, {
        email: admin.email, name: admin.name, role: 'admin', password: admin.password ?? generated,
      });
      return { created: true, email: r.user.email, adminExists: true, ...(generated ? { generatedPassword: generated } : {}) };
    },
  };
  return api;
}
