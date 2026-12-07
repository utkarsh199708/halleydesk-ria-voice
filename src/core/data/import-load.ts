/* The administrator command that stores a renewal list. Policies are inserted or updated by
   policy number; leads and calls are never touched; a file never takes anyone off the
   do-not-call list (only an administrator can); the comparison group is applied. The full
   phone numbers come back in the result for the server to encrypt and are never stored here. */
import { z } from 'zod';
import { defineCommand, type Ctx } from '../kernel.js';
import type { Policy } from '../types.js';
import type { PolicyConsent } from '../types.people.js';
import { istIso } from '../time.js';
import { heldOut, reportAssignment, shareChosen } from '../calls/holdout.js';
import { cancelQueuedCalls } from '../calls/queued.js';
import { loadTeam } from '../people/roster.js';
import { hasPack, listPacks } from '../langs/index.js';
import { DEFAULT_MAX_ROWS, parseRenewalList, type ImportSummary, type PhoneSecret, type RowWarning } from './import.js';

/** a CSV of 5,000 policies with every column is under 3 MB; allow room for long names and notes */
export const MAX_IMPORT_CHARS = 8_000_000;

export type LoadResult =
  | { ok: true; batchId: string; inserted: number; updated: number; summary: ImportSummary; warnings: RowWarning[]; rejectsCsv: string;
      /** for the server to encrypt into its phone store; strip before anything goes back to a browser */
      secrets: PhoneSecret[] }
  | { ok: false; error: string; rejectsCsv: string };

/** true when the policy has had contact this cycle that a file must not overwrite */
function hasHistory(p: Policy): boolean {
  return p.status !== 'Not contacted' || p.events.length > 0 || !!p.leadId || !!p.link || p.links.length > 0;
}

function mergeConsent(old: PolicyConsent | null | undefined, now: PolicyConsent | null | undefined): PolicyConsent {
  const out: PolicyConsent = { ...(old ?? {}) };
  for (const ch of ['call', 'whatsapp', 'sms'] as const) {
    const o = old?.[ch], n = now?.[ch];
    if (!n) continue;
    // a consent withdrawn on a call stays withdrawn whatever a later file says
    if (o && o.state === 'n' && old?.callId) continue;
    out[ch] = n;
  }
  return out;
}

/** The stored policy after a later list: list fields from the file, the cycle's history kept. */
export function mergePolicy(old: Policy, file: Policy): Policy {
  const keepStatus = hasHistory(old);
  const personDnc = old.dnc && (!old.dncFromList || !!old.dncAt || !!old.dncCallId || !!old.consent?.callId);
  // A file never takes a customer off the do-not-call list when the customer, a person or an earlier list said so
  // explicitly; only an administrator can. The one exception: a mark the product chose itself because an earlier list
  // gave no usable answer (no column, blank, unreadable) is replaced by what a later list clearly says.
  const defaulted = !!old.dnc && !!old.dncFromList && !personDnc && ['no_column', 'blank', 'unclear'].includes(old.dncListCause ?? '');
  const dnc = defaulted ? file.dnc : old.dnc || file.dnc;
  const merged: Policy = {
    ...old,
    name: file.name, nameTa: old.nameTa && old.nameTa !== old.name ? old.nameTa : file.nameTa, first: file.first, g: file.g || old.g,
    lang: file.lang, vehicle: file.vehicle, vtype: file.vtype, reg: file.reg, last4: file.last4, ins: file.ins, expiry: file.expiry,
    last: file.last, renewal: file.renewal, ncb: file.ncb, idv: file.idv ?? old.idv, agent: file.agent, wa: file.wa,
    phone: file.phone, quotes: old.agreed ? old.quotes : file.quotes, scoreColumns: { ...(old.scoreColumns ?? {}), ...(file.scoreColumns ?? {}) },
    lastContact: [old.lastContact, file.lastContact].filter((x): x is string => !!x).sort().pop() ?? null,
    consent: personDnc ? old.consent ?? null : mergeConsent(old.consent, file.consent), source: 'your_list',
    dnc,
    dncReason: defaulted ? (file.dnc ? file.dncReason : '') : old.dnc ? old.dncReason : file.dnc ? file.dncReason : '',
    dncFromList: defaulted ? file.dnc : old.dnc ? !!old.dncFromList && !personDnc : file.dnc,
    dncListCause: defaulted ? (file.dnc ? file.dncListCause ?? null : null) : old.dnc ? old.dncListCause ?? null : file.dnc ? file.dncListCause ?? null : null,
    status: dnc ? 'Do not call' : keepStatus && old.status !== 'Do not call' ? old.status : file.status,
  };
  merged.phoneIssue = dnc ? '' : file.phoneIssue ?? '';
  const shared = [...new Set([...(old.phoneShared ?? []), ...(file.phoneShared ?? [])])];
  if (shared.length) merged.phoneShared = shared;
  if (!keepStatus) { merged.urgent = file.urgent; merged.counted = file.counted; merged.closed = file.closed; merged.link = file.link; merged.links = file.links; }
  return merged;
}

export const importLoad = defineCommand({
  name: 'import.load',
  summary: 'Load a renewal list (CSV) into the policies of this cycle',
  allow: ['admin'],
  schema: z.object({ csvText: z.string().max(MAX_IMPORT_CHARS, 'The file is too large. Load a CSV of up to ' + DEFAULT_MAX_ROWS + ' policies.'), fileName: z.string().max(200).optional() }),
  async run(ctx: Ctx, args): Promise<LoadResult> {
    const rules = ctx.rules;
    const team = (await loadTeam(ctx.store, rules)).map((m) => m.name);
    const langs = rules.languages.enabled.filter(hasPack);
    const langNames = Object.fromEntries(listPacks().map((p) => [p.meta.code, [p.meta.name, p.meta.nativeName]]));
    const res = parseRenewalList(args.csvText, { now: ctx.now, rules, fileName: args.fileName, team, maxRows: DEFAULT_MAX_ROWS, langs, langNames });
    if (!res.ok) {
      ctx.audit('import', 'Renewal list refused: ' + res.file + '. ' + res.error);
      return { ok: false, error: res.error, rejectsCsv: res.rejectsCsv };
    }
    const batchId = 'IMP-' + (await ctx.store.nextId('import'));
    const at = istIso(ctx.now);
    let inserted = 0, updated = 0;
    /* a customer who asked to be forgotten stays forgotten: the row is not loaded and the number is not kept */
    const forgotten = new Set<string>();
    for (const p of res.policies) {
      const old = await ctx.store.get('policy', p.no);
      if (old?.forgottenAt) {
        forgotten.add(p.no);
        res.warnings.push({ line: 0, no: p.no, why: 'the customer on this policy asked to be forgotten, so the row was not loaded and the number was not kept' });
        continue;
      }
      const next: Policy = old ? mergePolicy(old, p) : { ...p, addedAt: at };
      /* outcome events: a renewal new to the list (or back with a new end date) is placed in its group, reported at
         once when the share is final and otherwise when it becomes final (calls/holdout.ts) */
      if (ctx.outcome && (!old || old.expiry !== next.expiry) && next.assignment?.endDate !== next.expiry) next.assignment = { endDate: next.expiry, group: null };
      next.holdout = heldOut(next, rules.holdoutPct);
      if (shareChosen(rules)) reportAssignment(ctx, next, rules.holdoutPct, next.holdout);
      next.importBatch = batchId;
      if (old && next.dnc && !old.dnc) {
        ctx.effect({ type: 'cancel_scheduled', policyNo: next.no, reason: 'Marked do not call in the renewal list' });
        await cancelQueuedCalls(ctx, next.no, 'the renewal list marks the customer do not call', next.name);
      }
      await ctx.store.put('policy', next.no, next);
      if (old) updated++; else inserted++;
      /* outcome fact: a policy the list says is already renewed was renewed another way, not by this product */
      if (ctx.outcome && next.status === 'Renewed' && old?.status !== 'Renewed') {
        ctx.outcome({ event: 'renewal.closed', policyNo: next.no, endDate: next.expiry, at, reason: 'renewed_elsewhere' });
      }
    }
    /* names the file brought in: insurers and owners not yet in Rules */
    const owners = res.summary.newOwners.filter((n) => !rules.team[n]);
    if (Object.keys(res.newInsurers).length || owners.length) {
      const saved = await ctx.store.rules();
      Object.assign(saved.insurers, res.newInsurers);
      for (const n of owners) saved.team[n] = { role: 'Renewal owner' };
      await ctx.store.saveRules(saved);
      Object.assign(rules.insurers, res.newInsurers);
      for (const n of owners) rules.team[n] = { role: 'Renewal owner' };
    }
    /* Once the team is kept as member records, an owner the file names for the first time becomes a member too, so their
       customers have an owner the screens know. They have no account yet, so they start as away: a customer who asks for
       a person goes straight to the backup instead of waiting for someone who cannot sign in. */
    const members = await ctx.store.list('teamMember');
    if (members.length) {
      const known = new Set(members.map((m) => m.name));
      for (const n of res.summary.newOwners) {
        if (known.has(n)) continue;
        const id = 'U' + (await ctx.store.nextId('teamMember'));
        await ctx.store.put('teamMember', id, { id, name: n, role: 'posp', title: 'Renewal owner, no account yet', away: true, active: true, addedAt: at, removedAt: null });
        known.add(n);
      }
    }
    const s = res.summary;
    if (forgotten.size) { s.loaded -= forgotten.size; s.warnings = res.warnings.length; }
    await ctx.store.put('importBatch', batchId, {
      id: batchId, at, by: ctx.actor.name, file: s.file, loaded: s.loaded, inserted, updated, rejected: s.rejected, outside: s.outside,
      over: s.over, warnings: s.warnings, dnc: s.dnc, blocked: s.blocked, rejectsCsv: res.rejectsCsv,
    });
    ctx.audit('import', 'Renewal list loaded: ' + s.file + '. ' + s.loaded + ' loaded, ' + s.rejected + ' rejected, ' + s.outside + ' outside ' + s.windowDays + ' days, ' + s.dnc + ' do not call.' +
      (updated ? ' ' + inserted + ' new, ' + updated + ' already on the list and updated.' : ''));
    return { ok: true, batchId, inserted, updated, summary: s, warnings: res.warnings, rejectsCsv: res.rejectsCsv, secrets: res.secrets.filter((x) => !forgotten.has(x.policyNo)) };
  },
});
