/* Whether Ria may call or message a customer, and why not. The order and the words are the demo's
   (shared.js noCallWord, features.js noCallWord wrapper and the startCall toasts), so the Renewals screen,
   the call button and the scheduler give the same answer. */
import type { CallRecord, Channel, Policy, PolicyStatus, Rules } from '../types.js';
import type { LangCode } from '../kernel.js';
import { chooseLang, noLanguageWords } from '../compliance/script.js';
import { inCallingWindow, windowLabel } from '../time.js';
import { inComparisonGroup } from './holdout.js';

export type NoCallCode =
  | 'calling_paused' | 'dnc' | 'renewed' | 'call_in_progress' | 'paused' | 'link_open' | 'comparison_group' | 'with_team' | 'no_more_calls'
  | 'no_valid_number' | 'call_limit' | 'no_language' | 'hours';

/** What only the server knows at the moment of asking, beyond the policy and its calls. Give both wherever the answer
    is shown or acted on (the screens' state and calls.start), so the two always agree. */
export interface NoCallContext {
  /** the call to this customer in progress now, if any */
  live?: { id: string } | null;
  /** the languages Ria may speak now (switched on, with a pack, approved while approval is required); absent: not checked */
  langs?: readonly LangCode[];
}

export interface NoCallReason {
  code: NoCallCode;
  /** the short phrase the Renewals screen shows */
  word: string;
  /** the sentence shown when someone tries to start the call */
  explain: string;
}

/** Statuses after which Ria makes no more calls this cycle, with the word the Renewals screen shows. */
const NO_CALL_STATUS: Partial<Record<PolicyStatus, string>> = {
  'Renewed': 'Renewed', 'Not interested': 'No more calls', 'Renewed elsewhere': 'No more calls', 'Vehicle sold': 'No more calls',
  'Wrong number': 'No more calls', 'Do not call': 'Not called', 'With an advisor': 'With your team', 'Transferred to a person': 'With your team',
  'Link sent': 'Payment link out', 'Link sent (alt quote)': 'Payment link out',
};
/** statuses as the screens word them (shared.js STATUS_WORDS) */
const STATUS_WORDS: Partial<Record<PolicyStatus, string>> = {
  'Link sent': 'Payment link sent', 'Link sent (alt quote)': 'Payment link sent (other insurer)', 'Callback requested': 'Callback booked',
  'Reminder sent': 'No answer, reminder sent', 'No answer': 'No answer, reminder sent',
};
export function statusWords(s: PolicyStatus): string { return STATUS_WORDS[s] ?? s; }

/** Do not call fails closed: a customer with no clear "no" to do not call, who withdrew call consent, or whose
    call consent on file cannot be read, is treated as do not call. */
export function isDoNotCall(p: Policy): boolean {
  if (!p || typeof p !== 'object') return true;
  if (p.dnc !== false) return true;
  if (p.status === 'Do not call') return true;
  const c = p.consent;
  if (c != null && typeof c !== 'object') return true;
  const call = c?.call;
  if (call == null) return false;
  return typeof call !== 'object' || call.state !== 'y';
}

/** While an administrator has paused all calling: the one reason given for every call and message refused. */
export function callingPausedReason(rules: Pick<Rules, 'callingPaused' | 'callingPausedReason' | 'callingPausedBy' | 'agentName'>): NoCallReason | null {
  if (rules.callingPaused !== true) return null;
  const why = (rules.callingPausedReason || '').trim();
  return {
    code: 'calling_paused', word: 'Calling paused',
    explain: 'All calling is paused' + (rules.callingPausedBy ? ' by ' + rules.callingPausedBy : '') + (why ? ': ' + why : '') +
      '. ' + (rules.agentName || 'Ria') + ' dials nobody and no message goes out until an administrator resumes calling on the Rules screen.',
  };
}

export function linkOpen(p: Policy): boolean { return !!(p.link && p.link.status === 'open'); }

/** Dials counted against the cycle limit: every attempt counts, answered or not. */
export function dialCount(calls: number | ReadonlyArray<Pick<CallRecord, 'attempts'>>): number {
  if (typeof calls === 'number') return calls;
  return calls.reduce((n, c) => n + (Number.isInteger(c.attempts) && c.attempts > 0 ? c.attempts : 1), 0);
}

/** null when Ria may call this customer now (calling hours aside: see callingWindowReason).
    When several reasons are true, the most specific one is given: what is true of this customer (do not call, renewed,
    a call in progress, paused for them ...) before what is true of every customer (all calling paused, no approved
    language). */
export function noCallReason(
  policy: Policy, rules: Rules, _now: Date, callsThisCycle: number | ReadonlyArray<Pick<CallRecord, 'attempts'>>, more: NoCallContext = {},
): NoCallReason | null {
  const p = policy, name = p.name, ria = rules.agentName || 'Ria';
  if (isDoNotCall(p)) return { code: 'dnc', word: 'Not called', explain: 'Blocked: ' + name + ' is on the do-not-call list.' };
  if (p.registryCheck?.listed === true) {
    return { code: 'dnc', word: 'Not called', explain: 'Blocked: ' + name + '\'s number is on the national do-not-call registry. ' + ria + ' does not call it.' };
  }
  if (p.status === 'Renewed' || (p.link && p.link.status === 'paid')) {
    return { code: 'renewed', word: 'Renewed', explain: name + ' has renewed and paid. There is nothing to call about.' };
  }
  if (more.live) return { code: 'call_in_progress', word: 'Call in progress', explain: 'A call to ' + name + ' is already in progress (' + more.live.id + ').' };
  if (p.paused) return { code: 'paused', word: 'Paused', explain: name + ': ' + ria + ' is paused for this customer. Resume her on the lead card to call.' };
  if (linkOpen(p)) return { code: 'link_open', word: 'Payment link out', explain: name + ': a payment link is open, so ' + ria + ' sends a reminder message instead of calling.' };
  if (inComparisonGroup(p.no, rules.holdoutPct)) {
    return { code: 'comparison_group', word: 'Comparison group', explain: name + ': in the comparison group, so ' + ria + ' does not call.' };
  }
  const w = NO_CALL_STATUS[p.status];
  if (w === 'With your team') return { code: 'with_team', word: w, explain: name + ': your team has this customer after a handover, so ' + ria + ' does not call.' };
  if (w) return { code: 'no_more_calls', word: w, explain: name + ': ' + statusWords(p.status).toLowerCase() + '. ' + ria + ' makes no more calls on this policy this cycle.' };
  if (p.phoneIssue) return { code: 'no_valid_number', word: 'No valid number', explain: name + ': ' + p.phoneIssue + '. ' + ria + ' cannot call until the number is corrected in your list.' };
  const n = dialCount(callsThisCycle);
  if (n >= rules.maxCallsPerCycle) {
    return { code: 'call_limit', word: 'Call limit reached', explain: name + ' has had ' + n + ' calls this cycle, the most the rules allow. ' + ria + ' makes no more calls until the next renewal.' };
  }
  const paused = callingPausedReason(rules);
  if (paused) return paused;
  if (more.langs && !chooseLang(more.langs, rules, p.lang)) {
    return { code: 'no_language', word: 'No approved language', explain: noLanguageWords(rules, more.langs, p.lang) };
  }
  return null;
}

/** null inside calling hours: the broker's window, never outside 9 AM to 9 PM India time whatever the rules say. */
export function callingWindowReason(rules: Rules, now: Date, name?: string): NoCallReason | null {
  if (inCallingWindow(now, rules.callingWindow)) return null;
  return {
    code: 'hours', word: 'Outside calling hours',
    explain: 'Outside calling hours (' + windowLabel(rules.callingWindow) + '), so ' + (rules.agentName || 'Ria') + ' has not dialled' + (name ? ' ' + name : '') + '. Call inside the hours.',
  };
}

/** May a message go to this customer on this channel? Do not call means no messages either, a channel the
    customer refused (or whose consent cannot be read) is never used, and WhatsApp needs WhatsApp consent on file.
    With `rules`, a pause of all calling stops every message too: the sender passes the rules at send time. */
export function canMessage(policy: Policy, channel: Channel, rules?: Pick<Rules, 'callingPaused'> | null): boolean {
  if (rules && rules.callingPaused === true) return false;
  if (channel !== 'whatsapp' && channel !== 'sms') return false;
  if (isDoNotCall(policy)) return false;
  const c = policy.consent?.[channel];
  if (c != null && (typeof c !== 'object' || c.state !== 'y')) return false;
  if (channel === 'whatsapp') return policy.wa === true || c?.state === 'y';
  return true;
}

/** The channel a message goes by: the one asked for if allowed, else WhatsApp when there is consent, else SMS;
    null when no channel may be used. */
export function messageChannel(policy: Policy, preferred?: Channel | null, rules?: Pick<Rules, 'callingPaused'> | null): Channel | null {
  if (preferred && canMessage(policy, preferred, rules)) return preferred;
  if (canMessage(policy, 'whatsapp', rules)) return 'whatsapp';
  if (canMessage(policy, 'sms', rules)) return 'sms';
  return null;
}
