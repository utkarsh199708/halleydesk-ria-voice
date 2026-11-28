/* The consent register: one row per customer, with consent for calls, WhatsApp and SMS, each
   with where it came from and when, and the do-not-call status. A channel with no record is
   "not supplied": nothing is assumed. A do-not-call request stops every channel, including
   calls by the team. */
import { z } from 'zod';
import { defineCommand, type Actor } from '../kernel.js';
import { csvFile } from '../data/csv.js';
import { fmtDate, istLong } from '../format.js';
import type { Policy } from '../types.js';
import type { ComplianceStatus, ConsentChannel, ConsentEntry } from '../types.people.js';
import { seesPolicy } from '../people/permissions.js';
import { complianceStatus } from './status.js';

export const CHANNELS: ReadonlyArray<readonly [ConsentChannel, string]> = [['call', 'Calls'], ['whatsapp', 'WhatsApp'], ['sms', 'SMS']];

export interface ConsentShown {
  /** 'y' given, 'n' not to be contacted, '' not supplied */
  state: 'y' | 'n' | '';
  source: string;
  /** in words, '' when not supplied */
  date: string;
}
export interface ConsentRow {
  policyNo: string;
  name: string;
  /** masked */
  phone: string;
  channels: Record<ConsentChannel, ConsentShown>;
  dnc: { on: boolean; reason: string; date: string };
  /** the national registry result for this number, in words */
  registry: string;
}

/** a consent date in words: an India date as '21 Nov 2026', a moment as '21 Nov 2026, 4:05 PM IST' */
export function consentDate(at: string | null | undefined): string {
  if (!at) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(at)) return fmtDate(at);
  return Number.isFinite(Date.parse(at)) ? istLong(at) : '';
}

export function stateWord(s: ConsentShown['state']): string { return s === 'y' ? 'Given' : s === 'n' ? 'Not to be contacted' : 'Not supplied'; }

function shown(e: ConsentEntry): ConsentShown { return { state: e.state, source: e.source, date: consentDate(e.at) }; }

function registryWord(p: Policy, status: Pick<ComplianceStatus, 'dncRegistry'>): string {
  if (status.dncRegistry !== 'connected') return 'Not connected';
  if (!p.registryCheck) return 'Not checked yet';
  return (p.registryCheck.listed ? 'On the national registry' : 'Not on the national registry') + ', checked ' + consentDate(p.registryCheck.at);
}

/** One customer's consent, channel by channel. */
export function consentOf(p: Policy, status: Pick<ComplianceStatus, 'dncRegistry'>): ConsentRow {
  const channels = {} as Record<ConsentChannel, ConsentShown>;
  for (const [ch] of CHANNELS) {
    const e = p.consent?.[ch];
    if (e) channels[ch] = shown(e);
    else if (p.dnc) channels[ch] = { state: 'n', source: 'Marked do not call in the renewal list', date: '' };
    else if (ch === 'whatsapp' && p.wa) channels[ch] = { state: 'y', source: 'Renewal list, WhatsApp consent flag', date: '' };
    else channels[ch] = { state: '', source: ch === 'whatsapp' ? 'Renewal list has no WhatsApp consent for this customer' : 'Not in the renewal list', date: '' };
  }
  const callNo = p.consent?.call?.state === 'n' ? p.consent.call : null;
  const why = String(p.dncReason || '').split(/\.\s/)[0].replace(/\s*\(logged[^)]*\)/, '').replace(/\.$/, '');
  const dnc = p.dnc
    ? { on: true, reason: callNo?.source || why || 'Customer asked not to be called', date: consentDate(callNo?.at) }
    : { on: false, reason: '', date: '' };
  return { policyNo: p.no, name: p.name, phone: p.phone, channels, dnc, registry: registryWord(p, status) };
}

/** not on the do-not-call list, and at least one channel not supplied */
export function hasGap(r: ConsentRow): boolean { return !r.dnc.on && CHANNELS.some(([ch]) => !r.channels[ch].state); }

export type ConsentFilter = 'all' | 'dnc' | 'gap';
export interface ConsentRegister {
  rows: ConsentRow[];
  counts: { all: number; dnc: number; gap: number };
  /** the plain lines above the register about what is and is not connected */
  notes: string[];
}

export function consentRegister(policies: readonly Policy[], actor: Actor, status: ComplianceStatus, filter: ConsentFilter = 'all'): ConsentRegister {
  const all = policies.filter(p => seesPolicy(actor, p)).map(p => consentOf(p, status));
  const rows = all.filter(r => filter === 'dnc' ? r.dnc.on : filter === 'gap' ? hasGap(r) : true);
  const notes = [
    'National do-not-call registry: ' + (status.dncRegistry === 'connected'
      ? 'connected. Each number is checked before dialling and the result is kept here.'
      : 'not connected. Only your own do-not-call list is checked before dialling.'),
    'Consent given by WhatsApp reply: ' + (status.whatsappConsent === 'connected'
      ? 'connected. The customer’s reply is kept as the source, with its date.'
      : 'not connected. Consent comes from your list only.'),
    'Consent in your list: a file can carry consent_call, consent_whatsapp and consent_sms, each with a source and a date.',
  ];
  return { rows, counts: { all: all.length, dnc: all.filter(r => r.dnc.on).length, gap: all.filter(hasGap).length }, notes };
}

export function consentCsv(rows: readonly ConsentRow[], now: Date): string {
  const head = ['Customer', 'Policy', 'Phone', 'Calls', 'Calls source', 'Calls date', 'WhatsApp', 'WhatsApp source', 'WhatsApp date', 'SMS', 'SMS source', 'SMS date',
    'Do not call', 'Do-not-call reason', 'Do-not-call date', 'National registry check', 'Exported'];
  const at = istLong(now);
  return csvFile(head, rows.map(r => [r.name, r.policyNo, r.phone,
    ...CHANNELS.flatMap(([ch]) => [stateWord(r.channels[ch].state), r.channels[ch].source, r.channels[ch].date]),
    r.dnc.on ? 'Yes' : 'No', r.dnc.reason, r.dnc.date, r.registry, at]));
}

export const exportConsent = defineCommand({
  name: 'consent.export',
  summary: 'Export the consent register as CSV (the customers you can see)',
  allow: 'any',
  schema: z.object({ filter: z.enum(['all', 'dnc', 'gap']).optional() }),
  async run(ctx, a) {
    const reg = consentRegister(await ctx.store.list('policy'), ctx.actor, await complianceStatus(ctx.store), a.filter ?? 'all');
    ctx.audit('export', 'Exported the consent register, ' + reg.rows.length + (reg.rows.length === 1 ? ' customer.' : ' customers.'));
    return { csv: consentCsv(reg.rows, ctx.now), rows: reg.rows.length };
  },
});

