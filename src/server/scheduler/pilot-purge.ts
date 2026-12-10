/* End of the pilot: delete the demo recordings, transcripts and call records (RR-330).

   Different from the daily retention tick (ticks.ts), which deletes by age. This is one deliberate step
   the administrator takes when the pilot is over (`npx tsx tools/pilot-purge.ts`), with a dry run first.

   Deleted:   every call record (outcome, summary and transcript), every call recording file, and the
              cached personal audio of the customers those calls were with.
   Kept:      calls named in `keepCallIds` (the client asked to keep them) with their recordings, and the
              personal audio of customers with a kept call; leads and policies, the rules and the team and
              accounts (configuration), the Activity log (it is append-only; it records the purge itself,
              with counts and never a name).
   Not done:  vendor-side deletion. Audio and text already sent to a vendor sits under that vendor's own
              retention: see docs/SECURITY.md, section 7, and confirm there. Backups made before the purge
              still hold what it deleted (docs/RUNBOOK.md, sections 6 and 8). */
import { existsSync } from 'node:fs';
import { readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { z } from 'zod';
import { defineCommand, SYSTEM } from '../../core/kernel.js';
import type { PlatformRunner } from '../runner.js';
import { audioCacheFor } from '../wiring/audio.js';
import './records.js';

const RECORDING_FILE = /^[\w.-]+\.wav$/;

export const purgePilotCalls = defineCommand({
  name: 'ops.purgePilotCalls',
  summary: 'Delete the call records of the pilot, except the ones the client asked to keep (system)',
  allow: [],
  schema: z.object({ keepCallIds: z.array(z.string().max(64)).max(5000).default([]), dryRun: z.boolean().default(false) }),
  async run(ctx, a): Promise<{ removed: string[]; kept: string[]; policyNos: string[]; keptPolicyNos: string[] }> {
    const keep = new Set(a.keepCallIds);
    const removed: string[] = [], kept: string[] = [];
    const gone = new Set<string>(), stay = new Set<string>();
    for (const c of await ctx.store.list('call')) {
      if (keep.has(c.id)) { kept.push(c.id); stay.add(c.policyNo); continue; }
      removed.push(c.id); gone.add(c.policyNo);
      if (!a.dryRun) await ctx.store.remove('call', c.id);
    }
    // the audio of a customer is kept while any of their calls is kept
    const policyNos = [...gone].filter((p) => !stay.has(p));
    if (!a.dryRun && removed.length) {
      ctx.audit('retention', 'Pilot purge: deleted ' + removed.length + (removed.length === 1 ? ' call record' : ' call records') + ' with their transcripts' +
        (kept.length ? ' and kept ' + kept.length + (kept.length === 1 ? ' call' : ' calls') + ' the client asked to keep' : '') + '. Leads, policies and settings were not touched.');
    }
    return { removed, kept, policyNos, keptPolicyNos: [...stay] };
  },
});

export interface PurgeResult {
  dryRun: boolean;
  callRecords: number;
  recordings: number;
  personalAudioPolicies: number;
  keptCalls: number;
  keptRecordings: number;
  /** one paragraph for the person running it */
  message: string;
}

export interface PurgeDeps {
  runner: Pick<PlatformRunner, 'run'>;
  /** DATA_DIR; ':memory:' when nothing is on disk */
  dataDir: string;
}

export async function purgePilotData(deps: PurgeDeps, o: { keepCallIds?: string[]; dryRun?: boolean } = {}): Promise<PurgeResult> {
  const dryRun = o.dryRun ?? false;
  const keep = new Set(o.keepCallIds ?? []);
  const r = await deps.runner.run('ops.purgePilotCalls', { keepCallIds: [...keep], dryRun }, SYSTEM) as Awaited<ReturnType<typeof purgePilotCalls.run>>;
  const dir = deps.dataDir && deps.dataDir !== ':memory:' ? deps.dataDir : null;
  const out: PurgeResult = { dryRun, callRecords: r.removed.length, recordings: 0, personalAudioPolicies: 0, keptCalls: r.kept.length, keptRecordings: 0, message: '' };

  if (dir) {
    /* every recording whose call is not kept: the call records may be gone already (a second run), so the files are
       judged by their name, not by a record */
    const rec = join(dir, 'recordings');
    if (existsSync(rec)) {
      for (const f of await readdir(rec)) {
        if (!RECORDING_FILE.test(f)) continue;
        if (keep.has(f.replace(/\.wav$/, ''))) { out.keptRecordings++; continue; }
        if (!dryRun) await rm(join(rec, f));
        out.recordings++;
      }
    }
    if (existsSync(join(dir, 'audio'))) {
      const cache = audioCacheFor(dir);
      for (const no of r.policyNos) {
        if (dryRun) { out.personalAudioPolicies++; continue; }
        if ((await cache.removeScope('policy:' + no)) > 0) out.personalAudioPolicies++;
      }
    }
  }
  out.message = (dryRun ? 'Dry run, nothing deleted. Would delete ' : 'Deleted ') + out.callRecords + ' call records, ' + out.recordings + ' recordings and the cached personal audio of ' +
    out.personalAudioPolicies + ' customers. Kept ' + out.keptCalls + ' calls and ' + out.keptRecordings + ' recordings the client asked to keep. Leads, policies and settings are unchanged.';
  return out;
}
