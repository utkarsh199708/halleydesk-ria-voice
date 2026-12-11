/* End of the pilot: delete the demo recordings, transcripts and call records (RR-330).

     npx tsx tools/pilot-purge.ts                              dry run: says what it would delete, deletes nothing
     npx tsx tools/pilot-purge.ts --keep C-1,C-2               dry run, with calls the client asked to keep
     npx tsx tools/pilot-purge.ts --keep C-1 --confirm         really delete

   Leads, policies, rules, the team and accounts are not touched. Reads DATABASE_URL (or DATA_DIR) like the
   server; run it where the server's data directory is. Stop the server first, or run it while no call is live.
   Backups made earlier still hold the data (docs/RUNBOOK.md, sections 6 and 8), and anything already sent to a
   vendor is under the vendor's own retention (docs/SECURITY.md, section 7). */
import { defaultRules } from '../src/core/types.js';
import { createBus } from '../src/server/bus.js';
import { createDb } from '../src/server/db/index.js';
import { migrate } from '../src/server/db/migrate.js';
import { createRunner } from '../src/server/runner.js';
import { opsCommands } from '../src/server/scheduler/commands.js';
import { purgePilotData } from '../src/server/scheduler/pilot-purge.js';

const arg = (n: string): string | undefined => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };

async function main(): Promise<void> {
  const dataDir = process.env.DATA_DIR || './data';
  const keepCallIds = (arg('--keep') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const dryRun = !process.argv.includes('--confirm');
  const db = await createDb({ databaseUrl: process.env.DATABASE_URL || undefined, dataDir });
  try {
    await migrate(db);
    const runner = createRunner({ db, commands: opsCommands, bus: createBus(), now: () => new Date(), defaultRules });
    const r = await purgePilotData({ runner, dataDir }, { keepCallIds, dryRun });
    console.log(r.message);
    if (dryRun) console.log('Add --confirm to delete.');
  } finally { await db.close(); }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
