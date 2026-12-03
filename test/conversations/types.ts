/* The shape of a conversation scenario: one renewal call as the business sees it. A customer (persona) answers
   in some language; the call must reach the outcome a good renewal desk would reach, say the lines that matter and
   never break the rules that are not settings (AI disclosure first, recording notice before personal details,
   identity before policy details, no repeated sentence, no handover the customer did not ask for). */
import type { LangCode } from '../../src/core/kernel.js';
import type { CallOutcomeCode, Channel } from '../../src/core/types.js';

/** Groups the report counts by. */
export type Category =
  | 'core'          // the happy paths and closing reasons the script has had since the demo
  | 'busy'          // busy driver, callback times
  | 'sceptic'       // sceptical caller: who are you, how did you get my number, is this fraud
  | 'price'         // price-sensitive customer
  | 'faq'           // mid-call questions (FAQ intents)
  | 'objection'     // soft objections (think, ask family, salary, last date, dealer, agent)
  | 'multi'         // two intents in one answer
  | 'third-party'   // family member answers, wrong number
  | 'closing'       // already renewed, sold, not interested, do not call, wants a person
  | 'hindi'         // Hindi (Devanagari) speaker
  | 'hinglish'      // Hinglish (Roman) speaker
  | 'tamil'         // Tamil speaker
  | 'switcher'      // moves between languages
  | 'messy'         // speech-recogniser style text, Devanagari-written English
  | 'noise'         // no-words utterances, silence
  | 'interrupt'     // talks over Ria, hangs up
  | 'human';        // talks like a person on a phone: interrupts, complains, asks to wait or repeat (docs/CONVERSATION-DESIGN.md)

/** One thing the customer does after Ria's turn. */
export type CustomerTurn =
  /** says this (as the browser's recogniser writes it) after Ria stops talking */
  | string
  | {
      say: string;
      /** said over Ria's next line, a little after she starts (an interruption) */
      during?: boolean;
      /** said over Ria's next line this many ms after she starts (an interruption at a chosen point; implies during) */
      at?: number;
      /** the recogniser heard Ria's last line (from the speakers) in front of these words, as her caption or her
          spoken form (Devanagari for Hinglish); the page's echo handling (test/conversations/page.ts) decides what
          is sent */
      echo?: 'caption' | 'speak';
      /** the intent id this answer must be understood as (null: must not be understood as anything) */
      as?: string | null;
    }
  /** a sound with no words ("hmm", a cough, '' from the recogniser); with `then`, an answer follows in the same turn */
  | { noise: string; then?: string; as?: string | null }
  /** says nothing this turn */
  | { silence: true }
  /** hangs up */
  | { hangup: true };

/** What a good call must end with. */
export interface Expectation {
  /** the outcome, or any of these */
  outcome: CallOutcomeCode | CallOutcomeCode[];
  channel?: Channel | null;
  /** default: null unless the outcome is transferred_to_human */
  handover?: 'asked' | 'unclear' | null;
  doNotCall?: boolean;
  /** line keys Ria must say, in this order (case-insensitive key match) */
  say?: string[];
  /** for each group, at least one of these keys (wording the script may choose between) */
  sayAny?: string[][];
  /** line keys Ria must not say */
  notSay?: string[];
  /** the language of Ria's last line (or any of these) */
  endLang?: LangCode | LangCode[];
  /** the languages used, in order */
  langs?: LangCode[];
  /** customer answers must be understood as these intents somewhere in the call (order kept) */
  heard?: string[];
  /** lines the customer cut short by speaking over them (barge-in happened there) */
  cut?: string[];
  /** after a line is cut short by an answer, Ria does not start that same line again in her next turn */
  noRestart?: boolean;
  /** after Ria says this line, she waits at least this many seconds before her next line (a hold) */
  waits?: { after: string; seconds: number };
  /** lines that must be said in full even if the customer speaks over them (closings) */
  notCut?: string[];
  /** Ria's reply to the first answer understood as `to` (her lines up to the next answer) includes one of these */
  replies?: Array<{ to: string; sayAny: string[] }>;
  /** lines Ria may say at most once in the call (an empathy line is not a refrain) */
  atMostOnce?: string[];
  /** no customer words in the transcript start with Ria's own line (her echo was taken off) */
  echoFree?: boolean;
}

export interface Scenario {
  id: string;
  category: Category;
  persona: string;
  /** what a good call does here, in one line, for the report */
  title: string;
  /** the language the call starts in */
  lang: LangCode;
  /** a sample policy number (src/core/sample) */
  policy: string;
  /** the languages the broker allows on this call (default en, hi, hg, ta) */
  langs?: LangCode[];
  /** a promised callback instead of a first call */
  reason?: 'first' | 'callback';
  turns: CustomerTurn[];
  expect: Expectation;
  /** features this scenario needs beyond the script as it stood before this round: FAQ/objection intent ids from
      the brief, or 'multi', 'times', 'negation', 'coverage', 'ack', 'tamil-nlu'. Empty: must pass today. */
  needs: string[];
}
