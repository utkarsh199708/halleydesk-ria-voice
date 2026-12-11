/* The stages of a call, as the voice-agent specification names them (RR-254), laid over the script engine's
   points. Each stage has a goal, the slots it fills, the tools a model may call in it, the answers that leave
   it, and a turn limit. The engine counts turns per stage and hands over to a person (or ends a silent call)
   instead of going past the limit, so no stage can loop.

     GREETING -> PURPOSE -> QUALIFY -> QUALIFIED (link, or an advisor call)
                                    |  NOT_NOW (callback)
                                    |  NOT_INTERESTED
                                    -> CLOSE

   The any-time handlers (HANDLERS) can fire at any point of a stage. The ones that answer a side question
   say their line and then the question of the same point again; asking for a person, asking not to be
   called, asking to be called later and silence change the path on purpose. */
import type { SlotName } from './slots.js';

export type ConversationStage = 'GREETING' | 'PURPOSE' | 'QUALIFY' | 'QUALIFIED' | 'NOT_NOW' | 'NOT_INTERESTED' | 'CLOSE';

export type BotToolName = 'update_slots' | 'score_lead' | 'show_card' | 'offer_advisor' | 'book_callback' | 'end_call' | 'lookup_facts';
export const BOT_TOOL_NAMES: readonly BotToolName[] = ['update_slots', 'score_lead', 'show_card', 'offer_advisor', 'book_callback', 'end_call', 'lookup_facts'];

export interface StagePlan {
  goal: string;
  slots: SlotName[];
  tools: BotToolName[];
  /** where the stage goes next, by answer */
  exits: string[];
  /** turns Ria may take in this stage, handlers and asking again included */
  maxTurns: number;
}

export const STAGES: Readonly<Record<ConversationStage, StagePlan>> = {
  GREETING: {
    goal: 'Say who is calling and that Ria is an AI assistant, give the recording notice, confirm the person',
    slots: ['identity'], tools: ['update_slots', 'end_call'],
    exits: ['confirmed -> PURPOSE', 'family member -> NOT_NOW', 'wrong number -> CLOSE'], maxTurns: 4,
  },
  PURPOSE: {
    goal: 'Say why Ria is calling and ask for a minute',
    slots: ['has_minute'], tools: ['update_slots', 'book_callback', 'end_call'],
    exits: ['has a minute -> QUALIFY', 'busy -> NOT_NOW'], maxTurns: 4,
  },
  QUALIFY: {
    goal: 'Give the renewal details and premium, answer a price concern with the quotes on file, find out what the customer wants',
    slots: ['wants_renewal', 'objection', 'quote', 'advisor_call'],
    tools: ['update_slots', 'score_lead', 'show_card', 'offer_advisor', 'book_callback', 'lookup_facts', 'end_call'],
    exits: ['renew or a quote chosen -> QUALIFIED', 'advisor wanted -> QUALIFIED', 'later or send details -> NOT_NOW', 'renewed elsewhere, sold or not interested -> NOT_INTERESTED'],
    // the price path alone takes three turns (offer, quotes, quote or advisor), so this stage gets one more
    maxTurns: 5,
  },
  QUALIFIED: {
    goal: 'Agree the payment link channel, or the time for an advisor call',
    slots: ['channel', 'callback_time'], tools: ['update_slots', 'score_lead', 'show_card', 'offer_advisor', 'book_callback', 'end_call'],
    exits: ['channel or time agreed -> CLOSE'], maxTurns: 4,
  },
  NOT_NOW: {
    goal: 'Agree a callback time and read it back',
    slots: ['callback_time'], tools: ['update_slots', 'book_callback', 'end_call'],
    exits: ['time confirmed -> CLOSE'], maxTurns: 4,
  },
  NOT_INTERESTED: {
    goal: 'Close politely; record where the customer renewed or whether they want a call about another vehicle, never press',
    slots: ['renewed_with', 'new_vehicle'], tools: ['update_slots', 'end_call'],
    exits: ['answered or skipped -> CLOSE'], maxTurns: 4,
  },
  CLOSE: {
    goal: 'Say goodbye and end the call', slots: [], tools: ['end_call'], exits: [], maxTurns: 1,
  },
};

/** the stage of each point of the script engine */
const POINT_STAGE: Readonly<Record<string, ConversationStage>> = {
  identity: 'GREETING', identityAgain: 'GREETING',
  goAhead: 'PURPOSE',
  offer: 'QUALIFY', quotes: 'QUALIFY', quoteOk: 'QUALIFY', advisorAsk: 'QUALIFY',
  compareAsk: 'QUALIFY', confirmNotInt: 'QUALIFY', confirmSold: 'QUALIFY', confirmElsewhere: 'QUALIFY',
  channel: 'QUALIFIED', channelAfterCard: 'QUALIFIED', advisorTime: 'QUALIFIED',
  callbackTime: 'NOT_NOW', callbackConfirm: 'NOT_NOW', family: 'NOT_NOW',
  elseIns: 'NOT_INTERESTED', elseExp: 'NOT_INTERESTED', sold: 'NOT_INTERESTED',
};

export function stageOfPoint(point: string | null | undefined): ConversationStage {
  if (!point) return 'CLOSE';
  const s = POINT_STAGE[point];
  if (!s) throw new Error(`The script point '${point}' has no conversation stage`);
  return s;
}

export function knownPoints(): string[] { return Object.keys(POINT_STAGE); }

export type ToolCheck = { ok: true } | { ok: false; reason: string };

/** Whether a model may call this tool in this stage. Unknown tools are refused too. */
export function checkTool(stage: ConversationStage, tool: string): ToolCheck {
  if (!(BOT_TOOL_NAMES as readonly string[]).includes(tool)) return { ok: false, reason: `'${tool}' is not a tool` };
  if (!STAGES[stage].tools.includes(tool as BotToolName)) return { ok: false, reason: `'${tool}' is not allowed in the ${stage} stage` };
  return { ok: true };
}

/** Handlers that work at any point (option id, what Ria says, and where the call goes). */
export interface Handler { id: string; line: string; then: 'same point' | 'NOT_NOW' | 'CLOSE' | 'transfer' | 'wait' }
export const HANDLERS: readonly Handler[] = [
  { id: 'robot', line: 'aiAgain (robot before the identity check)', then: 'same point' },
  { id: 'human', line: 'human1', then: 'transfer' },
  { id: 'priceq', line: 'offer2Premium (after the identity check)', then: 'same point' },
  { id: 'later', line: 'later1, or laterConfirm when a time was given', then: 'NOT_NOW' },
  { id: 'hold', line: 'holdOn', then: 'wait' },
  { id: 'offtopic', line: 'offTopic', then: 'same point' },
  { id: 'angry', line: 'sorry', then: 'same point' },
  { id: 'question', line: 'defer', then: 'same point' },
  { id: 'trust', line: 'trust', then: 'same point' },
  { id: 'unsure', line: 'clarify (yes-or-no questions only)', then: 'same point' },
  { id: 'lang:<code>', line: 'the same question in the new language', then: 'same point' },
  { id: 'dnc', line: 'dnc', then: 'CLOSE' },
  { id: '(silence)', line: 'silence1, then silenceEnd', then: 'same point' },
];
