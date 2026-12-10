/* =====================================================================================
   Domain data shapes. Owned by the Script owner.

   Field names follow the demo (premium/src/js), because the screens read them. Other
   owners add their own fields in src/core/types.<area>.ts by declaration merging, e.g.
     declare module './types.js' { interface Lead { handler?: string | null } }
   and never edit this file.

   Times: every stored time is an ISO string in India time with the +05:30 offset.
   Calendar days are 'YYYY-MM-DD' India dates. Money is whole rupees.
   ===================================================================================== */
import type { CallUsage, LangCode } from './kernel.js';

/* ---------- Store kinds ----------
   A policy is stored under its policy number, a lead under its id, a call under its call id. */
declare module './kernel.js' {
  interface DocKinds { policy: Policy; lead: Lead; call: CallRecord }
}

/* ---------- Outcomes (spec section 7, demo OUTCOMES) ---------- */
export type OutcomeCode =
  | 'renewal_agreed'
  | 'alternative_quote_chosen'
  | 'callback_requested'
  | 'human_followup_needed'
  | 'transferred_to_human'
  | 'person_unavailable'
  | 'already_renewed_elsewhere'
  | 'vehicle_sold'
  | 'not_interested'
  | 'wrong_person'
  | 'do_not_call_requested'
  | 'no_answer_voicemail'
  | 'call_failed'
  /** a member of staff stopped the call from the Live call screen: not the customer hanging up */
  | 'stopped_by_team'
  /** a prompted agent's call that dealt with what the customer called about (a support question): recorded with
      the policy, and nothing about the renewal changes (no message, no task, no change to the lead or its reminders) */
  | 'support_resolved'
  | 'paid';
/** outcomes the script can end a call with ('paid' belongs to a lead; 'stopped_by_team' is decided by the server from calls.stop) */
export type CallOutcomeCode = Exclude<OutcomeCode, 'paid' | 'stopped_by_team'>;
export type LeadTemp = 'hot' | 'warm' | 'cold' | 'closed';
/** the one colour language of the screens (shared.js): hot plum, warm ochre, cold slate, won green, lost grey, stop red */
export type Tone = 'hot' | 'warm' | 'cold' | 'won' | 'lost' | 'stop' | 'none';
export type NextAction =
  | 'send_payment_link' | 'schedule_callback' | 'human_callback' | 'none' | 'close_lead'
  | 'stop_this_milestone' | 'flag_bad_number' | 'stop_calling' | 'retry_per_cadence';
export type PolicyStatus =
  | 'Not contacted' | 'Reminder sent' | 'No answer' | 'Call dropped' | 'Call stopped'
  | 'Callback requested' | 'Callback booked' | 'Retry scheduled'
  | 'Link sent' | 'Link sent (alt quote)' | 'Renewed'
  | 'With an advisor' | 'Transferred to a person'
  | 'Not interested' | 'Renewed elsewhere' | 'Vehicle sold' | 'Wrong number' | 'Do not call';

export interface OutcomeInfo {
  /** words on screen */
  label: string;
  /** lead temperature the outcome gives */
  temp: LeadTemp;
  /** policy status the outcome sets; null: the policy keeps the status it has */
  status: PolicyStatus | null;
  next: NextAction;
  /** false only when nobody answered */
  connected: boolean;
  /** colour of its status mark */
  tone: Tone;
}

export const OUTCOMES: Readonly<Record<OutcomeCode, OutcomeInfo>> = {
  renewal_agreed:            { label: 'Renewal agreed',          temp: 'hot',    status: 'Link sent',               next: 'send_payment_link',   connected: true,  tone: 'hot' },
  alternative_quote_chosen:  { label: 'Chose another quote',     temp: 'hot',    status: 'Link sent (alt quote)',   next: 'send_payment_link',   connected: true,  tone: 'hot' },
  callback_requested:        { label: 'Callback requested',      temp: 'warm',   status: 'Callback booked',         next: 'schedule_callback',   connected: true,  tone: 'warm' },
  human_followup_needed:     { label: 'Advisor to follow up',    temp: 'warm',   status: 'With an advisor',         next: 'human_callback',      connected: true,  tone: 'warm' },
  transferred_to_human:      { label: 'Transferred to a person', temp: 'warm',   status: 'Transferred to a person', next: 'none',                connected: true,  tone: 'warm' },
  person_unavailable:        { label: 'Person unavailable',      temp: 'warm',   status: 'Retry scheduled',         next: 'schedule_callback',   connected: true,  tone: 'warm' },
  already_renewed_elsewhere: { label: 'Renewed elsewhere',       temp: 'closed', status: 'Renewed elsewhere',       next: 'close_lead',          connected: true,  tone: 'lost' },
  vehicle_sold:              { label: 'Vehicle sold',            temp: 'closed', status: 'Vehicle sold',            next: 'close_lead',          connected: true,  tone: 'lost' },
  not_interested:            { label: 'Not interested',          temp: 'cold',   status: 'Not interested',          next: 'stop_this_milestone', connected: true,  tone: 'cold' },
  wrong_person:              { label: 'Wrong number',            temp: 'closed', status: 'Wrong number',            next: 'flag_bad_number',     connected: true,  tone: 'lost' },
  do_not_call_requested:     { label: 'Do-not-call requested',   temp: 'closed', status: 'Do not call',             next: 'stop_calling',        connected: true,  tone: 'stop' },
  no_answer_voicemail:       { label: 'No answer',               temp: 'warm',   status: 'No answer',               next: 'retry_per_cadence',   connected: false, tone: 'warm' },
  call_failed:               { label: 'Call dropped',            temp: 'warm',   status: 'Call dropped',            next: 'retry_per_cadence',   connected: true,  tone: 'warm' },
  stopped_by_team:           { label: 'Stopped by your team',    temp: 'warm',   status: 'Call stopped',            next: 'retry_per_cadence',   connected: true,  tone: 'warm' },
  support_resolved:          { label: 'Resolved',                temp: 'warm',   status: null,                      next: 'none',                connected: true,  tone: 'none' },
  paid:                      { label: 'Renewed (paid)',          temp: 'closed', status: 'Renewed',                 next: 'none',                connected: true,  tone: 'won' },
};
export const OUTCOME_CODES = Object.keys(OUTCOMES) as OutcomeCode[];
export function isOutcomeCode(x: unknown): x is OutcomeCode {
  return typeof x === 'string' && Object.prototype.hasOwnProperty.call(OUTCOMES, x);
}

/* ---------- Rules: the one settings document of a deployment ---------- */
export interface CallingWindow {
  /** 'HH:MM' India time, inside the legal 09:00 to 21:00 */
  start: string;
  end: string;
  /** offset of India time from UTC in minutes (330); kept so every helper reads the zone from one place */
  utcOffsetMin: number;
}
export interface TeamMember { role: string }
export interface MoneyRules {
  /** the broker's brokerage, percent of premium */
  brokeragePct?: number | null;
  /** what a connected minute costs the broker, in rupees */
  costPerMinute?: number | null;
  /** monthly pilot fee in rupees */
  pilotFee?: number | null;
}
/** The fact sheet: what Ria may claim about the broker (RR-217). Edited on the
    Rules screen by an administrator; empty until someone fills it in. */
export interface Facts {
  /** the company as Ria names it, e.g. licence and line of business */
  company: string;
  /** which plans and insurers are offered */
  plans: string;
  /** offer terms: prices, discounts, payment by link only */
  offerTerms: string;
  /** what Ria must never promise */
  neverPromise: string;
}
export interface Rules {
  brokerName: string;
  /** Ria's name as written on screens */
  agentName: string;
  /** Ria's name where a language's script spells it differently, e.g. { ta: 'ரியா' } */
  agentNameByLang: Record<LangCode, string>;
  /** insurer key (as on a policy) to insurer name */
  insurers: Record<string, string>;
  /** reminder milestones, days before expiry, largest first */
  cadenceDays: number[];
  callingWindow: CallingWindow;
  /** every dial counts, answered or not */
  maxCallsPerCycle: number;
  /** attempts per reminder milestone */
  maxAttempts: number;
  /** minimum hours between two attempts */
  retryGapHours: number;
  /** who takes live transfers when the owner and the backup cannot */
  transferDesk: string;
  /** '' means no backup */
  transferBackup: string;
  /** seconds a handover waits to be accepted before it becomes an urgent task */
  handoverWaitSecs: number;
  /** share of the list in the comparison group (0 to 100) */
  holdoutPct: number;
  /** Outcome events only (HD_EVENTS=on): when an administrator first chose the share (India time). From then on the
      share is final for every policy loaded, even at 0%. Never written with outcome events off. */
  holdoutSetAt?: string | null;
  /** the broker's own figures; empty until someone enters them */
  money: MoneyRules;
  /** the fact sheet; empty until an administrator fills it in on the Rules screen */
  facts: Facts;
  /** which languages Ria may speak. With `requireApproval`, a language is used on a call or in a message only while
      its script is approved at the current version (Script screen); a missing value counts as true. */
  languages: { enabled: LangCode[]; default: LangCode; requireApproval?: boolean };
  /** Stop all calling at once: while true nothing is dialled and no message goes to any customer, whatever else
      says so. Calls already in progress finish. A missing value counts as false. */
  callingPaused?: boolean;
  /** why calling was paused, who paused it and when (India time); empty while calling runs */
  callingPausedReason?: string;
  callingPausedBy?: string;
  callingPausedAt?: string | null;
  /** payment link address up to the code, e.g. 'https://pay.example.in/r/'; '' while no payment provider is connected */
  paymentLinkBase: string;
  /** the broker's outgoing number shown to customers; '' while no carrier is connected */
  callerId: string;
  /** name to role, as on the Rules and Team screens */
  team: Record<string, TeamMember>;
}

/** The demo's defaults. Money is left empty on purpose; the payment link base and caller id are empty until a
    provider is connected; calling is not paused.
    Script approval: Rules without the setting require it. These demo defaults switch it off, because the demo and
    its simulated calls run before anyone has approved a script; a deployment that makes real calls must start
    from rules with `languages.requireApproval: true` (the server's compose.ts decides that), and the dialler
    refuses real calls in an unapproved language either way. */
export function defaultRules(): Rules {
  return {
    brokerName: 'SSG Insurance Brokers',
    agentName: 'Ria',
    agentNameByLang: { ta: 'ரியா', hi: 'रिया', mr: 'रिया', gu: 'રિયા', pa: 'ਰੀਆ', bn: 'রিয়া', or: 'ରିଆ', as: 'ৰিয়া', te: 'రియా', kn: 'ರಿಯಾ', ml: 'റിയ' },
    insurers: { A: 'Insurer A', B: 'Insurer B', C: 'Insurer C' },
    cadenceDays: [30, 15, 7],
    callingWindow: { start: '10:00', end: '19:00', utcOffsetMin: 330 },
    maxCallsPerCycle: 9,
    maxAttempts: 3,
    retryGapHours: 3,
    transferDesk: 'Deepa Rani',
    transferBackup: 'Kowsalya Ravi',
    handoverWaitSecs: 60,
    holdoutPct: 0,
    money: {},
    facts: { company: '', plans: '', offerTerms: '', neverPromise: '' },
    /* Hindi and Hinglish (Hindi and English mixed, in Roman letters) as well as English and Tamil: Ria follows a
       customer who answers in one of them. A language is used only while it has a pack (core/langs). */
    languages: { enabled: ['en', 'hi', 'hg', 'ta'], default: 'en', requireApproval: false },
    callingPaused: false,
    callingPausedReason: '',
    callingPausedBy: '',
    callingPausedAt: null,
    paymentLinkBase: '',
    callerId: '',
    team: {
      'Deepa Rani': { role: 'SSG renewal desk' },
      'Kowsalya Ravi': { role: 'SSG renewal desk' },
      'Vasanth Raj': { role: 'POSP, Tambaram' },
      'Arun Kumar Pandian': { role: 'POSP, Anna Nagar' },
    },
  };
}

/* ---------- Policy and what hangs off it ---------- */
export interface Quote {
  /** 'Q1', 'Q2': in the order Ria reads them */
  id: string;
  /** insurer key */
  ins: string;
  premium: number;
  cover: string;
  /** highlight as written on screen (English) */
  hl: string;
  /** the highlight as Ria says it in English, inside her sentence: 'with the same cover and zero depreciation included' */
  say?: string;
  /** the highlight in Tamil */
  hlTa?: string;
  /** the highlight in any other language, by language code */
  hlByLang?: Record<LangCode, string>;
}
export type Channel = 'whatsapp' | 'sms';
export interface PaymentLink {
  /** the code at the end of the link */
  id: string;
  amount: number;
  /** insurer key */
  ins: string;
  sentAt: string;
  /** '21 Nov 2026, 4:05 PM IST' */
  sentText?: string;
  status: 'open' | 'paid' | 'replaced' | 'expired';
  channel: Channel;
  /** who sent it: 'Ria' or a person */
  by: string;
  paidAt?: string;
  closedAt?: string;
  replacedBy?: string;
}
/** a call back time, always inside the calling window */
export interface CallbackSlot {
  at: string;
  /** India calendar date */
  date: string;
  /** whole India days from the day it was offered (0 today, 1 tomorrow) */
  day: number;
  h: number;
  m: number;
  /** words on screen: 'Today, 6:30 PM', 'Tomorrow, 11:00 AM', 'Mon 23 Nov, 10:30 AM' */
  en: string;
}
export interface PolicyEvent {
  type: 'msg' | 'call' | 'payment';
  at: string;
  kind?: string;
  channel?: Channel;
  outcome?: OutcomeCode;
  dur?: string;
}
export interface Policy {
  no: string;
  name: string;
  /** the name in Tamil script */
  nameTa?: string;
  /** the name in other scripts, by language code */
  nameByLang?: Record<LangCode, string>;
  first: string;
  /** 'M', 'F' or '' (decides Mr. / Ms. in English) */
  g: 'M' | 'F' | '';
  /** preferred language */
  lang: LangCode;
  /** 'Sedan 1.5L Diesel' */
  vehicle: string;
  /** 'Sedan', 'Hatchback', 'Compact SUV', 'Motorcycle', 'Scooter', 'MPV' */
  vtype: string;
  reg: string;
  last4: string;
  /** insurer key */
  ins: string;
  /** India date the policy ends */
  expiry: string;
  /** last year's premium, when known */
  last: number | null;
  renewal: number;
  /** no-claim bonus percent; 0 means none */
  ncb: number;
  /** owner on the team */
  agent: string;
  /** insured declared value */
  idv: number | null;
  dnc: boolean;
  dncReason: string;
  status: PolicyStatus;
  /** WhatsApp consent on file */
  wa: boolean;
  /** masked only: '98XXX XX417' */
  phone: string;
  quotes: Quote[];
  /** the alternative quote the customer chose, if any */
  agreed: Quote | null;
  events: PolicyEvent[];
  /** why the policy left the open list this cycle, in words */
  closed: string | null;
  leadId: string | null;
  callbackAt: CallbackSlot | null;
  urgent: boolean;
  /** the payment link now open or settled */
  link: PaymentLink | null;
  /** every link sent this cycle */
  links: PaymentLink[];
  /** in the comparison group */
  holdout: boolean;
  /** Outcome events only (HD_EVENTS=on): this renewal's group as reported to Halley Desk. `group` is null while the
      assignment waits to become final: until an administrator first chooses the comparison group's share, or Ria
      first starts a call to the customer (calls/holdout.ts). Once set it stays for this end date, whatever the share
      becomes. Never written with outcome events off. */
  assignment?: { endDate: string; group: 'ria' | 'holdout' | null };
  counted: { reached: boolean; positive: boolean; link: boolean };
}

/* ---------- Lead ---------- */
export interface Lead {
  id: string;
  policyNo: string;
  name: string;
  vehicle: string;
  reg: string;
  /** owner on the team */
  agent: string;
  lang: LangCode;
  outcome: OutcomeCode;
  temp: LeadTemp;
  /** the premium to collect */
  premium: number;
  /** insurer key */
  ins: string;
  paid: boolean;
  /** time of the latest call */
  at: string;
  /** '4:05 PM' */
  time?: string;
  dur?: string;
  callOutcome?: OutcomeCode;
  badge: string;
  summary: string;
  next: string;
  link: PaymentLink | null;
}

/* ---------- A call and what it leaves behind ---------- */
export interface TranscriptItem {
  t: 'line' | 'note';
  who?: 'agent' | 'cust';
  text: string;
  /** for a customer line: the label of the answer it was understood as ('Yes, speaking') */
  heard?: string;
  lang?: LangCode;
  /** seconds from the start of the call, filled in by the voice runtime */
  at?: number;
  /** for Ria's lines: the script line id */
  key?: string;
  /** for a customer line: the intent id */
  intent?: string;
  /** for a note: how it reads on screen */
  kind?: 'good' | 'warn';
}
/** The checks on every call, as on the Live call screen and in the call log. */
export interface CallFlags {
  /** do-not-call list checked before dialling */
  dnc: boolean;
  /** dialled inside calling hours */
  window: boolean;
  /** said she is an AI assistant in the first sentence */
  ai: boolean;
  /** said the call may be recorded before any personal detail */
  rec: boolean;
  /** confirmed identity before policy details */
  id: boolean;
  /** no card, OTP or password asked; payment by link only */
  nopay: boolean;
  voicemail?: boolean;
  /** the customer offered card details and Ria stopped them */
  cardRefused?: boolean;
  /** the customer asked for a discount and Ria did not offer one */
  discountRefused?: boolean;
  /** the customer asked for a person */
  humanAsked?: boolean;
  /** a rule the engine found broken (empty on every correct call) */
  breaches?: string[];
}
export interface MessageRecord {
  /** template: 'payment', 'missed', 'callback', 'renewed', 'quotes' */
  kind: string;
  channel: Channel;
  text: string;
  at: string;
  /** '4:05 PM' */
  time?: string;
  link: string | null;
  policy: string;
}
export type Stage =
  | 'dialing' | 'OPENING_IDENTITY' | 'RENEWAL_OFFER' | 'RENEW_NOW' | 'PRICE_OBJECTION' | 'CALL_BACK_LATER'
  | 'ALREADY_RENEWED' | 'VEHICLE_SOLD' | 'WANTS_HUMAN' | 'NOT_INTERESTED' | 'WRONG_PERSON_UNAVAILABLE'
  | 'VOICEMAIL' | 'CALL_ENDED';
export const STAGE_LABELS: Readonly<Record<Stage, string>> = {
  dialing: 'Dialling', OPENING_IDENTITY: 'Opening and identity check', RENEWAL_OFFER: 'Renewal offer', RENEW_NOW: 'Taking the renewal',
  PRICE_OBJECTION: 'Price concern', CALL_BACK_LATER: 'Booking a callback', ALREADY_RENEWED: 'Renewed elsewhere', VEHICLE_SOLD: 'Vehicle sold',
  WANTS_HUMAN: 'Transfer to a person', NOT_INTERESTED: 'Closing the call', WRONG_PERSON_UNAVAILABLE: 'Customer not available',
  VOICEMAIL: 'Voicemail', CALL_ENDED: 'Call ended',
};
export interface CallRecord {
  /** the call id, also the store key ('C-261122-1605-00102') */
  id: string;
  /** equal to id */
  callId: string;
  /** when the call started */
  at: string;
  /** '4:05 PM' */
  clock: string;
  name: string;
  /** language the call ended in */
  lang: LangCode;
  langsUsed?: LangCode[];
  /** '2:41' */
  dur: string;
  secs: number;
  outcome: OutcomeCode;
  temp: LeadTemp;
  policyNo: string;
  vehicle: string;
  reg: string;
  summary: string;
  next: string;
  agent: string;
  /** dials this record stands for */
  attempts: number;
  pay: { id: string; amount: number; status: PaymentLink['status'] } | null;
  linkId: string | null;
  payStatus: PaymentLink['status'] | '';
  connected: boolean;
  /** the checks; null when the call never connected and nothing was checked */
  flags: CallFlags | null;
  messages: MessageRecord[];
  log: TranscriptItem[];
  result?: CallResult;
  usage?: CallUsage;
  recordingRef?: string;
}

/* ---------- The conversation engine's input and result ---------- */
export type CallReason = 'first' | 'retry' | 'callback';
export interface DialogueInput {
  callId?: string;
  policy: Policy;
  rules: Rules;
  /** language to start in */
  lang: LangCode;
  now: Date;
  /** 1-based attempt number at this milestone */
  attempt: number;
  /** why the call is made: a promised callback opens with "calling back as promised" */
  reason: CallReason;
  /** times Ria may offer for a callback (inside the calling window) */
  slots: CallbackSlot[];
  /** times offered when someone else answers; computed from now and the calling window when absent */
  unavailableSlots?: CallbackSlot[];
  /** who a handover goes to (the caller works it out) */
  handoverTo: string;
  /** languages that have a pack and may be spoken on this call; the customer may switch among them */
  langs: LangCode[];
  /** checks the caller made before dialling */
  checks: { dnc: boolean; window: boolean };
  /** the configured agent this call runs with (absent: the built-in renewal script with default settings) */
  agent?: import('./agents/types.js').ResolvedAgent;
}
export interface CallResult {
  outcome: CallOutcomeCode;
  /** where the call was when it ended */
  stage: Stage;
  /** language the call ended in */
  lang: LangCode;
  langsUsed: LangCode[];
  identityConfirmed: boolean;
  /** the alternative quote the customer chose */
  quote: Quote | null;
  /** true after the customer confirms the read-back of a selected alternative quote */
  quoteConfirmed?: boolean;
  /** premium agreed on the call (renewal or chosen quote) */
  agreedPremium: number | null;
  /** insurer key of the agreed premium */
  agreedInsurer: string | null;
  /** callback or retry time agreed */
  slot: CallbackSlot | null;
  /** true only after the customer confirms the callback time Ria read back */
  slotConfirmed?: boolean;
  /** channel for the payment link */
  channel: Channel | null;
  doNotCall: boolean;
  humanAsked: boolean;
  /** why the call went to a person: asked for one, or Ria could not understand three answers in a row */
  handover: 'asked' | 'unclear' | null;
  /** said the price was high */
  objection: boolean;
  /** asked for the renewal details and quotes by message */
  detailsRequested: boolean;
  discountAsked: boolean;
  cardOffered: boolean;
  /** already renewed: with whom, when it ends (India date) */
  elseIns: string | null;
  elseExp: string | null;
  /** vehicle sold: wants a call about a new vehicle */
  newVehicle: boolean | null;
  /** the customer hung up */
  hungUp: boolean;
  voicemail: boolean;
  /** labels of the answers in order */
  intents: string[];
}
