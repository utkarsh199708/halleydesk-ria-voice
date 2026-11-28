/* What was checked on every call, read from the call's own record: what the call noted before
   dialling (do-not-call list, calling hours) and what Ria actually said in the transcript. A
   call made outside calling hours counts as an exception, even when it was allowed for
   testing. */
import type { Actor } from '../kernel.js';
import { LINES, type LineKey } from '../langs/index.js';
import type { CallRecord, Policy } from '../types.js';
import { seesCall } from '../people/permissions.js';

export type CheckId = 'dnc' | 'hours' | 'ai' | 'rec' | 'id' | 'card';
export const CHECKS: ReadonlyArray<readonly [CheckId, string]> = [
  ['dnc', 'Your do-not-call list'], ['hours', 'Calling hours'], ['ai', 'AI disclosure'],
  ['rec', 'Recording notice'], ['id', 'Identity before details'], ['card', 'No card details taken'],
];
/** ok: passed; bad: an exception; na: not needed on this call */
export interface CheckMark { s: 'ok' | 'bad' | 'na'; w: string }
export type CallChecks = Record<CheckId, CheckMark>;

const ok = (w: string): CheckMark => ({ s: 'ok', w });
const bad = (w: string): CheckMark => ({ s: 'bad', w });
const na = (w: string): CheckMark => ({ s: 'na', w });

const isDetailLine = (key: string | undefined): boolean => !!key && key in LINES && LINES[key as LineKey].detail;

/** The six checks of one call; null when the call kept no flags (it never connected and nothing was checked). */
export function callChecks(c: CallRecord): CallChecks | null {
  const f = c.flags;
  if (!f) return null;
  const log = c.log ?? [];
  const agent = log.filter(e => e.t === 'line' && e.who === 'agent');
  const vm = c.outcome === 'no_answer_voicemail' || !!f.voicemail;
  const first = agent[0];
  const r = {} as CallChecks;
  r.dnc = f.dnc ? ok('Checked') : bad('Not checked');
  r.hours = f.window ? ok('Inside hours') : bad('Outside hours');
  if (!first) r.ai = na('Nothing said');
  else r.ai = first.key === 'open1' || first.key === 'voicemail' || /\bAI\b/.test(first.text) ? ok(vm ? 'In the voicemail' : 'First sentence') : bad('Not in the first sentence');
  if (vm) r.rec = na('No one answered');
  else if (f.rec) r.rec = ok('Said');
  else r.rec = agent.length > 1 ? bad('Not said') : na('Call ended first');
  const last4 = String(c.reg || '').replace(/\s/g, '').slice(-4);
  const detail = agent.some(e => isDetailLine(e.key) || (!!last4 && e.text.includes(last4)));
  if (f.id) r.id = ok('Confirmed first');
  else r.id = detail ? bad('Details before identity') : na('No details given');
  const offered = !!f.cardRefused || log.some(e => e.t === 'note' && /payment details refused/i.test(e.text));
  r.card = f.nopay === false ? bad('Taken') : ok(offered ? 'Offered, refused' : 'None taken');
  return r;
}

export function hasException(k: CallChecks | null, c?: CallRecord): boolean {
  if (c?.flags?.breaches?.length) return true;
  return !!k && CHECKS.some(([id]) => k[id].s === 'bad');
}

export interface CheckRow { call: CallRecord; checks: CallChecks | null; exception: boolean; breaches: string[] }
export interface ChecksView {
  rows: CheckRow[];
  total: number;
  exceptions: CheckRow[];
  /** per check, how many calls failed it (checks no call failed are left out) */
  byCheck: Array<{ id: CheckId; label: string; calls: number }>;
  /** calls with only a summary, which cannot be checked */
  unchecked: number;
  /** the exception line on screen: '2 calls with an exception out of 14' */
  words: string;
}

/** The checks of every call this person can see, newest first. */
export function checksView(calls: readonly CallRecord[], policies: readonly Policy[], actor: Actor): ChecksView {
  const pol = new Map(policies.map(p => [p.no, p]));
  const visible = calls.filter(c => seesCall(actor, c, pol.get(c.policyNo))).slice().sort((a, b) => b.at.localeCompare(a.at));
  const rows = visible.map((c): CheckRow => {
    const k = callChecks(c);
    return { call: c, checks: k, exception: hasException(k, c), breaches: c.flags?.breaches ?? [] };
  });
  const exceptions = rows.filter(r => r.exception);
  const byCheck = CHECKS.map(([id, label]) => ({ id, label, calls: exceptions.filter(r => r.checks?.[id].s === 'bad').length })).filter(x => x.calls);
  const n = exceptions.length;
  return {
    rows, total: rows.length, exceptions, byCheck, unchecked: rows.filter(r => !r.checks).length,
    words: n + (n === 1 ? ' call with an exception' : ' calls with an exception') + ' out of ' + rows.length,
  };
}

/** one call's checks as one line: 'Your do-not-call list: checked; Calling hours: outside hours (exception); ...' */
export function checksLine(k: CallChecks): string {
  return CHECKS.map(([id, w]) => w + ': ' + k[id].w + (k[id].s === 'bad' ? ' (exception)' : '')).join('; ');
}
