/* Secrets of API connections (bearer tokens, header keys, user:password): sealed with AES-256-GCM under a key
   derived from DATA_KEY (HKDF-SHA-256, info 'connection-secrets'), the same server key the phone vault derives its
   own keys from. A sealed value is 'v1.' and the base64url of nonce (12 bytes) | tag (16 bytes) | ciphertext.
   Only the server opens them, to make the request; they never go to the screens, the logs or an error message. */
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto';
import { decodeDataKey } from './config.js';

const PREFIX = 'v1.';
const NONCE = 12;
const TAG = 16;

export class SecretError extends Error {
  constructor(message: string) { super(message); this.name = 'SecretError'; }
}

export interface Secrets { seal(plain: string): string; open(sealed: string): string }

export function createSecrets(dataKey: string): Secrets {
  const ikm = decodeDataKey(dataKey);
  if (!ikm) throw new SecretError('The data key must be 32 bytes written in base64');
  const key = Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), 'connection-secrets', 32));
  return {
    seal(plain: string): string {
      if (typeof plain !== 'string') throw new SecretError('A secret must be text');
      const nonce = randomBytes(NONCE);
      const cipher = createCipheriv('aes-256-gcm', key, nonce);
      const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      return PREFIX + Buffer.concat([nonce, cipher.getAuthTag(), ct]).toString('base64url');
    },
    open(sealed: string): string {
      if (typeof sealed !== 'string' || !sealed.startsWith(PREFIX)) throw new SecretError('The stored secret is not in a form this server knows. Enter it again.');
      const raw = Buffer.from(sealed.slice(PREFIX.length), 'base64url');
      if (raw.length < NONCE + TAG) throw new SecretError('The stored secret is damaged. Enter it again.');
      try {
        const decipher = createDecipheriv('aes-256-gcm', key, raw.subarray(0, NONCE));
        decipher.setAuthTag(raw.subarray(NONCE, NONCE + TAG));
        return Buffer.concat([decipher.update(raw.subarray(NONCE + TAG)), decipher.final()]).toString('utf8');
      } catch {
        throw new SecretError('The stored secret could not be opened: the data key is not the one it was sealed with, or it was altered. Enter it again.');
      }
    },
  };
}
