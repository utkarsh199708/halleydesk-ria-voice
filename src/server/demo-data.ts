/* Demo data only (RR-329).

   With DEMO_DATA_ONLY=true a customer list is refused when it holds a full phone number that is not in
   a fictional range (DEMO_PHONE_PREFIXES, default 98765) and not already masked with X. The rows that
   come from a client sample must therefore arrive with their numbers masked (98XXX XX417), which the
   import already accepts for viewing and never dials.

   What this cannot do: it cannot prove a name is made up, and a real number that happens to start with an
   allowed prefix would pass. It is a guard against the usual mistake, a real list pasted in by hand, not
   a substitute for the broker's sample being prepared as agreed. Names are checked by people (the
   checklist in docs/RUNBOOK.md, section 12).

   scanForPersonalData looks through text (logs, exports, transcripts) for a full phone number, for the
   scan tool (tools/demo-data-scan.ts) and the tests. Recordings are audio: a person must listen. */
import { readPhone } from '../core/data/phone.js';
import { maskPhoneNumbers } from './vault.js';

export interface Finding { line: number; masked: string }

/** full numbers in a CSV (any cell) that are valid mobile numbers outside the fictional prefixes */
export function nonDemoNumbers(csv: string, prefixes: readonly string[]): Finding[] {
  const out: Finding[] = [];
  csv.split(/\r?\n/).forEach((row, i) => {
    for (const cell of row.split(/[,;\t]/)) {
      const r = readPhone(cell.replace(/^"|"$/g, ''));
      if (!r.e164) continue;
      const ten = r.e164.slice(3);
      if (!prefixes.some((p) => ten.startsWith(p))) out.push({ line: i + 1, masked: r.masked });
    }
  });
  return out;
}

/** the sentence an administrator sees when the list is refused; never the numbers themselves */
export function demoDataRefusal(found: Finding[]): string {
  const where = found.slice(0, 5).map((f) => 'line ' + f.line + ' (' + f.masked + ')').join(', ');
  return 'This server is set to demo data only (DEMO_DATA_ONLY), and the file has ' + found.length + (found.length === 1 ? ' phone number' : ' phone numbers') +
    ' that look real: ' + where + (found.length > 5 ? ' and more' : '') + '. Use made-up numbers, or mask them as 98XXX XX417, then load the file again.';
}

/** full phone numbers found in text, masked, with their line */
export function scanForPersonalData(text: string): Finding[] {
  const out: Finding[] = [];
  text.split(/\r?\n/).forEach((l, i) => {
    const m = maskPhoneNumbers(l);
    if (m !== l) out.push({ line: i + 1, masked: m.slice(0, 160) });
  });
  return out;
}
