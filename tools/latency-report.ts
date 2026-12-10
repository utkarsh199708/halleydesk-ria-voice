/* Prints p50 and p95 per stage and voice to voice from the turn latency log (RR-285, RR-286).
   Usage: npx tsx tools/latency-report.ts <log file> [more files]
   The files are JSON lines (the server log or the file written by jsonlSink). */
import { readFileSync } from 'node:fs';
import { formatReport, parseRecords } from '../src/voice/runtime/latency-report.js';

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Give the log file or files to read: npx tsx tools/latency-report.ts <log file>');
  process.exit(2);
}
const records = files.flatMap((f) => parseRecords(readFileSync(f, 'utf8')));
if (!records.length) {
  console.error('No turn latency records found in ' + files.join(', ') + '.');
  process.exit(1);
}
console.log(formatReport(records));
