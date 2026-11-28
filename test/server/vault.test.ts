import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PlatformDb } from '../../src/server/db/index.js';
import { checkVaultKey, createVault, maskPhoneNumbers, normalizeE164, scrubPhones, VaultError } from '../../src/server/vault.js';
import { engines, TEST_KEY } from './helpers.js';

describe('phone vault', () => {
  let db: PlatformDb;
  beforeAll(async () => { db = await engines[0]!.open(); });
  afterAll(async () => { await db.close(); });

  it('gives back the number it was given, and nothing for an unknown policy', async () => {
    const v = createVault(db, TEST_KEY);
    await v.put('HD-MOT-2026-00102', '+919876543210');
    expect(await v.get('HD-MOT-2026-00102')).toBe('+919876543210');
    expect(await v.get('HD-MOT-2026-99999')).toBeUndefined();
    await v.put('HD-MOT-2026-00102', '98765 00001');
    expect(await v.get('HD-MOT-2026-00102')).toBe('+919876500001');
  });

  it('stores nothing readable: no digits of the number, a fresh nonce each time', async () => {
    const v = createVault(db, TEST_KEY);
    await v.put('P-A', '+919812345678');
    await v.put('P-B', '+919812345678');
    const { rows } = await db.query<Record<string, string>>(`SELECT * FROM phone_vault WHERE policy_no IN ('P-A', 'P-B') ORDER BY policy_no`);
    const text = JSON.stringify(rows);
    for (const s of ['9812345678', '98123', '45678', '+91']) expect(text).not.toContain(s);
    expect(rows[0]!.nonce).not.toBe(rows[1]!.nonce);
    expect(rows[0]!.ciphertext).not.toBe(rows[1]!.ciphertext);
    expect(rows[0]!.lookup).toBe(rows[1]!.lookup);
  });

  it('finds the policies of a number however it is written', async () => {
    const v = createVault(db, TEST_KEY);
    await v.put('P-C', '+919800011111');
    await v.put('P-D', '+919800011111');
    expect(await v.findPolicies('+91 98000 11111')).toEqual(['P-C', 'P-D']);
    expect(await v.findPolicies('919800011111')).toEqual(['P-C', 'P-D']);
    expect(await v.findPolicies('not a number')).toEqual([]);
    await v.remove('P-C');
    expect(await v.findPolicies('9800011111')).toEqual(['P-D']);
  });

  it('fails loudly with a wrong key, and when a row is moved to another policy', async () => {
    await createVault(db, TEST_KEY).put('P-E', '+919811122233');
    const wrong = createVault(db, randomBytes(32).toString('base64'));
    const err = await wrong.get('P-E').catch((e) => e);
    expect(err).toBeInstanceOf(VaultError);
    expect(err.message).toMatch(/could not be decrypted/);
    expect(err.message).not.toMatch(/9811122233/);
    await db.query(`INSERT INTO phone_vault SELECT 'P-F', lookup, nonce, ciphertext, tag, key_version, updated_at FROM phone_vault WHERE policy_no = 'P-E'`);
    await expect(createVault(db, TEST_KEY).get('P-F')).rejects.toThrow(VaultError);
  });

  it('refuses something that is not a phone number, without repeating it', async () => {
    const v = createVault(db, TEST_KEY);
    const err = await v.put('P-G', '12345').catch((e) => e);
    expect(err).toBeInstanceOf(VaultError);
    expect(err.message).not.toContain('12345');
    expect(() => createVault(db, 'short')).toThrow(VaultError);
  });

  it('remembers which key the database was set up with', async () => {
    const other = await engines[0]!.open();
    expect(await checkVaultKey(other, TEST_KEY)).toBe('new');
    expect(await checkVaultKey(other, TEST_KEY)).toBe('same');
    const next = randomBytes(32).toString('base64');
    await expect(checkVaultKey(other, next)).rejects.toThrow(/not the key this database was set up with/);
    await createVault(other, TEST_KEY).put('P1', '+919876543210');
    expect(await checkVaultKey(other, next, { replaceIfDifferent: true })).toBe('replaced');
    expect(await createVault(other, next).get('P1')).toBeUndefined();
    await other.close();
  });
});

describe('masking phone numbers in text', () => {
  it('masks Indian mobile numbers in the forms people write them', () => {
    for (const n of ['+919876543210', '+91 98765 43210', '+91-98765-43210', '919876543210', '09876543210', '9876543210', '98765 43210']) {
      expect(maskPhoneNumbers(`call ${n} now`)).toBe('call 98XXX XX210 now');
    }
    expect(maskPhoneNumbers('+14155550123')).toBe('+14XXXXXX123');
  });

  it('leaves amounts, ids, times and the masked form alone', () => {
    const keep = ['₹16,600', 'HD-MOT-2026-00102', '1732080000000', '2026-11-20T10:00:00.000+05:30', '98XXX XX417', 'policy 12345678901', '5123456789'];
    for (const k of keep) expect(maskPhoneNumbers(k)).toBe(k);
    expect(normalizeE164('098765 43210')).toBe('+919876543210');
  });

  it('masks every string inside a value', () => {
    expect(scrubPhones({ a: ['9876543210'], b: { c: 'x 98765 43210' }, n: 5 })).toEqual({ a: ['98XXX XX210'], b: { c: 'x 98XXX XX210' }, n: 5 });
  });
});
