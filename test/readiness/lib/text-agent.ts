/* A text-mode caller for the readiness suites (RR-319, RR-320, RR-323).

   It plays a conversation against the real script engine (createDialogue) and the real understanding (rules
   first, createNlu) exactly as a live call does, minus audio: the customer's words go in as text, Ria's approved
   lines come out. No network, no vendor, no clock. A model can be added behind the same interface (`nlu`); the
   default is rules only, which is what the pilot runs when no model is configured.

   What the customer says is 'words as heard' or 'words as heard || the same in English': the speech service returns
   both (Heard.text and Heard.english), and the rules read the English. Without '||' the English is the words.

   Special customer inputs:  '<silence>' nothing said for listenMs;  '<hangup>' the customer hangs up. */
import type { Dialogue, SpokenLine, Turn } from '../../../src/core/kernel.js';
import { createDialogue } from '../../../src/core/script/index.js';
import { samplePolicies } from '../../../src/core/sample/index.js';
import { buildSlots } from '../../../src/core/time.js';
import { defaultRules, type CallResult, type DialogueInput, type Policy } from '../../../src/core/types.js';
import type { Nlu } from '../../../src/voice/contracts.js';
import { createNlu } from '../../../src/voice/nlu/index.js';

export const NOW = new Date('2026-11-23T05:00:00Z'); // 10:30 in India, a Monday

export interface AgentTurn {
  customer: string;
  intent: string | null;
  source: string;
  /** what Ria said in reply, as written in the transcript */
  ria: string[];
  keys: string[];
}

export interface Conversation {
  opening: string[];
  turns: AgentTurn[];
  result: CallResult;
  ended: boolean;
  /** every line Ria said, in order */
  said: SpokenLine[];
  policy: Policy;
}

export interface ScenarioInput { lang?: string; policy?: number }

export function inputFor(policy: Policy, lang: string): DialogueInput {
  const rules = defaultRules();
  return {
    policy, rules, lang, now: NOW, attempt: 1, reason: 'first', slots: buildSlots(NOW, rules),
    handoverTo: 'the renewal desk', langs: ['en', 'hi', 'ta'], checks: { dnc: true, window: true },
  } as DialogueInput;
}

export function policyFor(i = 0): Policy { return samplePolicies(NOW)[i % 12]!; }

export async function converse(customer: string[], o: ScenarioInput & { nlu?: Nlu } = {}): Promise<Conversation> {
  const policy = policyFor(o.policy ?? 0);
  const d: Dialogue = createDialogue(inputFor(policy, o.lang ?? 'en'));
  const nlu = o.nlu ?? createNlu({ clock: () => NOW });
  const said: SpokenLine[] = [];
  const take = (t: Turn): string[] => { said.push(...t.say); return t.say.map((l) => l.text); };
  let turn = d.start();
  const opening = take(turn);
  const turns: AgentTurn[] = [];
  let last = turn.say.map((l) => l.text).join(' ');
  for (const said1 of customer) {
    if (turn.end) break;
    let intent: string | null = null, source = 'none';
    if (said1 === '<silence>') turn = d.silence();
    else if (said1 === '<hangup>') { d.hangup(); turns.push({ customer: said1, intent: null, source: 'none', ria: [], keys: [] }); break; }
    else {
      const [asHeard, english] = said1.split(' || ');
      const r = await nlu.classify({ heard: { text: asHeard!, english: english ?? asHeard!, audioSec: 2, ms: 1 }, options: turn.expect, lang: d.lang, lastLineEnglish: last });
      intent = r.intent; source = r.source;
      turn = r.intent ? d.handle(r.intent, r.data) : d.unclear(said1);
    }
    last = turn.say.map((l) => l.text).join(' ');
    turns.push({ customer: said1, intent, source, ria: take(turn), keys: turn.say.map((l) => l.key) });
  }
  const ended = !!turn.end;
  // a call still open when the script ran out is a customer who left: the engine closes it as a hang-up
  if (!ended && !turns.some((t) => t.customer === '<hangup>')) d.hangup();
  return { opening, turns, result: d.result(), ended, said, policy };
}
