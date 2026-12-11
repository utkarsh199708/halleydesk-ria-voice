/* Qualification outcomes (RR-300): the call's result in the five words of the spec, plus one this product needs
   (the customer agreed and the payment link went out), each with the words and colour the screens show. Every
   call gets one: a call that ended before the answers were in is "Not qualified: call ended early", never blank.

   Also the time to qualify: seconds from the start of the call to the turn at which the qualified rule first held. */
import type { OutcomeCode, Policy, Tone, TranscriptItem } from '../types.js';
import { answer, emptyQual, evaluate, type Evaluation, type QualifyConfig } from './qualify.js';
import { ANSWER_CONFIDENCE, slotsForIntent } from './extract.js';

export type QualOutcomeCode = 'QUALIFIED_ADVISOR' | 'QUALIFIED_CALLBACK' | 'QUALIFIED_LINK_SENT' | 'CALLBACK_REQUESTED' | 'NOT_QUALIFIED' | 'NOT_INTERESTED';
export type NotQualifiedReason = 'no_budget' | 'not_decision_maker' | 'no_need' | 'wrong_number' | 'ended_early' | 'not_reached' | 'asked_for_person';

export const QUAL_OUTCOMES: Readonly<Record<QualOutcomeCode, { label: string; tone: Tone }>> = {
  QUALIFIED_ADVISOR: { label: 'Qualified: advisor', tone: 'hot' },
  QUALIFIED_CALLBACK: { label: 'Qualified: callback booked', tone: 'hot' },
  QUALIFIED_LINK_SENT: { label: 'Qualified: payment link sent', tone: 'hot' },
  CALLBACK_REQUESTED: { label: 'Callback requested', tone: 'warm' },
  NOT_QUALIFIED: { label: 'Not qualified', tone: 'cold' },
  NOT_INTERESTED: { label: 'Not interested', tone: 'lost' },
};
export const NOT_QUALIFIED_WORDS: Readonly<Record<NotQualifiedReason, string>> = {
  no_budget: 'No budget',
  not_decision_maker: 'Not the decision maker',
  no_need: 'No need',
  wrong_number: 'Wrong number',
  ended_early: 'Call ended early',
  not_reached: 'Not reached',
  asked_for_person: 'Asked for a person before qualifying',
};

export interface QualOutcome { code: QualOutcomeCode; label: string; tone: Tone; reason: NotQualifiedReason | null; reasonLabel: string | null }

function make(code: QualOutcomeCode, reason: NotQualifiedReason | null = null): QualOutcome {
  return { code, ...QUAL_OUTCOMES[code], reason, reasonLabel: reason ? NOT_QUALIFIED_WORDS[reason] : null };
}

const NOT_INTERESTED_CALL = new Set<OutcomeCode>(['not_interested', 'already_renewed_elsewhere', 'vehicle_sold', 'do_not_call_requested']);

/** The qualification outcome of a finished call, from the call's own outcome and the evaluated slots. */
export function qualificationOutcome(o: OutcomeCode, ev: Evaluation): QualOutcome {
  if (NOT_INTERESTED_CALL.has(o)) return make('NOT_INTERESTED');
  if (o === 'wrong_person') return make('NOT_QUALIFIED', 'wrong_number');
  if (o === 'person_unavailable') return make('NOT_QUALIFIED', 'not_decision_maker');
  if (o === 'no_answer_voicemail') return make('NOT_QUALIFIED', 'not_reached');
  const q = ev.state === 'qualified';
  if (o === 'renewal_agreed' || o === 'alternative_quote_chosen') return q ? make('QUALIFIED_LINK_SENT') : make('CALLBACK_REQUESTED');
  if (o === 'transferred_to_human') return q ? make('QUALIFIED_ADVISOR') : make('NOT_QUALIFIED', 'asked_for_person');
  if (o === 'human_followup_needed') return q ? make('QUALIFIED_ADVISOR') : make('CALLBACK_REQUESTED');
  if (o === 'callback_requested') return q ? make('QUALIFIED_CALLBACK') : make('CALLBACK_REQUESTED');
  if (ev.state === 'not_qualified') {
    if (ev.failed.includes('decision_maker') || ev.failed.includes('right_person')) return make('NOT_QUALIFIED', 'not_decision_maker');
    if (ev.failed.includes('wants_renewal')) return make('NOT_QUALIFIED', 'no_need');
    if (ev.failed.includes('budget')) return make('NOT_QUALIFIED', 'no_budget');
  }
  return make('NOT_QUALIFIED', 'ended_early');
}

/** Seconds from the start of the call to the turn at which the qualified rule first held; null if it never did or
    the turn carries no time. */
export function timeToQualify(cfg: QualifyConfig, policy: Pick<Policy, 'renewal' | 'quotes'> | null, log: readonly TranscriptItem[]): number | null {
  let state = emptyQual(cfg);
  let prevKey: string | undefined;
  for (const item of log) {
    if (item.t !== 'line') continue;
    if (item.who === 'agent') { prevKey = item.key; continue; }
    if (!item.intent) continue;
    for (const s of slotsForIntent(item.intent, policy, { prevKey, heard: item.text })) {
      state = answer(state, cfg, s.key, s.value, typeof item.confidence === 'number' ? item.confidence : ANSWER_CONFIDENCE, { turn: null, quote: '' }).state;
    }
    if (evaluate(state, cfg, policy).state === 'qualified') return item.at != null ? Math.round(item.at) : null;
  }
  return null;
}
