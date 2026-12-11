/* How each line is said: the tone of voice a person would use for it on a phone call. The words are the
   approved line; the tone only changes the pace and pitch the voice says it with (the browser's voice in
   web-src/js/live/voice-human.js, Sarvam's pace in src/voice/providers/sarvam/tts.ts).

     neutral    the default: the voice at its own pace
     warm       acknowledging, reassuring, closing kindly: a little slower and lower
     apology    owning a mistake or a trouble ("Sorry, I didn't quite get that"): slower and softer
     important  amounts, dates, the registration digits, the safety warning, a time repeated back: slower,
                so every figure is heard the first time
     question   asks something: the voice's own rise at the question mark, a touch higher
     bright     greetings, thanks, good news ("Great."): a little quicker and higher

   One table for every language: a line's purpose is the same in every pack. A key not in the table (a new line,
   a prompted agent's line) is said in the neutral tone. */
import { LINE_KEYS } from './pack.js';

export const TONES = ['neutral', 'warm', 'apology', 'important', 'question', 'bright'] as const;
export type LineTone = typeof TONES[number];

export const LINE_TONE: Readonly<Record<string, LineTone>> = {
  open1: 'bright', open2: 'question', robot: 'question',
  confirmed: 'bright', confirmedCallback: 'bright',
  offer1: 'important', offer2Premium: 'important', offer2Ncb: 'important', offer2Ask: 'question',
  renew1: 'bright', renew2: 'important', cardStop: 'important', linkDone: 'warm',
  price1: 'warm', quote: 'important', quoteNote: 'important', quotePlain: 'important', priceAsk: 'question',
  quoteChosen: 'important', discount: 'warm', askTime: 'question', advisorBooked: 'important',
  sendDetails: 'question', later1: 'question', laterConfirm: 'important', laterClose: 'warm',
  else1: 'question', else2: 'question', elseClose: 'warm',
  sold1: 'question', soldYes: 'warm', soldNo: 'warm',
  human1: 'warm', notInt: 'warm', dnc: 'apology', wrong1: 'question', unavailClose: 'warm', wrongNum: 'apology',
  voicemail: 'neutral',
  unclear1: 'apology', unclear2: 'apology', silence1: 'question', silenceEnd: 'warm', endEarly: 'apology',
  aiAgain: 'neutral', holdOn: 'warm', sorry: 'apology', offTopic: 'neutral', defer: 'neutral', clarify: 'question', trust: 'neutral',
  switched: 'bright',
  rephraseIdentity: 'apology', rephraseYesNo: 'apology', rephraseRenew: 'apology', rephraseChannel: 'apology',
  rephraseTime: 'apology', rephraseQuote: 'apology',
  choicesYesNo: 'question', choicesChannel: 'question', choicesTime: 'question', choicesQuote: 'question', choicesSkip: 'warm',
  // an acknowledgement goes before an answer and takes that answer's tone
  ack1: 'neutral', ack2: 'neutral', ack3: 'neutral',
  faqWho: 'neutral', faqNumber: 'neutral', faqFraud: 'warm',
  faqIdv: 'important', faqIdvNone: 'neutral', faqNcb: 'important', faqNcbNone: 'neutral', faqClaimNcb: 'neutral',
  faqPriceUp: 'important', faqPriceUpNone: 'neutral', faqCover: 'neutral', faqAddons: 'neutral',
  faqPay: 'important', faqDocs: 'neutral', faqLink: 'neutral', faqLapse: 'important', faqSwitch: 'neutral',
  objThink: 'warm', objFamily: 'warm', objSalary: 'important', objLastDate: 'important',
  objDealerQuotes: 'neutral', objCompare: 'question', objAgent: 'question', compareYes: 'neutral', whenBack: 'question',
  backIdentity: 'question', backGoAhead: 'question', backOffer: 'question', backChannel: 'question', backQuote: 'question',
  backLink: 'question', backAdvisor: 'question', backTime: 'question', backElseIns: 'question', backElseExp: 'question',
  backSold: 'question', backCompare: 'question',
  renewSms: 'bright', payWarn: 'important',
  // repair, holding and grounding (the human-conversation round)
  repSorry: 'apology', repWait: 'warm', repWaitBack: 'warm', repHello: 'bright',
  // the customer asked her to slow down: the line and the question after it are said slowly
  repSlow: 'important',
  confirmNotInt: 'question', confirmSold: 'question', confirmElsewhere: 'question',
  empathy1: 'warm', empathy2: 'apology',
  // "Sorry, let me put it more simply.": owning the trouble, then the simpler question
  repConfused: 'apology',
  // closings that name the next step and wish well: kind, unhurried
  notIntClose: 'warm', laterCloseWarm: 'warm',
};

export function isTone(t: unknown): t is LineTone {
  return typeof t === 'string' && (TONES as readonly string[]).includes(t);
}

/** the tone a line is said in; neutral for a key the table does not know */
export function toneOf(key: string | null | undefined): LineTone {
  if (!key || !Object.prototype.hasOwnProperty.call(LINE_TONE, key)) return 'neutral';
  return LINE_TONE[key];
}

/* When several lines are said as one utterance (the lines of one turn, back to back), one tone carries them all:
   the one that matters most to the person hearing it. An apology is never said brightly, and figures are never
   hurried; a question's rise comes from its question mark whatever the tone. */
const WEIGHT: Record<LineTone, number> = { neutral: 0, bright: 1, question: 2, warm: 3, important: 4, apology: 5 };

/** the tone of lines said together; neutral when there are none */
export function joinTones(tones: ReadonlyArray<string | null | undefined>): LineTone {
  let best: LineTone = 'neutral';
  for (const t of tones) if (isTone(t) && WEIGHT[t] > WEIGHT[best]) best = t;
  return best;
}

/** the line keys of the catalogue that have no tone of their own (said in the neutral tone) */
export function untonedKeys(keys: readonly string[] = LINE_KEYS): string[] {
  return keys.filter((k) => !Object.prototype.hasOwnProperty.call(LINE_TONE, k));
}
