/* Passwords: scrypt from node:crypto with a random salt per user. The parameters are stored
   with each hash, so they can be raised later without breaking existing accounts (an old
   hash is replaced at the next successful sign-in). */
import { randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';

export interface ScryptParams { N: number; r: number; p: number; keyLen: number }

/** OWASP's scrypt setting with 32 MiB per hash (N=2^15, r=8, p=3) */
export const DEFAULT_SCRYPT: ScryptParams = { N: 2 ** 15, r: 8, p: 3, keyLen: 32 };

/* Each hash takes 32 MiB and runs on libuv's small thread pool, which file and DNS work
   share. Without a limit, a flood of sign-ins from many addresses (each under its own
   rate limit) would queue unbounded memory and starve everything else on that pool. */
export class HashBusyError extends Error {
  constructor() { super('The server is busy checking passwords. Try again in a few seconds.'); this.name = 'HashBusyError'; }
}

/** at most `active` hashes at once and `queued` waiting; past that, HashBusyError at once */
export class HashGate {
  private running = 0;
  private waiting: (() => void)[] = [];
  constructor(readonly active = 2, readonly queued = 32) {}
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.running >= this.active) {
      if (this.waiting.length >= this.queued) throw new HashBusyError();
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.running++;
    }
    try {
      return await fn();
    } finally {
      // the slot passes straight to the next waiter, so `running` stays counted
      const next = this.waiting.shift();
      if (next) next(); else this.running--;
    }
  }
}

export const MIN_PASSWORD_LENGTH = 10;
export const MAX_PASSWORD_LENGTH = 256;

function derive(password: string, salt: Buffer, p: ScryptParams): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFC'), salt, p.keyLen, { N: p.N, r: p.r, p: p.p, maxmem: 256 * p.N * p.r + 1024 * 1024 }, (err, key) => {
      if (err) reject(err); else resolve(key);
    });
  });
}

/** scrypt$N$r$p$salt$hash with salt and hash in base64 */
export async function hashPassword(password: string, params: ScryptParams = DEFAULT_SCRYPT): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, params);
  return ['scrypt', params.N, params.r, params.p, salt.toString('base64'), key.toString('base64')].join('$');
}

function parse(stored: string): { params: ScryptParams; salt: Buffer; key: Buffer } | undefined {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return undefined;
  const [N, r, p] = parts.slice(1, 4).map(Number);
  if (![N, r, p].every((n) => Number.isInteger(n) && n > 0)) return undefined;
  const key = Buffer.from(parts[5]!, 'base64');
  return { params: { N: N!, r: r!, p: p!, keyLen: key.length }, salt: Buffer.from(parts[4]!, 'base64'), key };
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const h = parse(stored);
  if (!h || h.key.length < 16) return false;
  const key = await derive(password, h.salt, h.params);
  return key.length === h.key.length && timingSafeEqual(key, h.key);
}

export function needsRehash(stored: string, params: ScryptParams = DEFAULT_SCRYPT): boolean {
  const h = parse(stored);
  return !h || h.params.N !== params.N || h.params.r !== params.r || h.params.p !== params.p || h.params.keyLen !== params.keyLen;
}

/** a problem with the password in plain words, or undefined when it is acceptable */
export function passwordProblem(password: string, email?: string): string | undefined {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
  if (password.length > MAX_PASSWORD_LENGTH) return `Use at most ${MAX_PASSWORD_LENGTH} characters for the password.`;
  if (/^(.)\1*$/.test(password)) return 'The password cannot be one character repeated.';
  if (email && password.trim().toLowerCase() === email.trim().toLowerCase()) return 'The password cannot be the email address.';
  return undefined;
}

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
/** a password for a new or reset account: 20 characters, about 117 bits */
export function generatePassword(length = 20): string {
  let out = '';
  for (let i = 0; i < length; i++) out += ALPHABET[randomInt(ALPHABET.length)];
  return out;
}
