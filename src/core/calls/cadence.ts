/* The reminder cadence: when Ria calls, how often she tries, which message follows, and when an unpaid link
   goes to a person. `timeline` draws one policy's reminder line for the Reminder schedule screen (demo
   schedule.js buildTimeline); `planNext` is the planner the scheduler runs. Both read the same milestones, so
   the screen and the scheduler agree. */
import type { CallReason, CallRecord, Channel, Lead, Policy, PolicyStatus, Rules } from '../types.js';
import { OUTCOMES } from '../types.js';
import {
  addDays, diffDays, daysUntil, istDate, istIso, istMoment, nextWindowOpen, parseHM, slotAt,
} from '../time.js';
import { fmtClock, fmtDate, fmtTime, istLong, lowerFirst, slotWords } from '../format.js';
import type { MessageKey } from '../langs/pack.js';
import { dialCount, isDoNotCall, linkOpen, messageChannel, noCallReason } from './eligibility.js';
import { inComparisonGroup } from './holdout.js';

const HOUR = 3_600_000;
/** a promised callback gets one retry this long after it */
export const CALLBACK_RETRY_MIN = 30;
/** the unpaid link waits this long before its one reminder message */
export const PAYMENT_REMINDER_HOURS = 24;
/** days before expiry at which an unpaid link goes to its owner */
export const HAND_TO_OWNER_DAYS = 3;

/** statuses after which nothing more is planned this cycle */
const CLOSED: ReadonlySet<PolicyStatus> = new Set<PolicyStatus>(['Renewed', 'Renewed elsewhere', 'Vehicle sold', 'Wrong number', 'Do not call', 'Not interested']);
/** outcomes after which the same reminder is tried again */
const RETRYABLE = new Set<string>(['no_answer_voicemail', 'call_failed', 'stopped_by_team', 'person_unavailable']);

const ms = (at: string): number => Date.parse(at);
const byTime = (a: { at: string }, b: { at: string }): number => ms(a.at) - ms(b.at);
const dayOf = (s: string): string => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : istDate(s));

/* ---------- Milestones ---------- */
export interface Milestone {
  /** days before expiry; null for the one urgent attempt of a policy that came in late */
  days: number | null;
  /** India date the reminder starts */
  start: string;
  /** India date the next reminder starts (exclusive) */
  end: string;
  /** attempts allowed at this reminder */
  max: number;
  /** the policy came onto the list after this date */
  skipped: boolean;
}

export function cadenceDays(rules: Rules): number[] {
  return [...new Set(rules.cadenceDays.filter(d => Number.isInteger(d) && d > 0))].sort((a, b) => b - a);
}

/** The reminders of this cycle, earliest first. A policy that came in after a reminder's date skips it; one that
    came in with fewer days left than the last reminder gets one attempt and is flagged for a person (spec 8.1). */
export function milestones(policy: Policy, rules: Rules): Milestone[] {
  const days = cadenceDays(rules);
  const entry = policy.addedAt ? dayOf(policy.addedAt) : null;
  const out: Milestone[] = days.map((d, i) => ({
    days: d,
    start: addDays(policy.expiry, -d),
    end: i + 1 < days.length ? addDays(policy.expiry, -days[i + 1]) : addDays(policy.expiry, 1),
    max: Math.max(1, rules.maxAttempts),
    skipped: !!entry && addDays(policy.expiry, -d) < entry,
  }));
  const last = days[days.length - 1] ?? 0;
  const lateEntry = !!entry && diffDays(entry, policy.expiry) < last;
  if (lateEntry || (policy.urgent && out.every(m => m.skipped))) {
    out.forEach(m => { m.skipped = true; });
    const start = entry && entry <= policy.expiry ? entry : addDays(policy.expiry, -last);
    out.push({ days: null, start, end: addDays(policy.expiry, 1), max: 1, skipped: false });
  }
  return out;
}

/** a support call (outcome support_resolved) is not a renewal reminder: it neither uses up nor ends one */
const renewalCall = (c: Pick<CallRecord, 'outcome'>): boolean => c.outcome !== 'support_resolved';

function callsIn(m: Milestone, calls: readonly CallRecord[]): CallRecord[] {
  return calls.filter(c => { const d = istDate(c.at); return renewalCall(c) && d >= m.start && d < m.end; });
}
function before(d: number): string { return d === 1 ? '1 day before expiry' : d + ' days before expiry'; }
function milestoneWords(m: Milestone, rules: Rules): string {
  const last = cadenceDays(rules).slice(-1)[0] ?? 0;
  return m.days == null ? 'the one attempt for a policy that came in with under ' + last + ' days left' : 'the reminder ' + before(m.days);
}
function attempts(n: number): string { return n + (n === 1 ? ' attempt' : ' attempts'); }
function hourWords(h: number): string { return h + (h === 1 ? ' hour' : ' hours'); }

/** the first moment at or after t that is inside calling hours */
function inHours(t: number, rules: Rules): Date { return nextWindowOpen(new Date(t), rules.callingWindow); }

function sentMissed(calls: readonly CallRecord[], policy: Policy, from: string): boolean {
  if (calls.some(c => (c.messages || []).some(m => m.kind === 'missed'))) return true;
  return (policy.events || []).some(e => e.type === 'msg' && e.kind === 'missed' && ms(e.at) >= ms(from));
}

/* ---------- The planner ---------- */
export type PlannedAction =
  | { kind: 'call'; at: string; reason: string; callReason: CallReason; attempt: number; milestone: number | null }
  | { kind: 'message'; at: string; reason: string; template: MessageKey; channel: Channel }
  | { kind: 'hand_to_owner'; at: string; reason: string; owner: string; text: string };

/** The next thing due for this policy, or null when nothing more is planned this cycle. `calls` are this
    policy's calls this cycle. Every call and message it returns is inside calling hours. */
export function planNext(policy: Policy, lead: Lead | null, calls: readonly CallRecord[], rules: Rules, now: Date): PlannedAction | null {
  const p = policy;
  /* a pause of all calling stops every call and message; the plan comes back when calling resumes */
  if (rules.callingPaused === true) return null;
  if (CLOSED.has(p.status) || (p.link && p.link.status === 'paid')) return null;
  if (daysUntil(now, p.expiry) < 0) return null;
  if (isDoNotCall(p) || p.paused || inComparisonGroup(p.no, rules.holdoutPct)) return null;
  /* the call limit stops calls; the follow-ups of calls already made (the missed-call message, the payment
     reminder, handing an unpaid link to its owner) still go */
  if (linkOpen(p)) return planLink(p, lead, rules, now);
  if (lead && lead.handler && !lead.paid) return null;
  const why = noCallReason(p, rules, now, calls);
  if (why && why.code !== 'call_limit') return null;
  const mayCall = !why;
  const sorted = calls.filter(renewalCall).sort(byTime);
  const fit = (a: PlannedAction | null): PlannedAction | null => (a && istDate(a.at) > p.expiry ? null : a);
  if (p.callbackAt && mayCall) {
    const cb = planCallback(p, sorted, rules, now);
    if (cb) return fit(cb);
  }
  return fit(planMilestones(p, sorted, rules, now, mayCall));
}

function planLink(p: Policy, lead: Lead | null, rules: Rules, now: Date): PlannedAction | null {
  const link = p.link!;
  const out: PlannedAction[] = [];
  const sent = link.sentText || istLong(link.sentAt);
  if (!link.reminderAt) {
    const channel = messageChannel(p, link.channel);
    if (channel) {
      const t = inHours(Math.max(ms(link.sentAt) + PAYMENT_REMINDER_HOURS * HOUR, now.getTime()), rules);
      if (istDate(t) <= p.expiry) {
        out.push({ kind: 'message', at: istIso(t), template: 'reminder', channel,
          reason: 'Payment link ' + link.id + ', sent ' + sent + ', is still unpaid after ' + PAYMENT_REMINDER_HOURS + ' hours: one reminder message.' });
      }
    }
  }
  if (!link.handedAt) {
    const due = istMoment(addDays(p.expiry, -HAND_TO_OWNER_DAYS), 0).getTime();
    const t = new Date(Math.max(due, ms(link.sentAt)));
    const owner = lead?.agent || p.agent;
    const L = daysUntil(t, p.expiry);
    out.push({ kind: 'hand_to_owner', at: istIso(t), owner,
      text: 'Help ' + p.first + ' complete the payment',
      reason: 'Agreed to renew and the payment link is still unpaid. The policy expires ' + (L <= 0 ? 'today' : L === 1 ? 'tomorrow' : 'in ' + L + ' days') + '.' });
  }
  out.sort(byTime);
  return out[0] ?? null;
}

function planCallback(p: Policy, calls: readonly CallRecord[], rules: Rules, now: Date): PlannedAction | null {
  const cb = p.callbackAt!;
  const cbAt = ms(cb.at);
  const words = slotWords(slotAt(now, diffDays(istDate(now), cb.date), cb.h * 60 + cb.m));
  const after = calls.filter(c => ms(c.at) >= cbAt - 5 * 60_000);
  if (after.length === 0) {
    const t = inHours(Math.max(cbAt, now.getTime()), rules);
    return { kind: 'call', at: istIso(t), callReason: 'callback', attempt: 1, milestone: null, reason: 'Callback promised for ' + words + '.' };
  }
  if (after.length === 1 && RETRYABLE.has(after[0].outcome)) {
    const t = inHours(Math.max(ms(after[0].at) + CALLBACK_RETRY_MIN * 60_000, now.getTime()), rules);
    return { kind: 'call', at: istIso(t), callReason: 'callback', attempt: 2, milestone: null,
      reason: 'The callback promised for ' + words + ' was not answered: one retry ' + CALLBACK_RETRY_MIN + ' minutes later.' };
  }
  return null;
}

function planMilestones(p: Policy, calls: readonly CallRecord[], rules: Rules, now: Date, mayCall: boolean): PlannedAction | null {
  const list = milestones(p, rules);
  const today = istDate(now);
  const latest = calls[calls.length - 1];
  /* the follow-up message after a reminder whose attempts all went unanswered */
  if (latest) {
    const m = list.find(x => !x.skipped && istDate(latest.at) >= x.start && istDate(latest.at) < x.end);
    if (m) {
      const at = callsIn(m, calls);
      if (dialCount(at) >= m.max && at.every(c => c.outcome === 'no_answer_voicemail') && !sentMissed(at, p, at[0].at)) {
        const channel = messageChannel(p, null);
        if (channel) {
          const t = inHours(Math.max(ms(latest.at), now.getTime()), rules);
          return { kind: 'message', at: istIso(t), template: 'missed', channel,
            reason: 'No answer after ' + attempts(m.max) + ' at ' + milestoneWords(m, rules) + ': missed-call message.' };
        }
      }
    }
  }
  if (!mayCall) return null;
  const gap = Math.max(0, rules.retryGapHours) * HOUR;
  for (const m of list) {
    if (m.skipped || m.end <= today) continue;
    const at = callsIn(m, calls);
    if (at.some(c => !RETRYABLE.has(c.outcome))) continue;
    const n = dialCount(at);
    if (n >= m.max) continue;
    const t = inHours(Math.max(now.getTime(), istMoment(m.start, 0).getTime(), latest ? ms(latest.at) + gap : 0), rules);
    if (istDate(t) >= m.end) continue;
    const last = cadenceDays(rules).slice(-1)[0] ?? 0;
    const reason = m.days == null
      ? 'Under ' + last + ' days left when the policy came in: one AI attempt, then ' + p.agent + ' follows up.'
      : 'Reminder ' + before(m.days) + ': attempt ' + (n + 1) + ' of ' + m.max + (n ? ', at least ' + hourWords(rules.retryGapHours) + ' after the last one' : '') + '.';
    return { kind: 'call', at: istIso(t), callReason: n === 0 ? 'first' : 'retry', attempt: n + 1, milestone: m.days, reason };
  }
  return null;
}

/** The reminder a call at this moment belongs to, its attempts so far (this call included when it is in
    `calls`), and whether every attempt went unanswered: what applyReport needs to word the outcome. */
export function milestoneAt(policy: Policy, calls: readonly CallRecord[], rules: Rules, at: string): { milestone: Milestone | null; calls: CallRecord[] } {
  const d = istDate(at);
  const m = milestones(policy, rules).find(x => !x.skipped && d >= x.start && d < x.end) ?? null;
  return { milestone: m, calls: m ? callsIn(m, [...calls].sort(byTime)) : [] };
}

/* ---------- The Reminder schedule screen ---------- */
export type StepKind = 'call' | 'msg' | 'cb' | 'none' | 'end';
export type StepState = 'done' | 'live' | 'due' | 'upcoming' | 'skipped';
export interface TimelineItem {
  kind: StepKind;
  st: StepState;
  what: string;
  when: string;
  note: string;
  /** 'T-15' for a reminder */
  tag: string;
  title: string;
  /** India date */
  date: string;
  order: number;
}
/** step state: label and tone, as the screen shows them */
export const STEP_STATE: Readonly<Record<StepState, { label: string; tone: 'won' | 'warm' | 'none' }>> = {
  done: { label: 'Done', tone: 'won' }, live: { label: 'Done today', tone: 'won' }, due: { label: 'Due today', tone: 'warm' },
  upcoming: { label: 'Upcoming', tone: 'none' }, skipped: { label: 'Skipped', tone: 'none' },
};
const SENT_WORDS: Readonly<Record<string, string>> = {
  payment: 'Payment link', missed: 'Missed call', callback: 'Callback confirmation', renewed: 'Renewal confirmation', quotes: 'Quote details',
  reminder: 'Payment reminder',
};
const DONE_WORDS: Readonly<Record<string, string>> = {
  payment: 'Payment link sent', missed: 'Missed-call message sent', callback: 'Callback confirmation sent', renewed: 'Renewal confirmation sent', quotes: 'Quote details sent',
  reminder: 'Payment reminder sent',
};
const CONNECTED_WORDS: Readonly<Record<string, string>> = {
  renewal_agreed: 'renewal agreed', alternative_quote_chosen: 'chose another quote', not_interested: 'not interested', callback_requested: 'callback booked',
};

function scHour(hm: string): string {
  const m = parseHM(hm);
  return fmtTime(Math.floor(m / 60), m % 60).replace(':00', '').replace(/ (AM|PM)/, ' $1');
}
/** '10 AM and 7 PM IST', the legal limit applied */
export function windowWords(rules: Rules): string {
  const s = Math.max(parseHM(rules.callingWindow.start), 540), e = Math.min(parseHM(rules.callingWindow.end), 1260);
  const hm = (x: number): string => String(Math.floor(x / 60)).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
  return scHour(hm(s)) + ' and ' + scHour(hm(e)) + ' IST';
}
function item(kind: StepKind, st: StepState, what: string, when: string, note: string, tag: string, date: string, order: number): TimelineItem {
  return { kind, st, what, when, note, tag, title: what + (when ? ', ' + when : ''), date, order };
}
const chName = (ch: Channel | undefined): string => (ch === 'sms' ? 'SMS' : 'WhatsApp message');

/** One policy's reminder line: the reminders of the cycle, what happened at each, today's call and messages,
    a promised callback, and the expiry. `history` is the policy's calls this cycle. */
export function timeline(policy: Policy, rules: Rules, now: Date, history: readonly CallRecord[]): TimelineItem[] {
  const p = policy, today = istDate(now), L = daysUntil(now, p.expiry);
  const calls = [...history].filter(c => c.policyNo === p.no).sort(byTime);
  const msgs = (p.events || []).filter(e => e.type === 'msg').sort(byTime);
  const defaultCh = messageChannel(p, null) ?? (p.wa ? 'whatsapp' : 'sms');
  const msgName = chName(defaultCh);
  const items: TimelineItem[] = [];
  const max = Math.max(1, rules.maxAttempts);
  let usedLive = false;
  for (const m of milestones(p, rules)) {
    if (m.days == null) continue;
    const d = m.days, date = m.start, tag = 'T-' + d, when = before(d);
    const C = (st: StepState, note: string): TimelineItem => item('call', st, 'AI call', when, note, tag, date, 0);
    const M = (st: StepState, note: string, what?: string): TimelineItem => item('msg', st, what || msgName, when, note, tag, date, 1);
    const inM = callsIn(m, calls);
    const msgsIn = msgs.filter(e => { const x = istDate(e.at); return x >= m.start && x < m.end; });
    let c: TimelineItem, mm: TimelineItem | null;
    if (isDoNotCall(p) && !(inM.length && L === d)) {
      c = C('skipped', 'Blocked: this number is on the do-not-call list');
      mm = M('skipped', 'Held back along with the call');
    } else if (L > d) {
      if (p.closed && p.status !== 'Callback booked') { c = C('skipped', 'Cancelled: ' + lowerFirst(p.closed)); mm = M('skipped', 'Cancelled'); }
      else {
        c = C('upcoming', 'Up to ' + attempts(max) + ', at least ' + hourWords(rules.retryGapHours) + ' apart, between ' + windowWords(rules));
        mm = M('upcoming', 'Sent if unanswered after ' + attempts(max) + ', or after the call');
      }
    } else if (L === d) {
      const todays = inM.filter(x => istDate(x.at) === today);
      if (todays.length) {
        usedLive = true;
        const e = todays[todays.length - 1];
        c = C('live', 'Today at ' + e.clock + ': ' + OUTCOMES[e.outcome].label + ', ' + e.dur + ' long');
      } else c = C('due', 'Due today, in the calling queue');
      const le = msgsIn.filter(e => istDate(e.at) === today).slice(-1)[0];
      mm = le ? M('live', (SENT_WORDS[le.kind || ''] || 'Message') + ' sent at ' + fmtClock(le.at), chName(le.channel)) : M('upcoming', 'After the call, or if unanswered');
    } else if (m.skipped) {
      c = C('skipped', 'Skipped: the policy came in after this date'); mm = null;
    } else if (!inM.length) {
      c = C('skipped', 'Skipped: no call was made at this reminder'); mm = null;
    } else {
      const decided = [...inM].reverse().find(x => !RETRYABLE.has(x.outcome) || x.outcome === 'person_unavailable');
      if (decided) c = C('done', 'Connected, ' + (CONNECTED_WORDS[decided.outcome] ?? lowerFirst(OUTCOMES[decided.outcome].label)));
      else c = C('done', attempts(dialCount(inM)) + ', no answer');
      const lm = msgsIn.slice(-1)[0];
      mm = lm ? M('done', DONE_WORDS[lm.kind || ''] || 'Message sent', chName(lm.channel)) : null;
    }
    items.push(c); if (mm) items.push(mm);
  }
  const todays = calls.filter(x => istDate(x.at) === today);
  if (todays.length && !usedLive) {
    const e = todays[todays.length - 1];
    items.push(item('call', 'live', 'AI call', L > 0 ? 'Today, ' + before(L) : 'Today, the day of expiry', e.clock + ': ' + OUTCOMES[e.outcome].label + ', ' + e.dur + ' long', '', today, 0.5));
    msgs.filter(x => istDate(x.at) === today).slice(-2).forEach(me => items.push(item('msg', 'live', chName(me.channel), 'Today', (SENT_WORDS[me.kind || ''] || 'Message') + ' sent at ' + fmtClock(me.at), '', today, 0.6)));
  }
  if (p.callbackAt && !isDoNotCall(p)) {
    const cb = p.callbackAt;
    const sl = slotAt(now, diffDays(today, cb.date), cb.h * 60 + cb.m);
    items.push(item('cb', cb.date === today ? 'due' : 'upcoming', 'Callback', sl.en, 'Replaces the usual reminders. One retry ' + CALLBACK_RETRY_MIN + ' minutes later.', '', cb.date, 0.7));
  }
  const late = milestones(p, rules).find(m => m.days == null);
  if ((p.urgent || late) && !p.closed) {
    const last = cadenceDays(rules).slice(-1)[0] ?? 0;
    items.push(item('none', 'due', 'Urgent flag', 'Under ' + last + ' days left', 'One AI attempt, then ' + p.agent + ' follows up', '', today, 0.8));
  }
  items.push(item('end', p.closed === 'Renewed' || p.status === 'Renewed' ? 'done' : 'upcoming', 'Policy expiry', '', fmtDate(p.expiry) + (p.closed ? ', ' + lowerFirst(p.closed) : ''), '', p.expiry, 2));
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
  return items;
}
/** 'Ria calls 30, 15 and 7 days before expiry' style list */
export function daysList(rules: Rules): string {
  const a = cadenceDays(rules).map(String);
  return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];
}
