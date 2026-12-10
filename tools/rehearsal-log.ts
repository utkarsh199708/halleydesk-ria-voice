/* The rehearsal log of RR-328: 20 consecutive passing runs on the meeting laptop and network.

     npx tsx tools/rehearsal-log.ts pass [--other] [--file rehearsals.json]
     npx tsx tools/rehearsal-log.ts fail --check 3 --note "what was found and fixed" [--other]
     npx tsx tools/rehearsal-log.ts status

   `fail --check N` names the failed check by its number from the list `status` prints (repeat the flag for several).
   A failure restarts the count at zero. Runs marked --other (not the meeting laptop and network) are logged but do
   not count. The file holds only dates, check numbers and notes: no customer data. */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { CHECKS, rehearsalStatus, type RehearsalEntry } from '../test/readiness/lib/rehearsal.js';

const argv = process.argv.slice(2);
const flag = (n: string): boolean => argv.includes(n);
const values = (n: string): string[] => argv.flatMap((a, i) => (a === n && argv[i + 1] ? [argv[i + 1]!] : []));
const file = values('--file')[0] ?? 'rehearsals.json';
const entries: RehearsalEntry[] = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) as RehearsalEntry[] : [];
const cmd = argv[0];

if (cmd === 'pass' || cmd === 'fail') {
  const failed = cmd === 'fail' ? values('--check').map((n) => CHECKS[Number(n) - 1] ?? 'check ' + n) : [];
  if (cmd === 'fail' && !failed.length) { console.error('Name the failed check: --check <number>'); process.exit(2); }
  const note = values('--note')[0];
  entries.push({ at: new Date().toISOString(), where: flag('--other') ? 'other' : 'meeting laptop and network', failed, ...(note ? { note } : {}) });
  writeFileSync(file, JSON.stringify(entries, null, 1));
}
const s = rehearsalStatus(entries);
CHECKS.forEach((c, i) => console.log('  ' + (i + 1) + '. ' + c));
console.log('\n' + s.consecutivePasses + ' of ' + s.needed + ' consecutive passing runs on the meeting laptop and network' + (s.done ? ' - DONE' : '') + ' (' + s.total + ' runs logged).');
if (s.lastFailure) console.log('Last failure: ' + s.lastFailure.failed.join('; ') + (s.lastFailure.note ? ' - ' + s.lastFailure.note : ''));
