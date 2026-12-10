/* What this product has sent to each vendor this month, against the limits in VENDOR_LIMITS (RR-331).

     npx tsx tools/vendor-usage.ts [--month 2026-11] [--data-dir DIR] [--suggest]

   --suggest prints the monthly figures each vendor dashboard limit must be at least, for 20 rehearsals,
   the meeting and spare runs with a 2x margin (change the plan in src/voice/runtime/vendor-usage.ts).
   These are our own counts. The spending limit that really stops a vendor account is set in that
   vendor's dashboard: see docs/RUNBOOK.md, section 12. */
import { join } from 'node:path';
import { monthOf, parseVendorLimits, suggestedLimits, VendorUsageTracker } from '../src/voice/runtime/vendor-usage.js';

const arg = (n: string): string | undefined => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };

async function main(): Promise<void> {
  if (process.argv.includes('--suggest')) {
    const s = suggestedLimits();
    console.log('Monthly limits to set in each vendor dashboard (at least):');
    console.log('  carrier minutes   ' + s.carrierMinutes + '\n  speech to text    ' + s.sttMinutes + ' minutes\n  voice             ' + s.voiceChars + ' characters\n  language model    ' + s.modelCalls + ' calls\n  (for ' + s.calls + ' calls)');
    return;
  }
  const dir = arg('--data-dir') ?? process.env.DATA_DIR ?? './data';
  const month = arg('--month') ?? monthOf(new Date());
  const { limits, problems } = parseVendorLimits(process.env.VENDOR_LIMITS);
  for (const p of problems) console.error('VENDOR_LIMITS: ' + p);
  const t = new VendorUsageTracker({ file: join(dir, 'vendor-usage.json'), limits });
  await t.ready();
  const totals = t.totals(month);
  console.log('Usage in ' + month + ':');
  for (const [vendor, units] of Object.entries(totals)) {
    if (vendor.endsWith(':none')) continue;
    console.log('  ' + vendor.padEnd(22) + Object.entries(units).map(([u, n]) => n + ' ' + u).join(', '));
  }
  for (const s of t.status(month)) console.log('  limit ' + s.vendor + '.' + s.unit + ' ' + s.max + ': used ' + Math.round(s.used * 10) / 10 + ' (' + s.pct + '%) ' + s.state.toUpperCase());
  if (!limits.length) console.log('  No VENDOR_LIMITS set: nothing is compared. Set them, and set the same limits in each vendor dashboard.');
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
