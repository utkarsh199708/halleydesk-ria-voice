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
import { INTENT_META } from './intents.js';
import { SlotMemory, type SlotFill, type SlotName } from './slots.js';
import { STAGES, stageOfPoint, type ConversationStage } from './stages.js';

/** how long Ria waits for an answer before treating it as silence */
export const LISTEN_MS = 7000;
/** a little longer when the customer has to think of a time */
export const LISTEN_TIME_MS = 10000;
/** how long Ria waits after the customer asked her to hold on */
export const HOLD_MS = 20000;
/** the questions that want a yes or a no: an unsure answer there gets one clarifying question (RR-258) */
const YES_NO = new Set(['goAhead', 'offer', 'advisorAsk', 'sold', 'callbackConfirm']);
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
  /** the question said again after a handler answered a side question; the last prompt line by default */
  ask?: Step[];
}
/** one call into the engine from outside, kept so a copy of the conversation can be rebuilt for peek() */
type Op =
  | { op: 'start' }
  | { op: 'handle'; id: string; data?: IntentData }
  | { op: 'unclear'; heard?: string }
  | { op: 'silence' }
  | { op: 'voicemail' }
  | { op: 'hangup' }
  | { op: 'setLang'; lang: LangCode };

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
};

class ScriptDialogue implements Dialogue {
  lang: LangCode;
  private pack: LangPack;
  private readonly enPack: LangPack;
  private readonly c: LineCtx;
  private readonly allowed: LangCode[];
  private readonly log: TranscriptItem[] = [];
  private readonly f: CallFlags;
  private readonly breaches: string[] = [];
  private point: Point | null = null;
  /** the point as its step defined it, before the any-time handlers were added */
  private basePoint: Point | null = null;
  private stageNow: Stage = 'dialing';
  private spoken = 0;
  private unclearN = 0;
  private silenceN = 0;
  private customerSpoke = false;
  private done: { outcome: CallOutcomeCode; hangup: 'ria' | 'customer' | 'transfer' } | null = null;
  private readonly langsUsed: LangCode[] = [];
  private readonly history: Op[] = [];
  /** the steps of the lines said in the latest turn, to render them again in English */
  private lastSaid: Step[] = [];
  /** what the call has learned, by slot, with the customer turn it came in (RR-257, RR-259) */
  private readonly mem = new SlotMemory();
  /** customer turns so far (answers, unclear answers and silences) */
  private turnNo = 0;
  /** the conversation stage of the latest turn and how many turns Ria has taken in it (RR-254) */
  private planStage: ConversationStage | null = null;
  private planTurns = 0;
  private unsureN = 0;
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

  /** the stage as the voice-agent specification names it (RR-254) */
  get conversationStage(): ConversationStage { return this.done || !this.point ? 'CLOSE' : stageOfPoint(this.point.name); }

  /** every slot filled so far, with the customer turn it came in */
  slots(): Partial<Record<SlotName, SlotFill>> { return this.mem.all(); }

  /** slot values that were refused, with the reason */
  rejectedSlots(): Array<{ name: string; value: unknown; error: string; turn: number }> { return this.mem.rejected.map(r => ({ ...r })); }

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

  setLang(lang: LangCode): boolean {
    const ok = this.doSetLang(lang);
    this.history.push({ op: 'setLang', lang });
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
    return this.lastSaid.map(s => this.render(this.enPack, s));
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
        case 'setLang': r.setLang(h.lang); break;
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
    this.heard(opt, data);
    return opt.run(data);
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
    const p = this.live();
    if (heard) this.log.push({ t: 'line', who: 'cust', text: heard, heard: 'Not understood', lang: this.lang });
    this.turnNo++;
    // something was said, even if it matched nothing: a later silence is a dropped call, not a missed one
    this.customerSpoke = true;
    this.silenceN = 0;
    this.unclearN++;
    if (this.unclearN === 1) return this.turn([{ key: 'unclear1' }], p);
    this.note('Not understood twice: handing over to a person', 'warn');
    return this.toPerson('unclear');
  }

  private doSilence(): Turn {
    const p = this.live();
    this.turnNo++;
    this.silenceN++;
    if (this.silenceN <= 2) return this.turn([{ key: 'silence1' }], p, true);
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

  private doSetLang(lang: LangCode): boolean {
    const l = String(lang).toLowerCase();
    if (!this.allowed.includes(l) || !hasPack(l)) return false;
    if (l === this.lang) return true;
    this.lang = l;
    this.remember('language', l);
    this.pack = getPack(l);
    if (!this.langsUsed.includes(l)) this.langsUsed.push(l);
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
      { id: 'me', reply: 'me', run: () => this.confirmed() },
      { id: 'family', reply: 'family', vars: () => ({ first: this.c.policy.first }), run: d => this.family(d) },
      { id: 'wrongnum', reply: 'wrongnum', run: () => { this.remember('identity', 'wrong_number'); this.stageNow = 'WRONG_PERSON_UNAVAILABLE'; return this.end([{ key: 'wrongNum' }], 'wrong_person'); } },
    ];
    // asked again after the answer, it is answered again: the disclosure is truthful every time (RR-269)
    if (withRobot) o.push({ id: 'robot', reply: 'robot', run: () => this.enter({ name: 'identityAgain', prompt: [{ key: 'robot' }], opts: this.identityOpts(true), listenMs: LISTEN_MS, bargeIn: true }) });
    return o;
  }

  private confirmed(): Turn {
    this.r.identityConfirmed = true; this.f.id = true;
    this.remember('identity', 'confirmed');
    const line: LineKey = this.input.reason === 'callback' ? 'confirmedCallback' : 'confirmed';
    return this.enter({ name: 'goAhead', prompt: [{ key: line }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'go', reply: 'go', run: () => { this.remember('has_minute', 'yes'); return this.offer(); } },
      { id: 'busy', reply: 'busy', run: d => { this.remember('has_minute', 'no'); this.remember('objection', 'busy'); return this.later(d); } },
    ] });
  }

  private offer(): Turn {
    this.stageNow = 'RENEWAL_OFFER';
    return this.enter({ name: 'offer', prompt: [{ key: 'offer1' }, { key: 'offer2' }], ask: [{ key: 'offer2Ask' }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'renew', reply: 'renew', run: d => { this.channelIn(d?.text); return this.renew(); } },
      { id: 'price', reply: 'price', run: () => { this.remember('objection', 'price'); return this.price(); } },
      { id: 'later', reply: 'later', run: d => this.later(d) },
      { id: 'elsewhere', reply: 'elsewhere', run: () => { this.remember('objection', 'already_renewed'); return this.elsewhere(); } },
      { id: 'sold', reply: 'sold', run: () => { this.remember('objection', 'sold'); return this.sold(); } },
      { id: 'notint', reply: 'notint', run: () => this.notInterested() },
    ] });
  }

  private renew(): Turn {
    this.stageNow = 'RENEW_NOW';
    this.r.quote = null;
    this.remember('wants_renewal', 'yes');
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

  private link(channel: Channel): Turn {
    const ch: Channel = channel === 'whatsapp' && !this.c.policy.wa ? 'sms' : channel;
    if (!this.c.policy.wa) this.note('No WhatsApp consent on file: link goes by SMS.', 'warn');
    this.r.channel = ch;
    this.remember('channel', ch);
    const q = this.r.quote;
    this.note('Payment link requested for ' + (q ? 'option ' + q.id.replace(/^Q/, '') : 'the renewal') + ' by ' + (ch === 'sms' ? 'SMS' : 'WhatsApp'), 'good');
    return this.end([{ key: 'linkDone' }], q ? 'alternative_quote_chosen' : 'renewal_agreed');
  }

  private price(): Turn {
    this.stageNow = 'PRICE_OBJECTION';
    this.r.objection = true;
    const qs = this.c.policy.quotes;
    // no quotes supplied with the call data: Ria has nothing to read and offers an advisor instead
    if (!qs || qs.length < 2) return this.discount();
    return this.enter({ name: 'quotes', listenMs: LISTEN_MS, bargeIn: true,
      prompt: [{ key: 'price1' }, { key: 'quote', args: { quote: qs[0], quoteIndex: 0 } }, { key: 'quote', args: { quote: qs[1], quoteIndex: 1 } }, { key: 'priceAsk' }],
      opts: [
        { id: 'q1', reply: 'q1', run: () => this.pickQuote(0) },
        { id: 'q2', reply: 'q2', run: () => this.pickQuote(1) },
        { id: 'details', reply: 'details', run: () => { this.r.detailsRequested = true; return this.askCallback('sendDetails'); } },
        { id: 'discount', reply: 'discount', run: () => this.discount() },
        { id: 'notint', reply: 'notint', run: () => this.notInterested() },
      ] });
  }

  private pickQuote(i: number): Turn {
    const q = this.c.policy.quotes[i];
    this.r.quote = q;
    this.remember('wants_renewal', 'yes');
    this.remember('quote', i + 1);
    this.r.quoteConfirmed = false;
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

  /** a callback; a time said in the same answer ("busy, call me at 6") is not asked for again (RR-259) */
  private later(data?: IntentData): Turn {
    this.stageNow = 'CALL_BACK_LATER';
    const given = data?.time ? slotFromTime(this.c.now, String(data.time), this.c.rules) : null;
    if (given) { this.pickSlot(given); return this.confirmCallback(given); }
    return this.askCallback('later1');
  }

  private pickSlot(s: CallbackSlot): void {
    this.r.slot = s;
    this.remember('callback_time', s.at);
  }

  /** asks for a callback time, repeats it back, confirms */
  private askCallback(line: LineKey): Turn {
    return this.askSlot('callbackTime', line, s => this.confirmCallback(s));
  }

  private confirmCallback(slot: CallbackSlot): Turn {
    return this.enter({ name: 'callbackConfirm', prompt: [{ key: 'laterConfirm', args: { slot } }], listenMs: LISTEN_MS, bargeIn: true, opts: [
      { id: 'right', reply: 'right', run: () => { this.r.slotConfirmed = true; return this.end([{ key: 'laterClose' }], 'callback_requested'); } },
      { id: 'no', reply: 'notRight', hint: 'The time Ria repeated is not right; wants another time', run: d => {
        const corrected = d?.time ? slotFromTime(this.c.now, String(d.time), this.c.rules) : null;
        if (corrected) { this.pickSlot(corrected); this.r.slotConfirmed = false; return this.confirmCallback(corrected); }
        this.r.slot = null; this.r.slotConfirmed = false;
        this.mem.clear('callback_time');
        return this.askCallback('later1');
      } },
    ] });
  }

  /** offers the callback slots and any other time inside calling hours */
  private askSlot(name: string, line: LineKey, then: (s: CallbackSlot) => Turn): Turn {
    const pick = (s: CallbackSlot): Turn => { this.pickSlot(s); return then(s); };
    const opts: Opt[] = this.input.slots.map((s, i) => ({
      id: 'slot' + i, reply: 'slot' as const, hint: 'Chooses ' + this.enPack.grammar.slotLabel(s, this.c.now),
      vars: (pack: LangPack) => ({ slot: pack.grammar.slotLabel(s, this.c.now) }), takes: 'callback_slot' as const, run: () => pick(s),
    }));
    opts.push({ id: 'time', reply: 'otherTime', takes: 'time', run: d => pick(slotFromTime(this.c.now, String(d?.time), this.c.rules) as CallbackSlot) });
    return this.enter({ name, prompt: [{ key: line }], ask: [{ key: 'askTime' }], opts, listenMs: LISTEN_TIME_MS, bargeIn: true });
  }

  private elsewhere(): Turn {
    this.stageNow = 'ALREADY_RENEWED';
    const others = Object.keys(this.c.rules.insurers).filter(k => k !== this.c.policy.ins);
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

  private notInterested(): Turn {
    this.stageNow = 'NOT_INTERESTED';
    this.remember('wants_renewal', 'no');
    if (!this.mem.has('objection')) this.remember('objection', 'not_interested');
    return this.end([{ key: 'notInt' }], 'not_interested');
  }

  private doNotCall(): Turn {
    this.stageNow = 'NOT_INTERESTED';
    this.r.doNotCall = true;
    this.remember('do_not_call', 'yes');
    return this.end([{ key: 'dnc' }], 'do_not_call_requested');
  }

  private family(data?: IntentData): Turn {
    this.stageNow = 'WRONG_PERSON_UNAVAILABLE';
    this.remember('identity', 'family');
    this.note('Identity not confirmed: no policy details will be shared.', 'warn');
    const [ev, mo] = this.input.unavailableSlots?.length ? this.input.unavailableSlots : [eveningSlot(this.c.now, this.c.rules), morningSlot(this.c.now, this.c.rules)];
    const close = (s: CallbackSlot): Turn => { this.pickSlot(s); return this.end([{ key: 'unavailClose', args: { slot: s } }], 'person_unavailable'); };
    // "he is out, call after 7": the time is already given, so it is not asked for (RR-259)
    const given = data?.time ? slotFromTime(this.c.now, String(data.time), this.c.rules) : null;
    if (given) return close(given);
    const opts: Opt[] = [{ id: 'eve', reply: 'eve', run: () => close(ev) }];
    if (mo) opts.push({ id: 'mor', reply: 'mor', run: () => close(mo) });
    opts.push({ id: 'time', reply: 'otherTime', takes: 'time', run: d => close(slotFromTime(this.c.now, String(d?.time), this.c.rules) as CallbackSlot) });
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

  /* ---------- Answers available everywhere ---------- */
  private globals(p: Point): Opt[] {
    const g: Opt[] = [];
    const has = (id: string): boolean => p.opts.some(o => o.id === id);
    if (!has('human')) g.push({ id: 'human', reply: 'human', run: () => this.toPerson('asked') });
    if (!has('dnc')) g.push({ id: 'dnc', reply: 'dnc', run: () => this.doNotCall() });
    /* any-time handlers (RR-254): each answers and comes back to the question of this point */
    if (!has('robot')) g.push({ id: 'robot', reply: 'robot', run: () => this.aside([{ key: 'aiAgain' }]) });
    if (this.r.identityConfirmed && !this.r.quote && !has('priceq') && !['quotes', 'quoteOk', 'family'].includes(p.name) && this.c.policy.renewal > 0) {
      g.push({ id: 'priceq', reply: 'priceq', run: () => this.aside([{ key: 'offer2Premium' }]) });
    }
    if (this.r.identityConfirmed && !has('later') && !has('busy') && !has('details') && !TIME_POINTS.has(p.name)) {
      g.push({ id: 'later', reply: 'later', run: d => { this.remember('objection', 'busy'); return this.later(d); } });
    }
    g.push({ id: 'hold', reply: 'hold', run: () => this.holdOn() });
    g.push({ id: 'angry', reply: 'angry', run: () => this.aside([{ key: 'sorry' }]) });
    g.push({ id: 'offtopic', reply: 'offtopic', run: () => this.aside([{ key: 'offTopic' }]) });
    g.push({ id: 'question', reply: 'question', run: () => this.aside([{ key: 'defer' }]) });
    g.push({ id: 'trust', reply: 'trust', run: () => { this.remember('objection', 'trust'); return this.aside([{ key: 'trust' }]); } });
    if (YES_NO.has(p.name)) g.push({ id: 'unsure', reply: 'unsure', run: () => this.unsure() });
    for (const l of this.allowed) {
      if (l === this.lang) continue;
      const target = getPack(l);
      g.push({ id: 'lang:' + l, reply: 'lang', takes: 'language', hint: 'Asks Ria to speak ' + target.meta.name,
        vars: (pack: LangPack) => ({ language: pack.words.languageNames[l] ?? target.meta.name }),
        run: () => this.switchTo(l) });
    }
    return g;
  }

  private switchTo(l: LangCode): Turn {
    const p = this.live();
    if (!this.doSetLang(l)) return this.doUnclear();
    // the same question again, in the new language
    return this.enter({ ...p, opts: p.opts.filter(o => !this.isGlobal(o.id)) }, true);
  }

  /** options globals() adds; a point re-entered gets them fresh */
  private isGlobal(id: string): boolean {
    return id.startsWith('lang:') || ['human', 'dnc', 'robot', 'priceq', 'later', 'hold', 'angry', 'offtopic', 'question', 'trust', 'unsure'].includes(id)
      && !this.basePoint?.opts.some(o => o.id === id);
  }

  /** a handler's answer, then the question of the same point again; the answers on offer stay the same */
  private aside(lines: Step[], ask?: Step[]): Turn {
    const p = this.live();
    return this.turn([...lines, ...(ask ?? p.ask ?? p.prompt.slice(-1))], p);
  }

  private holdOn(): Turn {
    const p = this.live();
    return this.turn([{ key: 'holdOn' }], { ...p, listenMs: Math.max(p.listenMs, HOLD_MS) });
  }

  /** "dekhte hain" to a yes-or-no question: asked once whether it is a yes or a no; nothing is filled (RR-258) */
  private unsure(): Turn {
    const p = this.live();
    this.unsureN++;
    if (this.unsureN > 1) { this.unclearN++; if (this.unclearN > 1) return this.toPerson('unclear'); return this.turn([{ key: 'unclear1' }], p); }
    return this.turn([{ key: 'clarify' }], p);
  }

  private remember(name: SlotName, value: string | number): void { this.mem.set(name, value, this.turnNo); }

  /** "yes, send it on WhatsApp": a channel named with the answer is kept. The channel question is still
      asked, because the same line tells the customer never to share card details, OTP or passwords. */
  private channelIn(text?: string): void {
    if (!text) return;
    const t = text.toLowerCase();
    if (/\b(sms|text message|एसएमएस)\b/u.test(t)) this.remember('channel', 'sms');
    else if (/whats ?app|whatsap|watsap|व्हाट्सएप|व्हाट्सऐप|வாட்ஸ்அப்/u.test(t)) this.remember('channel', 'whatsapp');
  }

  /* ---------- Turns ---------- */
  private enter(p: Point, again = false): Turn {
    const point: Point = { ...p, opts: [...p.opts] };
    this.basePoint = again && this.basePoint?.name === p.name ? this.basePoint : p;
    point.opts.push(...this.globals(point));
    if (!again || this.point?.name !== point.name) { this.unclearN = 0; this.silenceN = 0; this.unsureN = 0; }
    this.point = point;
    return this.turn(point.prompt, point);
  }

  /** Every turn Ria takes while the call is live counts against its stage's limit (RR-254). Past the limit
      the conversation is not going anywhere: a person takes over, or a silent call ends. */
  private turn(steps: Step[], p: Point, silent = false): Turn {
    const st = stageOfPoint(p.name);
    if (st !== this.planStage) { this.planStage = st; this.planTurns = 0; }
    this.planTurns++;
    if (this.planTurns > STAGES[st].maxTurns) {
      this.note('Turn limit of the ' + st + ' stage reached (' + STAGES[st].maxTurns + ')', 'warn');
      if (silent) return this.end([{ key: 'silenceEnd' }], this.customerSpoke ? 'call_failed' : 'no_answer_voicemail');
      return this.toPerson('unclear');
    }
    return { say: this.say(steps), expect: p.opts.map(o => this.option(o)), listenMs: p.listenMs, bargeIn: p.bargeIn };
  }

  private end(steps: Step[], outcome: CallOutcomeCode, hangup: 'ria' | 'transfer' = 'ria', bargeIn = true): Turn {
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
