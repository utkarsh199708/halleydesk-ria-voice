/* Records and reports for the Outcomes tests. Not used by the product. */
import type { CallReport, CallUsage } from '../kernel.js';
import type { CallRecord, CallResult, CallbackSlot, CallOutcomeCode, Lead, OutcomeCode, Policy, Quote } from '../types.js';
import { OUTCOMES } from '../types.js';

export const QUOTES: Quote[] = [
  { id: 'Q1', ins: 'A', premium: 15770, cover: 'Comprehensive', hl: 'Same cover, zero depreciation included' },
  { id: 'Q2', ins: 'C', premium: 14770, cover: 'Comprehensive (basic)', hl: 'Basic cover, no add-ons' },
];

export function policy(over: Partial<Policy> = {}): Policy {
  return {
    no: 'HD-MOT-2026-00102', name: 'Priya Devi', nameTa: 'பிரியா தேவி', first: 'Priya', g: 'F', lang: 'ta',
    vehicle: 'Sedan 1.5L Diesel', vtype: 'Sedan', reg: 'TN 09 CE 2291', last4: '2291', ins: 'B', expiry: '2026-12-02',
    last: 15770, renewal: 16600, ncb: 20, agent: 'Vasanth Raj', idv: 390000, dnc: false, dncReason: '', status: 'Not contacted',
    wa: true, phone: '98XXX XX417', quotes: QUOTES.map(q => ({ ...q })), agreed: null, events: [], closed: null, leadId: null,
    callbackAt: null, urgent: false, link: null, links: [], holdout: false, counted: { reached: false, positive: false, link: false },
    ...over,
  };
}

export const ZERO_USAGE: CallUsage = { telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 };

export function result(outcome: CallOutcomeCode, over: Partial<CallResult> = {}): CallResult {
  return {
    outcome, stage: 'CALL_ENDED', lang: 'ta', langsUsed: ['ta'], identityConfirmed: true, quote: null, agreedPremium: null, agreedInsurer: null,
    slot: null, channel: null, doNotCall: false, humanAsked: false, handover: null, objection: false, detailsRequested: false,
    discountAsked: false, cardOffered: false, elseIns: null, elseExp: null, newVehicle: null, hungUp: false, voicemail: false, intents: [],
    ...over,
  };
}

let seq = 0;
export function report(policyNo: string, at: string, over: Partial<CallReport> = {}): CallReport {
  seq++;
  return {
    callId: 'C-T' + seq, policyNo, status: 'completed', startedAt: at, endedAt: at, durationSec: 5, langsUsed: ['ta'],
    transcript: [{ t: 'line', who: 'agent', text: 'Vanakkam' }], usage: { ...ZERO_USAGE, telephonySec: 5 },
    ...over,
  };
}

export function slot(at: string, en: string, day = 1): CallbackSlot {
  const d = new Date(Date.parse(at) + 330 * 60_000);
  return { at, date: at.slice(0, 10), day, h: d.getUTCHours(), m: d.getUTCMinutes(), en };
}

/** a past call record, for the planner */
export function pastCall(policyNo: string, at: string, outcome: Exclude<OutcomeCode, 'paid'>, over: Partial<CallRecord> = {}): CallRecord {
  return {
    id: 'C-' + at, callId: 'C-' + at, at, clock: '', name: '', lang: 'ta', dur: '0:20', secs: 20, outcome, temp: OUTCOMES[outcome].temp,
    policyNo, vehicle: '', reg: '', summary: '', next: '', agent: 'Vasanth Raj', attempts: 1, pay: null, linkId: null, payStatus: '',
    connected: OUTCOMES[outcome].connected, flags: null, messages: [], log: [], ...over,
  };
}

export function lead(over: Partial<Lead> = {}): Lead {
  return {
    id: 'L1', policyNo: 'HD-MOT-2026-00102', name: 'Priya Devi', vehicle: 'Sedan 1.5L Diesel', reg: 'TN 09 CE 2291', agent: 'Vasanth Raj',
    lang: 'ta', outcome: 'callback_requested', temp: 'warm', premium: 16600, ins: 'B', paid: false, at: '2026-11-02T10:00:00+05:30',
    badge: '', summary: '', next: '', link: null, ...over,
  };
}
