/* Files that go back out: the outcome file (one row per call, for the broker's policy system),
   leads, renewals, the call log and the Activity log. Pure functions over stored records,
   returning CSV text: UTF-8 with a byte-order mark, ISO times with +05:30, spreadsheet
   formulas switched off. A POSP's file holds only their own customers. */
import { z } from 'zod';
import { CommandError, defineCommand, type Actor, type AuditEntry } from '../kernel.js';
import { OUTCOMES, type CallRecord, type Lead, type PaymentLink, type Policy, type Rules } from '../types.js';
import { istIso, istParts, daysUntil } from '../time.js';
import { istLong } from '../format.js';
import { MESSAGE_NAMES, type MessageKey } from '../langs/pack.js';
import { can, seesCall, seesLead, seesPolicy } from '../people/permissions.js';
import { noCallReason, statusWords } from '../calls/eligibility.js';
import { payable } from '../scoring/estimate.js';
import { csvFile } from './csv.js';
import { languageName } from './languages.js';

export interface ExportData {
  actor: Actor;
  rules: Rules;
  now: Date;
  policies: readonly Policy[];
  leads: readonly Lead[];
  calls: readonly CallRecord[];
}
export interface CsvOut { text: string; n: number }

const TEMP_WORD: Record<string, string> = { hot: 'Hot', warm: 'Warm', cold: 'Cold', closed: 'Closed' };

function index<T extends { policyNo: string }>(xs: readonly T[]): Map<string, T[]> {
  const m = new Map<string, T[]>();
  for (const x of xs) { const l = m.get(x.policyNo); if (l) l.push(x); else m.set(x.policyNo, [x]); }
  return m;
}
function policyMap(ps: readonly Policy[]): Map<string, Policy> { return new Map(ps.map((p) => [p.no, p])); }
function leadOf(leads: readonly Lead[], no: string): Lead | undefined { return leads.find((l) => l.policyNo === no); }

function leadStateCode(l: Lead | undefined): string { return !l ? '' : l.paid ? 'paid' : l.temp || ''; }

function checkWord(ok: boolean | undefined, reached: boolean, kind?: 'ai'): string {
  if (ok) return 'passed';
  if (kind === 'ai' && !reached) return 'voicemail, no policy detail';
  return reached ? 'not reached' : 'not answered';
}

/** A call's payment link as it stands now: a later link replaces it, a paid lead pays it. */
export function payStatusNow(c: CallRecord, p: Policy | undefined, l: Lead | undefined): PaymentLink['status'] | '' {
  if (!c.pay) return '';
  if (p && p.link && p.link.id) return p.link.id === c.pay.id ? p.link.status || 'open' : 'replaced';
  if (l && l.paid) return 'paid';
  if (p && p.status === 'Renewed') return 'paid';
  return c.pay.status || 'open';
}

function sees(d: ExportData) {
  const byNo = policyMap(d.policies);
  return {
    policy: (p: Policy): boolean => seesPolicy(d.actor, p),
    lead: (l: Lead): boolean => seesLead(d.actor, l, byNo.get(l.policyNo)),
    call: (c: CallRecord): boolean => seesCall(d.actor, c, byNo.get(c.policyNo)),
    byNo,
  };
}

function messageName(kind: string): string { return (MESSAGE_NAMES as Record<string, string>)[kind as MessageKey] ?? kind; }

/* ---------- outcome file ---------- */
export const OUTCOME_HEAD = ['call_id', 'called_at', 'policy_no', 'customer', 'owner', 'language', 'length_seconds', 'outcome_code', 'outcome_label', 'lead_state',
  'payment_link_id', 'payment_amount', 'payment_status', 'messages_sent', 'check_do_not_call', 'check_calling_hours', 'check_ai_disclosure',
  'check_recording_notice', 'check_identity', 'next_action', 'source'] as const;

export function outcomeCsv(d: ExportData): CsvOut {
  const s = sees(d);
  const rows = d.calls.filter(s.call).slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).map((c) => {
    const f = c.flags;
    const p = s.byNo.get(c.policyNo), l = leadOf(d.leads, c.policyNo);
    const voicemail = c.outcome === 'no_answer_voicemail';
    return [c.id, istIso(c.at), c.policyNo, c.name, c.agent, c.lang, Math.round(c.secs || 0), c.outcome, OUTCOMES[c.outcome]?.label ?? c.outcome,
      leadStateCode(l) || (c.paid ? 'paid' : c.temp),
      c.pay ? c.pay.id : '', c.pay ? c.pay.amount : '', payStatusNow(c, p, l),
      (c.messages ?? []).map((m) => messageName(m.kind) + ' by ' + (m.channel === 'sms' ? 'SMS' : 'WhatsApp')).join('; '),
      f?.dnc ? 'passed' : 'not checked', f?.window ? 'passed' : 'outside calling hours',
      voicemail ? 'voicemail, no policy detail' : checkWord(f?.ai, c.connected, 'ai'),
      voicemail ? 'not answered' : checkWord(f?.rec, c.connected), voicemail ? 'not answered' : checkWord(f?.id, c.connected),
      c.next, 'ria_call'];
  });
  return { text: csvFile(OUTCOME_HEAD, rows), n: rows.length };
}

/* ---------- leads ---------- */
export const LEADS_HEAD = ['lead_id', 'policy_no', 'customer', 'owner', 'handled_by', 'lead_state', 'outcome_code', 'outcome_label', 'premium_to_collect', 'insurer',
  'payment_link_id', 'payment_status', 'payment_ref', 'last_update', 'next_action', 'notes', 'lost_reason', 'source'] as const;

export function leadsCsv(d: ExportData): CsvOut {
  const s = sees(d);
  const rows = d.leads.filter(s.lead).map((l) => {
    const p = s.byNo.get(l.policyNo);
    const pl = p?.link ?? null;
    const linkId = pl?.id || l.link?.id || '';
    const payStatus = l.paid ? 'paid' : pl?.status ? pl.status : linkId ? 'open' : '';
    return [l.id, l.policyNo, l.name, l.agent, l.handler ?? '', leadStateCode(l), l.outcome, OUTCOMES[l.outcome]?.label ?? l.outcome, l.premium ?? '',
      d.rules.insurers[l.ins] ?? l.ins ?? '', linkId, payStatus, l.payment?.ref ?? '', l.badge ?? '', l.next ?? '',
      (l.notes ?? []).map((n) => n.text).join(' | '), l.lost?.reason ?? '', 'ria_call'];
  });
  return { text: csvFile(LEADS_HEAD, rows), n: rows.length };
}

/* ---------- renewals ---------- */
export const RENEWALS_HEAD = ['policy_no', 'customer', 'phone_masked', 'owner', 'insurer', 'expiry_date', 'days_left', 'status', 'premium_to_collect', 'renewal_premium',
  'last_year_premium', 'ncb_percent', 'idv', 'language', 'do_not_call', 'do_not_call_reason', 'calling_blocked_reason', 'callback_at', 'payment_link_status',
  'last_contact_date', 'source'] as const;

export function renewalsCsv(d: ExportData): CsvOut {
  const s = sees(d);
  const calls = index(d.calls);
  const rows = d.policies.filter(s.policy).slice().sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0)).map((p) => {
    const pl = p.link;
    const blocked = p.dnc ? 'Do not call' : noCallReason(p, d.rules, d.now, calls.get(p.no) ?? [])?.word ?? '';
    return [p.no, p.name, p.phone, p.agent, d.rules.insurers[p.ins] ?? p.ins, p.expiry, daysUntil(d.now, p.expiry), statusWords(p.status), payable(p), p.renewal,
      p.last ?? '', p.ncb || 0, p.idv ?? '', p.lang, p.dnc ? 'yes' : 'no', p.dnc ? p.dncReason || '' : '', blocked,
      p.callbackAt ? istIso(p.callbackAt.at) : '',
      pl ? pl.status || '' : /^Link sent/.test(p.status) ? 'open' : p.status === 'Renewed' ? 'paid' : '',
      p.lastContact ?? '', p.source ?? 'your_list'];
  });
  return { text: csvFile(RENEWALS_HEAD, rows), n: rows.length };
}

/* ---------- call log ---------- */
export const CALL_LOG_HEAD = ['When', 'Customer', 'Policy', 'Vehicle', 'Registration', 'Language', 'Length', 'Outcome', 'Lead', 'Summary', 'Next action', 'Owner',
  'Source', 'Call ID', 'Time (IST, ISO 8601)', 'Payment link', 'Payment status', 'Handover offered to', 'Handover taken by'] as const;

export function callLogCsv(d: ExportData): CsvOut {
  const s = sees(d);
  const rows = d.calls.filter(s.call).slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).map((c) => {
    const p = s.byNo.get(c.policyNo), l = leadOf(d.leads, c.policyNo);
    return [istLong(c.at), c.name, c.policyNo, c.vehicle, c.reg, languageName(c.lang), c.dur, OUTCOMES[c.outcome]?.label ?? c.outcome, c.paid ? 'Paid' : TEMP_WORD[c.temp] ?? c.temp,
      c.summary, c.next, c.agent, 'Ria call', c.id, istIso(c.at), c.pay ? c.pay.id : '', payStatusNow(c, p, l), c.handoverTo ?? '', c.handler ?? ''];
  });
  return { text: csvFile(CALL_LOG_HEAD, rows), n: rows.length };
}

/* ---------- Activity log ---------- */
export const ACTIVITY_HEAD = ['When', 'Time (IST, ISO 8601)', 'Who', 'Role', 'Action', 'Policy', 'What happened'] as const;

/** The Activity log; a POSP's copy holds the entries about their own customers and their own actions. */
export function activityCsv(entries: readonly AuditEntry[], d: Pick<ExportData, 'actor' | 'policies'>): CsvOut {
  const byNo = policyMap(d.policies);
  const all = can(d.actor.role, 'seeAll');
  const rows = entries.filter((e) => all || e.who === d.actor.name || (!!e.policyNo && seesPolicy(d.actor, byNo.get(e.policyNo))))
    .slice().sort((a, b) => Date.parse(a.at) - Date.parse(b.at))
    .map((e) => [istLong(e.at), istIso(e.at), e.who, e.role, e.action, e.policyNo ?? '', e.text]);
  return { text: csvFile(ACTIVITY_HEAD, rows), n: rows.length };
}

/* ---------- the download command ---------- */

/** 'renewal-voice-outcomes-20261122-1605.csv': the base name and the India time it was made */
export function exportFileName(base: string, now: Date): string {
  const p = istParts(now);
  const two = (n: number): string => String(n).padStart(2, '0');
  return base + '-' + p.y + two(p.mo + 1) + two(p.d) + '-' + two(p.h) + two(p.mi) + '.csv';
}

const KINDS = {
  outcomes: { label: 'Outcome file', base: 'renewal-voice-outcomes', unit: ['call', 'calls'], empty: 'There are no calls to put in the outcome file yet.' },
  leads: { label: 'Leads', base: 'renewal-voice-leads', unit: ['lead', 'leads'], empty: 'There are no leads to download yet.' },
  renewals: { label: 'Renewals', base: 'renewal-voice-renewals', unit: ['policy', 'policies'], empty: 'There are no renewals to download.' },
  calls: { label: 'Call log', base: 'renewal-voice-call-log', unit: ['call', 'calls'], empty: 'There are no calls to download yet.' },
  activity: { label: 'Activity log', base: 'renewal-voice-activity', unit: ['entry', 'entries'], empty: 'There is nothing in the Activity log to download yet.' },
  rejects: { label: 'Rejected rows', base: 'renewal-list-rejected-rows', unit: ['row', 'rows'], empty: 'The last renewal list had no rejected rows.' },
} as const;
export type ExportKind = keyof typeof KINDS;

export const exportDownload = defineCommand({
  name: 'export.download',
  summary: 'Make one of the files that go back out, and record the download in the Activity log',
  allow: ['admin', 'desk'],
  schema: z.object({ kind: z.enum(['outcomes', 'leads', 'renewals', 'calls', 'activity', 'rejects']), batchId: z.string().max(40).optional() }).strict(),
  async run(ctx, { kind, batchId }): Promise<{ fileName: string; text: string; n: number }> {
    if (!can(ctx.actor.role, 'export')) throw new CommandError('forbidden', 'Your role cannot download files. Ask an administrator.');
    const k = KINDS[kind];
    let out: CsvOut;
    if (kind === 'rejects') {
      const batches = await ctx.store.list('importBatch', { orderBy: 'at', desc: true });
      const b = batchId ? batches.find((x) => x.id === batchId) : batches[0];
      if (!b) throw new CommandError('not_found', 'No renewal list has been loaded yet.');
      out = { text: b.rejectsCsv, n: b.rejectsCsv ? b.rejected + b.outside + b.over : 0 };
    } else {
      const [policies, leads, calls] = await Promise.all([ctx.store.list('policy'), ctx.store.list('lead'), ctx.store.list('call')]);
      const d: ExportData = { actor: ctx.actor, rules: ctx.rules, now: ctx.now, policies, leads, calls };
      out = kind === 'outcomes' ? outcomeCsv(d) : kind === 'leads' ? leadsCsv(d) : kind === 'renewals' ? renewalsCsv(d) : kind === 'calls' ? callLogCsv(d)
        : activityCsv(await ctx.store.listAudit(), d);
    }
    if (!out.n) throw new CommandError('not_found', k.empty);
    const fileName = exportFileName(k.base, ctx.now);
    ctx.audit('export', k.label + ' downloaded: ' + out.n + ' ' + (out.n === 1 ? k.unit[0] : k.unit[1]) + ', file ' + fileName);
    return { fileName, text: out.text, n: out.n };
  },
});
