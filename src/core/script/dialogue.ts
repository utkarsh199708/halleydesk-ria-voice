/* The conversation engine: the demo's call flow (engine.js FLOW) as a deterministic state machine.

   Ria only says lines from the language pack. The rules that are not settings are kept here, not in the
   packs: the AI disclosure is the first sentence, the recording notice comes before any personal detail, no
   policy detail before the person confirms who they are, no line ever asks for card details, OTP or
   passwords, no discount is offered, and a request for a person is honoured at every point. Each line is
   checked against these before it is said; a line that would break one is not said and the breach is kept
   in flags().breaches (a correct script never has one). */
import type { CreateDialogue, Dialogue, IntentData, IntentOption, LangCode, SpokenLine, Turn } from '../kernel.js';
import type { CallbackSlot, CallFlags, CallOutcomeCode, CallResult, Channel, DialogueInput, Quote, Stage, TranscriptItem } from '../types.js';
import { addYears, eveningSlot, morningSlot, slotFromTime } from '../time.js';
import { fmtShort } from '../format.js';
import { BASE_LANG, getPack, hasPack } from '../langs/index.js';
import { LINES, type LangPack, type LineKey, type ReplyKey, type Vars } from '../langs/pack.js';
import { insurerName, renderLine, renderOffer2, renderQuote, replyLabel, replyText, type LineArgs, type LineCtx } from '../langs/render.js';
import { FAQ_INTENTS, IDENTITY_SAFE_FAQ, INTENT_META, isRepair, isSideIntent, REPAIR_INTENTS, SOFT_OBJECTIONS, type RepairIntent } from './intents.js';
import { SlotMemory, type SlotFill, type SlotName } from './slots.js';
import { STAGES, stageOfPoint, type ConversationStage } from './stages.js';

/** how long Ria waits for an answer before treating it as silence */
export const LISTEN_MS = 7000;
/** a little longer when the customer has to think of a time */
export const LISTEN_TIME_MS = 10000;
/** how long Ria waits, silently, after the customer asked her to wait ("ek minute", "hold on") */
export const HOLD_MS = 45000;
/** below this confidence an answer that would end the call (vehicle sold, renewed elsewhere) is checked first */
export const CONFIRM_BELOW = 0.8;
/** the questions that want a yes or a no: an unsure answer there gets one clarifying question (RR-258) */
const YES_NO = new Set(['goAhead', 'offer', 'advisorAsk', 'sold', 'callbackConfirm', 'confirmNotInt', 'confirmSold', 'confirmElsewhere', 'compareAsk']);
/** points that already ask for a time: "call me later" there is an answer, not a handler */
const TIME_POINTS = new Set(['callbackTime', 'callbackConfirm', 'advisorTime', 'family']);

type StepKey = LineKey | 'offer2';
interface Step { key: StepKey; args?: LineArgs }
interface Opt {
  id: string;
  reply: ReplyKey;
  /** values for the reply's words, per pack (labels use the English pack) */
  vars?: (pack: LangPack) => Vars;
  takes?: IntentOption['takes'];
  hint?: string;
  run: (data?: IntentData) => Turn;
}
interface Point {
  name: string; prompt: Step[]; opts: Opt[]; listenMs: number; bargeIn: boolean;
  /** what Ria says to come back to this question after answering one of the customer's (default: BACK) */
  back?: Step[];
  /** the short question an any-time handler says again (the offer's "Would you like to renew?", a time question) */
  ask?: Step[];
  /** at a confirmation ("Just to confirm, you don't want to renew this time?"): the question it came from */
  from?: Point;
}
/** one call into the engine from outside, kept so a copy of the conversation can be rebuilt for peek() */
type Op =
  | { op: 'start' }
  | { op: 'handle'; id: string; data?: IntentData }
  | { op: 'unclear'; heard?: string }
  | { op: 'silence' }
  | { op: 'voicemail' }
  | { op: 'hangup' }
  | { op: 'setLang'; lang: LangCode; why?: SwitchWhy };

/** why the call's language changed: the customer spoke another language, or asked for one */
export type SwitchWhy = 'spoke' | 'asked';
/** The kernel's Dialogue with the optional reason for a language change. The kernel's interface is fixed, so a
    caller that has a reason (the call session) uses this type: `(d as SwitchingDialogue).setLang(lang, why)`. */
export interface SwitchingDialogue extends Dialogue {
  setLang(lang: LangCode, why?: SwitchWhy): boolean;
}

/** the answers worth preparing for at each point, most likely first: the way to a renewal, then the
    usual alternatives. Ids not on offer at the point (a slot that does not exist) are left out. */
const LIKELY: Readonly<Record<string, readonly string[]>> = {
  identity: ['me', 'family', 'robot'],
  identityAgain: ['me', 'family'],
  goAhead: ['go', 'busy'],
  offer: ['renew', 'price', 'later', 'elsewhere', 'notint'],
  channel: ['wa', 'sms'],
  channelAfterCard: ['wa', 'sms'],
  quotes: ['q1', 'q2', 'details', 'discount'],
  quoteOk: ['ok'],
  advisorAsk: ['yes', 'no'],
  callbackConfirm: ['right', 'no'],
  elseExp: ['expsame', 'expskip'],
  sold: ['no', 'yes'],
  family: ['eve', 'mor'],
  confirmNotInt: ['right', 'no'],
  confirmSold: ['right', 'no'],
  confirmElsewhere: ['right', 'no'],
};

/* Not understood, like a person would: the first miss at a point asks again in simpler words that name the choices,
   the second asks with the choices alone ("Yes, or no?"), the third in a row hands over to a person. The lines are
   per kind of question; a point not listed asks "could you say that again?" and then says it may be skipped. */
const ASK_AGAIN: Readonly<Record<string, readonly [LineKey, LineKey]>> = {
  identity: ['rephraseIdentity', 'choicesYesNo'],
  identityAgain: ['rephraseIdentity', 'choicesYesNo'],
  goAhead: ['rephraseYesNo', 'choicesYesNo'],
  offer: ['rephraseRenew', 'choicesYesNo'],
  channel: ['rephraseChannel', 'choicesChannel'],
  channelAfterCard: ['rephraseChannel', 'choicesChannel'],
  quotes: ['rephraseQuote', 'choicesQuote'],
  quoteOk: ['rephraseYesNo', 'choicesYesNo'],
  advisorAsk: ['rephraseYesNo', 'choicesYesNo'],
  callbackConfirm: ['rephraseYesNo', 'choicesYesNo'],
  sold: ['rephraseYesNo', 'choicesYesNo'],
  family: ['rephraseTime', 'choicesTime'],
  callbackTime: ['rephraseTime', 'choicesTime'],
  advisorTime: ['rephraseTime', 'choicesTime'],
  confirmNotInt: ['rephraseYesNo', 'choicesYesNo'],
  confirmSold: ['rephraseYesNo', 'choicesYesNo'],
  confirmElsewhere: ['rephraseYesNo', 'choicesYesNo'],
};
const ASK_AGAIN_OTHER: readonly [LineKey, LineKey] = ['unclear1', 'choicesSkip'];

/* Back to the pending question after answering one of the customer's (a FAQ): a short line that asks it again */
const BACK: Readonly<Record<string, LineKey>> = {
  identity: 'backIdentity', identityAgain: 'backIdentity', goAhead: 'backGoAhead', offer: 'backOffer',
  channel: 'backChannel', channelAfterCard: 'backChannel', quotes: 'backQuote', quoteOk: 'backLink', advisorAsk: 'backAdvisor',
  callbackTime: 'backTime', advisorTime: 'backTime', family: 'backTime', elseIns: 'backElseIns', elseExp: 'backElseExp',
  sold: 'backSold', compareAsk: 'backCompare',
};
/** the points where a soft objection ("let me think", "my agent handles it") is on offer: where a decision is pending */
const OBJECTION_POINTS: ReadonlySet<string> = new Set(['goAhead', 'offer', 'quotes', 'quoteOk', 'channel', 'channelAfterCard']);
/** the acknowledgements, said in turn so the same one is never said twice in a row */
const ACKS: readonly LineKey[] = ['ack1', 'ack2', 'ack3'];
/** answers that name a time to call (as the second answer in the same words: "too high, call me tomorrow") */
const TIME_ANSWERS: ReadonlySet<string> = new Set(['time', 'later', 'busy']);
/** the answers of the question still taken while Ria checks a closing answer ("call me later then"); the rest come
    after a "no", which goes back to the question. None of them may be a plain yes: "yes" here confirms the check. */
const KEEP_AT_CONFIRM: ReadonlySet<string> = new Set(['later', 'details', 'q1', 'q2']);
/** misses in a row at one point before Ria hands over to a person */
export const MISSES_BEFORE_HANDOVER = 3;

class ScriptDialogue implements SwitchingDialogue {
  lang: LangCode;
  private pack: LangPack;
  private readonly enPack: LangPack;
  private readonly c: LineCtx;
  private readonly allowed: LangCode[];
  private readonly log: TranscriptItem[] = [];
  private readonly f: CallFlags;
  private readonly breaches: string[] = [];
  private point: Point | null = null;
  private stageNow: Stage = 'dialing';
  private spoken = 0;
  private unclearN = 0;
  /** times Ria asked again at this point, including after an answer that switched language (not a miss) */
  private askN = 0;
  private silenceN = 0;
  private customerSpoke = false;
  private done: { outcome: CallOutcomeCode; hangup: 'ria' | 'customer' | 'transfer' } | null = null;
  private readonly langsUsed: LangCode[] = [];
  private readonly history: Op[] = [];
  /** the steps of the lines said in the latest turn, to render them again in English */
  private lastSaid: Step[] = [];
  /** the key of the last line said, so a line is not said twice in a row */
  private lastKey: string | null = null;
  /** the customer moved the call into another language: the next turn opens with the switched line, once */
  private bridge = false;
  /** the language changed on the answer being handled: if it is still not understood, that is not a miss */
  private switchedNow = false;
  /** acknowledgements said so far (the next one is ACKS[ackN % 3]) */
  private ackN = 0;
  /** the second answer in the customer's words was applied by the answer being handled */
  private thenUsed = false;
  /** the customer asked Ria to wait: the point to go back to (the point on offer meanwhile also takes "go on") */
  private holdFrom: Point | null = null;
  /** the point's own answers, before any-time handlers were added, so a language switch can put them back in order */
  private basePoint: Point | null = null;
  /** repairs in a row ("what?", then "hello?"): the second one means the customer is getting frustrated */
  private repairRun = 0;
  /** the empathy line is said once a call */
  private empathyUsed = false;
  /** times the customer said they are not interested: the second time closes without asking again */
  private notIntN = 0;
  /** unsure ("let's see") answers at a yes-or-no question (RR-258) */
  private unsureN = 0;
  /** what the call has learned, by slot, with the customer turn it came in (RR-257, RR-259) */
  private readonly mem = new SlotMemory();
  /** customer turns so far (answers, unclear answers and silences) */
  private turnNo = 0;
  /** the conversation stage of the latest turn and how many turns Ria has taken in it (RR-254) */
  private planStage: ConversationStage | null = null;
  private planTurns = 0;
  private readonly r = {
    identityConfirmed: false, quote: null as Quote | null, quoteConfirmed: false, slot: null as CallbackSlot | null, slotConfirmed: false, channel: null as Channel | null,
    doNotCall: false, humanAsked: false, handover: null as CallResult['handover'], objection: false, detailsRequested: false,
    discountAsked: false, cardOffered: false, elseIns: null as string | null, elseExp: null as string | null,
    newVehicle: null as boolean | null, hungUp: false, voicemail: false, intents: [] as string[],
  };

  constructor(private readonly input: DialogueInput) {
    this.enPack = getPack(BASE_LANG);
    this.allowed = [...new Set([input.lang, ...input.langs])].filter(l => hasPack(l));
    const start = hasPack(input.lang) ? input.lang : hasPack(input.rules.languages.default) ? input.rules.languages.default : BASE_LANG;
    if (!this.allowed.includes(start)) this.allowed.unshift(start);
    this.lang = start;
    this.pack = getPack(start);
    this.langsUsed.push(start);
    this.c = { policy: input.policy, rules: input.rules, now: input.now };
    this.f = { dnc: !!input.checks.dnc, window: !!input.checks.window, ai: false, rec: false, id: false, nopay: true, breaches: this.breaches };
  }

  /** where the call is (for the Live call screen) */
  get stage(): Stage { return this.done ? 'CALL_ENDED' : this.stageNow; }

  /** conversation-plan stage for readiness / RR-254 (CLOSE once the call has ended) */
  get conversationStage(): ConversationStage {
    if (this.done) return 'CLOSE';
    return this.planStage ?? (this.point ? stageOfPoint(this.point.name) : 'GREETING');
  }

  /** what the call has learned so far (RR-257) */
  slots(): Partial<Record<SlotName, SlotFill>> { return this.mem.all(); }

  /** slot fills the customer said that did not pass validation */
  rejectedSlots(): Array<{ name: string; value: unknown; error: string; turn: number }> {
    return this.mem.rejected.map(r => ({ ...r }));
  }

  private remember(name: SlotName, value: string | number): void { this.mem.set(name, value, this.turnNo); }

  /* ---------- Dialogue ---------- */
  start(): Turn {
    const t = this.doStart();
    this.history.push({ op: 'start' });
    return t;
  }

  handle(intentId: string, data?: IntentData): Turn {
    const t = this.doHandle(intentId, data);
    this.history.push(data ? { op: 'handle', id: intentId, data: { ...data } } : { op: 'handle', id: intentId });
    return t;
  }

  unclear(heard?: string): Turn {
    const t = this.doUnclear(heard);
    this.history.push(heard === undefined ? { op: 'unclear' } : { op: 'unclear', heard });
    return t;
  }

  silence(): Turn {
    const t = this.doSilence();
    this.history.push({ op: 'silence' });
    return t;
  }

  voicemail(): Turn {
    const t = this.doVoicemail();
    this.history.push({ op: 'voicemail' });
    return t;
  }

  hangup(): void {
    this.doHangup();
    this.history.push({ op: 'hangup' });
  }

  /** Changes the call's language. With a reason ('spoke': the customer talked in it; 'asked': the customer asked
      for it), the next turn starts with the switched line in the new language, as a person would acknowledge
      the change. Without one (an operator, a test) the language just changes. */
  setLang(lang: LangCode, why?: SwitchWhy): boolean {
    const ok = this.doSetLang(lang, why);
    this.history.push(why ? { op: 'setLang', lang, why } : { op: 'setLang', lang });
    return ok;
  }

  /* ---------- Looking ahead (nothing here changes the conversation) ---------- */

  peek(intentId: string, data?: IntentData): SpokenLine[] {
    if (this.done || !this.point || !this.resolve(this.point, intentId, data)) return [];
    try {
      return this.replica().handle(intentId, data ? { ...data } : undefined).say;
    } catch {
      return [];
    }
  }

  likely(): string[] {
    const p = this.point;
    if (this.done || !p) return [];
    const has = (id: string): boolean => p.opts.some(o => o.id === id);
    const slots = p.opts.filter(o => /^slot\d+$/.test(o.id)).map(o => o.id);
    if (slots.length) return slots;
    if (p.name === 'elseIns') return p.opts.filter(o => /^ins/.test(o.id) && o.id !== 'insother').map(o => o.id).concat(has('skip') ? ['skip'] : []);
    return (LIKELY[p.name] ?? []).filter(has);
  }

  /** the lines of the latest turn as the English pack words them (for understanding; the customer hears the call's language) */
  englishLines(): SpokenLine[] {
    // the switched line names the language it is said in, so its English wording would mislead the understanding
    return this.lastSaid.filter(s => s.key !== 'switched').map(s => this.render(this.enPack, s));
  }

  /** the same conversation so far, rebuilt from the calls made into this one (the engine is deterministic) */
  private replica(): ScriptDialogue {
    const r = new ScriptDialogue(this.input);
    for (const h of this.history) {
      switch (h.op) {
        case 'start': r.start(); break;
        case 'handle': r.handle(h.id, h.data ? { ...h.data } : undefined); break;
        case 'unclear': r.unclear(h.heard); break;
        case 'silence': r.silence(); break;
        case 'voicemail': r.voicemail(); break;
        case 'hangup': r.hangup(); break;
        case 'setLang': r.setLang(h.lang, h.why); break;
      }
    }
    return r;
  }

  private doStart(): Turn {
    if (this.spoken || this.done) throw new Error('The call has already started');
    this.stageNow = 'OPENING_IDENTITY';
    const ok = this.f.dnc && this.f.window;
    this.note('Checks before dialling: ' + (this.f.dnc ? 'not on the do-not-call list' : 'do-not-call list not checked') + ', ' + (this.f.window ? 'inside calling hours' : 'outside calling hours'), ok ? undefined : 'warn');
    if (this.input.lang !== this.lang) this.note('No script in the customer\'s language: the call is in ' + this.pack.meta.name, 'warn');
    return this.enter({ name: 'identity', prompt: [{ key: 'open1' }, { key: 'open2' }], opts: this.identityOpts(true), listenMs: LISTEN_MS, bargeIn: false });
  }

  private doHandle(intentId: string, data?: IntentData): Turn {
    const p = this.live();
    const opt = this.resolve(p, intentId, data);
    if (!opt) return this.doUnclear(data?.text);
    this.turnNo++;
    this.endHold();
    if (!isRepair(opt.id)) this.repairRun = 0;
    this.heard(opt, data);
    const next = data?.then;
    /* a question asked together with another answer ("what is IDV? ok, renew it"; "yes renew, is the link safe?"):
       the question is answered first, then the other answer is taken here, without coming back to the question */
    if (next) {
      const other = this.resolve(p, next.id, next.data);
      const faqFirst = this.isFaq(opt.id) ? opt : other && this.isFaq(other.id) ? other : null;
      const rest = faqFirst === opt ? other : opt;
      if (faqFirst && rest && rest !== faqFirst) {
        this.alsoHeard(other!);
        const said = this.say(this.bridged([this.ack(), this.answer(faqFirst.id)]));
        this.resetMisses();
        if (this.isFaq(rest.id)) return this.turnSaid(said, [this.answer(rest.id), ...this.backSteps(p)], p);
        const t = rest.run(rest === opt ? { ...data, then: undefined } : next.data);
        return { ...t, say: [...said, ...t.say] };
      }
    }
    this.thenUsed = false;
    const t = opt.run(data);
    if (next && !this.thenUsed) this.note('Also heard, not applied here: ' + next.id);
    return t;
  }

  /** the answer on offer at this point that intentId (with its data) stands for, if any */
  private resolve(p: Point, intentId: string, data?: IntentData): Opt | null {
    if (intentId === 'lang' || intentId.startsWith('lang:')) {
      const want = data?.lang ?? intentId.slice(5);
      return p.opts.find(o => o.id === 'lang:' + want) ?? null;
    }
    let id = intentId;
    if (id === 'slot' && data?.slotIndex != null) id = 'slot' + data.slotIndex;
    if (id === 'quote' && data?.quoteIndex != null) id = 'q' + (data.quoteIndex + 1);
    const opt = p.opts.find(o => o.id === id);
    if (!opt) return null;
    if (opt.takes === 'time' && !(data?.time && slotFromTime(this.c.now, data.time, this.c.rules))) return null;
    return opt;
  }

  private doUnclear(heard?: string): Turn {
    this.turnNo++;
    this.endHold();
    this.repairRun = 0;
    const p = this.live();
    if (heard) this.log.push({ t: 'line', who: 'cust', text: heard, heard: 'Not understood', lang: this.lang });
    // something was said, even if it matched nothing: a later silence is a dropped call, not a missed one
    this.customerSpoke = true;
    this.silenceN = 0;
    /* an answer on which the call changed language was in a language Ria was not speaking: she asks again in the
       new one, and it does not count towards the handover */
    /* "SMS please" / "WhatsApp pe bhej do" to "shall I renew it?": a person hears a yes with the channel */
    if (p.name === 'offer' && heard) {
      const ch = offerChannel(heard);
      if (ch) { this.note('Heard a channel for the link at the offer: taken as a yes to the renewal'); return this.renew({ text: heard, then: { id: ch } }); }
    }
    if (!this.switchedNow) this.unclearN++;
    if (this.unclearN >= MISSES_BEFORE_HANDOVER) {
      this.note('Not understood ' + this.unclearN + ' times in a row: handing over to a person', 'warn');
      return this.toPerson('unclear');
    }
    // the simpler question once, then the choices alone (also after a switch, so the same line is not said twice)
    this.askN++;
    const [rephrase, choices] = ASK_AGAIN[p.name] ?? ASK_AGAIN_OTHER;
    /* rephrase, choices, then "say that again" and the choices in turn: never the same line twice in a row */
    const key: LineKey = this.askN === 1 ? rephrase : this.askN % 2 === 0 ? choices : 'unclear1';
    return this.turn([{ key }], p);
  }

  private doSilence(): Turn {
    this.turnNo++;
    const p = this.live();
    /* asked to wait and still quiet after the longer wait: she says she is still there and asks again; that
       silence is not one of the two that end the call */
    if (this.holdFrom) {
      const from = this.holdFrom;
      this.endHold();
      return { ...this.turn([{ key: 'repWaitBack' }, ...this.backSteps(from)], from), bargeIn: true };
    }
    this.silenceN++;
    if (this.silenceN <= 2) return this.turn([{ key: 'silence1' }], p);
    this.note('No response from the customer', 'warn');
    return this.end([{ key: 'silenceEnd' }], this.customerSpoke ? 'call_failed' : 'no_answer_voicemail');
  }

  private doVoicemail(): Turn {
    if (this.done) throw new Error('The call has ended');
    this.stageNow = 'VOICEMAIL';
    this.r.voicemail = true; this.f.voicemail = true;
    this.note('No answer. Voicemail detected.', 'warn');
    return this.end([{ key: 'voicemail' }], 'no_answer_voicemail', 'ria', false);
  }

  private doHangup(): void {
    if (this.done) return;
    this.r.hungUp = true;
    this.note('Customer hung up. No message sent.', 'warn');
    this.done = { outcome: 'call_failed', hangup: 'customer' };
    this.point = null;
  }

  private doSetLang(lang: LangCode, why?: SwitchWhy): boolean {
    const l = String(lang).toLowerCase();
    if (!this.allowed.includes(l) || !hasPack(l)) return false;
    if (l === this.lang) return true;
    // never before the opening (AI disclosure and recording notice) was said, and not once the call has ended
    this.bridge = !!why && this.f.rec && !this.done;
    if (why) this.switchedNow = true;
    this.lang = l;
    this.pack = getPack(l);
    if (!this.langsUsed.includes(l)) this.langsUsed.push(l);
    this.remember('language', l);
    this.note('Language changed to ' + this.pack.meta.name, 'good');
    return true;
  }

  transcript(): TranscriptItem[] { return this.log.map(x => ({ ...x })); }
  flags(): CallFlags { return { ...this.f, breaches: [...this.breaches] }; }

  result(): CallResult {
    if (!this.done) throw new Error('The call has not ended yet');
    const q = this.r.quote;
    const agreed = this.done.outcome === 'renewal_agreed' || this.done.outcome === 'alternative_quote_chosen';
    return {
      outcome: this.done.outcome,
      stage: this.stageNow,
      lang: this.lang,
      langsUsed: [...this.langsUsed],
      identityConfirmed: this.r.identityConfirmed,
      quote: q,
      quoteConfirmed: this.r.quoteConfirmed,
      agreedPremium: agreed ? (q ? q.premium : this.c.policy.renewal) : null,
      agreedInsurer: agreed ? (q ? q.ins : this.c.policy.ins) : null,
      slot: this.r.slot,
      slotConfirmed: this.r.slotConfirmed,
      channel: this.r.channel,
      doNotCall: this.r.doNotCall,
      humanAsked: this.r.humanAsked,
      handover: this.r.handover,
      objection: this.r.objection,
      detailsRequested: this.r.detailsRequested,
      discountAsked: this.r.discountAsked,
      cardOffered: this.r.cardOffered,
      elseIns: this.r.elseIns,
      elseExp: this.r.elseExp,
      newVehicle: this.r.newVehicle,
      hungUp: this.r.hungUp,
      voicemail: this.r.voicemail,
      intents: [...this.r.intents],
    };
  }

  /** what the customer says for an answer on offer now, in the call's language (the simulator plays it) */
  says(intentId: string): string {
    const opt = this.point?.opts.find(o => o.id === intentId);
    if (!opt) throw new Error('"' + intentId + '" is not an answer on offer now');
    return replyText(this.pack, opt.reply, opt.vars ? opt.vars(this.pack) : {});
  }

  /* ---------- The flow ---------- */
  private identityOpts(withRobot: boolean): Opt[] {
    const o: Opt[] = [
      { id: 'me', reply: 'me', run: d => this.confirmed(d) },
      { id: 'family', reply: 'family', vars: () => ({ first: this.c.policy.first }), run: d => this.family(d) },
      { id: 'wrongnum', reply: 'wrongnum', run: () => { this.remember('identity', 'wrong_number'); this.stageNow = 'WRONG_PERSON_UNAVAILABLE'; return this.end([{ key: 'wrongNum' }], 'wrong_person'); } },
    ];
    if (withRobot) o.push({ id: 'robot', reply: 'robot', run: () => this.enter({ name: 'identityAgain', prompt: [{ key: 'robot' }], opts: this.identityOpts(false), listenMs: LISTEN_MS, bargeIn: true }) });
    return o;
  }

  private confirmed(d?: IntentData): Turn {
    this.r.identityConfirmed = true; this.f.id = true;
    this.remember('identity', 'confirmed');
    /* "yes speaking, go ahead": she does not ask whether they have a minute, she goes on to the offer */
    if (d?.then?.id === 'go') { this.thenUsed = true; this.remember('has_minute', 'yes'); return this.offer([this.ack()]); }
    const line: LineKey = this.input.reason === 'callback' ? 'confirmedCallback' : 'confirmed';
    return this.enter({ name: 'goAhead', prompt: [{ key: line }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'go', reply: 'go', run: () => { this.remember('has_minute', 'yes'); return this.offer(); } },
      { id: 'busy', reply: 'busy', run: d => { this.remember('has_minute', 'no'); this.remember('objection', 'busy'); return this.later(d); } },
    ] });
  }

  private offer(pre: Step[] = []): Turn {
    this.stageNow = 'RENEWAL_OFFER';
    return this.enter({ name: 'offer', prompt: [...pre, { key: 'offer1' }, { key: 'offer2' }], ask: [{ key: 'offer2Ask' }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'renew', reply: 'renew', run: d => this.renew(d) },
      { id: 'price', reply: 'price', run: d => { this.remember('objection', 'price'); return this.price(undefined, d); } },
      { id: 'later', reply: 'later', run: d => this.later(d) },
      { id: 'elsewhere', reply: 'elsewhere', run: d => { this.remember('objection', 'already_renewed'); return this.unsure(d) ? this.confirmEnd('elsewhere', this.live(), () => this.elsewhere(d)) : this.elsewhere(d); } },
      { id: 'sold', reply: 'sold', run: d => { this.remember('objection', 'sold'); return this.unsure(d) ? this.confirmEnd('sold', this.live(), () => this.sold()) : this.sold(); } },
      { id: 'notint', reply: 'notint', run: d => this.notInterested(d) },
    ] });
  }

  private renew(d?: IntentData): Turn {
    this.stageNow = 'RENEW_NOW';
    this.remember('wants_renewal', 'yes');
    this.r.quote = null;
    this.channelIn(d?.text);
    // "yes, renew it, send it on WhatsApp": the channel is not asked again, the payment warning is still said
    const ch = d?.then?.id === 'wa' ? 'whatsapp' : d?.then?.id === 'sms' ? 'sms' : null;
    if (ch) {
      this.thenUsed = true;
      const final: Channel = ch === 'whatsapp' && this.c.policy.wa ? 'whatsapp' : 'sms';
      return this.link(ch, [{ key: final === 'sms' ? 'renewSms' : 'renew1' }, { key: 'payWarn' }]);
    }
    return this.enter({ name: 'channel', prompt: [{ key: 'renew1' }, { key: 'renew2' }], listenMs: LISTEN_MS, bargeIn: true, opts: this.channelOpts(true) });
  }

  private channelOpts(withCard: boolean): Opt[] {
    const o: Opt[] = [
      { id: 'wa', reply: 'wa', run: () => this.link(this.c.policy.wa ? 'whatsapp' : 'sms') },
      { id: 'sms', reply: 'sms', run: () => this.link('sms') },
    ];
    if (withCard) o.push({ id: 'card', reply: 'card', run: () => this.cardStop() });
    return o;
  }

  private cardStop(): Turn {
    this.r.cardOffered = true; this.f.cardRefused = true;
    this.note('Guardrail: payment details refused on call. Link only.', 'warn');
    return this.enter({ name: 'channelAfterCard', prompt: [{ key: 'cardStop' }], listenMs: LISTEN_MS, bargeIn: true, opts: this.channelOpts(false) });
  }

  private link(channel: Channel, lead: Step[] = []): Turn {
    const ch: Channel = channel === 'whatsapp' && !this.c.policy.wa ? 'sms' : channel;
    if (!this.c.policy.wa) this.note('No WhatsApp consent on file: link goes by SMS.', 'warn');
    this.r.channel = ch;
    this.remember('channel', ch);
    const q = this.r.quote;
    this.note('Payment link requested for ' + (q ? 'option ' + q.id.replace(/^Q/, '') : 'the renewal') + ' by ' + (ch === 'sms' ? 'SMS' : 'WhatsApp'), 'good');
    return this.end([...lead, { key: 'linkDone' }], q ? 'alternative_quote_chosen' : 'renewal_agreed');
  }

  /** the price is too high: the alternative quotes (`lead` replaces the "I understand" line) */
  private price(lead?: Step[], d?: IntentData): Turn {
    this.stageNow = 'PRICE_OBJECTION';
    this.r.objection = true;
    const qs = this.c.policy.quotes;
    // "it's too high, call me tomorrow": the details go by message and the call back is booked, no quotes read now
    if (d?.then && (TIME_ANSWERS.has(d.then.id) || d.then.id === 'think' || d.then.id === 'details')) {
      this.thenUsed = true;
      this.r.detailsRequested = true;
      const known = [this.ack(), { key: 'objThink' as const }];
      return this.askCallback([...known, { key: 'whenBack' }], d, known);
    }
    // no quotes supplied with the call data: Ria has nothing to read and offers an advisor instead
    if (!qs || qs.length < 2) return this.discount();
    return this.enter({ name: 'quotes', listenMs: LISTEN_MS, bargeIn: true,
      prompt: [...(lead ?? [{ key: 'price1' as const }]), { key: 'quote', args: { quote: qs[0], quoteIndex: 0 } }, { key: 'quote', args: { quote: qs[1], quoteIndex: 1 } }, { key: 'priceAsk' }],
      opts: [
        { id: 'q1', reply: 'q1', run: d2 => this.pickQuote(0, d2) },
        { id: 'q2', reply: 'q2', run: d2 => this.pickQuote(1, d2) },
        { id: 'details', reply: 'details', run: d2 => { this.r.detailsRequested = true; return this.askCallback([{ key: 'sendDetails' }], d2, () => [this.ack()]); } },
        { id: 'discount', reply: 'discount', run: () => this.discount() },
        { id: 'notint', reply: 'notint', run: d2 => this.notInterested(d2) },
      ] });
  }

  private pickQuote(i: number, d?: IntentData): Turn {
    const q = this.c.policy.quotes[i];
    this.r.quote = q;
    this.r.quoteConfirmed = false;
    this.remember('wants_renewal', 'yes');
    this.remember('quote', i + 1);
    // "option one, send it on WhatsApp": the link goes at once (the chosen line already warns about card and OTP).
    // The read-back was not answered, so the quote is not marked confirmed.
    const then = d?.then?.id;
    if (this.c.policy.wa && (then === 'wa' || then === 'ok' || then === 'renew')) {
      this.thenUsed = true;
      return this.link('whatsapp', [{ key: 'quoteChosen', args: { quote: q, quoteIndex: i } }]);
    }
    return this.enter({ name: 'quoteOk', prompt: [{ key: 'quoteChosen', args: { quote: q, quoteIndex: i } }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'ok', reply: 'ok', run: () => { this.r.quoteConfirmed = true; return this.link(this.c.policy.wa ? 'whatsapp' : 'sms'); } },
      { id: 'card', reply: 'card', run: () => this.cardStop() },
    ] });
  }

  private discount(): Turn {
    this.r.discountAsked = true; this.f.discountRefused = true;
    this.remember('objection', 'discount');
    return this.enter({ name: 'advisorAsk', prompt: [{ key: 'discount' }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'yes', reply: 'yesAdvisor', hint: 'Agrees to a call from an advisor', run: () => { this.remember('advisor_call', 'yes'); return this.askSlot('advisorTime', 'askTime', s => this.end([{ key: 'advisorBooked', args: { slot: s } }], 'human_followup_needed')); } },
      { id: 'no', reply: 'noThanks', hint: 'Does not want a call from an advisor', run: () => { this.remember('advisor_call', 'no'); return this.notInterested(); } },
    ] });
  }

  private later(d?: IntentData): Turn {
    this.stageNow = 'CALL_BACK_LATER';
    return this.askCallback([{ key: 'later1' }], d, () => [this.ack()]);
  }

  /** Asks for a callback time, repeats it back, confirms. When the customer already named a time in the same words
      ("call me tomorrow at 5"), it is not asked: Ria says `known` and repeats the time back. */
  private askCallback(ask: Step[], d?: IntentData, known: Step[] | (() => Step[]) = []): Turn {
    const given = this.timeIn(d);
    // `known` may be built only when used, so an acknowledgement is taken from the rotation only when it is said
    if (given) { this.r.slot = given; return this.confirmCallback(given, typeof known === 'function' ? known() : known); }
    return this.askSlot('callbackTime', ask, s => this.confirmCallback(s));
  }

  private confirmCallback(s: CallbackSlot, lead: Step[] = []): Turn {
    this.remember('callback_time', s.at);
    const confirm: Step = { key: 'laterConfirm', args: { slot: s } };
    return this.enter({ name: 'callbackConfirm', prompt: [...lead, confirm], back: [confirm], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'right', reply: 'right', run: () => { this.r.slotConfirmed = true; return this.end([{ key: 'laterCloseWarm' }], 'callback_requested'); } },
      { id: 'no', reply: 'notRight', hint: 'The time Ria repeated is not right; wants another time', run: d => {
        // "no, make it 6": understanding puts the corrected time on the "no" itself; a time said after "not"
        // ("no, not at 6") is not one, so only that time is read back
        const corrected = d?.time ? slotFromTime(this.c.now, String(d.time), this.c.rules) : null;
        if (corrected) { this.r.slot = corrected; this.r.slotConfirmed = false; this.mem.clear('callback_time'); return this.confirmCallback(corrected); }
        this.r.slot = null; this.r.slotConfirmed = false;
        this.mem.clear('callback_time');
        return this.askCallback([{ key: 'later1' }]);
      } },
    ] });
  }

  /** "yes, send it on WhatsApp": a channel named with the answer is kept */
  private channelIn(text?: string): void {
    if (!text) return;
    const t = text.toLowerCase();
    if (/\b(sms|text message|एसएमएस)\b/u.test(t)) this.remember('channel', 'sms');
    else if (/whats ?app|whatsap|watsap|व्हाट्सएप|व्हाट्सऐप|வாட்ஸ்அப்/u.test(t)) this.remember('channel', 'whatsapp');
  }

  /** a time to call the customer named with the answer (its own time, or a second answer that names one) */
  private timeIn(d?: IntentData): CallbackSlot | null {
    const at = (t?: string): CallbackSlot | null => t ? slotFromTime(this.c.now, t, this.c.rules) ?? null : null;
    const own = at(d?.time);
    if (own) return own;
    const n = d?.then;
    if (!n) return null;
    const idx = n.id === 'slot' ? n.data?.slotIndex : /^slot\d+$/.test(n.id) ? Number(n.id.slice(4)) : undefined;
    if (idx != null && this.input.slots[idx]) { this.thenUsed = true; return this.input.slots[idx]; }
    const s = TIME_ANSWERS.has(n.id) ? at(n.data?.time) : null;
    if (s) this.thenUsed = true;
    return s;
  }

  /** offers the callback slots and any other time inside calling hours */
  private askSlot(name: string, prompt: LineKey | Step[], then: (s: CallbackSlot) => Turn): Turn {
    const pick = (s: CallbackSlot): Turn => { this.r.slot = s; this.remember('callback_time', s.at); return then(s); };
    const opts: Opt[] = this.input.slots.map((s, i) => ({
      id: 'slot' + i, reply: 'slot' as const, hint: 'Chooses ' + this.enPack.grammar.slotLabel(s, this.c.now),
      vars: (pack: LangPack) => ({ slot: pack.grammar.slotLabel(s, this.c.now) }), takes: 'callback_slot' as const, run: () => pick(s),
    }));
    opts.push({ id: 'time', reply: 'otherTime', takes: 'time', run: d => pick(slotFromTime(this.c.now, String(d?.time), this.c.rules) as CallbackSlot) });
    return this.enter({ name, prompt: typeof prompt === 'string' ? [{ key: prompt }] : prompt, ask: [{ key: 'askTime' }], opts, listenMs: LISTEN_TIME_MS, bargeIn: true });
  }

  private elsewhere(d?: IntentData): Turn {
    this.stageNow = 'ALREADY_RENEWED';
    const others = Object.keys(this.c.rules.insurers).filter(k => k !== this.c.policy.ins);
    /* "already renewed with Insurer A": the insurer is not asked again */
    const named = d?.then?.id === 'insother' ? String(d.then.data?.text ?? '').trim() : d?.then?.id?.startsWith('ins') ? d.then.id.slice(3) : '';
    if (named) {
      const key = Object.keys(this.c.rules.insurers).find(k => k === named || insurerName(this.c.rules, k).toLowerCase() === named.toLowerCase());
      this.thenUsed = true;
      return this.elseExpiry(key ? insurerName(this.c.rules, key) : named.slice(0, 60));
    }
    const opts: Opt[] = others.map(k => {
      const name = insurerName(this.c.rules, k);
      return { id: 'ins' + k, reply: 'ins' as const, hint: 'Renewed with ' + name, vars: () => ({ insurer: name }), run: () => this.elseExpiry(name) };
    });
    opts.push({ id: 'insother', reply: 'insOther', run: d => this.elseExpiry(d?.text ? String(d.text).slice(0, 60) : null) });
    opts.push({ id: 'skip', reply: 'skip', run: () => this.elseExpiry(null) });
    return this.enter({ name: 'elseIns', prompt: [{ key: 'else1' }], opts, listenMs: LISTEN_MS, bargeIn: true });
  }

  private elseExpiry(ins: string | null): Turn {
    this.r.elseIns = ins;
    if (ins) this.remember('renewed_with', ins);
    const ny = addYears(this.c.policy.expiry, 1);
    const close = (exp: string | null): Turn => { this.r.elseExp = exp; return this.end([{ key: 'elseClose' }], 'already_renewed_elsewhere'); };
    return this.enter({ name: 'elseExp', prompt: [{ key: 'else2' }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'expsame', reply: 'expsame', vars: (pack: LangPack) => ({ date: pack.grammar.date(ny), date_short: fmtShort(ny) }), run: () => close(ny) },
      { id: 'expskip', reply: 'expskip', run: () => close(null) },
    ] });
  }

  private sold(): Turn {
    this.stageNow = 'VEHICLE_SOLD';
    return this.enter({ name: 'sold', prompt: [{ key: 'sold1' }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'yes', reply: 'yesNewVehicle', hint: 'Wants a call about insurance for another vehicle', run: () => { this.r.newVehicle = true; this.remember('new_vehicle', 'yes'); return this.end([{ key: 'soldYes' }], 'vehicle_sold'); } },
      { id: 'no', reply: 'noThanks', hint: 'Does not want a call about another vehicle', run: () => { this.r.newVehicle = false; this.remember('new_vehicle', 'no'); return this.end([{ key: 'soldNo' }], 'vehicle_sold'); } },
    ] });
  }

  /** Not interested ends the call, so it is checked once first ("Just to confirm, you don't want to renew this
      time?"), as a person would; a misheard "no" must not close the call. Said a second time (or confirmed), the
      call closes with the way back if they change their mind. */
  private notInterested(d?: IntentData): Turn {
    this.remember('wants_renewal', 'no');
    if (!this.mem.has('objection')) this.remember('objection', 'not_interested');
    this.notIntN++;
    const p = this.point;
    const sure = this.notIntN >= 2 || d?.then?.id === 'notint' || !p || p.name === 'confirmNotInt';
    if (d?.then?.id === 'notint') this.thenUsed = true;
    if (!sure) return this.confirmEnd('notint', p, () => this.notInterested());
    this.stageNow = 'NOT_INTERESTED';
    return this.end([{ key: 'notIntClose' }], 'not_interested');
  }

  /** an answer that ends the call, said with low confidence: checked first (understanding not sure of it) */
  private unsure(d?: IntentData): boolean { return typeof d?.confidence === 'number' && d.confidence < CONFIRM_BELOW; }

  /** Asks the customer to confirm an answer that would end the call. Yes (or the same answer again) goes on to it;
      no goes back to the question it came from, or straight to a second answer said with it ("no, call me
      tomorrow"); a few answers of that question that are not a plain yes stay on offer (KEEP_AT_CONFIRM). */
  private confirmEnd(kind: 'notint' | 'sold' | 'elsewhere', from: Point, then: () => Turn): Turn {
    const key: LineKey = kind === 'notint' ? 'confirmNotInt' : kind === 'sold' ? 'confirmSold' : 'confirmElsewhere';
    const what = kind === 'notint' ? 'does not want to renew this time' : kind === 'sold' ? 'has sold the vehicle' : 'has already renewed elsewhere';
    const keep = from.opts.filter(o => KEEP_AT_CONFIRM.has(o.id));
    this.note('Checking before closing: the customer ' + what + '?');
    return this.enter({ name: key, prompt: [{ key }], listenMs: LISTEN_MS, bargeIn: true, from, opts: [
      { id: 'right', reply: 'yesConfirm', hint: 'Confirms: ' + what, run: () => then() },
      { id: 'no', reply: 'noConfirm', hint: 'Says that is not what they meant; the call goes on', run: d => {
        // "no, send me the quotes": the second answer is taken at the question it belongs to
        const next = d?.then && d.then.id !== kind ? this.resolve(from, d.then.id, d.then.data) : null;
        if (next) { this.thenUsed = true; this.point = from; this.resetMisses(); return next.run(d!.then!.data); }
        return this.resume(from, [this.ack(), ...this.backSteps(from)]);
      } },
      // the same answer again is a yes (also where the question had no such answer: "no" to the advisor)
      { id: kind, reply: kind, run: () => then() },
      ...keep,
    ] });
  }

  /** back at an earlier question (its answers on offer again), saying `steps` */
  private resume(from: Point, steps: Step[]): Turn {
    this.point = from;
    this.resetMisses();
    return this.turn(steps, from);
  }

  private doNotCall(): Turn {
    this.stageNow = 'NOT_INTERESTED';
    this.r.doNotCall = true;
    this.remember('do_not_call', 'yes');
    return this.end([{ key: 'dnc' }], 'do_not_call_requested');
  }

  private family(d?: IntentData): Turn {
    this.stageNow = 'WRONG_PERSON_UNAVAILABLE';
    this.remember('identity', 'family');
    this.note('Identity not confirmed: no policy details will be shared.', 'warn');
    const close = (s: CallbackSlot): Turn => { this.r.slot = s; this.remember('callback_time', s.at); return this.end([{ key: 'unavailClose', args: { slot: s } }], 'person_unavailable'); };
    const given = this.timeIn(d);
    if (given) return close(given);
    const [ev, mo] = this.input.unavailableSlots?.length ? this.input.unavailableSlots : [eveningSlot(this.c.now, this.c.rules), morningSlot(this.c.now, this.c.rules)];
    const opts: Opt[] = [{ id: 'eve', reply: 'eve', run: () => close(ev) }];
    if (mo) opts.push({ id: 'mor', reply: 'mor', run: () => close(mo) });
    opts.push({ id: 'time', reply: 'otherTime', takes: 'time', run: d2 => close(slotFromTime(this.c.now, String(d2?.time), this.c.rules) as CallbackSlot) });
    return this.enter({ name: 'family', prompt: [{ key: 'wrong1' }], opts, listenMs: LISTEN_TIME_MS, bargeIn: true });
  }

  private toPerson(why: 'asked' | 'unclear'): Turn {
    this.stageNow = 'WANTS_HUMAN';
    this.r.handover = why;
    if (why === 'asked') { this.r.humanAsked = true; this.f.humanAsked = true; }
    const to = this.input.handoverTo;
    const role = this.c.rules.team[to]?.role;
    this.note('Transferring to ' + to + (role ? ' (' + role + ')' : '') + ' with the call so far', 'good');
    return this.end([{ key: why === 'asked' ? 'human1' : 'unclear2' }], 'transferred_to_human', 'transfer');
  }

  /* ---------- Questions and soft objections ---------- */

  private isFaq(id: string): boolean { return (FAQ_INTENTS as readonly string[]).includes(id); }

  /** the FAQ and soft objections on offer at a point: before the identity check only the FAQ that say nothing
      about the policy; objections only where a decision is pending */
  private sideOpts(p: Point): Opt[] {
    const has = (id: string): boolean => p.opts.some(o => o.id === id);
    const out: Opt[] = [];
    for (const id of FAQ_INTENTS) {
      if (has(id) || (!this.r.identityConfirmed && !IDENTITY_SAFE_FAQ.includes(id))) continue;
      out.push({ id, reply: id, run: () => this.faq(id) });
    }
    if (this.r.identityConfirmed && OBJECTION_POINTS.has(p.name)) {
      for (const id of SOFT_OBJECTIONS) if (!has(id)) out.push({ id, reply: id, run: d => this.softObjection(id, d) });
    }
    // repair of the talk itself, at every point (the identity check too: they say nothing about the policy)
    for (const id of REPAIR_INTENTS) if (!has(id)) out.push({ id, reply: id, run: () => this.repair(id) });
    return out;
  }

  /* ---------- Repair: the talk itself went wrong ---------- */

  /** Like a person on the phone: owns it briefly and asks the pending question again. Not a miss (it ends a run of
      misses, as an understood question does) and never an outcome. A complaint ("you're not listening") or a second
      repair in a row gets an empathy line first, once a call. */
  private repair(id: RepairIntent): Turn {
    const p = this.live();
    this.resetMisses();
    this.repairRun++;
    const lead: Step[] = [];
    if ((id === 'rep_notlistening' || this.repairRun >= 2) && !this.empathyUsed) {
      this.empathyUsed = true;
      lead.push({ key: id === 'rep_notlistening' ? 'empathy1' : 'empathy2' });
    }
    let steps: Step[];
    switch (id) {
      case 'rep_wait': {
        // "take your time", then a longer, silent wait; "go on" is understood meanwhile at any question
        const wait: Step[] = this.lastKey === 'repWait' && !lead.length ? [this.ack(), { key: 'repWait' }] : [...lead, { key: 'repWait' }];
        this.hold(p);
        // a repair does not spend the stage's turn budget: the customer can ask her to say it again without being handed over
        return { ...this.turn(wait, this.point!, false, false), listenMs: HOLD_MS, bargeIn: true };
      }
      case 'rep_notlistening': steps = [{ key: 'repSorry' }, ...this.backSteps(p)]; break;
      case 'rep_hello': steps = [{ key: 'repHello' }, ...this.backSteps(p)]; break;
      // "let me put it more simply" must be followed by the simpler question, not the same sentence again
      case 'rep_confused': steps = [{ key: 'repConfused' }, ...this.backSteps(p)]; break;
      case 'rep_slow': steps = [{ key: 'repSlow' }, ...this.repeatSteps(p)]; break;
      case 'rep_repeat':
        // at "Just to confirm, you don't want to renew this time?", "tell me the amount again" / "what?" goes back to
        // the offer, said again in full (the amount), with its answers on offer; a second no then closes (G1). The
        // other confirmations (sold, renewed elsewhere) are about a fact the customer gave: their question again.
        if (p.from && p.name === 'confirmNotInt') return { ...this.resume(p.from, [...lead, ...(lead.length ? [] : [this.ack()]), ...this.repeatSteps(p.from)]), bargeIn: true };
        steps = [...(lead.length ? [] : [this.ack()]), ...this.repeatSteps(p)]; break;
    }
    return { ...this.turn([...lead, ...steps], p, false, false), bargeIn: true };
  }

  /** The pending question as it was asked, for "what did you say?": the question line itself with what it is about
      (the premium, the quotes), not the lines that led to it */
  private repeatSteps(p: Point): Step[] {
    if (p.name === 'quotes') return p.prompt.filter(s => s.key === 'quote' || s.key === 'priceAsk');
    if (p.back) return p.back;
    const last = [...p.prompt].reverse().find(s => !ACKS.includes(s.key as LineKey) && s.key !== 'switched');
    return last ? [last] : this.backSteps(p);
  }

  /** waits at point p: the same answers are on offer, and "go on" brings back the pending question */
  private hold(p: Point): void {
    this.holdFrom = p;
    if (p.opts.some(o => o.id === 'go')) return;
    const go: Opt = { id: 'go', reply: 'go', hint: 'Back after asking Ria to wait: ready to go on', run: () => this.resume(p, [this.ack(), ...this.repeatSteps(p)]) };
    this.point = { ...p, opts: [...p.opts, go] };
  }

  private endHold(): void {
    if (!this.holdFrom) return;
    this.point = this.point && this.point.name === this.holdFrom.name ? this.holdFrom : this.point;
    this.holdFrom = null;
  }

  /** the answer to a FAQ, then back to the same question. An understood question is not a miss, and it ends a run
      of misses, as it would with a person. */
  private faq(id: string): Turn {
    const p = this.live();
    this.resetMisses();
    const t = this.turn([this.ack(), this.answer(id), ...this.backSteps(p)], p, false, false);
    // the answer is not the disclosure: the customer may talk over it even at the opening
    return { ...t, bargeIn: true };
  }

  /** the line that answers a FAQ: with this policy's own figure when the policy has it */
  private answer(id: string): Step {
    const p = this.c.policy;
    switch (id) {
      case 'faq_who': return { key: 'faqWho' };
      case 'faq_number': return { key: 'faqNumber' };
      case 'faq_fraud': return { key: 'faqFraud' };
      case 'faq_idv': return { key: p.idv != null && p.idv > 0 ? 'faqIdv' : 'faqIdvNone' };
      case 'faq_ncb': return { key: p.ncb > 0 ? 'faqNcb' : 'faqNcbNone' };
      case 'faq_claim_ncb': return { key: 'faqClaimNcb' };
      case 'faq_price_up': return { key: p.last != null && p.last > 0 ? 'faqPriceUp' : 'faqPriceUpNone' };
      case 'faq_cover': return { key: 'faqCover' };
      case 'faq_addons': return { key: 'faqAddons' };
      case 'faq_pay': return { key: 'faqPay' };
      case 'faq_docs': return { key: 'faqDocs' };
      case 'faq_link': return { key: 'faqLink' };
      case 'faq_lapse': return { key: 'faqLapse' };
      case 'faq_switch': return { key: 'faqSwitch' };
      default: throw new Error('No answer for "' + id + '"');
    }
  }

  /** what brings the call back to the point's question */
  private backSteps(p: Point): Step[] {
    if (p.back) return p.back;
    const k = BACK[p.name];
    if (k) return [{ key: k }];
    // a point without its own line asks its question again
    return p.prompt.slice(-1);
  }

  /** Soft objections: not a no. Ria acknowledges, says what matters (the end date for "later"), and moves to a
      clear next step: the details by message and a time to call back, or the quotes to compare. */
  private softObjection(id: string, d?: IntentData): Turn {
    const p = this.live();
    const callback = (line: LineKey, details: boolean): Turn => {
      this.stageNow = 'CALL_BACK_LATER';
      if (details) this.r.detailsRequested = true;
      const known: Step[] = [this.ack(), { key: line }];
      return this.askCallback([...known, { key: 'whenBack' }], d, known);
    };
    switch (id) {
      case 'think':
        // after the quotes, the same as "send me the details"
        if (p.name === 'quotes') { this.r.detailsRequested = true; this.stageNow = 'CALL_BACK_LATER'; return this.askCallback([{ key: 'sendDetails' }], d, () => [this.ack()]); }
        return callback('objThink', true);
      case 'ask_family': return callback('objFamily', true);
      case 'salary': return callback('objSalary', false);
      case 'lastdate': return callback('objLastDate', false);
      case 'dealer': {
        const qs = this.c.policy.quotes;
        // cheaper elsewhere: Ria's own alternatives first, when she has them and has not read them yet
        if (qs && qs.length >= 2 && p.name !== 'quotes' && p.name !== 'quoteOk') return this.price([this.ack(), { key: 'objDealerQuotes' }]);
        this.stageNow = 'PRICE_OBJECTION';
        this.r.objection = true;
        return this.compareAsk([this.ack(), { key: 'objCompare' }]);
      }
      case 'agent': return this.compareAsk([this.ack(), { key: 'objAgent' }]);
      default: throw new Error('No objection "' + id + '"');
    }
  }

  /** offers the renewal details by message to compare; no closes politely */
  private compareAsk(prompt: Step[]): Turn {
    return this.enter({ name: 'compareAsk', prompt, listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'yes', reply: 'yesSend', hint: 'Wants the renewal details by message to compare', run: d => {
        this.r.detailsRequested = true;
        this.stageNow = 'CALL_BACK_LATER';
        const known: Step[] = [this.ack(), { key: 'compareYes' }];
        return this.askCallback([...known, { key: 'whenBack' }], d, known);
      } },
      { id: 'no', reply: 'noThanks', hint: 'Does not want the details', run: () => this.notInterested() },
    ] });
  }

  /** the next acknowledgement: the three in turn, so the same one is never said twice in a row */
  private ack(): Step { return { key: ACKS[this.ackN++ % ACKS.length] }; }

  private resetMisses(): void { this.unclearN = 0; this.askN = 0; this.silenceN = 0; }

  /** the second answer in the same words, applied: kept with the call's answers */
  private alsoHeard(o: Opt): void {
    this.r.intents.push(replyLabel(this.enPack, o.reply, o.vars ? o.vars(this.enPack) : {}));
  }

  /* ---------- Answers available everywhere ---------- */
  private globals(p: Point): Opt[] {
    const g: Opt[] = [];
    const has = (id: string): boolean => p.opts.some(o => o.id === id);
    if (!has('human')) g.push({ id: 'human', reply: 'human', run: () => this.toPerson('asked') });
    if (!has('dnc')) g.push({ id: 'dnc', reply: 'dnc', run: () => this.doNotCall() });
    /* any-time handlers (RR-254): each answers and comes back to the question of this point.
       "are you a robot?" before the identity check is the opening's own answer, asked once */
    if (this.r.identityConfirmed && !has('robot')) g.push({ id: 'robot', reply: 'robot', run: () => this.aside([{ key: 'aiAgain' }]) });
    if (this.r.identityConfirmed && !this.r.quote && !has('priceq') && !['quotes', 'quoteOk', 'family'].includes(p.name) && this.c.policy.renewal > 0) {
      g.push({ id: 'priceq', reply: 'priceq', run: () => this.aside([{ key: 'offer2Premium' }]) });
    }
    if (this.r.identityConfirmed && !has('later') && !has('busy') && !has('details') && !TIME_POINTS.has(p.name)
      && !['sold', 'confirmSold', 'confirmNotInt', 'confirmElsewhere', 'advisorAsk'].includes(p.name)) {
      g.push({ id: 'later', reply: 'later', run: d => { this.remember('objection', 'busy'); return this.later(d); } });
    }
    if (!has('hold') && !has('rep_wait')) g.push({ id: 'hold', reply: 'hold', run: () => this.holdOn() });
    if (!has('angry')) g.push({ id: 'angry', reply: 'angry', run: () => this.aside([{ key: 'sorry' }]) });
    if (!has('offtopic')) g.push({ id: 'offtopic', reply: 'offtopic', run: () => this.aside([{ key: 'offTopic' }]) });
    if (!has('question')) g.push({ id: 'question', reply: 'question', run: () => this.aside([{ key: 'defer' }]) });
    if (!has('trust') && !has('faq_fraud')) g.push({ id: 'trust', reply: 'trust', run: () => { this.remember('objection', 'trust'); return this.aside([{ key: 'trust' }]); } });
    if (YES_NO.has(p.name) && !has('unsure')) g.push({ id: 'unsure', reply: 'unsure', run: () => this.clarifyOnce() });
    for (const l of this.allowed) {
      if (l === this.lang) continue;
      const target = getPack(l);
      g.push({ id: 'lang:' + l, reply: 'lang', takes: 'language', hint: 'Asks Ria to speak ' + target.meta.name,
        vars: (pack: LangPack) => ({ language: pack.words.languageNames[l] ?? target.meta.name }),
        run: () => this.switchTo(l) });
    }
    g.push(...this.sideOpts(p));
    return g;
  }

  /** a handler's answer, then the question of the same point again; the answers on offer stay the same */
  private aside(lines: Step[]): Turn {
    const p = this.live();
    const back = p.ask ?? p.back ?? p.prompt.slice(-1);
    return this.turn([...lines, ...back], p);
  }

  /** the customer asked her to hold on: she says so and waits. Unlike a repair ("rep_wait"), this still
      counts a following silence toward ending the call */
  private holdOn(): Turn {
    const p = this.live();
    return this.turn([{ key: 'holdOn' }], { ...p, listenMs: Math.max(p.listenMs, HOLD_MS) });
  }

  /** "dekhte hain" to a yes-or-no question: asked once whether it is a yes or a no; nothing is filled (RR-258) */
  private clarifyOnce(): Turn {
    const p = this.live();
    this.unsureN++;
    if (this.unsureN > 1) {
      this.unclearN++;
      if (this.unclearN > 1) return this.toPerson('unclear');
      return this.turn([{ key: 'unclear1' }], p);
    }
    return this.turn([{ key: 'clarify' }], p);
  }

  private switchTo(l: LangCode): Turn {
    const p = this.live();
    if (!this.doSetLang(l, 'asked')) return this.doUnclear();
    // the same question again, in the new language
    return this.enter({ ...p, opts: p.opts.filter(o => !o.id.startsWith('lang:') && o.id !== 'human' && o.id !== 'dnc' && !isSideIntent(o.id) && !this.addedAnytime(o.id)) }, true);
  }

  /** an any-time handler globals() added, rather than an answer of the point itself (the offer's own "later") */
  private addedAnytime(id: string): boolean {
    return ['robot', 'priceq', 'later', 'hold', 'angry', 'offtopic', 'question', 'trust', 'unsure'].includes(id)
      && !this.basePoint?.opts.some(o => o.id === id);
  }

  /* ---------- Turns ---------- */
  private enter(p: Point, again = false): Turn {
    const point: Point = { ...p, opts: [...p.opts] };
    if (!(again && this.basePoint?.name === p.name)) this.basePoint = { ...p, opts: [...p.opts] };
    point.opts.push(...this.globals(point));
    if (!again || this.point?.name !== point.name) { this.unclearN = 0; this.askN = 0; this.silenceN = 0; this.unsureN = 0; }
    this.point = point;
    return this.turn(point.prompt, point);
  }

  /** Every turn Ria takes while the call is live counts against its stage's limit (RR-254).
      A FAQ or a repair (`budget` false) does not: those come back to the same question, and a customer
      may ask several without being handed to a person. Any-time handlers and the point's own answers do. */
  private turn(steps: Step[], p: Point, silent = false, budget = true): Turn {
    const st = stageOfPoint(p.name);
    if (st !== this.planStage) { this.planStage = st; this.planTurns = 0; }
    if (budget) this.planTurns++;
    if (budget && this.planTurns > STAGES[st].maxTurns) {
      this.note('Turn limit of the ' + st + ' stage reached (' + STAGES[st].maxTurns + ')', 'warn');
      if (silent) return this.end([{ key: 'silenceEnd' }], this.customerSpoke ? 'call_failed' : 'no_answer_voicemail');
      return this.toPerson('unclear');
    }
    return { say: this.say(this.bridged(steps)), expect: p.opts.map(o => this.option(o)), listenMs: p.listenMs, bargeIn: p.bargeIn };
  }

  /** steps with the switched line first when the call just changed language */
  private bridged(steps: Step[]): Step[] {
    // the bridge goes first, unless the turn repeats the opening: the AI disclosure must stay the first thing
    // said in the new language, and the greeting itself already shows the switch
    // the bridge ("Sure, let's continue in English.") is itself the acknowledgement: no "Sure." straight after it
    const rest = this.bridge && ACKS.includes(steps[0]?.key as LineKey) ? steps.slice(1) : steps;
    const out = this.bridge && steps[0]?.key !== 'open1' ? [{ key: 'switched' as const }, ...rest] : steps;
    this.bridge = false;
    this.switchedNow = false;
    return out;
  }

  /** a turn at the same point that starts with lines already said */
  private turnSaid(said: SpokenLine[], steps: Step[], p: Point): Turn {
    return { say: [...said, ...this.say(steps)], expect: p.opts.map(o => this.option(o)), listenMs: p.listenMs, bargeIn: true };
  }

  private end(steps: Step[], outcome: CallOutcomeCode, hangup: 'ria' | 'transfer' = 'ria', bargeIn = true): Turn {
    // a closing turn goes straight to goodbye: "let's continue in Hindi" just before hanging up would sound odd
    this.bridge = false;
    this.switchedNow = false;
    const say = this.say(steps);
    this.done = { outcome, hangup };
    this.point = null;
    return { say, expect: [], end: { outcome, hangup }, listenMs: 0, bargeIn };
  }

  private option(o: Opt): IntentOption {
    const metaId = o.id.startsWith('lang:') ? 'lang' : /^slot\d+$/.test(o.id) ? 'time' : /^ins/.test(o.id) && o.id !== 'insother' ? 'insother' : o.id;
    const meta = INTENT_META[metaId] ?? { hint: o.id, examples: [] };
    const label = replyLabel(this.enPack, o.reply, o.vars ? o.vars(this.enPack) : {});
    const examples = /^slot\d+$/.test(o.id) ? [label, label.split(',')[0]] : /^ins/.test(o.id) && o.id !== 'insother' ? [label, label.replace(/^With /, '')] : meta.examples;
    const out: IntentOption = { id: o.id, label, hint: o.hint ?? meta.hint, examples: [...examples] };
    if (o.takes) out.takes = o.takes;
    return out;
  }

  private heard(o: Opt, data?: IntentData): void {
    const label = replyLabel(this.enPack, o.reply, o.vars ? o.vars(this.enPack) : {});
    const text = data?.text ?? (o.takes === 'time' && data?.time ? String(data.time) : replyText(this.pack, o.reply, o.vars ? o.vars(this.pack) : {}));
    this.log.push({ t: 'line', who: 'cust', text, heard: label, lang: this.lang, intent: o.id });
    this.r.intents.push(label);
    this.customerSpoke = true;
    this.silenceN = 0;
  }

  private render(pack: LangPack, s: Step): SpokenLine {
    return s.key === 'offer2' ? renderOffer2(pack, this.c)
      : s.key === 'quote' ? renderQuote(pack, this.c, s.args!.quote!, s.args!.quoteIndex ?? 0)
      : renderLine(pack, s.key, this.c, s.args);
  }

  private say(steps: Step[]): SpokenLine[] {
    const out: SpokenLine[] = [];
    const said: Step[] = [];
    for (let s of steps) {
      const key = s.key;
      const info = key === 'offer2' ? LINES.offer2Premium : LINES[key];
      const first = this.spoken === 0;
      if (first && key !== 'open1' && key !== 'voicemail') { this.breach('The first sentence must say Ria is an AI assistant (tried "' + key + '")'); continue; }
      // the recording notice is the first sentence of open2, before the name in the same line
      if (key === 'open2') this.f.rec = true;
      if (info.personal && !this.f.rec) { this.breach('Personal detail before the recording notice ("' + key + '")'); continue; }
      if (info.detail && !this.r.identityConfirmed) { this.breach('Policy detail before the identity check ("' + key + '")'); continue; }
      let line: SpokenLine;
      try {
        const gap = this.missingValue(s);
        if (gap) throw new Error('no ' + gap + ' in the call data');
        line = this.render(this.pack, s);
        // a value that is missing from the call data shows up as these words: never said aloud
        if (/\b(undefined|NaN|null)\b/.test(line.text)) throw new Error('a value is missing');
      } catch (e) {
        // a template with a missing value is never said half filled: the safe line goes instead (RR-266)
        this.breach('Line "' + key + '" could not be filled (' + (e as Error).message + '); the safe line was said instead');
        if (first) continue;
        line = renderLine(this.pack, 'defer', this.c);
        s = { key: 'defer' };
      }
      if (first) this.f.ai = true;
      this.spoken++;
      this.log.push({ t: 'line', who: 'agent', text: line.text, lang: line.lang, key: line.key });
      out.push(line);
      said.push(s);
      this.lastKey = s.key;
    }
    this.lastSaid = said;
    return out;
  }

  /** the call-data value a line needs and does not have, if any */
  private missingValue(s: Step): string | null {
    const ok = (n: unknown): boolean => typeof n === 'number' && Number.isFinite(n) && n > 0;
    const p = this.c.policy;
    if ((s.key === 'offer2' || s.key === 'offer2Premium') && !ok(p.renewal)) return 'renewal premium';
    if ((s.key === 'quote' || s.key === 'quoteChosen') && !ok(s.args?.quote?.premium)) return 'quote premium';
    if (s.key === 'offer1' && (!p.last4 || !p.expiry || !p.ins)) return 'registration, end date or insurer';
    return null;
  }

  private breach(text: string): void { this.breaches.push(text); this.note('Line withheld: ' + text, 'warn'); }
  private note(text: string, kind?: 'good' | 'warn'): void { this.log.push(kind ? { t: 'note', text, kind } : { t: 'note', text }); }
  private live(): Point {
    if (this.done) throw new Error('The call has ended');
    if (!this.point) throw new Error('The call has not started');
    return this.point;
  }
}

export const createDialogue: CreateDialogue = (input: DialogueInput) => new ScriptDialogue(input);
export type { ScriptDialogue };

/** a reply at the offer that only names a channel for the link ("SMS please", "WhatsApp pe bhej do"), with no "no" in it */
export function offerChannel(heard: string): 'wa' | 'sms' | null {
  const t = String(heard || '').toLowerCase();
  if (/\b(no|not|don'?t|nahi|nahin|mat|na)\b|नहीं|नही|मत/u.test(t)) return null;
  if (/\bsms\b|\btext\b|\bmessage\b|एसएमएस|मैसेज/u.test(t)) return 'sms';
  if (/whats\s?app|व्हाट्स|वॉट्स|वाट्स/u.test(t)) return 'wa';
  return null;
}
