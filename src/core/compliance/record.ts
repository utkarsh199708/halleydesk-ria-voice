/* Everything held about one customer, in one place, for a customer's request for their data or
   a dispute; and, for a request to be forgotten, the plan of what is removed and what must be
   kept for the audit trail. The server carries the plan out in one transaction. */
import { z } from 'zod';
import { CommandError, defineCommand, type AuditEntry, type Ctx, type Kind, type Store } from '../kernel.js';
import { csvFile } from '../data/csv.js';
import { languageName } from '../data/languages.js';
import { fmtDate, inr, istLong, mmss } from '../format.js';
import { MESSAGE_NAMES } from '../langs/index.js';
import { OUTCOMES, type CallRecord, type Lead, type PaymentLink, type Policy, type Rules } from '../types.js';
import type { Complaint, ConsentChange, Handover, InboundReply, LeadNote, LeadSnapshot } from '../types.people.js';
import { dncRule, mustPolicy } from '../people/common.js';
import { cancelQueuedCalls } from '../calls/queued.js';
import type {} from '../calls/turns.js'; // declares the callProgress record
import { istDate, istIso } from '../time.js';
import { ROLE_WORD } from '../people/permissions.js';
import { callChecks, checksLine, type CallChecks } from './checks.js';
import { CHANNELS, consentOf, stateWord, type ConsentRow } from './consent.js';
import { complianceStatus } from './status.js';

export interface RecordMessage { at: string; channel: string; kind: string; text: string; from: 'During the call' | 'Outside a call' }
export interface CustomerRecord {
  policyNo: string;
  name: string;
  exportedAt: string;
  exportedBy: string;
  /** the data Ria was given, label and value */
  facts: Array<[string, string]>;
  consent: ConsentRow;
  consentLog: ConsentChange[];
  calls: Array<{ call: CallRecord; checks: CallChecks | null; recording: string }>;
  messages: RecordMessage[];
  leads: Lead[];
  notes: LeadNote[];
  history: LeadSnapshot[];
  links: PaymentLink[];
  replies: InboundReply[];
  handovers: Handover[];
  complaints: Complaint[];
  activity: AuditEntry[];
}

function facts(p: Policy, rules: Pick<Rules, 'insurers'>): Array<[string, string]> {
  const ins = (k: string): string => rules.insurers[k] ?? k;
  const other = p.nameTa && p.nameTa !== p.name ? p.nameTa : Object.values(p.nameByLang ?? {}).find(n => n && n !== p.name) ?? '';
  const rows: Array<[string, string]> = [
    ['Policy', p.no], ['Customer', p.name], ['Name in another script', other], ['Phone', p.phone + ' (number hidden)'],
    ['Vehicle', p.vehicle], ['Registration', p.reg], ['Insurer', ins(p.ins)], ['Expiry', p.expiry ? fmtDate(p.expiry) : ''],
    ['Last-year premium', p.last != null ? inr(p.last) : 'Not supplied'], ['Renewal premium', inr(p.renewal)],
    ['No-claim bonus', p.ncb ? p.ncb + '%' : 'None'], ['Insured value', p.idv ? inr(p.idv) : 'Not supplied'],
    ['Other quotes', p.quotes?.length ? p.quotes.map(q => ins(q.ins) + ' ' + inr(q.premium) + (q.hl ? ' (' + q.hl + ')' : '')).join('; ') : 'None supplied'],
    ['Preferred language', languageName(p.lang)], ['Owner', p.agent], ['Status', p.status],
  ];
  return rows.filter(r => r[1] !== '');
}

export async function customerRecord(store: Store, rules: Rules, p: Policy, now: Date, by: string): Promise<CustomerRecord> {
  const status = await complianceStatus(store);
  const [calls, leads, consentLog, replies, handovers, complaints, activity] = await Promise.all([
    store.list('call', { where: { policyNo: p.no } }), store.list('lead', { where: { policyNo: p.no } }),
    store.list('consentChange', { where: { policyNo: p.no } }), store.list('inboundReply', { where: { policyNo: p.no } }),
    store.list('handover', { where: { policyNo: p.no } }), store.list('complaint', { where: { policyNo: p.no } }),
    store.listAudit({ policyNo: p.no }),
  ]);
  calls.sort((a, b) => a.at.localeCompare(b.at));
  const messages: RecordMessage[] = [];
  const seen = new Set<string>();
  for (const c of calls) for (const m of c.messages ?? []) { seen.add(m.at + m.kind); messages.push({ at: m.at, channel: m.channel, kind: m.kind, text: m.text, from: 'During the call' }); }
  for (const e of p.events ?? []) {
    if (e.type !== 'msg' || seen.has(e.at + (e.kind ?? ''))) continue;
    messages.push({ at: e.at, channel: e.channel ?? '', kind: e.kind ?? '', text: '', from: 'Outside a call' });
  }
  messages.sort((a, b) => a.at.localeCompare(b.at));
  const recordingWord = (c: CallRecord): string => status.recordings !== 'connected' ? 'Not connected' : c.recordingRef ? 'Kept: ' + c.recordingRef : 'No recording kept for this call';
  return {
    policyNo: p.no, name: p.name, exportedAt: istLong(now), exportedBy: by,
    facts: facts(p, rules), consent: consentOf(p, status), consentLog,
    calls: calls.map(c => ({ call: c, checks: callChecks(c), recording: recordingWord(c) })),
    messages, leads,
    notes: leads.flatMap(l => l.notes ?? []), history: leads.flatMap(l => l.history ?? []),
    links: p.links ?? [], replies, handovers, complaints, activity,
  };
}

const when = (at: string | null | undefined): string => (at && Number.isFinite(Date.parse(at)) ? istLong(at) : at ?? '');

export function customerRecordCsv(r: CustomerRecord, ria: string, broker: string): string {
  const out: unknown[][] = [];
  out.push(['Export', r.exportedAt, r.exportedBy, 'Records held for ' + r.name, r.policyNo]);
  for (const [k, v] of r.facts) out.push(['Policy data shown to ' + ria, '', '', k, v]);
  for (const [ch, w] of CHANNELS) { const e = r.consent.channels[ch]; out.push(['Consent', e.date, '', w, stateWord(e.state) + (e.source ? '. ' + e.source : '')]); }
  out.push(['Consent', r.consent.dnc.date, '', 'Do not call', r.consent.dnc.on ? 'On the list. ' + r.consent.dnc.reason : 'Not on your list']);
  out.push(['Consent', '', '', 'National registry check', r.consent.registry]);
  for (const x of r.consentLog) out.push(['Consent', when(x.at), x.source, 'Change', x.text]);
  for (const { call: c, checks, recording } of r.calls) {
    const label = OUTCOMES[c.outcome]?.label ?? c.outcome;
    out.push(['Call', when(c.at), ria, label, [c.dur ? 'Length ' + c.dur : '', languageName(c.lang), c.summary || ''].filter(Boolean).join('. ')]);
    if (checks) out.push(['Call checks', when(c.at), '', 'Checks', checksLine(checks)]);
    for (const e of c.log ?? []) {
      out.push(['Transcript', when(c.at) + ' +' + mmss(e.at ?? 0), e.t === 'note' ? 'Note' : e.who === 'agent' ? ria : c.name, e.t === 'note' ? '' : e.heard ? 'Heard as ' + e.heard : '', e.text]);
    }
    out.push(['Call audio', when(c.at), '', 'Recording', recording]);
  }
  for (const m of r.messages) {
    const name = (MESSAGE_NAMES as Record<string, string>)[m.kind] ?? m.kind;
    out.push(['Message', when(m.at), broker, (m.channel === 'sms' ? 'SMS' : 'WhatsApp') + ', ' + name, m.text || m.from]);
  }
  for (const n of r.notes) out.push(['Note', when(n.at), n.by, 'Note', n.text]);
  for (const k of r.links) out.push(['Payment link', when(k.sentAt), k.by, 'Link ' + k.id, inr(k.amount) + ', ' + k.status + (k.paidAt ? ', paid ' + when(k.paidAt) : '')]);
  for (const h of r.history) out.push(['Earlier outcome', when(h.at ?? ''), h.by ?? '', OUTCOMES[h.outcome]?.label ?? h.outcome, h.summary]);
  for (const m of r.replies) out.push(['Customer reply', when(m.at), r.name, m.kind === 'missed' ? 'Call back' : m.kind === 'sms' ? 'SMS' : 'WhatsApp', m.text]);
  for (const h of r.handovers) out.push(['Handover', when(h.raisedAt), h.target, h.status, h.by ? 'Accepted by ' + h.by : h.status === 'missed' ? 'Urgent task for ' + h.backup : '']);
  for (const k of r.complaints) out.push(['Complaint', when(k.at), k.by, k.kind, k.text + ' (' + k.state + ')']);
  for (const a of r.activity) out.push(['Activity', when(a.at), a.who + ' (' + (ROLE_WORD[a.role] ?? a.role).toLowerCase() + ')', a.action, a.text]);
  return csvFile(['Section', 'When', 'Who', 'What', 'Detail'], out);
}

export const exportRecord = defineCommand({
  name: 'records.export',
  summary: 'Export everything held about one customer (for a request for their data or a dispute)',
  allow: 'any',
  schema: z.object({ policyNo: z.string().min(1) }),
  async run(ctx, a) {
    const p = await mustPolicy(ctx, a.policyNo);
    const rec = await customerRecord(ctx.store, ctx.rules, p, ctx.now, ctx.actor.name);
    ctx.audit('export', 'Exported everything held about ' + p.name + '.', p.no);
    return { record: rec, csv: customerRecordCsv(rec, ctx.rules.agentName, ctx.rules.brokerName) };
  },
});

/* ---------- A request to be forgotten ----------
   What the product can honestly do: erase the customer's personal details from the records it owns, have the
   server delete what lies outside them (the number in the encrypted store, cached audio with their details, call
   recordings), and keep the policy as a do-not-call entry so the customer is never contacted again. The Activity
   log is append-only and each entry is chained to the one before it, so entries already written keep the name as
   it was written; they cannot be changed without breaking the chain. */
export type ForgetKind = Kind | 'audit' | 'phone' | 'recording' | 'audio_cache';
export interface ForgetItem { kind: ForgetKind; id: string; what: string }
export interface ForgetPlan {
  policyNo: string;
  /** deleted outright from the records */
  remove: ForgetItem[];
  /** kept, with these fields erased (names become "Forgotten customer") */
  redact: Array<ForgetItem & { fields: string[] }>;
  /** for the server to delete outside the records: the phone number in the encrypted store, cached personal audio,
      call recordings */
  outside: ForgetItem[];
  /** kept as they are, and why */
  keep: Array<ForgetItem & { why: string }>;
  /** the customer is never contacted again: the policy stays as a do-not-call entry without personal details */
  suppress: { policyNo: string; why: string };
  /** what happens to the Activity log, in words */
  activity: string;
}

/** the name the records carry once a customer is forgotten */
export const FORGOTTEN_NAME = 'Forgotten customer';

const POLICY_PERSONAL = ['name', 'nameTa', 'nameByLang', 'first', 'g', 'phone', 'vehicle', 'vtype', 'reg', 'last4', 'idv', 'quotes', 'agreed', 'scoreColumns', 'callbackAt', 'consentBeforeDnc'];
const LEAD_PERSONAL = ['name', 'vehicle', 'reg', 'summary', 'badge', 'next', 'notes', 'history', 'lost'];
const CALL_PERSONAL = ['name', 'vehicle', 'reg', 'summary', 'next', 'log', 'messages', 'result', 'recordingRef', 'failure'];
export const ACTIVITY_WORDS = 'Activity entries are kept as they were written, including the customer\'s name where an entry named them: the log is ' +
  'append-only and each entry is chained to the one before it, so a past entry cannot be changed. The entry that records this erasure does not ' +
  'name the customer. Entries are written without names only if that is your own policy for the Activity log.';

/** What erasing one customer's personal data means here. Nothing is changed: records.erase carries it out. */
export async function forgetCustomer(store: Store, policyNo: string): Promise<ForgetPlan> {
  const [calls, leads, consent, replies, handovers, complaints, states, progress] = await Promise.all([
    store.list('call', { where: { policyNo } }), store.list('lead', { where: { policyNo } }),
    store.list('consentChange', { where: { policyNo } }), store.list('inboundReply', { where: { policyNo } }),
    store.list('handover', { where: { policyNo } }), store.list('complaint', { where: { policyNo } }),
    store.list('taskState'), store.list('callProgress', { where: { policyNo } }),
  ]);
  const summaries = await store.list('postCall', { where: { policyNo } });
  const leadIds = new Set(leads.map(l => l.id));
  const taskIds = new Set<string>([
    ...[...leadIds].flatMap(id => ['call', 'talk', 'pay', 'num', 'dnc', 'rev', 'veh'].map(k => k + ':' + id)),
    'own:' + policyNo, ...replies.map(m => 'in:' + m.id), ...complaints.map(k => 'cmp:' + k.id),
  ]);
  const plan: ForgetPlan = {
    policyNo, remove: [], redact: [], outside: [], keep: [],
    suppress: { policyNo, why: 'The policy number and the do-not-call mark are kept so the customer is never called or messaged again, by ' +
      'Ria or the team, and no later renewal list can bring the customer back onto the calling list.' },
    activity: ACTIVITY_WORDS,
  };
  plan.redact.push({ kind: 'policy', id: policyNo, what: 'The policy, kept as a do-not-call entry with its number, expiry, premium and payment links; the name becomes "' + FORGOTTEN_NAME + '"', fields: POLICY_PERSONAL });
  for (const l of leads) plan.redact.push({ kind: 'lead', id: l.id, what: 'Lead, kept with its outcome and payment for the totals; the name becomes "' + FORGOTTEN_NAME + '", notes and earlier outcomes are erased', fields: LEAD_PERSONAL });
  for (const c of calls) {
    plan.redact.push({ kind: 'call', id: c.id, what: 'Call record, kept with its time, length, outcome and checks; the transcript and message texts are erased', fields: CALL_PERSONAL });
    if (c.recordingRef) plan.outside.push({ kind: 'recording', id: c.recordingRef, what: 'Call audio' });
  }
  plan.outside.push({ kind: 'phone', id: policyNo, what: 'The full phone number in the encrypted store' });
  plan.outside.push({ kind: 'audio_cache', id: policyNo, what: 'Spoken lines with this customer\'s details kept in the audio cache' });
  for (const m of replies) plan.remove.push({ kind: 'inboundReply', id: m.id, what: 'Customer reply, with the customer\'s own words' });
  for (const g of progress) plan.remove.push({ kind: 'callProgress', id: g.id, what: 'Transcript of a call in progress or cut off, with what the customer said' });
  for (const g of summaries) plan.remove.push({ kind: 'postCall', id: g.callId, what: 'Post-call summary, with the customer\'s answers and quoted words' });
  for (const st of states) if (taskIds.has(st.id)) plan.remove.push({ kind: 'taskState', id: st.id, what: 'Task done mark' });
  for (const h of handovers) plan.redact.push({ kind: 'handover', id: h.id, what: 'Handover, kept with who it went to and when', fields: ['name'] });
  for (const k of complaints) {
    plan.keep.push({ kind: 'complaint', id: k.id, what: 'Complaint or incident', why: 'Complaints are kept for the grievance record; the name and registration are erased from it.' });
    plan.redact.push({ kind: 'complaint', id: k.id, what: 'Complaint or incident', fields: ['name', 'reg'] });
  }
  for (const x of consent) {
    plan.keep.push({ kind: 'consentChange', id: x.id, what: 'Consent change', why: 'Proof of when consent was given or withdrawn; the name is erased from it.' });
    plan.redact.push({ kind: 'consentChange', id: x.id, what: 'Consent change', fields: ['name'] });
  }
  plan.keep.push({ kind: 'policy', id: policyNo, what: 'Policy number and the do-not-call mark', why: plan.suppress.why });
  plan.keep.push({ kind: 'audit', id: policyNo, what: 'Activity entries', why: ACTIVITY_WORDS });
  return plan;
}

const erased = (x: Record<string, unknown>, fields: readonly string[]): void => { for (const f of fields) delete x[f]; };

/** Carry out the plan on the records the core owns. Returns what the server must still delete outside them. */
export async function eraseCustomer(ctx: Ctx, policyNo: string): Promise<{ plan: ForgetPlan; outside: ForgetItem[] }> {
  const plan = await forgetCustomer(ctx.store, policyNo);
  const p = await ctx.store.get('policy', policyNo);
  if (!p) throw new CommandError('not_found', 'No policy ' + policyNo + ' on the list. Check the policy number.');
  const at = istIso(ctx.now);
  const source = 'Customer asked to be forgotten';
  const ria = ctx.rules.agentName || 'Ria';
  const pol = p as unknown as Record<string, unknown>;
  erased(pol, ['nameTa', 'nameByLang', 'scoreColumns', 'consentBeforeDnc', 'registryCheck']);
  Object.assign(p, {
    name: FORGOTTEN_NAME, first: FORGOTTEN_NAME, g: '', phone: '', vehicle: '', vtype: '', reg: '', last4: '', idv: null,
    quotes: [], agreed: null, callbackAt: null, urgent: false,
    dnc: true, dncFromList: false, dncListCause: null, dncAt: p.dncAt ?? at, status: 'Do not call', closed: 'Forgotten at the customer\'s request',
    dncReason: 'Customer asked to be forgotten on ' + fmtDate(istDate(ctx.now)) + '. ' + dncRule(p.agent, ria),
    consent: { call: { state: 'n', source, at }, whatsapp: { state: 'n', source, at }, sms: { state: 'n', source, at }, callId: p.consent?.callId ?? null },
    phoneIssue: 'Number erased at the customer\'s request', forgottenAt: at, wa: false,
  });
  await ctx.store.put('policy', p.no, p);
  for (const l of await ctx.store.list('lead', { where: { policyNo } })) {
    Object.assign(l, { name: FORGOTTEN_NAME, vehicle: '', reg: '', summary: '', badge: 'Forgotten at the customer\'s request', next: dncRule(l.agent, ria), notes: [], history: [], lost: null });
    if (l.link) l.link = { ...l.link };
    await ctx.store.put('lead', l.id, l);
  }
  for (const c of await ctx.store.list('call', { where: { policyNo } })) {
    erased(c as unknown as Record<string, unknown>, ['result', 'recordingRef', 'failure']);
    Object.assign(c, {
      name: FORGOTTEN_NAME, vehicle: '', reg: '', summary: 'Details erased at the customer\'s request.', next: '',
      log: [{ t: 'note', kind: 'warn', text: 'Transcript erased at the customer\'s request.' }],
      messages: (c.messages ?? []).map(m => ({ ...m, text: '', link: null })),
    });
    await ctx.store.put('call', c.id, c);
  }
  for (const h of await ctx.store.list('handover', { where: { policyNo } })) { h.name = FORGOTTEN_NAME; await ctx.store.put('handover', h.id, h); }
  for (const k of await ctx.store.list('complaint', { where: { policyNo } })) { k.name = FORGOTTEN_NAME; k.reg = ''; await ctx.store.put('complaint', k.id, k); }
  for (const x of await ctx.store.list('consentChange', { where: { policyNo } })) { x.name = FORGOTTEN_NAME; await ctx.store.put('consentChange', x.id, x); }
  for (const r of plan.remove) {
    if (r.kind === 'inboundReply') await ctx.store.remove('inboundReply', r.id);
    else if (r.kind === 'taskState') await ctx.store.remove('taskState', r.id);
    else if (r.kind === 'callProgress') await ctx.store.remove('callProgress', r.id);
    else if (r.kind === 'postCall') await ctx.store.remove('postCall', r.id);
  }
  await cancelQueuedCalls(ctx, policyNo, 'the customer asked to be forgotten', 'policy ' + policyNo);
  ctx.effect({ type: 'cancel_scheduled', policyNo, reason: 'customer forgotten' });
  ctx.audit('record', 'Erased the personal details held about the customer on policy ' + policyNo + ' at their request: name, vehicle, registration, ' +
    'transcripts, notes and replies. The policy stays on the do-not-call list, so the customer is not contacted again. Activity entries written ' +
    'before this keep the name as written.', policyNo);
  return { plan, outside: plan.outside };
}

export const forgetRecord = defineCommand({
  name: 'records.forget',
  summary: 'A customer asked to be forgotten: show what is erased, what the server deletes and what is kept (administrator). Nothing changes until records.erase',
  allow: ['admin'],
  schema: z.object({ policyNo: z.string().min(1) }),
  async run(ctx, a) {
    await mustPolicy(ctx, a.policyNo);
    const plan = await forgetCustomer(ctx.store, a.policyNo);
    ctx.audit('record', 'Looked at what erasing the customer on policy ' + a.policyNo + ' would remove. Nothing was erased.', a.policyNo);
    return { plan };
  },
});

export const eraseRecord = defineCommand({
  name: 'records.erase',
  summary: 'Erase a customer\'s personal details at their request (administrator or system); returns what the server must delete outside the records',
  allow: ['admin'],
  schema: z.object({ policyNo: z.string().min(1), confirm: z.literal(true) }),
  async run(ctx, a) {
    await mustPolicy(ctx, a.policyNo);
    return eraseCustomer(ctx, a.policyNo);
  },
});
