/* POST /api/cmd/records.erase does the whole job: the records (the core command), then the full number in the
   vault, the customer's cached spoken lines and their call recordings, with one Activity entry that does not name
   the customer, and a plain report of anything that could not be deleted. In-memory database, temporary DATA_DIR. */
import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { PhoneVault } from '../../src/server/contracts.js';
import { FileAudioCache } from '../../src/voice/cache/index.js';
import { importList } from '../ops/helpers.js';
import { appWorld, ORIGIN, type AppWorld } from './app-world.js';

const NO = 'HD-E-0001';

let a: AppWorld | undefined;
afterEach(async () => {
  if (!a) return;
  await a.app.close(); await a.w.close();
  await rm(a.dir, { recursive: true, force: true });
  a = undefined;
});

async function setUp(vaultOver?: (v: PhoneVault) => PhoneVault): Promise<{ callId: string }> {
  let callId = '';
  a = await appWorld({
    ...(vaultOver ? { vault: vaultOver } : {}),
    before: async (w) => {
      await importList(w, [{ no: NO, name: 'Ravi Shankar', phone: '9876500501', expiresInDays: 5 }, { no: 'HD-E-0002', name: 'Other Person', phone: '9876500502', expiresInDays: 5 }]);
      for (let i = 0; i < 3; i++) { await w.ops.scheduler.runOnce(); w.clock.advance(61_000); }
      callId = (await w.store.list('call', { where: { policyNo: NO } }))[0]!.id;
    },
  });
  const { w, dir } = a;
  await mkdir(join(dir, 'recordings'), { recursive: true });
  await writeFile(join(dir, 'recordings', callId + '.wav'), 'RIFF');
  const other = (await w.store.list('call', { where: { policyNo: 'HD-E-0002' } }))[0]!.id;
  await writeFile(join(dir, 'recordings', other + '.wav'), 'RIFF');
  const cache = new FileAudioCache(join(dir, 'audio'));
  await cache.put('k-personal', Buffer.from('a'), { scope: 'policy:' + NO, lang: 'en', chars: 10 });
  await cache.put('k-other', Buffer.from('b'), { scope: 'policy:HD-E-0002', lang: 'en', chars: 10 });
  await cache.put('k-shared', Buffer.from('c'), { scope: 'shared', lang: 'en', chars: 10 });
  return { callId };
}

const erase = (cookie: string) => a!.app.inject({
  method: 'POST', url: '/api/cmd/records.erase', payload: { policyNo: NO, confirm: true },
  headers: { origin: ORIGIN, 'x-requested-with': 'fetch', cookie },
});

describe('POST /api/cmd/records.erase', () => {
  it('erases the records, then the number, the cached audio and the recordings, and says so once without the name', async () => {
    const { callId } = await setUp();
    const { vault, dir, w, cookie } = a!;
    expect(await vault.get(NO)).toBe('+919876500501');

    const r = await erase(cookie.admin);
    expect(r.statusCode).toBe(200);
    const body = r.json() as { ok: boolean; result: { server: { complete: boolean; deleted: unknown; failed: unknown[] } } };
    expect(body.result.server).toMatchObject({ complete: true, deleted: { phone: true, audioClips: 1, recordings: 1 }, failed: [] });

    expect(await vault.get(NO)).toBeUndefined();
    expect(await vault.findPolicies('+919876500501')).toEqual([]);
    expect(await vault.get('HD-E-0002')).toBe('+919876500502');
    expect(existsSync(join(dir, 'recordings', callId + '.wav'))).toBe(false);
    const fresh = new FileAudioCache(join(dir, 'audio'));
    expect(await fresh.stats()).toMatchObject({ shared: 1, personal: 1 });
    expect(await fresh.removeScope('policy:' + NO)).toBe(0);

    const policy = await w.store.get('policy', NO);
    expect(policy?.name).toBe('Forgotten customer');
    const entries = (await w.store.listAudit({ policyNo: NO })).filter((a) => a.text.startsWith('Deleted outside the records'));
    expect(entries).toHaveLength(1);
    expect(entries[0]!.text).toBe('Deleted outside the records after erasing the customer on policy ' + NO +
      ': the full phone number in the encrypted store, 1 cached spoken line with the customer\'s details, 1 call recording.');
    expect(entries[0]!.text).not.toContain('Ravi');
  });

  it('is for an administrator only', async () => {
    await setUp();
    const { vault, cookie } = a!;
    expect((await erase(cookie.desk)).statusCode).toBe(403);
    expect(await vault.get(NO)).toBe('+919876500501');
  });

  it('says plainly what it could not delete, and a second run deletes it', async () => {
    let broken = true;
    await setUp((v) => ({ ...v, get: v.get, put: v.put, findPolicies: v.findPolicies, remove: async (no) => { if (broken) throw new Error('database is read-only'); return v.remove(no); } }));
    const { cookie } = a!;
    const r = await erase(cookie.admin);
    expect(r.statusCode).toBe(200);
    const s = (r.json() as { result: { server: { complete: boolean; failed: { what: string }[]; message: string } } }).result.server;
    expect(s.complete).toBe(false);
    expect(s.failed.map((f) => f.what)).toEqual(['the full phone number in the encrypted store']);
    expect(s.message).toMatch(/Not deleted: the full phone number in the encrypted store \(database is read-only\)\. Run the erasure again to try these again\./);

    broken = false;
    const again = (await erase(cookie.admin)).json() as { result: { server: { complete: boolean; deleted: { phone: boolean } } } };
    expect(again.result.server).toMatchObject({ complete: true, deleted: { phone: true } });
    expect(await a!.vault.get(NO)).toBeUndefined();
  });
});
