/* Look for real personal data before a meeting or a screen share (RR-329):

     npx tsx tools/demo-data-scan.ts <file-or-folder> [more ...]

   Reads every text file (logs, exports, CSV, JSON, transcripts) and lists each line that holds a full
   phone number, with the number masked. Exit code 1 when any is found. Audio files are skipped: recordings
   must be listened to by a person. Names cannot be checked by a program: see docs/RUNBOOK.md, section 12. */
import { readdir, readFile, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { scanForPersonalData } from '../src/server/demo-data.js';

const TEXT = new Set(['', '.log', '.txt', '.csv', '.json', '.jsonl', '.md', '.html', '.ndjson']);

async function walk(path: string, out: string[]): Promise<void> {
  const st = await stat(path);
  if (st.isDirectory()) { for (const f of await readdir(path)) await walk(join(path, f), out); }
  else if (TEXT.has(extname(path).toLowerCase()) && st.size < 50_000_000) out.push(path);
}

async function main(): Promise<void> {
  const roots = process.argv.slice(2);
  if (!roots.length) { console.error('Give a file or a folder to scan.'); process.exit(2); }
  const files: string[] = [];
  for (const r of roots) await walk(r, files);
  let hits = 0;
  for (const f of files) for (const x of scanForPersonalData(await readFile(f, 'utf8'))) { hits++; console.log(f + ':' + x.line + '  ' + x.masked); }
  console.log(hits ? '\n' + hits + ' lines with a full phone number in ' + files.length + ' files.' : 'No full phone numbers in ' + files.length + ' files.');
  process.exit(hits ? 1 : 0);
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(2); });
