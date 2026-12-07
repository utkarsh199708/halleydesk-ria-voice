/* Halley Desk shared sign-in: the product session and the person's account.

   The identity service says who the person is (./hd-sso.ts). This file decides whether they may
   come into Ria Voice, finds or makes their account, starts the product's own session for them
   (the same cookie and table as a password sign-in) and keeps that session checked.

   - Roles: administrator is admin, operations is desk, dealer is posp. finance, compliance and
     read-only have no place in this product and are refused.
   - The account is found by the identity service's id for the person (`hd_sub`), then by email
     address, ignoring case. A match by email is linked and written to the Activity log.
   - Records in this product name their owner by the account's NAME. An existing account's
     name, id and role are never changed from a token. The token must allow at least the role
     the account has; when it allows less, the person is refused, not let in with more than the
     identity service gives them.
   - With no match an account is made from the token's name, email and role, unless the name is
     already used here: the name would hand that person's customers to someone else.
   - Every five minutes a session asks the identity service again (refresh), one request at a
     time. A clear "no" ends the session. No answer: the session carries on with what was last
     accepted, asks again no more often than every 30 seconds, and ends when there is still no
     answer 10 minutes after the check was due. */
import type { Actor, AuditEntry, Role } from '../../core/kernel.js';
import { CommandError } from '../../core/kernel.js';
import type { PlatformDb } from '../db/index.js';
import { asDate } from '../db/index.js';
import type { Auth, Session } from './index.js';
import { AuthError, hashToken } from './index.js';
import { Refused, SsoError, type HdIdentity, type HdRole, type HdSignedIn, type HdSso } from './hd-sso.js';

export const CHECK_EVERY_MS = 5 * 60_000;
export const RETRY_AFTER_MS = 30_000;
export const GRACE_MS = 10 * 60_000;

const ROLE_FOR: Partial<Record<HdRole, Role>> = { administrator: 'admin', operations: 'desk', dealer: 'posp' };
const RANK: Record<Role, number> = { posp: 1, desk: 2, admin: 3 };
const ROLE_WORD: Record<Role, string> = { admin: 'administrator', desk: 'renewal desk', posp: 'POSP' };
const SYSTEM: Actor = { id: 'system', name: 'Automatic', role: 'system' };
const SYSTEM_WHO = { name: 'Automatic', role: 'system' as const };

/** the highest role in this product that the identity service's roles give, if any */
export function productRole(roles: readonly HdRole[]): Role | undefined {
  let best: Role | undefined;
  for (const r of roles) {
    const mapped = ROLE_FOR[r];
    if (mapped && (!best || RANK[mapped] > RANK[best])) best = mapped;
  }
  return best;
}

/** May a person with these roles use an account of this role? Throws Refused when not. Returns the role the token gives. */
function admit(identity: HdIdentity, accountRole?: Role): Role {
  const given = productRole(identity.roles);
  if (!given) throw new Refused('role_not_allowed', 'none of the roles in the token has a place in this product');
  if (accountRole && RANK[accountRole] > RANK[given]) throw new Refused('role_mismatch', `the account is ${ROLE_WORD[accountRole]} here and the token gives ${ROLE_WORD[given]}`);
  return given;
}

export interface HdSessionsOptions {
  db: PlatformDb;
  sso: HdSso;
  /** made with `shared` set (createAuth), or no shared session is accepted */
  auth: Auth;
  now: () => Date;
  /** writes one Activity entry (the runner's record) */
  record: (actor: Pick<Actor, 'name' | 'role'>, action: string, text: string) => Promise<AuditEntry>;
  log?: { warn(o: object, msg: string): void };
  /** Is an active person of this name on the team without an account? Their customers are tied to the name. */
  nameOnTeam?: (name: string) => Promise<boolean>;
}

export interface HdSessions {
  readonly sso: HdSso;
  /** after a finished sign-in: find, link or make the account and start the product session. Throws Refused. */
  signIn(signedIn: HdSignedIn, meta?: { ip?: string; userAgent?: string }): Promise<{ token: string; session: Session }>;
  /** the Auth's resolve, with the five-minute check added for shared sessions */
  resolve: Auth['resolve'];
  /** the identity service says a session (or every session of a person) is over; returns how many were deleted */
  endBy(who: { sub?: string; sid?: string }): Promise<number>;
  /** delete the session behind this cookie; gives back the id token of a shared session for the sign-out address */
  signOut(token: string | undefined): Promise<{ idToken?: string }>;
  /** for the top bar: the shared session behind this cookie, checked as on every request, with the products and
      name the identity service last gave. Undefined for no session or a session made with a password. */
  barFor(token: string | undefined): Promise<{ tokenHash: string; products: unknown[]; name: string } | undefined>;
}

interface AccountRow { id: string; name: string; role: Role; disabled: boolean; hd_sub: string | null }
const ACCOUNT_COLS = 'id, name, role, disabled, hd_sub';

export function createHdSessions(o: HdSessionsOptions): HdSessions {
  const { db, sso, auth } = o;
  const checking = new Map<string, Promise<Session | undefined>>();

  async function account(signedIn: HdSignedIn): Promise<AccountRow> {
    const id = signedIn.identity;
    // accounts keep their email address in lower case, so this match ignores case
    const email = id.email.trim().toLowerCase();
    const bySub = (await db.query<AccountRow>(`SELECT ${ACCOUNT_COLS} FROM users WHERE hd_sub = $1`, [id.sub])).rows[0];
    const found = bySub ?? (await db.query<AccountRow>(`SELECT ${ACCOUNT_COLS} FROM users WHERE email = $1`, [email])).rows[0];
    if (found) {
      if (found.hd_sub && found.hd_sub !== id.sub) throw new Refused('account_linked_elsewhere', 'the account with this email address is linked to another person in the identity service');
      if (found.disabled) throw new Refused('account_disabled', 'the account is switched off');
      admit(id, found.role);
      if (!found.hd_sub) {
        // the name, id and role stay as they are: records name their owner by the account's name
        await db.query('UPDATE users SET hd_sub = $2, updated_at = $3::timestamptz WHERE id = $1 AND hd_sub IS NULL', [found.id, id.sub, o.now().toISOString()]);
        await o.record(SYSTEM_WHO, 'user', `The account of ${found.name} was linked to their Halley Desk sign-in, matched by email address. Name and role were not changed.`);
      }
      return found;
    }
    const role = admit(id);
    const name = id.name?.trim();
    if (!name) throw new Refused('name_missing', 'the token has no name to make an account from');
    const sameName = (await db.query<{ id: string }>('SELECT id FROM users WHERE lower(name) = lower($1)', [name])).rows[0];
    if (sameName) throw new Refused('name_taken', 'another account already has this name');
    if (await o.nameOnTeam?.(name)) throw new Refused('name_taken', 'a person of this name is on the team without an account; an administrator gives them one with this email address');
    // the password is random and shown to nobody; the person signs in with Halley Desk
    const made = await auth.createUser(SYSTEM, { email, name, role }, { recorded: false });
    await db.query('UPDATE users SET hd_sub = $2 WHERE id = $1', [made.user.id, id.sub]);
    await o.record(SYSTEM_WHO, 'user', `An account was made for ${made.user.name} (${ROLE_WORD[role]}) at their first sign-in with Halley Desk.`);
    return { id: made.user.id, name: made.user.name, role, disabled: false, hd_sub: id.sub };
  }

  /* what is kept with the session from the last accepted token; products and name are for the top bar */
  const stored = (id: HdIdentity) => ({ email: id.email, roles: id.roles, ...(id.dealer ? { dealer: id.dealer } : {}), products: id.products, ...(id.name ? { name: id.name } : {}) });

  async function end(s: Session, why: string): Promise<undefined> {
    const { rows } = await db.query<{ token_hash: string }>('DELETE FROM sessions WHERE token_hash = $1 RETURNING token_hash', [s.tokenHash]);
    if (rows[0]) await o.record({ name: s.user.name, role: s.user.role }, 'signin', `${s.user.name} was signed out: ${why}`);
    return undefined;
  }

  /** the check that is due: ask the identity service once and store what it says */
  async function check(s: Session): Promise<Session | undefined> {
    const { rows } = await db.query<{ hd_sub: string | null; hd_refresh_token: string | null; check_again_at: unknown; check_tried_at: unknown }>(
      'SELECT hd_sub, hd_refresh_token, check_again_at, check_tried_at FROM sessions WHERE token_hash = $1 AND revoked_at IS NULL', [s.tokenHash]);
    const row = rows[0];
    if (!row || !row.hd_sub) return undefined;
    const t = o.now();
    const due = asDate(row.check_again_at) ?? new Date(0);
    // another request finished the check while this one waited
    if (t <= due) return s;
    const tooLong = t.getTime() - due.getTime() > GRACE_MS;
    const tried = asDate(row.check_tried_at);
    if (tried && t.getTime() - tried.getTime() < RETRY_AFTER_MS) {
      return tooLong ? end(s, 'Halley Desk could not be asked about the session for 10 minutes.') : s;
    }
    try {
      if (!row.hd_refresh_token) throw new Refused('sealed_invalid', 'the session has no stored refresh token');
      const fresh = await sso.refresh(sso.unseal(row.hd_refresh_token), row.hd_sub);
      admit(fresh.identity, s.user.role);
      const again = new Date(o.now().getTime() + CHECK_EVERY_MS);
      await db.query(
        `UPDATE sessions SET hd_sid = $2, hd_refresh_token = $3, hd_id_token = $4, hd_identity = $5::jsonb,
           check_again_at = $6::timestamptz, check_tried_at = NULL WHERE token_hash = $1`,
        [s.tokenHash, fresh.identity.sid, sso.seal(fresh.refreshToken), sso.seal(fresh.idToken), JSON.stringify(stored(fresh.identity)), again.toISOString()]);
      return { ...s, shared: { sub: row.hd_sub, sid: fresh.identity.sid, checkAgainAt: again } };
    } catch (err) {
      if (err instanceof Refused) {
        o.log?.warn({ reason: err.reason, detail: err.detail }, 'shared sign-in: the session check was answered with a no; the session is ended');
        return end(s, 'Halley Desk no longer allows the session.');
      }
      if (err instanceof SsoError) {
        o.log?.warn({ detail: err.message, sessionEnded: tooLong }, 'shared sign-in: the identity service could not be asked about a session');
        if (tooLong) return end(s, 'Halley Desk could not be asked about the session for 10 minutes.');
        await db.query('UPDATE sessions SET check_tried_at = $2::timestamptz WHERE token_hash = $1', [s.tokenHash, t.toISOString()]);
        return { ...s, shared: { ...s.shared!, checkTriedAt: t } };
      }
      throw err;
    }
  }

  async function resolve(token: string | undefined, opts?: { touch?: boolean }): Promise<Session | undefined> {
    const s = await auth.resolve(token, opts);
    if (!s?.shared || o.now() <= s.shared.checkAgainAt) return s;
    // one check at a time for a session: requests that arrive meanwhile wait for the same answer
    let running = checking.get(s.tokenHash);
    if (!running) {
      running = check(s).finally(() => { checking.delete(s.tokenHash); });
      checking.set(s.tokenHash, running);
    }
    return running;
  }

  return {
    sso,

    async signIn(signedIn, meta = {}) {
      try {
        return await db.tx(async () => {
          const a = await account(signedIn);
          const id = signedIn.identity;
          return auth.startShared(a.id, {
            sub: id.sub, sid: id.sid, refreshTokenSealed: sso.seal(signedIn.refreshToken), idTokenSealed: sso.seal(signedIn.idToken),
            identity: stored(id), checkAgainAt: new Date(o.now().getTime() + CHECK_EVERY_MS),
          }, meta);
        });
      } catch (err) {
        // the account could not be made (a name or email address the product does not accept, or taken a moment ago)
        if (err instanceof CommandError) throw new Refused('account_not_created', err.message);
        if (err instanceof AuthError) throw new Refused('account_disabled', 'the account is switched off');
        throw err;
      }
    },

    resolve,

    async barFor(token) {
      const s = await resolve(token);
      if (!s?.shared) return undefined;
      const { rows } = await db.query<{ hd_identity: unknown }>('SELECT hd_identity FROM sessions WHERE token_hash = $1', [s.tokenHash]);
      let kept = rows[0]?.hd_identity;
      if (typeof kept === 'string') { try { kept = JSON.parse(kept); } catch { kept = undefined; } }
      const k = (kept && typeof kept === 'object' ? kept : {}) as { products?: unknown; name?: unknown };
      /* a session started before the bar kept no products: until its next check (at most five minutes) it shows this
         product only */
      const products = Array.isArray(k.products) ? k.products : [];
      const name = typeof k.name === 'string' && k.name.trim() ? k.name.trim() : s.user.name;
      return { tokenHash: s.tokenHash, products, name };
    },

    async endBy(who) {
      if (!who.sid && !who.sub) return 0;
      const { rows } = await db.query<{ name: string; role: Role }>(
        `DELETE FROM sessions s USING users u WHERE u.id = s.user_id AND ${who.sid ? 's.hd_sid' : 's.hd_sub'} = $1 RETURNING u.name, u.role`,
        [who.sid ?? who.sub]);
      const seen = new Set<string>();
      for (const r of rows) {
        if (seen.has(r.name)) continue;
        seen.add(r.name);
        await o.record({ name: r.name, role: r.role }, 'signin', `${r.name} was signed out by Halley Desk.`);
      }
      return rows.length;
    },

    async signOut(token) {
      if (!token || token.length > 200) return {};
      const { rows } = await db.query<{ name: string; role: Role; hd_id_token: string | null; revoked_at: unknown }>(
        `DELETE FROM sessions s USING users u WHERE u.id = s.user_id AND s.token_hash = $1 AND s.hd_sub IS NOT NULL
         RETURNING u.name, u.role, s.hd_id_token, s.revoked_at`, [hashToken(token)]);
      const row = rows[0];
      // a session made with a password is signed out the product's own way
      if (!row) { await auth.logout(token); return {}; }
      if (!row.revoked_at) await o.record({ name: row.name, role: row.role }, 'signin', `${row.name} signed out.`);
      let idToken: string | undefined;
      try { idToken = row.hd_id_token ? sso.unseal(row.hd_id_token) : undefined; } catch { idToken = undefined; }
      return idToken ? { idToken } : {};
    },
  };
}
