/* Phone numbers: the only place a customer's full number is kept.

   Each number is encrypted with AES-256-GCM under a key derived from DATA_KEY, with a fresh
   12-byte nonce per record and the policy number as associated data (a row copied onto
   another policy does not decrypt). Lookups by number use an HMAC-SHA-256 of the number
   under a second derived key, so the table holds nothing readable.

   This file also holds the masking used everywhere a number could slip into text: logs,
   error messages, job errors and API replies. */
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto';
import type { Db, PhoneVault } from './contracts.js';
import { decodeDataKey } from './config.js';

const KEY_VERSION = 1;

export class VaultError extends Error {
  constructor(message: string) { super(message); this.name = 'VaultError'; }
}

interface Keys { enc: Buffer; mac: Buffer }

function deriveKeys(dataKey: string): Keys {
  const ikm = decodeDataKey(dataKey);
  if (!ikm) throw new VaultError('The data key must be 32 bytes written in base64');
  const derive = (info: string) => Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), info, 32));
  return { enc: derive('halleydesk phone-vault encryption v1'), mac: derive('halleydesk phone-vault lookup v1') };
}

const E164 = /^\+[1-9]\d{7,14}$/;

/** +91 98765 43210, 098765-43210 and 9876543210 all become +919876543210 */
export function normalizeE164(input: string): string {
  const raw = input.replace(/[\s\-().]/g, '');
  let n = raw;
  if (/^0?[6-9]\d{9}$/.test(n)) n = '+91' + n.slice(-10);
  else if (/^91[6-9]\d{9}$/.test(n)) n = '+' + n;
  else if (/^00[1-9]\d{7,14}$/.test(n)) n = '+' + n.slice(2);
  if (!E164.test(n)) throw new VaultError('The phone number is not a complete number in international form');
  return n;
}

export function createVault(db: Db, dataKey: string): PhoneVault {
  const keys = deriveKeys(dataKey);
  const lookup = (e164: string) => createHmac('sha256', keys.mac).update(e164, 'utf8').digest('hex');

  return {
    async put(policyNo, e164) {
      if (!policyNo) throw new VaultError('A phone number must belong to a policy');
      const number = normalizeE164(e164);
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', keys.enc, nonce);
      cipher.setAAD(Buffer.from(policyNo, 'utf8'));
      const ct = Buffer.concat([cipher.update(number, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      await db.query(
        `INSERT INTO phone_vault (policy_no, lookup, nonce, ciphertext, tag, key_version) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (policy_no) DO UPDATE SET lookup = EXCLUDED.lookup, nonce = EXCLUDED.nonce, ciphertext = EXCLUDED.ciphertext,
           tag = EXCLUDED.tag, key_version = EXCLUDED.key_version, updated_at = now()`,
        [policyNo, lookup(number), nonce.toString('base64'), ct.toString('base64'), tag.toString('base64'), KEY_VERSION],
      );
    },

    async get(policyNo) {
      const { rows } = await db.query<{ nonce: string; ciphertext: string; tag: string; key_version: number }>(
        'SELECT nonce, ciphertext, tag, key_version FROM phone_vault WHERE policy_no = $1', [policyNo]);
      const r = rows[0];
      if (!r) return undefined;
      if (Number(r.key_version) !== KEY_VERSION) throw new VaultError(`The phone number of policy ${policyNo} was stored with key version ${r.key_version}, which this server does not have`);
      try {
        const decipher = createDecipheriv('aes-256-gcm', keys.enc, Buffer.from(r.nonce, 'base64'));
        decipher.setAAD(Buffer.from(policyNo, 'utf8'));
        decipher.setAuthTag(Buffer.from(r.tag, 'base64'));
        const out = Buffer.concat([decipher.update(Buffer.from(r.ciphertext, 'base64')), decipher.final()]).toString('utf8');
        if (!E164.test(out)) throw new Error('not a number');
        return out;
      } catch {
        throw new VaultError(`The phone number of policy ${policyNo} could not be decrypted: the data key is not the one it was stored with, or the record was altered`);
      }
    },

    async findPolicies(e164) {
      let number: string;
      try { number = normalizeE164(e164); } catch { return []; }
      const { rows } = await db.query<{ policy_no: string }>('SELECT policy_no FROM phone_vault WHERE lookup = $1 ORDER BY policy_no', [lookup(number)]);
      return rows.map((r) => r.policy_no);
    },

    async remove(policyNo) {
      await db.query('DELETE FROM phone_vault WHERE policy_no = $1', [policyNo]);
    },
  };
}

/** A fingerprint of the data key, kept in `meta`, so a server started with a different key
    stops instead of failing later on every call. */
export async function checkVaultKey(db: Db, dataKey: string, opts: { replaceIfDifferent?: boolean } = {}): Promise<'new' | 'same' | 'replaced'> {
  const keys = deriveKeys(dataKey);
  const fp = createHmac('sha256', keys.mac).update('key fingerprint', 'utf8').digest('hex');
  const { rows } = await db.query<{ value: string }>(`SELECT value FROM meta WHERE key = 'vault_key_fingerprint'`);
  const have = rows[0]?.value;
  if (have && timingSafeEqual(Buffer.from(have), Buffer.from(fp))) return 'same';
  if (have && !opts.replaceIfDifferent) {
    throw new VaultError('DATA_KEY is not the key this database was set up with. Phone numbers stored with the old key cannot be read. Start the server with the original DATA_KEY.');
  }
  await db.query(
    `INSERT INTO meta (key, value) VALUES ('vault_key_fingerprint', $1)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [fp]);
  if (have) {
    // only for demo mode with a key made per run: the old rows can never be read again
    await db.query('DELETE FROM phone_vault');
    return 'replaced';
  }
  return 'new';
}

/* ---------- Masking ---------- */

/* Indian mobile numbers in the forms people and systems write them: +91 98765 43210,
   +919876543210, 919876543210, 09876543210, 98765-43210, 9876543210. Digits on either side
   stop a match, so amounts, ids and timestamps are left alone. */
const INDIAN_MOBILE = /(?<![\d+])(?:\+?91[\s-]?|0)?([6-9]\d)(\d{3})[\s-]?(\d{2})(\d{3})(?!\d)/g;
/** any other number in E.164 form */
const OTHER_E164 = /(?<![\d+])\+(?!91)[1-9]\d{7,14}(?!\d)/g;

/** 9876543210 becomes 98XXX XX210 (the masked form the records use) */
export function maskPhoneNumbers(text: string): string {
  return text
    .replace(INDIAN_MOBILE, (_m, a: string, _b: string, _c: string, d: string) => `${a}XXX XX${d}`)
    .replace(OTHER_E164, (m) => m.slice(0, 3) + 'X'.repeat(Math.max(0, m.length - 6)) + m.slice(-3));
}

export function containsPhoneNumber(text: string): boolean {
  return maskPhoneNumbers(text) !== text;
}

/** copy of a JSON-like value with every string masked */
export function scrubPhones<T>(value: T, depth = 0): T {
  if (depth > 64) return value;
  if (typeof value === 'string') return maskPhoneNumbers(value) as unknown as T;
  if (Array.isArray(value)) return value.map((v) => scrubPhones(v, depth + 1)) as unknown as T;
  if (value && typeof value === 'object' && !(value instanceof Date) && !Buffer.isBuffer(value)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = scrubPhones(v, depth + 1);
    return out as T;
  }
  return value;
}
