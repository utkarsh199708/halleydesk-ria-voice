/* What a finished call changes (demo outcomes.js finishCall, features.js recordCall, team.js finishCall): the
   call record, the policy, the lead, the messages and payment link, the next call, the handover, and one
   Activity entry. Applied in one go by the system command calls.applyReport when the voice runtime reports a
   call, answered or not. */
import { z } from 'zod';
import { CommandError, defineCommand, type CallReport, type Ctx } from '../kernel.js';
import type {
  CallFlags, CallRecord, CallResult, Channel, Lead, MessageRecord, OutcomeCode, PaymentLink, Policy, Stage, TranscriptItem,
} from '../types.js';
import { OUTCOMES, STAGE_LABELS } from '../types.js';
import type { LeadSnapshot } from '../types.people.js';
import { addDays, istDate, istIso, stamp } from '../time.js';
import { fmtClock, fmtDate, fmtShort, inr, lowerFirst, mmss, slotWords } from '../format.js';
import { getPack, hasPack } from '../langs/index.js';
import { insurerName } from '../langs/render.js';
import { maskNumbersIn } from '../data/phone.js';
import { dncRule, waitWords, handoverWait } from '../people/common.js';
import { dncSamePhone, logConsent } from '../people/dnc.js';
import { raiseHandover } from '../people/handover.js';
import { transferTarget } from '../people/routing.js';
import { dialCount, isDoNotCall, linkOpen, messageChannel } from './eligibility.js';
import { CALLBACK_RETRY_MIN, milestoneAt, planNext, type PlannedAction } from './cadence.js';
import { isOpen, openLink, withdrawLink } from './links.js';
import { channelWord, messagesAfter, pickLang, sendTemplate } from './messages.js';
import { moneyState, payable } from './book.js';
import { caseOutcomeFor, closedReasonFor, PERSON_OUTCOMES } from './facts.js';
import { qualifyCall } from '../scoring/lead-qual.js';
import { qualifyInputs } from '../people/qualify-commands.js';

const AGREED = new Set<OutcomeCode>(['renewal_agreed', 'alternative_quote_chosen']);
const CLOSING = new Set<OutcomeCode>(['not_interested', 'already_renewed_elsewhere', 'vehicle_sold', 'wrong_person', 'do_not_call_requested']);
/** the call ended without the customer deciding anything */
const NON_OUTCOME = new Set<OutcomeCode>(['call_failed', 'no_answer_voicemail', 'stopped_by_team']);
/** a support call (a prompted agent dealt with the customer's question): the call is recorded with the policy and
    nothing about the renewal changes: no lead is made or changed, the policy keeps its status, no message, no task */
const RECORD_ONLY = new Set<OutcomeCode>(['support_resolved']);
const UNANSWERED_STATUS = new Set<CallReport['status']>(['no_answer', 'busy', 'voicemail']);

/* ---------- The report as it crosses the boundary from the voice runtime ---------- */
const iso = z.string().max(40).refine(s => Number.isFinite(Date.parse(s)), 'not a time');
const QuoteSchema = z.object({ id: z.string().max(16), ins: z.string().max(32), premium: z.number().int().nonnegative(), cover: z.string().max(200), hl: z.string().max(300) }).passthrough();
const SlotSchema = z.object({ at: iso, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), day: z.number().int(), h: z.number().int().min(0).max(23), m: z.number().int().min(0).max(59), en: z.string().max(80) });
const OutcomeSchema = z.enum(['renewal_agreed', 'alternative_quote_chosen', 'callback_requested', 'human_followup_needed', 'transferred_to_human',
  'person_unavailable', 'already_renewed_elsewhere', 'vehicle_sold', 'not_interested', 'wrong_person', 'do_not_call_requested', 'no_answer_voicemail', 'call_failed', 'support_resolved']);
const ResultSchema = z.object({
  outcome: OutcomeSchema,
  stage: z.string().max(40),
  lang: z.string().max(8),
  langsUsed: z.array(z.string().max(8)).max(20),
  identityConfirmed: z.boolean(),
  quote: QuoteSchema.nullable(),
  agreedPremium: z.number().int().positive().nullable(),
  agreedInsurer: z.string().max(32).nullable(),
  slot: SlotSchema.nullable(),
  channel: z.enum(['whatsapp', 'sms']).nullable(),
  doNotCall: z.boolean(),
  humanAsked: z.boolean(),
  handover: z.enum(['asked', 'unclear']).nullable(),
  objection: z.boolean(),
  detailsRequested: z.boolean(),
  discountAsked: z.boolean(),
  cardOffered: z.boolean(),
  elseIns: z.string().max(80).nullable(),
  elseExp: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  newVehicle: z.boolean().nullable(),
  hungUp: z.boolean(),
  voicemail: z.boolean(),
  intents: z.array(z.string().max(80)).max(200),
});
const TranscriptSchema = z.object({ t: z.enum(['line', 'note']), text: z.string().max(4000) }).passthrough();

/** a customer may read a number out on the call: the transcript is stored with every full mobile number masked */
function maskTranscript(items: readonly TranscriptItem[]): TranscriptItem[] {
  return items.map((x) => {
    const y: TranscriptItem = { ...x, text: maskNumbersIn(x.text) };
    if (typeof x.heard === 'string') y.heard = maskNumbersIn(x.heard);
    return y;
  });
}

export const CallReportSchema = z.object({
  callId: z.string().min(1).max(64),
  policyNo: z.string().min(1).max(64),
  status: z.enum(['completed', 'no_answer', 'busy', 'failed', 'voicemail']),
  startedAt: iso,
  answeredAt: iso.optional(),
  endedAt: iso,
  durationSec: z.number().min(0).max(36_000),
  langsUsed: z.array(z.string().max(8)).max(20),
  result: ResultSchema.optional(),
  transcript: z.array(TranscriptSchema).max(5000),
  flags: z.object({}).passthrough().optional(),
  recordingRef: z.string().max(500).optional(),
  usage: z.object({ telephonySec: z.number().min(0), sttSec: z.number().min(0), ttsChars: z.number().int().min(0), ttsCachedChars: z.number().int().min(0), llmCalls: z.number().int().min(0) }),
  failure: z.string().max(2000).optional(),
});

/** The outcome a report stands for: a call nobody answered is "No answer"; one that never connected is a dropped
    call; a connected call without a result from the script engine is treated as dropped. */
export function outcomeOf(r: Pick<CallReport, 'status' | 'result'>): Exclude<OutcomeCode, 'paid'> {
  if (UNANSWERED_STATUS.has(r.status)) return 'no_answer_voicemail';
  if (r.status === 'failed') return 'call_failed';
  return r.result?.outcome ?? 'call_failed';
}

/* ---------- The plain-language summary, next action and badge (demo makeSummary, nextActionText, badgeFor) ---------- */
export interface Wording {
  policy: Policy;
  result: CallResult | undefined;
  status: CallReport['status'];
  ria: string;
  now: Date;
  /** channel the payment link went by, null when no message could be sent */
  linkChannel: Channel | null;
  /** channel of the confirmation or missed-call message */
  msgChannel: Channel | null;
  /** channel of the quote details */
  quotesChannel: Channel | null;
  /** who the handover went to, its backup and wait */
  handover: { to: string; backup: string; wait: number } | null;
  link: PaymentLink | null;
  maxAttempts: number;
  retryGapHours: number;
  insurer: (key: string) => string;
  /** why a message was not sent, when it was not; absent means no channel was allowed */
  unsentWhy?: string | null;
  /** the member of staff who stopped the call from the Live call screen */
  stoppedBy?: string;
}
const sentWith = (w: Pick<Wording, 'unsentWhy'>) => (ch: Channel | null, what: string): string =>
  (ch ? what + ' sent by ' + channelWord(ch) + '.' : 'No ' + lowerFirst(what) + ' sent: ' + (w.unsentWhy || 'the customer allows neither WhatsApp nor SMS') + '.');

export function summaryText(o: OutcomeCode, w: Wording): string {
  const p = w.policy, r = w.result, sent = sentWith(w);
  const sl = r?.slot ? slotWords(r.slot) : '';
  switch (o) {
    case 'renewal_agreed': {
      const amount = w.link?.amount ?? r?.agreedPremium ?? p.renewal;
      return 'Confirmed identity. Agreed to renew with ' + w.insurer(w.link?.ins ?? p.ins) + ' at ' + inr(amount) + (p.ncb ? ', NCB ' + p.ncb + '% retained' : '') + '. ' + sent(w.linkChannel, 'Payment link') + ' No card or OTP taken on the call.';
    }
    case 'alternative_quote_chosen': {
      const q = r?.quote;
      return 'Said the renewal premium of ' + inr(p.renewal) + ' was high. Heard two other quotes and chose option ' + String(q?.id ?? '').replace(/^Q/, '') +
        ' (' + w.insurer(q?.ins ?? w.link?.ins ?? p.ins) + ', ' + inr(q?.premium ?? w.link?.amount ?? p.renewal) + '). ' + sent(w.linkChannel, 'Payment link');
    }
    case 'callback_requested':
      return (r?.objection ? 'Said the price was high and asked for the quotes on ' + channelWord(w.quotesChannel ?? 'whatsapp') + '. ' : 'Was busy when ' + w.ria + ' called. ') +
        'Callback booked ' + sl + '. ' + sent(w.msgChannel, 'Confirmation');
    case 'human_followup_needed':
      if (r && !r.discountAsked) return 'Asked about something ' + w.ria + ' cannot decide on the call. Advisor callback booked ' + (sl || 'within 1 working day') + '.';
      return 'Said the price was high and asked for a discount' + (p.quotes && p.quotes.length > 1 ? ' after hearing two other quotes' : '') + '. ' + w.ria +
        ' did not offer a discount or any figure outside the call data. Advisor callback booked ' + (sl || 'within 1 working day') + '.';
    case 'transferred_to_human':
      return (r?.handover === 'unclear' ? w.ria + ' could not understand the answers three times in a row and offered a person' : 'Asked to speak to a person') + (r?.objection ? ' after saying the price was high' : '') +
        '. Handover offered to ' + (w.handover?.to ?? 'the team') + ' with the identity check, policy details and what was said so far.';
    case 'person_unavailable':
      return 'A family member answered. No policy details shared. Asked ' + w.ria + ' to call ' + (sl || 'later') + '.';
    case 'wrong_person':
      return 'The number does not belong to ' + p.name + '. No policy details shared. Number marked for correction.';
    case 'already_renewed_elsewhere':
      return 'Already renewed ' + (r?.elseIns ? 'with ' + r.elseIns : 'elsewhere (insurer not shared)') + '.' + (r?.elseExp ? ' New policy ends around ' + fmtDate(r.elseExp) + '.' : '') +
        ' Records updated and reminders stopped for this cycle.';
    case 'vehicle_sold':
      return 'Customer has sold the ' + p.vtype.toLowerCase() + ' (' + p.reg + '). Reminders stopped. ' + (r?.newVehicle ? 'Wants a call about insurance for a new vehicle.' : 'Declined a call about a new vehicle.');
    case 'not_interested':
      return 'Declined the renewal' + (r?.objection ? ' after hearing other quotes' : '') + '. ' + w.ria + ' closed the call politely and did not ask again.';
    case 'do_not_call_requested':
      return 'Asked not to be called again. The request is logged: no more calls or messages from ' + w.ria + ' or the team, on any channel.';
    case 'no_answer_voicemail': {
      const head = w.status === 'voicemail' || r?.voicemail
        ? 'No answer, voicemail reached. ' + w.ria + ' left a short message with no policy details.'
        : w.status === 'busy' ? 'Line busy, no answer.' : 'No answer.';
      return head + (w.msgChannel ? ' Missed-call message sent by ' + channelWord(w.msgChannel) + '.' : '');
    }
    case 'call_failed': {
      if (w.status === 'failed') return 'The call did not connect. No message sent. ' + w.ria + ' tries again at the next attempt.';
      const st = r?.stage as Stage | undefined;
      return 'The customer ended the call ' + (st && st !== 'CALL_ENDED' && STAGE_LABELS[st] ? 'at the "' + STAGE_LABELS[st].toLowerCase() + '" stage' : 'early') +
        '. No message sent. ' + w.ria + ' tries again at the next attempt.';
    }
    case 'stopped_by_team': {
      const st = r?.stage as Stage | undefined;
      return (w.stoppedBy || 'Your team') + ' stopped the call from the Live call screen' +
        (st && st !== 'CALL_ENDED' && STAGE_LABELS[st] ? ' at the "' + STAGE_LABELS[st].toLowerCase() + '" stage' : w.status === 'failed' ? ' before it was answered' : '') +
        '. No message sent. ' + w.ria + ' tries again at the next attempt.';
    }
    case 'support_resolved':
      return w.ria + ' answered what the customer called about. No message sent and no task made.';
    default:
      return '';
  }
}

export function nextText(o: OutcomeCode, w: Wording): string {
  const p = w.policy, r = w.result, agent = p.agent;
  const sl = r?.slot ? slotWords(r.slot) : '';
  switch (o) {
    case 'renewal_agreed': case 'alternative_quote_chosen':
      return 'Payment reminder message after 24 hours. Hand to ' + agent + ' if unpaid 3 days before expiry.';
    case 'callback_requested':
      return w.ria + ' calls back ' + sl + ', with one retry ' + CALLBACK_RETRY_MIN + ' minutes later.';
    case 'human_followup_needed':
      return agent + ' calls ' + (sl || 'within 1 working day') + '.';
    case 'transferred_to_human': {
      const h = w.handover;
      const to = h?.to ?? agent;
      return to + ' to accept the handover' + (h ? ' within ' + waitWords(h.wait) : '') + (h && h.backup && h.backup !== to ? '; if nobody does, it becomes an urgent task for ' + h.backup : '') +
        '. ' + w.ria + ' makes no more calls unless asked.';
    }
    case 'person_unavailable':
      return w.ria + ' tries again ' + (sl || 'at the next attempt') + '.';
    case 'wrong_person':
      return 'Number to be corrected within 1 working day.';
    case 'already_renewed_elsewhere':
      return 'Lead closed. Reminders start again 30 days before next year\'s expiry' + (r?.elseExp ? ' (' + fmtDate(addDays(r.elseExp, -30)) + ')' : '') + '.';
    case 'vehicle_sold':
      return r?.newVehicle ? 'Lead closed. ' + agent + ' calls about the new vehicle within 1 working day.' : 'Lead closed.';
    case 'not_interested':
      return 'No more AI calls this cycle. On the review list for ' + agent + '.';
    case 'do_not_call_requested':
      return 'On the do-not-call list. Compliance lead confirms within 1 working day; ' + agent + ' renews only if the customer gets in touch.';
    case 'no_answer_voicemail':
      return w.ria + ' tries again: up to ' + w.maxAttempts + (w.maxAttempts === 1 ? ' attempt' : ' attempts') + ' per reminder, at least ' + w.retryGapHours + ' hours apart.';
    case 'call_failed': case 'stopped_by_team':
      return w.ria + ' tries again inside calling hours.';
    case 'support_resolved':
      return 'Nothing to do. The renewal reminders go on as planned.';
    default:
      return '';
  }
}

export function badgeText(o: OutcomeCode, w: Wording): string {
  const t = stamp(w.now).when, r = w.result;
  const sl = r?.slot ? slotWords(r.slot) : '';
  switch (o) {
    case 'renewal_agreed': case 'alternative_quote_chosen': return w.linkChannel ? 'Payment link sent ' + t : 'Payment link not sent';
    case 'callback_requested': return 'Callback booked ' + sl;
    case 'human_followup_needed': return 'Advisor callback ' + (sl || 'to book');
    case 'person_unavailable': return sl ? 'Retry ' + sl : '';
    case 'transferred_to_human': return 'Handover offered to ' + (w.handover?.to ?? 'the team') + ' ' + t;
    case 'already_renewed_elsewhere': return 'Renewed elsewhere' + (r?.elseIns ? ', with ' + r.elseIns : '');
    case 'do_not_call_requested': return 'Added to the do-not-call list ' + t;
    default: return '';
  }
}

/* ---------- Applying a report ---------- */
function snapshot(l: Lead): LeadSnapshot {
  return { outcome: l.outcome, temp: l.temp, badge: l.badge, summary: l.summary, next: l.next, agent: l.agent, at: l.at ?? null, by: l.payment ? l.payment.by : 'Ria' };
}
function closedWords(o: OutcomeCode): string | null {
  if (o === 'already_renewed_elsewhere' || o === 'vehicle_sold' || o === 'wrong_person' || o === 'do_not_call_requested') return OUTCOMES[o].label;
  if (AGREED.has(o)) return 'Payment link sent';
  if (o === 'not_interested') return 'Not interested (this cycle)';
  if (o === 'transferred_to_human' || o === 'human_followup_needed') return 'Paused: with your team';
  return null;
}
function langName(code: string): string { return hasPack(code) ? getPack(code).meta.name : code; }

export interface ApplyResult {
  callId: string;
  outcome: OutcomeCode;
  leadId: string | null;
  /** the lead was left as it was (the reason is in the call's summary) */
  kept: boolean;
  /** what the planner has next for this policy */
  next: PlannedAction | null;
  /** the report had been applied before; nothing changed */
  already?: boolean;
}

export async function applyReport(ctx: Ctx, report: CallReport): Promise<ApplyResult> {
  const { store, rules, now } = ctx;
  const done = await store.get('call', report.callId);
  if (done) return { callId: done.id, outcome: done.outcome, leadId: null, kept: false, next: null, already: true };
  const policy = await store.get('policy', report.policyNo);
  if (!policy) throw new CommandError('not_found', 'No policy ' + report.policyNo + ' on the list. The call was not recorded.');
  const start = await store.get('callStart', report.callId);
  /* a call a member of staff asked to stop (calls.stop) ends as a hang-up or a failed dial in the runtime; it is
     recorded as stopped by that person, never as the customer hanging up. An outcome reached before the stop stands. */
  const stoppedBy = start?.state === 'stopping' && start.stoppedBy ? start.stoppedBy : '';
  const reached = outcomeOf(report);
  const p = policy, o: Exclude<OutcomeCode, 'paid'> = stoppedBy && reached === 'call_failed' ? 'stopped_by_team' : reached, meta = OUTCOMES[o];
  const r = report.status === 'completed' ? report.result : undefined;
  const ria = rules.agentName || 'Ria';
  const lang = pickLang(rules, r?.lang, report.langsUsed[report.langsUsed.length - 1], start?.lang, p.lang);
  const ts = stamp(now);
  const startedAt = istIso(report.startedAt);
  const secs = Math.max(0, Math.round(report.durationSec));
  const dur = mmss(secs);
  const earlier = (await store.list('call', { where: { policyNo: p.no } })).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  let lead: Lead | undefined = p.leadId ? await store.get('lead', p.leadId) : undefined;
  if (!lead) lead = (await store.list('lead', { where: { policyNo: p.no } }))[0];
  const wasOpen = linkOpen(p);
  const paidAlready = !!lead?.paid || moneyState(p) === 'paid';

  /* the promised callback: an unanswered callback attempt keeps it for one retry 30 minutes later */
  const cb = p.callbackAt;
  const cbCalls = cb ? earlier.filter(c => Date.parse(c.at) >= Date.parse(cb.at) - 5 * 60_000).length + 1 : 0;
  const cbRetry = !!cb && NON_OUTCOME.has(o) && cbCalls < 2 && p.status !== 'With an advisor';

  /* What this call may change (demo finishCall). A paid renewal stays paid. A call that ended without a decision
     never replaces a lead that is hot, cold or closed. While a payment link is open, only a new agreement or a
     closing answer changes the lead; anything else is added to its history. */
  /* a customer who went on the do-not-call list before this report came in (while the call waited or rang, or by a
     list): the call is recorded, and nothing follows from it on any channel */
  const dncBefore = isDoNotCall(p);
  let keep = '';
  if (dncBefore) keep = 'the customer is on the do-not-call list';
  else if (paidAlready) keep = 'the renewal is already paid';
  else if (RECORD_ONLY.has(o)) keep = 'a support call does not change the renewal';
  else if (NON_OUTCOME.has(o) && lead && lead.temp !== 'warm') keep = 'a call that ends without an answer does not change it';
  else if (wasOpen && lead && !AGREED.has(o) && !CLOSING.has(o)) keep = 'payment link ' + p.link!.id + ' is still open';
  else if (cbRetry && lead) keep = 'the promised callback is tried once more ' + CALLBACK_RETRY_MIN + ' minutes later';
  if (keep && !lead && !RECORD_ONLY.has(o)) keep = '';

  /* the record of this call, filled in below */
  const rec: CallRecord = {
    id: report.callId, callId: report.callId, at: startedAt, clock: fmtClock(report.startedAt), name: p.name, lang, langsUsed: report.langsUsed,
    dur, secs, outcome: o, temp: meta.temp, policyNo: p.no, vehicle: p.vehicle, reg: p.reg, summary: '', next: '', agent: p.agent, attempts: 1,
    pay: null, linkId: null, payStatus: '', connected: meta.connected && report.status === 'completed',
    flags: (report.flags as CallFlags | undefined) ?? null, messages: [], log: maskTranscript(report.transcript as TranscriptItem[]),
    ...(r ? { result: r } : {}), usage: report.usage, ...(report.recordingRef ? { recordingRef: report.recordingRef } : {}),
    handoverTo: null, handler: null, reason: start?.reason ?? 'manual', startedBy: start?.by ?? '', status: report.status,
    ...(start?.agentId ? { agentId: start.agentId, ...(start.agentVersion !== undefined ? { agentVersion: start.agentVersion } : {}) } : {}),
    ...(report.failure ? { failure: maskNumbersIn(report.failure).slice(0, 500) } : {}),
  };

  /* the script engine heard the line go dead; it was the member of staff, and the record says so */
  if (o === 'stopped_by_team') {
    if (rec.result) rec.result = { ...rec.result, hungUp: false };
    rec.log = rec.log.map(x => (x.t === 'note' && /^Customer hung up\b/.test(x.text) ? { ...x, text: 'Stopped by ' + stoppedBy + ' from the Live call screen. No message sent.' } : x));
    rec.stoppedBy = stoppedBy;
  }

  /* do not call is honoured whatever else the call did: no contact on any channel from now on */
  if (o === 'do_not_call_requested' || r?.doNotCall) {
    const source = 'Customer asked on a call';
    p.consentBeforeDnc = p.consent ?? null;
    p.consent = { call: { state: 'n', source, at: ts.at }, whatsapp: { state: 'n', source, at: ts.at }, sms: { state: 'n', source, at: ts.at }, callId: report.callId };
    p.dnc = true; p.dncAt = ts.at; p.dncCallId = report.callId; p.callbackAt = null;
    p.dncReason = 'Customer asked not to be contacted, during the AI call on ' + fmtShort(now) + '. ' + dncRule(p.agent, ria);
    await logConsent(ctx, p, 'Do-not-call request. Calls, WhatsApp and SMS stopped.', source, report.callId);
    await dncSamePhone(ctx, p, { source, reason: 'Customer asked not to be contacted, during the AI call on ' + fmtShort(now), callId: report.callId });
  }

  /* missed-call message: after the last unanswered attempt at a reminder, or after the promised callback and its retry */
  let missedDue = false;
  if (o === 'no_answer_voicemail' && !paidAlready) {
    const all = [...earlier, rec];
    const at = milestoneAt(p, all, rules, startedAt);
    const sentBefore = at.calls.some(c => (c.messages || []).some(m => m.kind === 'missed'));
    if (at.milestone && dialCount(at.calls) >= at.milestone.max && at.calls.every(c => c.outcome === 'no_answer_voicemail') && !sentBefore) missedDue = true;
    if (cb && cbCalls >= 2) missedDue = true;
  }

  /* payment link: a new agreement opens one (replacing an open one); a closing answer withdraws it */
  let note = '';
  let newLink: PaymentLink | null = null;
  const noContact = dncBefore || o === 'do_not_call_requested' || !!r?.doNotCall;
  if (!keep && !noContact && AGREED.has(o)) {
    const quote = o === 'alternative_quote_chosen' ? r?.quote ?? null : null;
    const amount = r?.agreedPremium ?? quote?.premium ?? p.renewal;
    const ins = r?.agreedInsurer ?? quote?.ins ?? p.ins;
    const ch = messageChannel(p, r?.channel ?? null) ?? r?.channel ?? (p.wa ? 'whatsapp' : 'sms');
    const opened = await openLink(ctx, p, { amount, ins, channel: ch, by: ria, callId: report.callId });
    newLink = opened.link; note = opened.note;
    p.agreed = quote;
  } else if (!keep && CLOSING.has(o) && wasOpen) {
    note = withdrawLink(ctx, p, meta.label);
  }

  /* messages, on a channel the customer allows */
  let linkChannel: Channel | null = null, msgChannel: Channel | null = null, quotesChannel: Channel | null = null;
  let unsentWhy: string | null = null;
  const plannedMsgs = paidAlready || noContact ? [] : messagesAfter(o, r, missedDue).filter(m => !(keep && m.kind === 'payment'));
  for (const m of plannedMsgs) {
    const out = await sendTemplate(ctx, p, m.kind, {
      channel: m.kind === 'payment' ? (newLink?.channel ?? m.channel) : m.channel, lang, reason: m.reason,
      quote: m.kind === 'payment' ? p.agreed : null, slot: m.kind === 'callback' ? r?.slot ?? null : null,
      link: m.kind === 'payment' ? newLink : null, callId: report.callId,
    });
    const sentMsg: MessageRecord | null = out.sent;
    if (sentMsg) {
      rec.messages.push(sentMsg);
      if (m.kind === 'payment') { linkChannel = sentMsg.channel; if (newLink && newLink.channel !== sentMsg.channel) newLink.channel = sentMsg.channel; }
      else if (m.kind === 'quotes') quotesChannel = sentMsg.channel;
      else msgChannel = sentMsg.channel;
    } else {
      unsentWhy = unsentWhy ?? out.why ?? null;
      rec.log = rec.log.concat([{ t: 'note', kind: 'warn', text: 'No message sent: ' + (out.why ?? 'no channel allowed') + '.' }]);
    }
  }
  if (newLink) { p.link = newLink; p.links = (p.links || []).map(k => (k.id === newLink!.id ? { ...newLink! } : k)); }

  /* who a handover goes to (raised below, once the lead and the call are saved) */
  const transfer = o === 'transferred_to_human';
  const provisional = transfer ? await transferTarget(ctx, p) : '';
  const words = (handover: Wording['handover']): Wording => ({
    policy: p, result: r, status: report.status, ria, now, linkChannel, msgChannel, quotesChannel, handover, link: newLink ?? (isOpen(p.link) ? p.link : null),
    maxAttempts: rules.maxAttempts, retryGapHours: rules.retryGapHours, insurer: k => insurerName(rules, k), unsentWhy,
    ...(o === 'stopped_by_team' ? { stoppedBy } : {}),
  });
  const firstGuess = transfer ? { to: provisional, backup: rules.transferBackup && rules.transferBackup !== provisional ? rules.transferBackup : rules.transferDesk, wait: handoverWait(rules.handoverWaitSecs) } : null;
  let w = words(firstGuess);
  let summary = summaryText(o, w) + (note ? ' ' + note : '');
  const next = nextText(o, w);

  /* the policy and the lead */
  if (keep && lead) {
    (lead.history ??= []).push({ outcome: o, temp: lead.temp, badge: badgeText(o, w), summary, next, agent: lead.agent, at: ts.at, by: ria });
    if (transfer) lead.handoverTo = provisional;
    rec.temp = lead.temp;
    rec.summary = summary + ' The lead is unchanged: ' + keep + '.';
    rec.next = lead.next;
  } else if (keep) {
    /* a support call to a customer without a lead: the call record is all there is */
    rec.summary = summary; rec.next = next;
  } else {
    /* an unanswered callback attempt with its retry still to come leaves the callback as it is */
    if (!cbRetry) {
      if (meta.status) p.status = meta.status;
      p.callbackAt = o === 'callback_requested' || o === 'person_unavailable' || o === 'human_followup_needed' ? r?.slot ?? null : null;
      p.closed = closedWords(o);
    }
    const fields = {
      outcome: o, temp: meta.temp, premium: payable(p),
      ins: p.link && (p.link.status === 'open' || p.link.status === 'paid') ? p.link.ins : p.agreed ? p.agreed.ins : p.ins,
      agent: p.agent, lang, badge: badgeText(o, w), summary, next, paid: false, at: ts.at, time: ts.time, dur, callOutcome: o,
      link: p.link ? { ...p.link } : null,
    };
    if (lead) {
      (lead.history ??= []).push(snapshot(lead));
      Object.assign(lead, fields);
    } else {
      lead = {
        id: 'L' + (await store.nextId('lead')), policyNo: p.no, name: p.name, vehicle: p.vehicle, reg: p.reg,
        handler: null, payment: null, history: [], notes: [], lost: null, created: ts.at, ...fields,
      };
    }
    if (transfer) { lead.handoverTo = provisional; lead.handler = null; }
    rec.temp = lead.temp; rec.summary = summary; rec.next = next;
  }
  if (r?.doNotCall && o !== 'do_not_call_requested') { p.status = 'Do not call'; p.closed = OUTCOMES.do_not_call_requested.label; }
  if (dncBefore) {
    p.status = 'Do not call'; p.callbackAt = null; p.closed = p.closed ?? OUTCOMES.do_not_call_requested.label;
    if (lead && !keep) { lead.temp = 'closed'; lead.badge = 'Do not call'; lead.next = dncRule(lead.agent, ria); rec.temp = 'closed'; }
    rec.summary = rec.summary + (rec.summary.includes('do-not-call list') ? '' : ' The customer was already on the do-not-call list when the call ended, so no link, message or follow-up goes out.');
  }
  if (newLink) { rec.pay = { id: newLink.id, amount: newLink.amount, status: 'open' }; rec.linkId = newLink.id; rec.payStatus = 'open'; }
  if (transfer) rec.handoverTo = provisional;
  if (lead) { p.leadId = lead.id; rec.paid = !!lead.paid; }
  /* the qualification, outcome chip and lead score from this call (RR-295 to RR-300), when the call changed the lead */
  if (lead && !keep) lead.qualification = qualifyCall(rec, await qualifyInputs(ctx, p));
  p.events = (p.events || []).concat([{ type: 'call', outcome: o, at: startedAt, dur }]);
  if (rec.connected) p.lastContact = istDate(now);
  p.counted = p.counted || { reached: false, positive: false, link: false };
  if (r?.identityConfirmed || transfer) p.counted.reached = true;
  if (!keep && (AGREED.has(o) || o === 'callback_requested')) p.counted.positive = true;
  if (newLink) p.counted.link = true;

  await store.put('policy', p.no, p);
  if (lead) await store.put('lead', lead.id, lead);
  await store.put('call', rec.id, rec);
  for (const c of earlier) {
    if (lead && (c.temp !== lead.temp || c.paid !== !!lead.paid)) { c.temp = lead.temp; c.paid = !!lead.paid; await store.put('call', c.id, c); }
  }
  if (start) { start.state = 'finished'; await store.put('callStart', start.id, start); }

  /* the handover: the People area picks the person and starts the wait; the words follow who it went to */
  let target = provisional;
  if (transfer && lead) {
    const raised = await raiseHandover(ctx, { policyNo: p.no, leadId: lead.id, callId: rec.id });
    target = raised.target;
    const h = await store.get('handover', raised.id);
    w = words({ to: target, backup: h?.backup ?? firstGuess!.backup, wait: h?.wait ?? firstGuess!.wait });
    summary = summaryText(o, w) + (note ? ' ' + note : '');
    const fresh = await store.get('lead', lead.id);
    if (fresh) {
      if (!keep) { fresh.summary = summary; fresh.next = nextText(o, w); fresh.badge = badgeText(o, w); }
      fresh.handoverTo = target; fresh.handler = null;
      await store.put('lead', fresh.id, fresh);
      lead = fresh;
    }
    const freshCall = await store.get('call', rec.id);
    if (freshCall) {
      freshCall.summary = keep ? summary + ' The lead is unchanged: ' + keep + '.' : summary;
      if (!keep) freshCall.next = nextText(o, w);
      freshCall.handoverTo = target; freshCall.handler = null;
      await store.put('call', freshCall.id, freshCall);
    }
  }

  /* what the team must do now */
  const first = p.first || p.name.split(' ')[0];
  const task = (text: string): void => ctx.effect({ type: 'notify', to: p.agent, kind: 'task', policyNo: p.no, text });
  if (!keep && !noContact) {
    if (o === 'human_followup_needed') task('Call ' + first + (r?.discountAsked ? ' about the price' : '') + ': ' + summary);
    if (o === 'wrong_person') task('Correct the phone number for ' + p.name + ': the number on file reached someone else. No policy detail was shared.');
    if (o === 'vehicle_sold' && r?.newVehicle) task('Call ' + first + ' about the new vehicle: sold the insured vehicle and asked for a call about insurance for a new one.');
    if (AGREED.has(o) && !linkChannel) task('Share payment link ' + (newLink?.id ?? '') + ' with ' + first + ': the customer agreed to renew, and no message was sent (' + (unsentWhy || 'the customer allows neither WhatsApp nor SMS') + ').');
  }
  if (o === 'do_not_call_requested' || r?.doNotCall) task('Confirm the do-not-call request from ' + first + ': ' + dncRule(p.agent, ria));

  /* the next call, if any */
  const after = [...earlier, rec];
  const plan = planNext(p, lead ?? null, after, rules, now);
  if (plan?.kind === 'call') {
    ctx.effect({ type: 'schedule_call', policyNo: p.no, at: plan.at, reason: plan.callReason === 'callback' ? 'callback' : plan.callReason === 'retry' ? 'retry' : 'cadence' });
  } else if (!plan) {
    ctx.effect({ type: 'cancel_scheduled', policyNo: p.no, reason: 'No more calls planned after "' + meta.label + '"' });
  }

  /* one Activity entry for the call, in the words of the Activity screen */
  const by = start ? (start.byRole === 'system' ? 'the reminder schedule' : start.by) : '';
  if (o === 'stopped_by_team') {
    ctx.audit('call', stoppedBy + ' stopped the AI call to ' + p.name + ' from the Live call screen, after ' + dur + '.' + (by ? ' Started by ' + by + '.' : ''), p.no);
  } else {
    ctx.audit('call', 'Called ' + p.name + ' in ' + langName(lang) + ', ' + dur + '. ' + meta.label + '.' +
      (transfer ? ' Handover raised for ' + target + '.' : '') + (by ? ' Started by ' + by + '.' : ''), p.no);
  }
  if (o === 'do_not_call_requested' || r?.doNotCall) ctx.audit('dnc', p.name + ' was added to the do-not-call list during the call.', p.no);

  /* outcome facts (types.outcomes.ts), stated only when the server collects them */
  if (ctx.outcome) {
    const renewal = { policyNo: p.no, endDate: p.expiry };
    const endedAt = istIso(report.endedAt);
    if (rec.connected && !earlier.some(c => c.connected)) ctx.outcome({ event: 'renewal.contacted', ...renewal, at: istIso(report.answeredAt ?? report.startedAt) });
    /* one case per call that reached the owner: identity confirmed, or handed to a person at the customer's request */
    if (r && (r.identityConfirmed || transfer)) {
      ctx.outcome({ event: 'case.finished', callId: rec.id, at: endedAt, startedAt, finishedAt: endedAt, outcome: caseOutcomeFor(o), personInvolved: PERSON_OUTCOMES.has(o) });
    }
    /* the journey ends without a renewal: a do-not-call request always, any other closing answer only when this call
       changed the lead. A renewal that is already paid is not closed by a later call. */
    const optedOut = (o === 'do_not_call_requested' || !!r?.doNotCall) && !dncBefore;
    const reason = optedOut ? 'opted_out' : keep || dncBefore ? null : closedReasonFor(o);
    if (reason && !paidAlready) ctx.outcome({ event: 'renewal.closed', ...renewal, at: endedAt, reason });
  }

  return { callId: rec.id, outcome: o, leadId: lead?.id ?? null, kept: !!keep, next: plan };
}

export const applyReportCommand = defineCommand({
  name: 'calls.applyReport',
  summary: 'Apply a finished call: the call record, policy, lead, messages, payment link, next call and handover',
  allow: [],
  /* the report comes from the voice runtime; the schema checks every field it reads */
  schema: CallReportSchema as unknown as z.ZodType<CallReport>,
  run: applyReport,
});
