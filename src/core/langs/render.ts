/* Rendering script lines, customer replies and messages from a pack. */
import type { SpokenLine, LangCode } from '../kernel.js';
import type { CallbackSlot, Policy, Quote, Rules } from '../types.js';
import { daysUntil, istParts } from '../time.js';
import { fmtShort, grp } from '../format.js';
import { digits, fill, LINES, type LangPack, type LineKey, type MessageKey, type ReplyKey, type Vars } from './pack.js';

/** what a line may need besides the customer: one quote, one slot */
export interface LineArgs { quote?: Quote; quoteIndex?: number; slot?: CallbackSlot }
export interface LineCtx { policy: Policy; rules: Rules; now: Date }

export function agentName(rules: Rules, lang: LangCode): string {
  return rules.agentNameByLang?.[lang] ?? rules.agentName;
}
export function insurerName(rules: Rules, key: string): string { return rules.insurers[key] ?? key; }

/** the values every line of this customer can use */
export function lineVars(pack: LangPack, c: LineCtx, args: LineArgs = {}): Vars {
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

export function renderLine(pack: LangPack, key: LineKey, c: LineCtx, args: LineArgs = {}): SpokenLine {
  const r = fill(pack.lines[key], lineVars(pack, c, args));
  return { key, lang: pack.meta.code, text: r.text, speak: r.speak, personal: LINES[key].personal };
}

/** The renewal offer's second line is built from sentences so a translator never edits a sentence fragment. */
export function renderOffer2(pack: LangPack, c: LineCtx): SpokenLine {
  const parts: LineKey[] = c.policy.ncb ? ['offer2Premium', 'offer2Ncb', 'offer2Ask'] : ['offer2Premium', 'offer2Ask'];
  const vars = lineVars(pack, c);
  const done = parts.map(k => fill(pack.lines[k], vars));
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
