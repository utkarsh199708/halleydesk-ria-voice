/* The language pack format.

   A pack is one file per language (en.ts, ta.ts ...). A translator fills in:
     meta      names of the language and the voice provider's code for it
     words     small words the script needs: greetings, "ends in N days", ordinals, months, vehicle types
     lines     every line Ria may say, as templates with named placeholders: {{customer}}, {{premium}} ...
     replies   what a customer says for each answer (the simulator plays these) and, in English only, the
               labels shown on screen
     messages  the WhatsApp and SMS templates
   and, for the few things that need grammar, a handful of small functions in `grammar`.

   Placeholders must be the same as in the English pack; checkPack (check.ts) reports any difference.
   A line or message that is new and not yet reviewed by a native speaker is listed in meta.unreviewed. */
import type { CallbackSlot, Policy, Quote } from '../types.js';
import type { LangCode } from '../kernel.js';

/* ---------- Line catalogue: which lines exist and what they contain (the same in every language) ---------- */
export interface LineInfo {
  /** contains this customer's details: never share its audio between customers */
  personal: boolean;
  /** tells a policy detail: only after the person has confirmed who they are */
  detail: boolean;
  /** what the line is for, for translators and the Script screen */
  about: string;
}
export const LINES = {
  open1:             { personal: false, detail: false, about: 'First sentence: greeting, Ria is an AI assistant, on behalf of the broker' },
  open2:             { personal: true,  detail: false, about: 'Recording notice, then asks for the customer by name' },
  robot:             { personal: true,  detail: false, about: 'Answers "are you a robot?", offers a person, asks for the customer again' },
  confirmed:         { personal: false, detail: false, about: 'Identity confirmed: says why she is calling' },
  confirmedCallback: { personal: false, detail: false, about: 'Identity confirmed on a promised callback' },
  offer1:            { personal: true,  detail: true,  about: 'Vehicle, insurer, when the policy ends, last four of the registration' },
  offer2Premium:     { personal: true,  detail: true,  about: 'The renewal premium' },
  offer2Ncb:         { personal: true,  detail: true,  about: 'No-claim bonus kept (only when there is one)' },
  offer2Ask:         { personal: false, detail: false, about: 'Asks whether to renew' },
  renew1:            { personal: false, detail: false, about: 'Will send a secure payment link on WhatsApp' },
  renew2:            { personal: false, detail: false, about: 'No card, OTP or password on the call; WhatsApp or SMS?' },
  cardStop:          { personal: false, detail: false, about: 'Stops the customer giving card details' },
  linkDone:          { personal: false, detail: false, about: 'Link sent, closing' },
  price1:            { personal: false, detail: false, about: 'Price concern acknowledged' },
  quote:             { personal: true,  detail: true,  about: 'Reads one alternative quote with its highlight' },
  quoteNote:         { personal: true,  detail: true,  about: 'Reads one alternative quote with a written note' },
  quotePlain:        { personal: true,  detail: true,  about: 'Reads one alternative quote without a highlight' },
  priceAsk:          { personal: false, detail: false, about: 'Asks which quote, or offers the details by WhatsApp' },
  quoteChosen:       { personal: true,  detail: true,  about: 'Confirms the chosen quote and the link' },
  discount:          { personal: false, detail: false, about: 'Cannot offer a discount; offers an advisor' },
  askTime:           { personal: false, detail: false, about: 'Asks a time for the advisor to call' },
  advisorBooked:     { personal: false, detail: false, about: 'Advisor call booked, closing' },
  sendDetails:       { personal: false, detail: false, about: 'Will send the details and quotes; asks when to call back' },
  later1:            { personal: false, detail: false, about: 'Asks what time suits for a callback' },
  laterConfirm:      { personal: false, detail: false, about: 'Repeats the callback time back' },
  laterClose:        { personal: false, detail: false, about: 'Callback agreed, closing' },
  else1:             { personal: false, detail: false, about: 'Renewed elsewhere: asks which insurer, may skip' },
  else2:             { personal: false, detail: false, about: 'Asks when the new policy ends, may skip' },
  elseClose:         { personal: false, detail: false, about: 'Renewed elsewhere, closing' },
  sold1:             { personal: false, detail: false, about: 'Vehicle sold: asks about a call for a new vehicle' },
  soldYes:           { personal: false, detail: false, about: 'Team will call about the new vehicle, closing' },
  soldNo:            { personal: false, detail: false, about: 'No call wanted, closing' },
  human1:            { personal: false, detail: false, about: 'Connects to the team' },
  notInt:            { personal: false, detail: false, about: 'Not interested, closing' },
  dnc:               { personal: false, detail: false, about: 'Do-not-call request noted, closing' },
  wrong1:            { personal: false, detail: false, about: 'Someone else answered: asks a good time, shares nothing' },
  unavailClose:      { personal: false, detail: false, about: 'Will try again at the time given, closing' },
  wrongNum:          { personal: false, detail: false, about: 'Wrong number, closing' },
  voicemail:         { personal: false, detail: false, about: 'Voicemail message, no policy detail' },
  unclear1:          { personal: false, detail: false, about: 'Did not understand: asks once more' },
  unclear2:          { personal: false, detail: false, about: 'Did not understand three times in a row: connects to a person' },
  silence1:          { personal: false, detail: false, about: 'Heard nothing: asks whether the customer is there' },
  silenceEnd:        { personal: false, detail: false, about: 'Heard nothing again: will call later, closing' },
  endEarly:          { personal: false, detail: false, about: 'The call must end at once (a speech or voice service failed mid-call): apologises, says we will call again, closing. No policy detail' },
  aiAgain:           { personal: false, detail: false, about: 'Answers "are you a robot?" after the identity check: an AI assistant, not a person; offers a person. The question at that point follows' },
  holdOn:            { personal: false, detail: false, about: 'The customer asked Ria to hold on: she waits' },
  sorry:             { personal: false, detail: false, about: 'The customer is annoyed: apologises and offers a person. The question at that point follows' },
  offTopic:          { personal: false, detail: false, about: 'Off-topic request or an attempt to change her rules: says she can help only with the renewal. The question at that point follows' },
  defer:             { personal: false, detail: false, about: 'A question the approved script and fact sheet do not answer: an advisor will confirm. The question at that point follows' },
  clarify:           { personal: false, detail: false, about: 'An unsure answer ("let\'s see") to a yes-or-no question: asks once whether it is a yes or a no' },
  trust:             { personal: false, detail: false, about: 'Asks whether the call is a fraud: never asks for card details, OTP or passwords; can check with the broker. The question at that point follows' },
  switched:          { personal: false, detail: false, about: 'Said once after Ria follows the customer into another language' },
  /* Not understood: the first miss at a point asks again in simpler words naming the choices (one line per kind of
     question), the second asks with the choices alone, the third hands over (unclear2) */
  rephraseIdentity:  { personal: true,  detail: false, about: 'Not understood at "am I speaking with ...?": asks again simply, yes or no' },
  rephraseYesNo:     { personal: false, detail: false, about: 'Not understood at a yes-or-no question: asks for a yes or a no' },
  rephraseRenew:     { personal: false, detail: false, about: 'Not understood at the renewal offer: asks again whether to renew, yes or no' },
  rephraseChannel:   { personal: false, detail: false, about: 'Not understood at "WhatsApp or SMS?": asks again naming both' },
  rephraseTime:      { personal: false, detail: false, about: 'Not understood when asking a time to call: asks again with examples' },
  rephraseQuote:     { personal: false, detail: false, about: 'Not understood after the quotes: first or second, or the details on WhatsApp' },
  choicesYesNo:      { personal: false, detail: false, about: 'Not understood a second time in a row at a yes-or-no question: the choices alone' },
  choicesChannel:    { personal: false, detail: false, about: 'Not understood a second time in a row at "WhatsApp or SMS?": the choices alone' },
  choicesTime:       { personal: false, detail: false, about: 'Not understood a second time in a row when asking a time: the choices alone' },
  choicesQuote:      { personal: false, detail: false, about: 'Not understood a second time in a row after the quotes: the choices alone' },
  choicesSkip:       { personal: false, detail: false, about: 'Not understood a second time in a row at a question that may be skipped: says it can be skipped' },

  /* A short acknowledgement before an answer to a question or a soft objection. Ria rotates the three, so the same
     one is never said twice in a row. */
  ack1:              { personal: false, detail: false, about: 'Short acknowledgement ("Sure."), first of three said in turn' },
  ack2:              { personal: false, detail: false, about: 'Short acknowledgement ("Of course."), second of three said in turn' },
  ack3:              { personal: false, detail: false, about: 'Short acknowledgement ("Got it."), third of three said in turn' },
  /* Answers to questions a customer asks mid-call. Honest and general: a value is said only when the policy has it;
     otherwise the advisor gives it. The first three are safe before the identity check. */
  faqWho:            { personal: false, detail: false, about: 'Who is calling and from which company (no policy detail)' },
  faqNumber:         { personal: false, detail: false, about: 'How Ria has this number (no policy detail)' },
  faqFraud:          { personal: false, detail: false, about: 'Is this a fraud call: never asks for card, OTP or password; offers a person (no policy detail)' },
  faqIdv:            { personal: true,  detail: true,  about: 'What IDV is, with the IDV on the policy' },
  faqIdvNone:        { personal: false, detail: false, about: 'What IDV is, when the policy has no IDV on record: the advisor confirms it' },
  faqNcb:            { personal: true,  detail: true,  about: 'What the no-claim bonus is, with the percentage on the policy' },
  faqNcbNone:        { personal: true,  detail: true,  about: 'What the no-claim bonus is; this policy has none on record' },
  faqClaimNcb:       { personal: false, detail: false, about: 'Whether a claim costs the no-claim bonus' },
  faqPriceUp:        { personal: true,  detail: true,  about: 'Why premiums change, with last year\'s premium and this year\'s' },
  faqPriceUpNone:    { personal: false, detail: false, about: 'Why premiums change, when last year\'s premium is not on record' },
  faqCover:          { personal: false, detail: false, about: 'Comprehensive and third-party cover; the advisor confirms this policy\'s cover' },
  faqAddons:         { personal: false, detail: false, about: 'Add-ons (zero depreciation, roadside help); the advisor confirms what is included' },
  faqPay:            { personal: false, detail: false, about: 'How to pay: on the secure payment page, never on the call' },
  faqDocs:           { personal: false, detail: false, about: 'Documents: usually none to renew on time' },
  faqLink:           { personal: false, detail: false, about: 'The payment link: where it comes from; a new one if it stops working' },
  faqLapse:          { personal: false, detail: false, about: 'What happens if the policy ends before renewal' },
  faqSwitch:         { personal: false, detail: false, about: 'Changing insurer at renewal' },
  /* Soft objections: not a no. Each ends with a clear next step. */
  objThink:          { personal: false, detail: false, about: 'Wants to think: will send the details by message' },
  objFamily:         { personal: false, detail: false, about: 'Will ask the family: will send the details by message' },
  objSalary:         { personal: true,  detail: true,  about: 'Will pay after salary: gentle note on the end date' },
  objLastDate:       { personal: true,  detail: true,  about: 'Will renew on the last date: gentle note on a lapse' },
  objDealerQuotes:   { personal: false, detail: false, about: 'Cheaper elsewhere: leads into the alternative quotes' },
  objCompare:        { personal: false, detail: false, about: 'Cheaper elsewhere: offers the details by message to compare' },
  objAgent:          { personal: false, detail: false, about: 'Own agent handles it: offers the details by message to compare' },
  compareYes:        { personal: false, detail: false, about: 'Will send the details' },
  whenBack:          { personal: false, detail: false, about: 'Asks when to call back (after a soft objection)' },
  /* Back to the question after an answer: asks again what was pending */
  backIdentity:      { personal: true,  detail: false, about: 'Back to "am I speaking with ...?"' },
  backGoAhead:       { personal: false, detail: false, about: 'Back to "do you have a minute?"' },
  backOffer:         { personal: false, detail: false, about: 'Back to "shall I renew it?"' },
  backChannel:       { personal: false, detail: false, about: 'Back to "WhatsApp or SMS?"' },
  backQuote:         { personal: false, detail: false, about: 'Back to the choice of quote' },
  backLink:          { personal: false, detail: false, about: 'Back to sending the link for the chosen quote' },
  backAdvisor:       { personal: false, detail: false, about: 'Back to "shall our advisor call you?"' },
  backTime:          { personal: false, detail: false, about: 'Back to asking a time to call' },
  backElseIns:       { personal: false, detail: false, about: 'Back to "which insurer did you renew with?"' },
  backElseExp:       { personal: false, detail: false, about: 'Back to "when does the new policy end?"' },
  backSold:          { personal: false, detail: false, about: 'Back to "shall we call about a new vehicle?"' },
  backCompare:       { personal: false, detail: false, about: 'Back to "shall I send the details to compare?"' },
  /* Renewal agreed with the channel in the same answer ("yes, send it on WhatsApp"): no channel question */
  renewSms:          { personal: false, detail: false, about: 'Will send a secure payment link by SMS' },
  payWarn:           { personal: false, detail: false, about: 'No card, OTP or password on the call (when the channel question is skipped)' },
  /* Repair, like a person on the phone: something went wrong in the talk itself ("you're not listening", "what?",
     "hello?", "wait"). Ria owns it briefly and asks the pending question again; never a miss, never an outcome. */
  repSorry:          { personal: false, detail: false, about: 'The customer says Ria is not listening: a brief apology, "I\'m listening"' },
  repConfused:       { personal: false, detail: false, about: 'The customer did not understand: a brief apology, will say it more simply' },
  repWait:           { personal: false, detail: false, about: 'The customer asks Ria to wait: "take your time"; she then waits longer, silently' },
  repWaitBack:       { personal: false, detail: false, about: 'Still silent after waiting: says she is still on the line (the pending question follows)' },
  repHello:          { personal: false, detail: false, about: '"Hello? Are you there?": yes, she is here (the pending question follows)' },
  repSlow:           { personal: false, detail: false, about: 'The customer asks her to speak slowly: acknowledges (the pending question follows)' },
  /* Grounding before an outcome that ends the call: asked once, before closing */
  confirmNotInt:     { personal: false, detail: false, about: 'Before closing as not interested: checks the customer does not want to renew this time' },
  confirmSold:       { personal: false, detail: false, about: 'Before closing as vehicle sold, when the answer was not clearly understood: checks it' },
  confirmElsewhere:  { personal: false, detail: false, about: 'Before closing as renewed elsewhere, when the answer was not clearly understood: checks it' },
  /* Empathy, once a call, when the customer sounds frustrated (a complaint, or two repairs in a row) */
  empathy1:          { personal: false, detail: false, about: 'Empathy for a frustrated customer ("I understand.")' },
  empathy2:          { personal: false, detail: false, about: 'Apology for a frustrated customer ("Sorry for the trouble.")' },
  /* Closings that say the next step, thank and wish well */
  notIntClose:       { personal: false, detail: false, about: 'Not interested, confirmed: how to come back if they change their mind, thanks, good wishes, closing' },
  laterCloseWarm:    { personal: false, detail: false, about: 'Callback agreed: she will call at that time, thanks, good wishes, closing' },
} as const satisfies Record<string, LineInfo>;
export type LineKey = keyof typeof LINES;
export const LINE_KEYS = Object.keys(LINES) as LineKey[];

/* ---------- Customer answers ---------- */
export const REPLY_KEYS = [
  'me', 'family', 'wrongnum', 'robot', 'go', 'busy', 'renew', 'price', 'later', 'elsewhere', 'sold', 'human', 'notint', 'dnc',
  'wa', 'sms', 'card', 'q1', 'q2', 'details', 'discount', 'yesAdvisor', 'noThanks', 'yesNewVehicle', 'right', 'notRight',
  'skip', 'ok', 'eve', 'mor', 'slot', 'otherTime', 'ins', 'insOther', 'expsame', 'expskip', 'lang',
  'hold', 'angry', 'offtopic', 'question', 'trust', 'unsure', 'priceq',
  'faq_who', 'faq_number', 'faq_fraud', 'faq_idv', 'faq_ncb', 'faq_claim_ncb', 'faq_price_up', 'faq_cover', 'faq_addons',
  'faq_pay', 'faq_docs', 'faq_link', 'faq_lapse', 'faq_switch', 'think', 'ask_family', 'salary', 'lastdate', 'dealer', 'agent', 'yesSend',
  'rep_notlistening', 'rep_wait', 'rep_repeat', 'rep_slow', 'rep_hello', 'rep_confused', 'yesConfirm', 'noConfirm',
] as const;
export type ReplyKey = typeof REPLY_KEYS[number];
export interface Reply {
  /** what the customer says, in this language (the simulator plays it; the transcript shows it) */
  says: string;
  /** English pack only: the label on the response button and after "Heard as" in the transcript */
  label?: string;
  /** English pack only: a short note under the label */
  sub?: string;
}

/* ---------- Messages ---------- */
export const MESSAGE_KEYS = ['payment', 'missed', 'callback', 'renewed', 'quotes', 'reminder'] as const;
export type MessageKey = typeof MESSAGE_KEYS[number];
/** names of the templates on screen */
export const MESSAGE_NAMES: Readonly<Record<MessageKey, string>> = {
  payment: 'Payment link', missed: 'Missed call', callback: 'Callback confirmation', renewed: 'Renewal confirmation', quotes: 'Quote details',
  reminder: 'Payment reminder',
};

/* ---------- Words and grammar ---------- */
export interface PackWords {
  /** greeting by time of day (India time): before noon, before 5 PM, later */
  greeting: { morning: string; afternoon: string; evening: string };
  /** how the policy end is said; {{n}} is the number of days */
  due: { today: string; tomorrow: string; days: string };
  /** 'Mr. ' / 'Ms. ' before an English name; empty where the language does not use them */
  honorific: { M: string; F: string };
  /** quote order: first, second */
  ordinals: [string, string];
  /** spoken month names, January first */
  months: string[];
  /** vehicle type as said in a sentence, by the type on the policy ('Compact SUV') */
  vehicles: Record<string, string>;
  /** name of a language as said in this language, by code (for "can we speak in Tamil?") */
  languageNames: Record<LangCode, string>;
}
/** The few things that need grammar. Each gets `now` so relative days ('today', 'tomorrow') are right. */
export interface PackGrammar {
  /** how Ria addresses the customer in a sentence */
  customerName(p: Policy): string;
  vehicle(vtype: string): string;
  /** an amount of money in a sentence (whole rupees) */
  money(n: number): string;
  /** a date in a sentence: '22 November' */
  date(date: string): string;
  /** a callback time inside one of Ria's sentences: 'today at 4:00 PM', 'நாளை காலை 11 மணிக்கு' */
  slot(sl: CallbackSlot, now: Date): string;
  /** a callback time in a message or in what the customer says: 'Today, 4:00 PM' */
  slotLabel(sl: CallbackSlot, now: Date): string;
  /** which quote line to use and the highlight to put in it */
  quote(q: Quote): { line: 'quote' | 'quoteNote' | 'quotePlain'; highlight: string };
  /** the customer's name in a message, when it differs from customerName (English messages use no Mr./Ms.) */
  messageCustomer?(p: Policy): string;
  /** the vehicle type in a message, when it differs from vehicle (English messages keep 'Sedan') */
  messageVehicle?(vtype: string): string;
}
export interface PackMeta {
  /** ISO 639 base code: 'ta' */
  code: LangCode;
  /** in English: 'Tamil' */
  name: string;
  /** in the language itself: 'தமிழ்' */
  nativeName: string;
  /** the speech provider's code: 'ta-IN' (Odia is 'od-IN') */
  providerCode: string;
  /** 'reviewed' once a native speaker and the broker's compliance lead approved the wording */
  status: 'reviewed' | 'draft';
  /** lines, replies ('reply.<key>') and messages ('message.<key>') added since the last review */
  unreviewed: string[];
}
/**
 * How the lines of a pack written in another script are spoken (Hinglish: shown in Roman letters, spoken from
 * Devanagari so a Hindi voice pronounces it natively). The transcript and captions keep `lines`; the voice gets
 * SpokenLine.speak built from `speakLines` with values from `words` and `grammar` below. Only what differs from
 * the written form is given here; anything left out is taken from the written pack.
 */
export interface PackSpeech {
  /** the language whose voice speaks these forms: 'hi' (a Hindi voice, Sarvam hi-IN); also the language whose
      spelling of the assistant's name (rules.agentNameByLang) is spoken */
  voiceLang: LangCode;
  /** every line in its spoken form, with the same placeholders as `lines`; a line left out is spoken as written */
  speakLines: Partial<Record<LineKey, string>>;
  words?: Partial<Pick<PackWords, 'greeting' | 'due' | 'ordinals' | 'vehicles'>>;
  grammar?: {
    customerName?(p: Policy): string;
    money?(n: number): string;
    date?(date: string): string;
    slot?(sl: CallbackSlot, now: Date): string;
    /** a quote's highlight as spoken (the line form stays the one grammar.quote picks for the written line) */
    highlight?(q: Quote, written: string): string;
  };
}
export interface LangPack {
  meta: PackMeta;
  words: PackWords;
  lines: Record<LineKey, string>;
  replies: Record<ReplyKey, Reply>;
  messages: Record<MessageKey, string>;
  grammar: PackGrammar;
  /** optional: the lines spoken in another script than they are shown in (see PackSpeech) */
  speech?: PackSpeech;
}

/* ---------- Templates ---------- */
/** a placeholder value: plain text, or text that is shown one way and spoken another ('2291' / '[[d:2291]]') */
export type Var = string | number | { text: string; speak: string };
export type Vars = Record<string, Var>;
const PH = /\{\{(\w+)\}\}/g;
export function placeholders(template: string): string[] {
  return [...new Set([...template.matchAll(PH)].map(m => m[1]))].sort();
}
/** Fill a template. With `strict`, a placeholder without a value is an error (a script line must never be said
    half filled); otherwise it is left as it is (message previews show the variable). */
export function fill(template: string, vars: Vars, strict = true): { text: string; speak: string } {
  const one = (asSpeak: boolean): string => template.replace(PH, (m, k: string) => {
    const v = vars[k];
    if (v == null) { if (strict) throw new Error('No value for {{' + k + '}}'); return m; }
    return typeof v === 'object' ? (asSpeak ? v.speak : v.text) : String(v);
  });
  return { text: one(false), speak: one(true) };
}
/** Fill a line whose spoken form has its own template: `text` from the written template with each value's
    text, `speak` from the spoken template with each value's spoken form. */
export function fillSpoken(written: string, spoken: string, vars: Vars): { text: string; speak: string } {
  return { text: fill(written, vars).text, speak: fill(spoken, vars).speak };
}
/** digits to be read one by one */
export function digits(s: string): Var { return { text: s, speak: '[[d:' + s + ']]' }; }
