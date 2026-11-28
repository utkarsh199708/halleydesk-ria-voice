import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { CommandError, RIA, SYSTEM, type Actor } from '../../src/core/kernel.js';
import { createBus } from '../../src/server/bus.js';
import type { ServerEvent } from '../../src/server/contracts.js';
import { verifyAudit } from '../../src/server/db/audit.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { createRunner, type PlatformRunner } from '../../src/server/runner.js';
import { engines, FIXED_NOW, loose, testCommands, testRules } from './helpers.js';

const admin: Actor = { id: 'u1', name: 'Asha', role: 'admin' };
const posp: Actor = { id: 'u2', name: 'Priya', role: 'posp' };
const customer: Actor = { id: 'c1', name: 'Customer', role: 'customer' };

interface JobRow { effect_type: string; policy_no: string; run_at: Date | string; idem_key: string | null; status: string; payload: { by: Actor } }

describe.each(engines)('runner on $name', (engine) => {
  let db: PlatformDb;
  let runner: PlatformRunner;
  let events: ServerEvent[];
  const dbs: PlatformDb[] = [];
  beforeEach(async () => {
    db = await engine.open(); dbs.push(db);
    const bus = createBus();
    events = [];
    bus.subscribe((e) => events.push(e));
    runner = createRunner({ db, commands: testCommands, bus, now: () => FIXED_NOW, defaultRules: testRules });
  });
  afterAll(async () => { for (const d of dbs) await d.close(); });

  const jobs = async () => (await db.query<JobRow>('SELECT effect_type, policy_no, run_at, idem_key, status, payload FROM jobs ORDER BY id')).rows;
  const audits = async () => new PgStore(db).listAudit();

  it('commits the data change, its Activity entries and its effects together, then tells the screens', async () => {
    const r = await runner.run('test.call', { policyNo: 'P1' }, admin);
    expect(r).toEqual({ callId: 'C1' });
    expect(await loose(new PgStore(db)).get('call', 'C1')).toEqual({ id: 'C1', policyNo: 'P1' });
    const a = await audits();
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ who: 'Asha', role: 'admin', action: 'call', text: 'Asha asked Ria to call.', policyNo: 'P1', at: '2026-11-20T10:00:00.000+05:30' });
    const j = await jobs();
    expect(j.map((x) => x.effect_type)).toEqual(['start_call', 'send_message']);
    expect(j[0]!.payload.by).toEqual(admin);
    expect(j.every((x) => x.idem_key)).toBe(true);
    expect(events).toEqual([{ type: 'changed', policyNo: 'P1', version: expect.any(Number) }]);
    expect((await verifyAudit(db)).ok).toBe(true);
  });

  it('commits nothing and queues nothing when a command throws, and tells nobody', async () => {
    for (const as of ['command', 'system'] as const) {
      await expect(runner.run('test.fail', { policyNo: 'P1', as }, admin)).rejects.toThrow(as === 'command' ? CommandError : Error);
    }
    expect(await loose(new PgStore(db)).get('note', 'X1')).toBeUndefined();
    expect(await audits()).toEqual([]);
    expect(await jobs()).toEqual([]);
    expect(await new PgStore(db).nextId('note')).toBe(1);
    expect(events).toEqual([]);
  });

  it('cannot double a call or a message when the same command is retried', async () => {
    await runner.run('test.call', { policyNo: 'P1' }, admin);
    await runner.run('test.call', { policyNo: 'P1' }, admin);
    const j = await jobs();
    expect(j.filter((x) => x.effect_type === 'start_call')).toHaveLength(1);
    expect(j.filter((x) => x.effect_type === 'send_message')).toHaveLength(1);
    // the records and the Activity log still show both requests
    expect(await audits()).toHaveLength(2);
  });

  it('queues a planned call for its time, and cancels planned calls inside the same transaction', async () => {
    await runner.run('test.schedule', { policyNo: 'P1', at: '2026-11-21T11:30:00.000+05:30' }, admin);
    let j = await jobs();
    expect(new Date(j[0]!.run_at).toISOString()).toBe('2026-11-21T06:00:00.000Z');
    // cancel then plan again in one command: the new plan survives, the old one is cancelled
    await runner.run('test.schedule', { policyNo: 'P1', at: '2026-11-22T11:30:00.000+05:30', cancelFirst: true }, admin);
    j = await jobs();
    expect(j.map((x) => [x.effect_type, x.status])).toEqual([['schedule_call', 'cancelled'], ['schedule_call', 'pending']]);
    expect(j.some((x) => x.effect_type === 'cancel_scheduled')).toBe(false);
  });

  it('checks the role against the allow list; the system and Ria always pass; a customer never does', async () => {
    await expect(runner.run('test.call', { policyNo: 'P1' }, posp)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(runner.run('test.note', { policyNo: 'P1', text: 'x' }, customer)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(runner.run('test.call', { policyNo: 'P1' }, SYSTEM)).resolves.toBeTruthy();
    await expect(runner.run('test.note', { policyNo: 'P1', text: 'hi' }, RIA)).resolves.toBeTruthy();
    await expect(runner.run('test.note', { policyNo: 'P1', text: 'hi' }, posp)).resolves.toBeTruthy();
  });

  it('turns schema errors into readable bad requests and unknown names into not found', async () => {
    const err = (await runner.run('test.note', { policyNo: '' }, admin).catch((e: unknown) => e)) as CommandError;
    expect(err).toBeInstanceOf(CommandError);
    expect(err.code).toBe('bad_request');
    expect(err.message).toMatch(/^Please check the request\. policyNo: .*; text: is missing\.$/);
    await expect(runner.run('no.such', {}, admin)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('reads on a consistent snapshot that cannot write', async () => {
    await runner.run('test.note', { policyNo: 'P1', text: 'first' }, admin);
    const seen = await runner.read(async (store, rules) => {
      const before = await loose(store).list('note');
      return { before: before.length, rules };
    });
    expect(seen).toEqual({ before: 1, rules: testRules() });
    await expect(runner.read((store) => loose(store).put('note', 'Z', {}))).rejects.toThrow(/read-only/);
  });

  it('runs extra work inside the command transaction and rolls both back together', async () => {
    await expect(runner.runWith('test.note', { policyNo: 'P1', text: 'a' }, admin, async (tx) => {
      await tx.db.query(`INSERT INTO meta (key, value) VALUES ('probe', 'x')`);
      throw new Error('after failed');
    })).rejects.toThrow('after failed');
    expect((await db.query(`SELECT * FROM meta WHERE key = 'probe'`)).rows).toEqual([]);
    expect(await audits()).toEqual([]);
    const ok = await runner.runWith('test.note', { policyNo: 'P1', text: 'a' }, admin, async (tx, result) => ({ seen: result, rules: tx.rules }));
    expect(ok.after).toEqual({ seen: { id: 'N1' }, rules: testRules() });
  });

  it('lists the registered commands and refuses two with one name', () => {
    expect(runner.list().find((c) => c.name === 'test.call')).toEqual({ name: 'test.call', summary: 'Start a call and send a message', allow: ['admin', 'desk'] });
    expect(() => createRunner({ db, commands: [...testCommands, testCommands[0]!], bus: createBus(), now: () => FIXED_NOW })).toThrow(/Two commands/);
  });
});
