/* Rendering script lines, customer replies and messages from a pack. */
import type { SpokenLine, LangCode } from '../kernel.js';
import type { CallbackSlot, Policy, Quote, Rules } from '../types.js';
import { daysUntil, istParts } from '../time.js';
import { fmtShort, grp } from '../format.js';
import { digits, fill, fillSpoken, LINES, type LangPack, type LineKey, type MessageKey, type ReplyKey, type Var, type Vars } from './pack.js';

/** what a line may need besides the customer: one quote, one slot */
export interface LineArgs { quote?: Quote; quoteIndex?: number; slot?: CallbackSlot }
export interface LineCtx { policy: Policy; rules: Rules; now: Date }

export function agentName(rules: Rules, lang: LangCode): string {
  return rules.agentNameByLang?.[lang] ?? rules.agentName;
}
export function insurerName(rules: Rules, key: string): string { return rules.insurers[key] ?? key; }

/** the values every line of this customer can use. With a spoken form (pack.speech) each value carries both:
    its text for the transcript and its spoken form for the voice. */
export function lineVars(pack: LangPack, c: LineCtx, args: LineArgs = {}): Vars {
  const shown = writtenVars(pack, c, args);
  const sp = pack.speech;
  if (!sp) return shown;
  const spoken = spokenVars(pack, c, args, shown);
  const out: Vars = {};
  for (const [k, v] of Object.entries(shown)) {
    const text = typeof v === 'object' ? v.text : String(v);
    const said = spoken[k] ?? v;
    out[k] = { text, speak: typeof said === 'object' ? said.speak : String(said) };
  }
  return out;
}

function writtenVars(pack: LangPack, c: LineCtx, args: LineArgs): Vars {
  const p = c.policy, w = pack.words, g = pack.grammar;
  const h = istParts(c.now).h;
  const left = daysUntil(c.now, p.expiry);
  const vars: Vars = {
    greeting: h < 12 ? w.greeting.morning : h < 17 ? w.greeting.afternoon : w.greeting.evening,
    agent: agentName(c.rules, pack.meta.code),
    broker: c.rules.brokerName,
    customer: g.customerName(p),
    vehicle: g.vehicle(p.vtype),
    insurer: insurerName(c.rules, p.ins),
    due: left <= 0 ? w.due.today : left === 1 ? w.due.tomorrow : fill(w.due.days, { n: left }).text,
    reg_last4: digits(p.last4),
    premium: g.money(p.renewal),
    ncb: p.ncb,
  };
  // values a policy may not have: a line that needs one is said only when it is there (the script picks another)
  if (p.idv != null && p.idv > 0) vars.idv = g.money(p.idv);
  if (p.last != null && p.last > 0) vars.last_premium = g.money(p.last);
  if (args.quote) {
    const qi = args.quoteIndex ?? Math.max(0, p.quotes.indexOf(args.quote));
    vars.ordinal = w.ordinals[qi] ?? String(qi + 1);
    vars.insurer = insurerName(c.rules, args.quote.ins);
    vars.premium = g.money(args.quote.premium);
    vars.highlight = g.quote(args.quote).highlight;
  }
  if (args.slot) vars.slot = g.slot(args.slot, c.now);
  return vars;
}

/* the values whose spoken form differs from the written one; names (broker, insurer) and digits are spoken as
   written */
function spokenVars(pack: LangPack, c: LineCtx, args: LineArgs, shown: Vars): Record<string, Var> {
  const sp = pack.speech!, w = { ...pack.words, ...sp.words }, g = sp.grammar ?? {};
  const p = c.policy, h = istParts(c.now).h, left = daysUntil(c.now, p.expiry);
  const vars: Record<string, Var> = {
    greeting: h < 12 ? w.greeting.morning : h < 17 ? w.greeting.afternoon : w.greeting.evening,
    agent: c.rules.agentNameByLang?.[sp.voiceLang] ?? shown.agent!,
    due: left <= 0 ? w.due.today : left === 1 ? w.due.tomorrow : fill(w.due.days, { n: left }).text,
  };
  if (g.customerName) vars.customer = g.customerName(p);
  if (sp.words?.vehicles) vars.vehicle = w.vehicles[p.vtype] ?? pack.grammar.vehicle(p.vtype);
  if (g.money) {
    vars.premium = g.money(args.quote ? args.quote.premium : p.renewal);
    if (shown.idv != null && p.idv != null) vars.idv = g.money(p.idv);
    if (shown.last_premium != null && p.last != null) vars.last_premium = g.money(p.last);
  }
  if (args.quote) {
    const qi = args.quoteIndex ?? Math.max(0, p.quotes.indexOf(args.quote));
    vars.ordinal = w.ordinals[qi] ?? String(qi + 1);
    if (g.highlight) vars.highlight = g.highlight(args.quote, String(shown.highlight ?? ''));
  }
  if (args.slot && g.slot) vars.slot = g.slot(args.slot, c.now);
  return vars;
}

/** a line's written template and its spoken one (the same template when the pack has no spoken form of it) */
function templates(pack: LangPack, key: LineKey): { written: string; spoken: string } {
  const written = pack.lines[key];
  return { written, spoken: pack.speech?.speakLines[key] ?? written };
}

export function renderLine(pack: LangPack, key: LineKey, c: LineCtx, args: LineArgs = {}): SpokenLine {
  const t = templates(pack, key);
  const r = fillSpoken(t.written, t.spoken, lineVars(pack, c, args));
  return { key, lang: pack.meta.code, text: r.text, speak: r.speak, personal: LINES[key].personal };
}

/** The renewal offer's second line is built from sentences so a translator never edits a sentence fragment. */
export function renderOffer2(pack: LangPack, c: LineCtx): SpokenLine {
  const parts: LineKey[] = c.policy.ncb ? ['offer2Premium', 'offer2Ncb', 'offer2Ask'] : ['offer2Premium', 'offer2Ask'];
  const vars = lineVars(pack, c);
  const done = parts.map(k => { const t = templates(pack, k); return fillSpoken(t.written, t.spoken, vars); });
  return { key: 'offer2', lang: pack.meta.code, text: done.map(x => x.text).join(' '), speak: done.map(x => x.speak).join(' '), personal: true };
}

/** one alternative quote, with the line form the language picks for its highlight */
export function renderQuote(pack: LangPack, c: LineCtx, q: Quote, index: number): SpokenLine {
  const form = pack.grammar.quote(q).line;
  return { ...renderLine(pack, form, c, { quote: q, quoteIndex: index }), key: 'quote' };
}

/** What a customer says for an answer, in this pack's language (the simulator plays it). */
export function replyText(pack: LangPack, key: ReplyKey, vars: Vars): string {
  return fill(pack.replies[key].says, vars, false).text;
}
/** The English label of an answer. */
export function replyLabel(enPack: LangPack, key: ReplyKey, vars: Vars): string {
  const r = enPack.replies[key];
  return fill(r.label ?? r.says, vars, false).text;
}

/* ---------- Messages ---------- */
export interface MessageExtra {
  /** the payment link address */
  link?: string;
  /** the quote the link is for */
  quote?: Quote | null;
  /** the callback time */
  slot?: CallbackSlot | null;
}
/** The variables of the message templates (demo tplVars). callback_time and payment_link are left out when not
    given, so a preview shows the variable instead of a made-up value. */
export function messageVars(pack: LangPack, p: Policy, rules: Rules, now: Date, extra: MessageExtra = {}): Record<string, string> {
  const q = extra.quote ?? null;
  const qv = (x: Quote | undefined): string => x ? insurerName(rules, x.ins) + ' ₹' + grp(x.premium) : 'not supplied';
  const vars: Record<string, string> = {
    customer_name: (pack.grammar.messageCustomer ?? pack.grammar.customerName)(p),
    broker_name: rules.brokerName,
    vehicle: (pack.grammar.messageVehicle ?? pack.grammar.vehicle)(p.vtype),
    registration_last4: p.last4,
    insurer: insurerName(rules, q ? q.ins : p.ins),
    premium: grp(q ? q.premium : p.renewal),
    expiry_date: pack.grammar.date(p.expiry),
    quote_1: qv(p.quotes[0]),
    quote_2: qv(p.quotes[1]),
    agent_name: p.agent,
  };
  if (extra.link) vars.payment_link = extra.link;
  if (extra.slot) vars.callback_time = pack.grammar.slotLabel(extra.slot, now);
  return vars;
}
export function renderMessage(pack: LangPack, kind: MessageKey, vars: Record<string, string>): string {
  return fill(pack.messages[kind], vars, false).text;
}
/** expiry next year, as the customer may say it: '22 Nov' style label words */
export function shortDate(date: string): string { return fmtShort(date); }
