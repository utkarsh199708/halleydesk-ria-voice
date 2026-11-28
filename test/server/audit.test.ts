import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { verifyAudit } from '../../src/server/db/audit.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { engines } from './helpers.js';

const entry = (n: number) => ({ at: `2026-11-20T10:00:0${n % 10}.000+05:30`, who: 'Priya', role: 'posp' as const, action: 'note', text: `note ${n}`, policyNo: 'P' + n });

describe.each(engines)('Activity log on $name', (engine) => {
  let db: PlatformDb;
  beforeAll(async () => {
    db = await engine.open();
    for (let i = 1; i <= 5; i++) await db.tx((t) => new PgStore(t).appendAudit(entry(i)));
  });
  afterAll(async () => { await db.close(); });

  it('verifies an intact chain', async () => {
    const r = await verifyAudit(db);
    expect(r).toMatchObject({ ok: true, count: 5 });
  });

  it('refuses UPDATE, DELETE and TRUNCATE on the log', async () => {
    await expect(db.query(`UPDATE audit_log SET text = 'changed' WHERE seq = 2`)).rejects.toThrow(/append-only/);
    await expect(db.query('DELETE FROM audit_log WHERE seq = 2')).rejects.toThrow(/append-only/);
    await expect(db.query('TRUNCATE audit_log')).rejects.toThrow(/append-only/);
    expect((await verifyAudit(db)).ok).toBe(true);
  });

  it('keeps one order when several transactions append at the same time', async () => {
    await Promise.all(Array.from({ length: 10 }, (_, i) => db.tx((t) => new PgStore(t).appendAudit(entry(100 + i)))));
    expect(await verifyAudit(db)).toMatchObject({ ok: true, count: 15 });
  });

  it('detects an edited row even when the protection is switched off by the database owner', async () => {
    await db.tx(async (t) => {
      await t.query('ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete');
      await t.query(`UPDATE audit_log SET text = 'nothing happened' WHERE seq = 3`);
      const r = await verifyAudit(t);
      expect(r).toMatchObject({ ok: false, brokenAt: 3 });
      expect((r as { reason: string }).reason).toMatch(/changed after it was written/);
      throw new Error('undo the tampering');
    }).catch((e: Error) => { if (e.message !== 'undo the tampering') throw e; });
    expect((await verifyAudit(db)).ok).toBe(true);
  });

  it('detects a deleted row in the middle and rows cut off the end', async () => {
    await db.tx(async (t) => {
      await t.query('ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete');
      await t.query('DELETE FROM audit_log WHERE seq = 2');
      expect(await verifyAudit(t)).toMatchObject({ ok: false, brokenAt: 2 });
      throw new Error('undo');
    }).catch((e: Error) => { if (e.message !== 'undo') throw e; });
    await db.tx(async (t) => {
      await t.query('ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete');
      await t.query('DELETE FROM audit_log WHERE seq = (SELECT max(seq) FROM audit_log)');
      const r = await verifyAudit(t);
      expect(r).toMatchObject({ ok: false, brokenAt: 15 });
      expect((r as { reason: string }).reason).toMatch(/removed from the end/);
      throw new Error('undo');
    }).catch((e: Error) => { if (e.message !== 'undo') throw e; });
    expect((await verifyAudit(db)).ok).toBe(true);
  });

  it('detects a row whose hash was recomputed but whose successor still points at the old one', async () => {
    await db.tx(async (t) => {
      await t.query('ALTER TABLE audit_log DISABLE TRIGGER audit_log_no_update_or_delete');
      // a careful forger rewrites row 4 and its own hash; row 5 still names the old hash
      const { auditHash } = await import('../../src/server/db/audit.js');
      const prev = (await t.query<{ hash: string }>('SELECT hash FROM audit_log WHERE seq = 3')).rows[0]!.hash;
      const forged = { ...entry(4), text: 'forged' };
      await t.query('UPDATE audit_log SET text = $1, hash = $2 WHERE seq = 4', [forged.text, auditHash(4, forged, prev)]);
      const r = await verifyAudit(t);
      expect(r).toMatchObject({ ok: false, brokenAt: 5 });
      throw new Error('undo');
    }).catch((e: Error) => { if (e.message !== 'undo') throw e; });
  });
});
