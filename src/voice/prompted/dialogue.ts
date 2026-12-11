/* A prompted agent's conversation: Ria talks from the agent's prompt with a language model and the API
   connections it lists. The guardrails stay in code, whatever the prompt says:

   - the agent's fixed opening line (with the AI disclosure) is always said first, and cannot be interrupted;
   - every sentence the model writes is checked (guardrails.ts) before it is said; a sentence with a phone or
     card number, an ask for an OTP, PIN, password or card details, a discount, or a claim promise is dropped,
     and when nothing is left Ria says she will connect a colleague and the call is handed over;
   - the model can call only the agent's own connections, at most MAX_TOOL_ROUNDS rounds per answer, plus
     end_call and transfer_to_person (a request for a person is honoured on every agent);
   - silence, words that were not understood and a model that fails or is too slow get fixed, polite lines.

   Outcomes. The model's end_call outcomes become call outcomes (endOutcomeCode): resolved is support_resolved
   ("Resolved": recorded, and nothing about the renewal changes: no message, no task); not_interested is
   not_interested (the renewal reminders stop for this cycle), except on a support agent, where it is
   support_resolved too, since the customer declined nothing about a renewal; do_not_call is
   do_not_call_requested (the customer goes on the do-not-call list, on every channel); callback and other give
   the team a follow-up (human_followup_needed); a hand over is transferred_to_human. The after-call fields the
   model fills with end_call are checked against the agent's list and put on the result as `fields`, which the
   server sends to the agent's after-call connection.

   The customer's words reach the model with any full mobile number masked, as they are in the transcript. */
import type { Dialogue, IntentOption, LangCode, SpokenLine, Turn } from '../../core/kernel.js';
import type { AgentConfig, AgentPurpose, ResolvedAgent } from '../../core/agents/types.js';
import { hasAiDisclosure as saysAi } from '../../core/agents/checks.js';
import { maskNumbersIn } from '../../core/data/phone.js';
import type { CallFlags, CallOutcomeCode, CallResult, DialogueInput, Stage, TranscriptItem } from '../../core/types.js';
import { getPack, hasPack, type LineKey } from '../../core/langs/index.js';
import { errorText, silentLog, type VoiceLog } from '../runtime/log.js';
import type { ChatMessage, PromptedDeps, ToolCall } from './contracts.js';
import { checkReply, GUARD_REASON_WORDS, PROMPT_GUARDRAILS, type GuardReason } from './guardrails.js';
import { callVars, fillTemplate } from './template.js';
import { afterCallValues, builtinTools, connectionArgs, connectionTools, END_CALL, endCallArgs, parseBuiltinArgs, TRANSFER, transferArgs, type ConnectionTool, type EndOutcome } from './tools.js';

export const MAX_TOOL_ROUNDS = 3;
/** the most characters of one tool answer given to the model */
const TOOL_RESULT_MAX = 4000;

/** the reason a prompted call fails when no language model can be reached (shown on the call record) */
export const NO_MODEL_REASON = 'This agent talks with a language model and none is set up: add one under API connections (kind Language model) or set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL on the server.';

/** the fixed lines of a prompted call in English; other languages use their pack's own wording where it has one */
export const PROMPTED_LINES = {
  unclear: 'Sorry, I didn\'t catch that. Could you say it again?',
  silence: 'Are you still there?',
  silenceEnd: 'I still can\'t hear you, so I\'ll end the call now. Thank you. Goodbye.',
  safe: 'Let me connect you with a colleague who can help with that.',
  handover: 'Sure. I\'ll connect you with a colleague now. Please hold.',
  closing: 'Thank you for your time. Goodbye.',
} as const;

/** what the customer may answer at any point of a prompted call: anything */
export const FREE_ANSWER: IntentOption = { id: 'free', label: 'Answer', hint: 'Anything the customer says; the language model answers it.', examples: [] };

export const END_OUTCOME_CODES: Readonly<Record<EndOutcome, CallOutcomeCode>> = {
  resolved: 'support_resolved',
  callback: 'human_followup_needed',
  not_interested: 'not_interested',
  do_not_call: 'do_not_call_requested',
  other: 'human_followup_needed',
};

/** the call outcome of the model's end_call outcome on an agent of this purpose (see the top of the file) */
export function endOutcomeCode(outcome: EndOutcome, purpose: AgentPurpose): CallOutcomeCode {
  if (outcome === 'not_interested' && purpose === 'support') return 'support_resolved';
  return END_OUTCOME_CODES[outcome];
}

/** said after the AI disclosure when an opening line does not say the call may be recorded (English) */
const RECORDING_NOTICE = 'This call may be recorded.';

/** a model answer that came after the session had moved on (it timed out); it is dropped */
export class SupersededAnswer extends Error {
  constructor() { super('The answer came too late and was dropped'); this.name = 'SupersededAnswer'; }
}

type Hangup = 'ria' | 'customer' | 'transfer';

export class PromptedDialogue implements Dialogue {
  lang: LangCode;
  private readonly agent: ResolvedAgent;
  private readonly cfg: AgentConfig;
  private readonly vars: Record<string, string>;
  private readonly langs: LangCode[];
  private readonly log: TranscriptItem[] = [];
  private readonly f: CallFlags;
  private readonly breaches: string[] = [];
  private readonly history: ChatMessage[] = [];
  private readonly system: string;
  private readonly tools: ConnectionTool[];
  private readonly logger: VoiceLog;
  private readonly langsUsed: LangCode[] = [];
  private done: { outcome: CallOutcomeCode; hangup: Hangup } | null = null;
  private stageNow: Stage = 'dialing';
  private started = false;
  private unclearN = 0;
  private silenceN = 0;
  private customerSpoke = false;
  /** increases whenever the conversation moves without the model (unclear, silence, hang-up): a model answer
      that started before is then dropped */
  private gen = 0;
  /** history length just after the customer's words of the answer in progress, to undo a half-finished one */
  private pendingMark: number | null = null;
  private interim: ((line: SpokenLine) => void) | null = null;
  private modelCalls = 0;
  private readonly r = { humanAsked: false, handover: null as CallResult['handover'], hungUp: false, voicemail: false, doNotCall: false, intents: [] as string[] };
  /** the after-call fields the model gave with end_call, checked */
  private fields: Record<string, string | number | boolean> = {};

  constructor(private readonly input: DialogueInput, private readonly deps: PromptedDeps & { log?: VoiceLog }) {
    const agent = input.agent;
    if (!agent) throw new Error('A prompted call needs its agent');
    if (agent.config.overview.mode !== 'prompted') throw new Error('The agent ' + agent.name + ' is not a prompted agent');
    this.agent = agent;
    this.cfg = agent.config;
    this.logger = deps.log ?? silentLog;
    this.vars = callVars(input);
    this.langs = [...new Set(this.cfg.voice.langs.map((l) => l.toLowerCase()))];
    const start = this.langs.includes(input.lang) ? input.lang : this.langs.includes(this.cfg.voice.defaultLang) ? this.cfg.voice.defaultLang : this.langs[0] ?? 'en';
    this.lang = start;
    this.langsUsed.push(start);
    this.tools = connectionTools(deps.connections.filter((c) => this.cfg.tools.connectionIds.includes(c.id)));
    this.f = { dnc: !!input.checks?.dnc, window: !!input.checks?.window, ai: false, rec: false, id: false, nopay: true, breaches: this.breaches };
    this.system = this.systemPrompt();
  }

  /* ---------- what the call session may use besides Dialogue ---------- */

  /** the session plays a line at once while the model is still working (the filler while a tool runs) */
  setInterim(say: ((line: SpokenLine) => void) | null): void { this.interim = say; }

  /** language model requests made so far on this call */
  usage(): { llmCalls: number } { return { llmCalls: this.modelCalls }; }

  get stage(): Stage { return this.done ? 'CALL_ENDED' : this.stageNow; }

  /* ---------- Dialogue ---------- */

  start(): Turn {
    if (this.started) throw new Error('The call has already started');
    this.started = true;
    this.stageNow = 'OPENING_IDENTITY';
    let opening = this.fill(this.cfg.script.opening);
    const disclosure = this.fill('Hello, I am {{agent_name}}, an AI assistant' + (this.vars.company ? ' calling from {{company}}' : '') + '.');
    /* the disclosure comes first on every call, whatever the opening says (a draft on a test call may not have it);
       in another language a line with the pack's own words for it counts, else the English one is said first */
    if (!opening) {
      opening = disclosure;
      this.note('The agent has no opening line, so Ria said the standard one with the AI disclosure.', 'warn');
    } else if (!saysAi(firstSentence(opening))) {
      opening = disclosure + ' ' + opening;
      this.note('The first sentence of the opening line did not say Ria is an AI assistant, so the disclosure was said before it.', 'warn');
    }
    /* the recording notice comes before any personal detail: added after the disclosure when the line has none */
    const notice = this.recordingNotice();
    if (notice && !this.saysRecorded(opening)) {
      const [head, rest] = splitFirst(opening);
      opening = head + ' ' + notice + (rest ? ' ' + rest : '');
      this.note('The opening line did not say the call may be recorded, so Ria said it after the disclosure.', 'warn');
    }
    this.f.ai = true;
    this.f.rec = !!notice || this.saysRecorded(opening);
    const line = this.line('open1', opening, true);
    this.history.push({ role: 'assistant', content: opening });
    return { say: [line], expect: [FREE_ANSWER], listenMs: this.listenMs(), bargeIn: false };
  }

  handle(intentId: string, data?: { text?: string }): Turn {
    // prompted calls are answered through respond(); an answer given as an intent is taken as its words
    throw new Error('A prompted call is answered with respond(), not handle(' + intentId + (data?.text ? ', ...' : '') + ')');
  }

  async respond(heard: { text: string; english: string; lang?: LangCode }): Promise<Turn> {
    this.live();
    // a number the customer reads out never reaches the model in full (nor the transcript)
    const text = maskNumbersIn(String(heard.text ?? '').trim() || String(heard.english ?? '').trim());
    if (!text) return this.unclear();
    const gen = ++this.gen;
    this.rollback();
    this.log.push({ t: 'line', who: 'cust', text, lang: this.lang, intent: FREE_ANSWER.id });
    this.r.intents.push(FREE_ANSWER.label);
    this.customerSpoke = true;
    this.silenceN = 0;
    const english = maskNumbersIn(String(heard.english ?? '').trim());
    this.history.push({ role: 'user', content: english && english !== text ? text + '\n(in English: ' + english + ')' : text });
    this.pendingMark = this.history.length;
    let filler = false;
    for (let round = 0; ; round++) {
      const toolsAllowed = round < MAX_TOOL_ROUNDS;
      const reply = await this.deps.chat.chat({
        messages: [{ role: 'system', content: this.system }, ...this.history],
        tools: toolsAllowed ? [...this.tools.map((t) => t.spec), ...builtinTools(this.cfg.afterCall.fields)] : [],
        maxTokens: this.cfg.voice.llm.maxTokens,
        temperature: this.cfg.voice.llm.temperature,
      });
      this.modelCalls++;
      this.current(gen);
      const calls = toolsAllowed ? reply.toolCalls : [];
      if (!calls.length) { this.pendingMark = null; return this.speak(reply.text); }
      this.history.push({ role: 'assistant', content: reply.text || null, toolCalls: calls });
      const ending = calls.find((c) => c.name === END_CALL || c.name === TRANSFER);
      if (ending) {
        for (const c of calls) this.history.push({ role: 'tool', toolCallId: c.id, content: c === ending ? '{"ok":true}' : '{"ok":false,"error":"not run: the call is ending"}' });
        this.pendingMark = null;
        return ending.name === END_CALL ? this.endByModel(ending, reply.text) : this.transferByModel(ending, reply.text);
      }
      if (!filler) {
        filler = true;
        this.sayFiller(reply.text);
      }
      for (const c of calls) {
        const content = await this.runTool(c);
        this.current(gen);
        this.history.push({ role: 'tool', toolCallId: c.id, content });
      }
    }
  }

  unclear(heard?: string): Turn {
    this.live();
    this.gen++;
    this.rollback();
    if (heard) {
      this.log.push({ t: 'line', who: 'cust', text: maskNumbersIn(heard), heard: 'Not understood', lang: this.lang });
      this.customerSpoke = true;
    }
    this.silenceN = 0;
    this.unclearN++;
    if (this.unclearN >= 3) {
      this.note('Not understood three times: handing over to a person', 'warn');
      return this.handover('unclear', [this.line('unclear2', this.fixed('safe'), false)]);
    }
    const line = this.fixed('unclear');
    this.history.push({ role: 'assistant', content: line });
    return this.turn([this.line('unclear1', line, false)]);
  }

  silence(): Turn {
    this.live();
    this.gen++;
    this.rollback();
    this.silenceN++;
    if (this.silenceN >= Math.max(1, this.cfg.conversation.silenceEndAfter)) {
      this.note('No response from the customer', 'warn');
      return this.end([this.line('silenceEnd', this.fixed('silenceEnd'), false)], this.customerSpoke ? 'call_failed' : 'no_answer_voicemail');
    }
    const line = this.fixed('silence');
    this.history.push({ role: 'assistant', content: line });
    return this.turn([this.line('silence1', line, false)]);
  }

  voicemail(): Turn {
    if (this.done) throw new Error('The call has ended');
    this.gen++;
    this.stageNow = 'VOICEMAIL';
    this.r.voicemail = true;
    this.f.voicemail = true;
    this.f.ai = true;
    this.note('No answer. Voicemail detected.', 'warn');
    const text = this.fill('Hello, this is {{agent_name}}, an AI assistant' + (this.vars.company ? ' from {{company}}' : '') + '. Sorry we missed you. We will try again later. Thank you.');
    return this.end([this.line('voicemail', text, false)], 'no_answer_voicemail', 'ria', false);
  }

  hangup(): void {
    if (this.done) return;
    this.gen++;
    this.r.hungUp = true;
    this.note('Customer hung up.', 'warn');
    this.done = { outcome: 'call_failed', hangup: 'customer' };
  }

  setLang(lang: LangCode): boolean {
    const l = String(lang ?? '').toLowerCase();
    if (!this.langs.includes(l)) return false;
    if (l === this.lang) return true;
    this.lang = l;
    if (!this.langsUsed.includes(l)) this.langsUsed.push(l);
    this.note('Language changed to ' + (hasPack(l) ? getPack(l).meta.name : l), 'good');
    this.history.push({ role: 'user', content: '(The call now continues in the language with code ' + l + '. Reply in it.)' });
    return true;
  }

  transcript(): TranscriptItem[] { return this.log.map((x) => ({ ...x })); }
  flags(): CallFlags { return { ...this.f, breaches: [...this.breaches] }; }

  /** the after-call values the model gave (CallResult has no place for them; the server reads `fields` from the result) */
  afterCall(): Record<string, string | number | boolean> { return { ...this.fields }; }

  result(): CallResult & { fields?: Record<string, string | number | boolean> } {
    if (!this.done) throw new Error('The call has not ended yet');
    const o = this.done.outcome;
    const fields = Object.keys(this.fields).length ? { fields: { ...this.fields } } : {};
    return {
      ...fields,
      outcome: o,
      stage: o === 'transferred_to_human' ? 'WANTS_HUMAN' : this.r.voicemail ? 'VOICEMAIL' : o === 'call_failed' && !this.customerSpoke ? 'OPENING_IDENTITY' : 'CALL_ENDED',
      lang: this.lang,
      langsUsed: [...this.langsUsed],
      identityConfirmed: false,
      quote: null,
      agreedPremium: null,
      agreedInsurer: null,
      slot: null,
      channel: null,
      doNotCall: this.r.doNotCall,
      humanAsked: this.r.humanAsked,
      handover: this.r.handover,
      objection: false,
      detailsRequested: false,
      discountAsked: false,
      cardOffered: false,
      elseIns: null,
      elseExp: null,
      newVehicle: null,
      hungUp: this.r.hungUp,
      voicemail: this.r.voicemail,
      intents: [...this.r.intents],
    };
  }

  /* ---------- the model's answers ---------- */

  private speak(text: string): Turn {
    const { keep, dropped } = checkReply(text);
    for (const why of dropped) this.breach(why);
    if (!keep.length) {
      if (dropped.length) return this.handover('unclear', [this.line('unclear2', this.fixed('safe'), false)]);
      // the model said nothing usable: the customer hears the fixed "say it again"
      this.logger.warn({ callId: this.input.callId, agent: this.agent.id }, 'the language model gave no words to say');
      return this.unclear();
    }
    this.unclearN = 0;
    this.history.push({ role: 'assistant', content: keep.join(' ') });
    return this.turn(keep.map((s) => this.line('llm', s, true)));
  }

  private sayFiller(modelText: string): void {
    if (!this.interim) return;
    const own = modelText.trim() ? checkReply(modelText, 2) : { keep: [], dropped: [] };
    for (const why of own.dropped) this.breach(why);
    const words = own.keep.length ? own.keep.join(' ') : this.cfg.conversation.fillerWhileTool ? this.fill(this.cfg.conversation.fillerLine) : '';
    if (!words) return;
    const line = this.line(own.keep.length ? 'llm' : 'filler', words, own.keep.length > 0);
    try { this.interim(line); } catch (e) { this.logger.warn({ callId: this.input.callId, err: errorText(e) }, 'the filler line could not be played'); }
  }

  private async runTool(c: ToolCall): Promise<string> {
    const tool = this.tools.find((t) => t.spec.name === c.name);
    if (!tool) return JSON.stringify({ ok: false, error: 'There is no tool named ' + String(c.name).slice(0, 60) + '.' });
    const args = connectionArgs(tool.connection, c.arguments);
    if (!args.ok) return JSON.stringify({ ok: false, error: args.error });
    let res;
    try {
      res = await this.deps.tools.run(tool.connection.id, args.args, { callId: this.input.callId ?? '' });
    } catch (e) {
      res = { ok: false, status: null, ms: 0, error: errorText(e) };
    }
    const name = tool.connection.name;
    if (res.ok) this.note('Looked up with "' + name + '"', 'good');
    else this.note('"' + name + '" did not answer' + (res.error ? ' (' + String(res.error).slice(0, 120) + ')' : ''), 'warn');
    const out = res.ok ? { ok: true, data: res.data ?? null } : { ok: false, error: res.error ?? 'failed' };
    let json = JSON.stringify(out);
    if (json.length > TOOL_RESULT_MAX) json = json.slice(0, TOOL_RESULT_MAX) + ' (cut)';
    return json;
  }

  private endByModel(call: ToolCall, text: string): Turn {
    const args = endCallArgs.parse(parseBuiltinArgs(call.arguments));
    const { keep, dropped } = checkReply(text);
    for (const why of dropped) this.breach(why);
    const summary = maskNumbersIn(args.summary.replace(/\s+/g, ' ').trim());
    if (summary) this.note('Summary from ' + (this.vars.agent_name || 'Ria') + ': ' + summary, 'good');
    this.fields = afterCallValues(this.cfg.afterCall.fields, args.fields);
    for (const [k, v] of Object.entries(this.fields)) if (typeof v === 'string') this.fields[k] = maskNumbersIn(v);
    const outcome = endOutcomeCode(args.outcome, this.cfg.overview.purpose);
    if (outcome === 'do_not_call_requested') {
      this.r.doNotCall = true;
      this.note('The customer asked not to be contacted again.', 'warn');
    }
    const lines = keep.map((s) => this.line('llm', s, true));
    const closing = this.fill(this.cfg.script.closing);
    if (closing) lines.push(this.line('closing', closing, true));
    else if (!lines.length) lines.push(this.line('closing', this.fixed('closing'), false));
    return this.end(lines, outcome);
  }

  private transferByModel(call: ToolCall, text: string): Turn {
    const args = transferArgs.parse(parseBuiltinArgs(call.arguments));
    const { keep, dropped } = checkReply(text, 2);
    for (const why of dropped) this.breach(why);
    this.r.humanAsked = true;
    this.f.humanAsked = true;
    if (args.reason.trim()) this.note('Hand over to a person: ' + args.reason.replace(/\s+/g, ' ').trim().slice(0, 200), 'good');
    const before = this.fill(this.cfg.transfer.beforeLine);
    const say = keep.map((s) => this.line('llm', s, true));
    if (before) say.push(this.line('human1', before, true));
    else if (!say.length) say.push(this.line('human1', this.fixed('handover'), false));
    return this.handover('asked', say);
  }

  /** the call goes to a person: a live transfer when the agent allows it, otherwise the team gets the handover */
  private handover(why: 'asked' | 'unclear', say: SpokenLine[]): Turn {
    this.stageNow = 'WANTS_HUMAN';
    this.r.handover = why;
    const live = this.cfg.tools.allowTransfer && this.cfg.transfer.enabled;
    if (!live) this.note('Live transfer is off for this agent: the call ends and the team gets the handover.', 'warn');
    const to = this.input.handoverTo;
    if (to) this.note('Handing over to ' + to + ' with the call so far', 'good');
    return this.end(say, 'transferred_to_human', live ? 'transfer' : 'ria');
  }

  /* ---------- helpers ---------- */

  private systemPrompt(): string {
    const facts = Object.entries(this.vars).filter(([, v]) => v).map(([k, v]) => '- ' + k + ': ' + v).join('\n');
    const langs = this.langs.map((l) => (hasPack(l) ? getPack(l).meta.name + ' (' + l + ')' : l)).join(', ');
    return [
      this.fill(this.cfg.script.prompt),
      'Call details:\n' + (facts || '- none'),
      'Languages you may speak on this call: ' + langs + '.',
      PROMPT_GUARDRAILS,
    ].filter(Boolean).join('\n\n');
  }

  private fill(t: string): string { return fillTemplate(t, this.vars); }

  /** the call's recording notice: English, or the first sentence of the pack's open2 line (the script says it there) */
  private recordingNotice(): string {
    if (this.lang === 'en' || !hasPack(this.lang)) return RECORDING_NOTICE;
    const raw = getPack(this.lang).lines.open2;
    const head = typeof raw === 'string' ? splitFirst(raw)[0] : '';
    return head && !/\{\{|\[\[/.test(head) ? head : RECORDING_NOTICE;
  }

  private saysRecorded(text: string): boolean {
    if (/\brecord(ed|ing)?\b/i.test(text)) return true;
    const notice = this.recordingNotice();
    return notice !== RECORDING_NOTICE && text.includes(notice);
  }

  private listenMs(): number { return Math.max(3, this.cfg.conversation.silencePromptSec) * 1000; }

  private turn(say: SpokenLine[]): Turn {
    return { say, expect: [FREE_ANSWER], listenMs: this.listenMs(), bargeIn: this.cfg.conversation.allowInterrupt };
  }

  private end(say: SpokenLine[], outcome: CallOutcomeCode, hangup: Hangup = 'ria', bargeIn = false): Turn {
    this.done = { outcome, hangup };
    return { say, expect: [], end: { outcome, hangup }, listenMs: 0, bargeIn };
  }

  private line(key: string, text: string, personal: boolean): SpokenLine {
    this.log.push({ t: 'line', who: 'agent', text, lang: this.lang, key });
    return { key, lang: this.lang, text, speak: text, personal };
  }

  /** a fixed line in the call's language: the pack's own wording when it has the line, else English */
  private fixed(which: keyof typeof PROMPTED_LINES): string {
    const packKey: Partial<Record<keyof typeof PROMPTED_LINES, LineKey>> = { unclear: 'unclear1', silence: 'silence1', silenceEnd: 'silenceEnd', handover: 'human1', safe: 'human1' };
    const k = packKey[which];
    if (this.lang !== 'en' && k && hasPack(this.lang)) {
      const raw = getPack(this.lang).lines[k];
      const vars: Record<string, string> = { broker: this.vars.company, agent: this.vars.agent_name };
      const t = typeof raw === 'string' ? raw.replace(/\{\{(\w+)\}\}/g, (m, v: string) => vars[v] ?? m) : '';
      if (t && !/\{\{|\[\[/.test(t)) return t;
    }
    return PROMPTED_LINES[which];
  }

  private breach(why: GuardReason): void {
    const text = 'A sentence from the language model was not said: ' + GUARD_REASON_WORDS[why];
    this.breaches.push(text);
    this.note(text, 'warn');
  }

  private note(text: string, kind?: 'good' | 'warn'): void { this.log.push(kind ? { t: 'note', text, kind } : { t: 'note', text }); }

  private live(): void {
    if (this.done) throw new Error('The call has ended');
    if (!this.started) throw new Error('The call has not started');
  }

  /** throws when the session moved on while the model was working */
  private current(gen: number): void {
    if (gen !== this.gen || this.done) throw new SupersededAnswer();
  }

  /** undo the model messages of an answer that was abandoned half way (the history must stay a valid chat) */
  private rollback(): void {
    if (this.pendingMark === null) return;
    this.history.length = Math.min(this.history.length, this.pendingMark);
    this.pendingMark = null;
  }
}

/** the first sentence of a line, and the rest */
function splitFirst(text: string): [string, string] {
  const m = /^(.+?[.!?।])(\s+|$)/su.exec(text.trim());
  if (!m) return [text.trim(), ''];
  return [m[1]!, text.trim().slice(m[0].length).trim()];
}
const firstSentence = (text: string): string => splitFirst(text)[0];

export function createPromptedDialogue(input: DialogueInput, deps: PromptedDeps & { log?: VoiceLog }): PromptedDialogue {
  return new PromptedDialogue(input, deps);
}
