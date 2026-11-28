import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { migrate } from '../../src/server/db/migrate.js';
import { engines, loose, testRules } from './helpers.js';

describe.each(engines)('store on $name', (engine) => {
  let db: PlatformDb;
  beforeAll(async () => { db = await engine.open(); });
  afterAll(async () => { await db.close(); });
  const store = () => loose(new PgStore(db, { defaultRules: testRules }));

  it('migrations are applied once', async () => {
    expect(await migrate(db)).toEqual([]);
  });

  it('puts, gets, replaces and removes documents', async () => {
    const s = store();
    await s.put('lead', 'L1', { id: 'L1', policyNo: 'P1', status: 'open' });
    expect(await s.get('lead', 'L1')).toEqual({ id: 'L1', policyNo: 'P1', status: 'open' });
    await s.put('lead', 'L1', { id: 'L1', policyNo: 'P1', status: 'won' });
    expect((await s.get('lead', 'L1')).status).toBe('won');
    const v = await db.query<{ version: number }>(`SELECT version FROM docs WHERE kind = 'lead' AND id = 'L1'`);
    expect(Number(v.rows[0]!.version)).toBe(2);
    await s.remove('lead', 'L1');
    expect(await s.get('lead', 'L1')).toBeUndefined();
    expect(await s.get('other', 'L1')).toBeUndefined();
  });

  it('filters by equality on several fields, including booleans, numbers and null', async () => {
    const s = store();
    const docs = [
      { no: 'A', owner: 'Priya', due: true, premium: 16600, lang: 'ta', paused: null },
      { no: 'B', owner: 'Priya', due: false, premium: 9000, lang: 'en', paused: null },
      { no: 'C', owner: 'Arun', due: true, premium: 16600, lang: 'ta', paused: 'yes' },
    ];
    for (const d of docs) await s.put('policy', d.no, d);
    const ids = async (where: Record<string, string | number | boolean | null>) => (await s.list('policy', { where, orderBy: 'no' })).map((d) => d.no);
    expect(await ids({ owner: 'Priya' })).toEqual(['A', 'B']);
    expect(await ids({ owner: 'Priya', due: true })).toEqual(['A']);
    expect(await ids({ premium: 16600 })).toEqual(['A', 'C']);
    expect(await ids({ paused: null })).toEqual(['A', 'B']);
    expect(await ids({ owner: 'Nobody' })).toEqual([]);
    // the kind separates documents with the same id
    await s.put('lead', 'A', { no: 'A', owner: 'Priya' });
    expect((await s.list('policy')).length).toBe(3);
  });

  it('orders by a top-level field, numbers as numbers, with limit and descending order', async () => {
    const s = store();
    for (const [id, n] of [['x1', 10], ['x2', 9], ['x3', 100]] as const) await s.put('score', id, { id, n });
    expect((await s.list('score', { orderBy: 'n' })).map((d) => d.n)).toEqual([9, 10, 100]);
    expect((await s.list('score', { orderBy: 'n', desc: true, limit: 2 })).map((d) => d.n)).toEqual([100, 10]);
  });

  it('refuses field names that are not plain identifiers', async () => {
    const s = store();
    await expect(s.list('policy', { orderBy: "no'; DROP TABLE docs; --" })).rejects.toThrow(/not a plain field name/);
    await expect(s.list('policy', { where: { 'a b': 1 } })).rejects.toThrow(/not a plain field name/);
    await expect(s.list('policy', { limit: -1 })).rejects.toThrow(/limit/);
    expect((await s.list('policy')).length).toBe(3);
  });

  it('counts without gaps, and a rolled-back number is given again', async () => {
    const s = new PgStore(db);
    expect(await s.nextId('lead')).toBe(1);
    expect(await s.nextId('lead')).toBe(2);
    await expect(db.tx(async (t) => {
      expect(await new PgStore(t).nextId('lead')).toBe(3);
      throw new Error('stop');
    })).rejects.toThrow('stop');
    expect(await s.nextId('lead')).toBe(3);
    expect(await s.nextId('call')).toBe(1);
  });

  it('gives distinct numbers to transactions running at the same time', async () => {
    const got = await Promise.all(Array.from({ length: 8 }, () => db.tx((t) => new PgStore(t).nextId('parallel'))));
    expect([...got].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('keeps one rules document, with the default until one is saved', async () => {
    const s = new PgStore(db, { defaultRules: testRules });
    expect(await s.rules()).toEqual(testRules());
    await s.saveRules({ callingHours: { from: '11:00', to: '18:00' } } as never);
    await s.saveRules({ callingHours: { from: '12:00', to: '18:00' } } as never);
    expect(await s.rules()).toEqual({ callingHours: { from: '12:00', to: '18:00' } });
    const n = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM rules');
    expect(Number(n.rows[0]!.n)).toBe(1);
  });

  it('lists Activity entries newest first, by policy, by person and before an entry', async () => {
    const s = new PgStore(db);
    const at = (m: number) => `2026-11-20T10:0${m}:00.000+05:30`;
    await s.appendAudit({ at: at(1), who: 'Priya', role: 'posp', action: 'note', text: 'one', policyNo: 'P1' });
    const second = await s.appendAudit({ at: at(2), who: 'Arun', role: 'desk', action: 'note', text: 'two', policyNo: 'P2' });
    await s.appendAudit({ at: at(3), who: 'Priya', role: 'posp', action: 'note', text: 'three' });
    expect((await s.listAudit()).map((e) => e.text)).toEqual(['three', 'two', 'one']);
    expect((await s.listAudit({ policyNo: 'P1' })).map((e) => e.text)).toEqual(['one']);
    expect((await s.listAudit({ who: 'Priya', limit: 1 })).map((e) => e.text)).toEqual(['three']);
    expect((await s.listAudit({ before: second.id })).map((e) => e.text)).toEqual(['one']);
    expect((await s.listAudit({ before: at(3) })).map((e) => e.text)).toEqual(['two', 'one']);
    const e = (await s.listAudit({ policyNo: 'P2' }))[0]!;
    expect(e).toEqual({ id: second.id, at: at(2), who: 'Arun', role: 'desk', action: 'note', text: 'two', policyNo: 'P2' });
  });

  it('orders Activity entries by number, also past nine', async () => {
    const s = new PgStore(db);
    for (let i = 0; i < 12; i++) await s.appendAudit({ at: '2026-11-20T11:00:00.000+05:30', who: 'Many', role: 'desk', action: 'note', text: 'n' + i });
    const ids = (await s.listAudit({ who: 'Many' })).map((e) => Number(e.id));
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(ids).toHaveLength(12);
  });

  it('joins an open transaction from nested calls and from the outer handle', async () => {
    await expect(db.tx(async (t) => {
      await new PgStore(t).put('nested' as never, 'n1', { a: 1 } as never);
      await db.tx(async (inner) => { await new PgStore(inner).put('nested' as never, 'n2', { a: 2 } as never); });
      await new PgStore(db).put('nested' as never, 'n3', { a: 3 } as never);
      throw new Error('roll back all three');
    })).rejects.toThrow('roll back');
    expect(await loose(new PgStore(db)).list('nested')).toEqual([]);
  });
});
