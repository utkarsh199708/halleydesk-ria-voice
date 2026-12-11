/* RR-330: the end-of-pilot purge deletes recordings, transcripts and call records, keeps what the client asked to
   keep, and leaves leads and configuration alone. */
import { mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { purgePilotData } from '../../src/server/scheduler/pilot-purge.js';
import { FileAudioCache } from '../../src/voice/cache/index.js';
import { importList, world, type World } from './helpers.js';

const open: World[] = [];
afterEach(async () => { while (open.length) await open.pop()!.close(); });

async function pilot() {
  const dir = await mkdtemp(join(tmpdir(), 'ops-purge-'));
  const w = await world({ config: { dataDir: dir } });
  open.push(w);
  await importList(w, [
    { no: 'HD-P-0001', name: 'Fictional One', phone: '9876500081', expiresInDays: 5 },
    { no: 'HD-P-0002', name: 'Fictional Two', phone: '9876500082', expiresInDays: 6 },
    { no: 'HD-P-0003', name: 'Fictional Three', phone: '9876500083', expiresInDays: 7 },
  ]);
  for (let i = 0; i < 4; i++) { await w.ops.scheduler.runOnce(); w.clock.advance(61_000); }
  const calls = await w.store.list('call');
  expect(calls.length).toBeGreaterThanOrEqual(3);
  await mkdir(join(dir, 'recordings'), { recursive: true });
  const cache = new FileAudioCache(join(dir, 'audio'));
  for (const c of calls) {
    await writeFile(join(dir, 'recordings', c.id + '.wav'), 'RIFF');
    await cache.put('k-' + c.policyNo, Buffer.from('a'), { scope: 'policy:' + c.policyNo, lang: 'en', chars: 1 });
  }
  await cache.put('k-shared', Buffer.from('s'), { scope: 'shared', lang: 'en', chars: 1 });
  return { dir, w, calls, cache };
}

describe('pilot purge (RR-330)', () => {
  it('a dry run says what it would delete and deletes nothing', async () => {
    const { dir, w, calls } = await pilot();
    const r = await purgePilotData({ runner: w.ops.ctx.ops, dataDir: dir }, { dryRun: true });
    expect(r).toMatchObject({ dryRun: true, callRecords: calls.length, recordings: calls.length });
    expect(await w.store.list('call')).toHaveLength(calls.length);
    expect(await readdir(join(dir, 'recordings'))).toHaveLength(calls.length);
    await rm(dir, { recursive: true, force: true });
  });

  it('deletes recordings, transcripts and call records, keeps the call the client asked to keep, and leaves leads, policies and rules alone', async () => {
    const { dir, w, calls, cache } = await pilot();
    const policiesBefore = JSON.stringify(await w.store.list('policy'));
    const rulesBefore = JSON.stringify(await w.runner.read((s) => s.rules()));
    const keepId = calls[0]!.id, keepPolicy = calls[0]!.policyNo;
    const r = await purgePilotData({ runner: w.ops.ctx.ops, dataDir: dir }, { keepCallIds: [keepId] });
    expect(r).toMatchObject({ callRecords: calls.length - 1, recordings: calls.length - 1, keptCalls: 1, keptRecordings: 1 });
    // call records and their transcripts
    expect((await w.store.list('call')).map((c) => c.id)).toEqual([keepId]);
    expect((await w.store.get('call', keepId))!.log!.length).toBeGreaterThan(0);
    // recordings
    expect(await readdir(join(dir, 'recordings'))).toEqual([keepId + '.wav']);
    // personal audio: gone for purged customers, kept for the kept call's customer and for everyone (shared lines)
    for (const c of calls) {
      const got = await cache.get('k-' + c.policyNo);
      if (c.policyNo === keepPolicy) expect(got).toBeDefined(); else expect(got).toBeUndefined();
    }
    expect(await cache.get('k-shared')).toBeDefined();
    // leads, policies and configuration are unchanged
    expect(JSON.stringify(await w.store.list('policy'))).toBe(policiesBefore);
    expect(JSON.stringify(await w.runner.read((s) => s.rules()))).toBe(rulesBefore);
    // one Activity entry, with counts and no names
    const act = (await w.store.listAudit({ limit: 50 })).map((a) => a.text).filter((t) => t.startsWith('Pilot purge'));
    expect(act).toHaveLength(1);
    expect(act[0]).not.toMatch(/Fictional/);
    // a second run finds nothing more
    expect(await purgePilotData({ runner: w.ops.ctx.ops, dataDir: dir }, { keepCallIds: [keepId] })).toMatchObject({ callRecords: 0, recordings: 0 });
    await rm(dir, { recursive: true, force: true });
  });
});
