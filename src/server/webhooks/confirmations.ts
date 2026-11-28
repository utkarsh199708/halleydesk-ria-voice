/* POST /api/payments/confirmations (administrator): a CSV from the insurer or the payment
   gateway that confirms payments in bulk.

   Columns (headings in any order, case and spacing ignored):
     policy_no   the policy number as on the renewal list
     amount      the amount paid in whole rupees (16600, 16,600 or 16600.00)
     reference   the receipt, UTR or transaction number (at least 4 letters or digits)
     paid_on     the date paid: 2026-11-21, 21/11/2026 or 21-11-2026 (optional)
   Each valid row becomes payments.confirm against the policy's current payment link. Rows that
   match no policy, no payment link, or not the link's amount come back in a reject file
   (`rejectsCsv`, the same columns plus `reason`). The body is the CSV itself (text/csv) or
   { "csv": "..." }. */
import { CommandError, SYSTEM } from '../../core/kernel.js';
import { validReference } from '../../core/calls/index.js';
import { csvFile, parseCsv } from '../../core/data/csv.js';
import { inr } from '../../core/format.js';
import type { RouteDef } from '../contracts.js';
import type { OpsContext } from '../scheduler/context.js';
import { maskPhoneNumbers } from '../vault.js';
import { bodyObject, fromError, json, refuse } from './reply.js';

export const MAX_CONFIRMATION_ROWS = 5000;
const COLUMNS = ['policy_no', 'amount', 'reference', 'paid_on'] as const;
type Col = typeof COLUMNS[number];
const ALIASES: Record<Col, string[]> = {
  policy_no: ['policyno', 'policynumber', 'policy'],
  amount: ['amount', 'amountpaid', 'premium', 'paidamount'],
  reference: ['reference', 'ref', 'receipt', 'receiptno', 'utr', 'transactionid', 'referenceno'],
  paid_on: ['paidon', 'paiddate', 'date', 'paymentdate'],
};
const key = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** whole rupees, or null for anything else (paise, words, negative) */
export function rupees(s: string): number | null {
  const t = s.replace(/^(rs\.?|inr|₹)\s*/i, '').replace(/,/g, '').trim();
  const m = /^(\d{1,8})(?:\.(\d{1,2}))?$/.exec(t);
  if (!m) return null;
  if (m[2] && Number(m[2]) !== 0) return null;
  const n = Number(m[1]);
  return n > 0 ? n : null;
}

/** an India date as the time of day 12:00 India time, or null */
export function paidOn(s: string): string | null {
  const t = s.trim();
  let y: number, mo: number, d: number;
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(t);
  if (m) { y = +m[1]!; mo = +m[2]!; d = +m[3]!; }
  else if ((m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t))) { d = +m[1]!; mo = +m[2]!; y = +m[3]!; }
  else return null;
  const iso = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}T12:00:00+05:30`;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms) || new Date(ms + 330 * 60_000).getUTCDate() !== d) return null;
  return iso;
}

export interface ConfirmationsResult { rows: number; confirmed: number; already: number; rejected: number; rejectsCsv: string }

export async function loadConfirmations(ctx: OpsContext, csv: string): Promise<ConfirmationsResult> {
  const parsed = parseCsv(csv);
  if (parsed.unclosed) throw new CommandError('bad_request', 'The file has a quote mark that is never closed. Save it again from the spreadsheet as CSV.');
  const [head, ...rows] = parsed.rows;
  if (!head) throw new CommandError('bad_request', 'The file is empty.');
  const at: Partial<Record<Col, number>> = {};
  head.forEach((h, i) => { for (const c of COLUMNS) if (at[c] === undefined && (key(h) === key(c) || ALIASES[c].includes(key(h)))) at[c] = i; });
  const missing = (['policy_no', 'amount', 'reference'] as Col[]).filter((c) => at[c] === undefined);
  if (missing.length) throw new CommandError('bad_request', 'The file needs the columns policy_no, amount and reference (and may have paid_on). Missing: ' + missing.join(', ') + '.');
  if (rows.length > MAX_CONFIRMATION_ROWS) throw new CommandError('bad_request', 'The file has ' + rows.length + ' rows; load at most ' + MAX_CONFIRMATION_ROWS + ' at a time.');
  const cell = (r: string[], c: Col) => (at[c] === undefined ? '' : (r[at[c]!] ?? '').trim());
  const rejects: string[][] = [];
  let confirmed = 0, already = 0;
  for (const r of rows) {
    const policyNo = cell(r, 'policy_no'), amountText = cell(r, 'amount'), ref = cell(r, 'reference'), date = cell(r, 'paid_on');
    const reject = (reason: string) => rejects.push([policyNo, amountText, ref, date, reason]);
    if (!policyNo) { reject('no policy number'); continue; }
    const amount = rupees(amountText);
    if (amount === null) { reject('the amount is not whole rupees'); continue; }
    if (!validReference(ref)) { reject('the reference needs at least 4 letters or digits'); continue; }
    const paidAt = date ? paidOn(date) : null;
    if (date && !paidAt) { reject('the date paid is not a date (use 2026-11-21 or 21/11/2026)'); continue; }
    const policy = await ctx.runner.read((s) => s.get('policy', policyNo));
    if (!policy) { reject('no policy with this number is on the list'); continue; }
    const link = policy.link;
    if (!link) { reject('no payment link was sent for this policy'); continue; }
    if (link.amount !== amount) { reject('the amount does not match the payment link (' + inr(link.amount) + ')'); continue; }
    if (link.status === 'replaced' || link.status === 'expired') { reject('the payment link ' + link.id + ' was ' + (link.status === 'replaced' ? 'replaced by a newer one' : 'withdrawn') + '; check this payment by hand'); continue; }
    try {
      const res = await ctx.runner.run('payments.confirm', { linkId: link.id, source: 'insurer', ref, amount, ...(paidAt ? { paidAt } : {}) }, SYSTEM) as { status: string };
      if (res.status === 'confirmed') confirmed++;
      else if (res.status === 'already') already++;
      else reject('the payment does not match the open payment link; it was sent to the owner to check');
    } catch (err) {
      if (!(err instanceof CommandError)) throw err;
      reject(err.message);
    }
  }
  const rejectsCsv = rejects.length ? maskPhoneNumbers(csvFile([...COLUMNS, 'reason'], rejects)) : '';
  return { rows: rows.length, confirmed, already, rejected: rejects.length, rejectsCsv };
}

export function confirmationRoutes(ctx: OpsContext): RouteDef[] {
  return [{
    method: 'POST', path: '/api/payments/confirmations', auth: 'session',
    async handler(req) {
      const actor = req.actor;
      if (!actor) return refuse(401, 'signed_out', 'Please sign in.');
      if (actor.role !== 'admin') return refuse(403, 'forbidden', 'Only an administrator can load a payment confirmations file.');
      const csv = typeof req.body === 'string' ? req.body : bodyObject(req.body, req.rawBody).csv;
      if (typeof csv !== 'string' || !csv.trim()) return refuse(400, 'bad_request', 'Send the confirmations file as CSV text, either as the request body or as {"csv": "..."}.');
      try {
        const r = await loadConfirmations(ctx, csv);
        await ctx.ops.record(actor, 'payment', actor.name + ' loaded a payment confirmations file: ' + r.confirmed + ' confirmed, ' + r.already + ' already confirmed, ' + r.rejected + ' rejected.');
        return json(200, { ok: true, result: r });
      } catch (err) {
        return fromError(ctx, err, '/api/payments/confirmations');
      }
    },
  }];
}
