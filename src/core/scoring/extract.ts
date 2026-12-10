/* The slots a call establishes, read from what the customer said (RR-297): each understood answer of the script is
   mapped to the slot values it states, with the transcript turn as evidence. Used after the call on the stored
   transcript, and live, turn by turn, on the voice runtime's "heard" events.

   Confidence: the live "heard" event carries the understanding layer's confidence; a stored transcript line
   carries it only when the runtime wrote it (TranscriptItem.confidence). A line without one is an answer the
   script accepted, and counts as ANSWER_CONFIDENCE. */
import type { CallResult, Policy, TranscriptItem } from '../types.js';
import { answer, emptyQual, type AnswerAction, type QualifyConfig, type QualState, type SlotScalar, type SlotSource } from './qualify.js';

declare module '../types.js' {
  interface TranscriptItem {
    /** for a customer line: how sure the understanding layer was (0 to 1), when the runtime recorded it */
    confidence?: number;
  }
}

/** the confidence of an answer the script accepted when no figure was recorded with it */
export const ANSWER_CONFIDENCE = 0.9;

export interface SlotStatement { key: string; value: SlotScalar }

/** What one understood answer states. `prevKey` is the line Ria said just before (a bare yes or no means
    something only in its context). */
export function slotsForIntent(intent: string, policy: Pick<Policy, 'renewal' | 'quotes'> | null, o: { prevKey?: string; heard?: string } = {}): SlotStatement[] {
  const quote = (i: number): number | null => policy?.quotes?.[i]?.premium ?? null;
  const out: SlotStatement[] = [];
  const put = (key: string, value: SlotScalar | null | undefined): void => { if (value !== null && value !== undefined) out.push({ key, value }); };
  switch (intent) {
    case 'me': put('right_person', true); put('decision_maker', true); break;
    case 'family': put('right_person', false); put('decision_maker', false); break;
    case 'wrongnum': put('right_person', false); break;
    case 'renew': put('wants_renewal', true); put('budget', policy?.renewal ?? null); break;
    case 'q1': put('wants_renewal', true); put('budget', quote(0)); break;
    case 'q2': put('wants_renewal', true); put('budget', quote(1)); break;
    case 'notint': case 'elsewhere': case 'sold': case 'dnc': put('wants_renewal', false); break;
    case 'human': put('advisor_agreed', true); break;
    case 'eve': case 'mor': case 'time': put('preferred_contact_time', o.heard ? o.heard.trim() : null); break;
    case 'yes': if (o.prevKey === 'discount') put('advisor_agreed', true); break;
    case 'no': if (o.prevKey === 'discount') put('advisor_agreed', false); break;
    default:
      if (/^slot\d+$/.test(intent)) put('preferred_contact_time', o.heard ? o.heard.trim() : null);
  }
  return out;
}

export interface QualFromCall { state: QualState; actions: Array<{ key: string; action: AnswerAction; turn: string }> }

/** Replay a stored transcript into the slots. A later answer to the same slot is a correction (or the answer to a
    re-ask) and replaces the earlier one. The call's result fills what the lines do not say (the callback time it
    booked, an identity confirmed on a line that was not recorded). */
export function qualFromCall(cfg: QualifyConfig, policy: Pick<Policy, 'renewal' | 'quotes'> | null,
  log: readonly TranscriptItem[], result?: CallResult | null, source: SlotSource = 'call'): QualFromCall {
  let state = emptyQual(cfg);
  const actions: QualFromCall['actions'] = [];
  let prevKey: string | undefined;
  log.forEach((item, i) => {
    if (item.t !== 'line') return;
    if (item.who === 'agent') { prevKey = item.key; return; }
    if (item.who !== 'cust' || !item.intent) return;
    const turn = 't' + i;
    const conf = typeof item.confidence === 'number' ? item.confidence : ANSWER_CONFIDENCE;
    for (const s of slotsForIntent(item.intent, policy, { prevKey, heard: item.text })) {
      const r = answer(state, cfg, s.key, s.value, conf, { turn, quote: item.text, ...(item.at != null ? { at: item.at } : {}) }, source);
      state = r.state;
      if (r.action !== 'unknown_slot') actions.push({ key: s.key, action: r.action, turn });
    }
  });
  if (result) {
    const fill = (key: string, value: SlotScalar | null): void => {
      if (value === null || key in state.slots) return;
      state = answer(state, cfg, key, value, ANSWER_CONFIDENCE, { turn: null, quote: '' }, source).state;
    };
    if (result.identityConfirmed) { fill('right_person', true); fill('decision_maker', true); }
    if (result.slot && result.slotConfirmed !== false) {
      const had = state.slots.preferred_contact_time;
      if (!had || had.value !== result.slot.en) {
        state = answer(state, cfg, 'preferred_contact_time', result.slot.en, had?.confidence ?? ANSWER_CONFIDENCE,
          had?.evidence ?? { turn: null, quote: '' }, source).state;
      }
    }
    if (result.agreedPremium) fill('budget', result.agreedPremium);
    if (result.outcome === 'human_followup_needed' || result.outcome === 'transferred_to_human' || (result.outcome === 'callback_requested' && result.slotConfirmed)) {
      fill('advisor_agreed', true);
    }
  }
  return { state, actions };
}

/** One "heard" event of the live runtime, as wiring passes it on. */
export interface HeardTurn { intent: string | null; confidence: number; text: string; at?: number }

/** The slots of a call in progress, turn by turn, for the Live call screen. Pure: the caller publishes what it
    returns. */
export class LiveQualifier {
  private n = 0;
  private prevKey: string | undefined;
  state: QualState;
  constructor(private readonly cfg: QualifyConfig, private readonly policy: Pick<Policy, 'renewal' | 'quotes'> | null) {
    this.state = emptyQual(cfg);
  }
  /** Ria said a line (its script key) */
  line(key: string | undefined): void { this.prevKey = key; }
  /** the customer said something; returns the slots it changed, with what to do about each */
  heard(h: HeardTurn): Array<{ key: string; action: AnswerAction }> {
    this.n++;
    if (!h.intent) return [];
    const turn = 'h' + this.n;
    const out: Array<{ key: string; action: AnswerAction }> = [];
    for (const s of slotsForIntent(h.intent, this.policy, { prevKey: this.prevKey, heard: h.text })) {
      const r = answer(this.state, this.cfg, s.key, s.value, h.confidence, { turn, quote: h.text, ...(h.at != null ? { at: h.at } : {}) }, 'live');
      if (r.action === 'unknown_slot') continue;
      this.state = r.state;
      out.push({ key: s.key, action: r.action });
    }
    return out;
  }
}
