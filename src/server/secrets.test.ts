import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createSecrets, SecretError } from './secrets.js';

const KEY = randomBytes(32).toString('base64');

describe('connection secrets', () => {
  it('seal and open round trip; every seal is different; the sealed form does not contain the secret', () => {
    const s = createSecrets(KEY);
    const a = s.seal('Bearer tok-123 ünïcode');
    const b = s.seal('Bearer tok-123 ünïcode');
    expect(a).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(a).not.toBe(b);
    expect(a).not.toContain('tok-123');
    expect(s.open(a)).toBe('Bearer tok-123 ünïcode');
    expect(s.open(s.seal(''))).toBe('');
  });

  it('refuses a changed value, another key, and a value in an unknown form', () => {
    const s = createSecrets(KEY);
    const sealed = s.seal('user:password');
    const raw = Buffer.from(sealed.slice(3), 'base64url');
    raw[raw.length - 1] ^= 1;
    expect(() => s.open('v1.' + raw.toString('base64url'))).toThrow(SecretError);
    expect(() => createSecrets(randomBytes(32).toString('base64')).open(sealed)).toThrow(/could not be opened/);
    expect(() => s.open('v2.' + sealed.slice(3))).toThrow(/not in a form/);
    expect(() => s.open('v1.abc')).toThrow(/damaged/);
    // the error never carries the secret
    try { createSecrets(randomBytes(32).toString('base64')).open(sealed); } catch (e) { expect(String(e)).not.toContain('password'); }
  });

  it('needs a proper data key', () => {
    expect(() => createSecrets('short')).toThrow(SecretError);
  });
});
