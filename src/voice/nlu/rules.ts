/* Choosing among the options the script offers, by rules. Fast, free, and deliberately
   cautious: when two options are close, the result is "not confident" and the caller may ask
   the language model or treat the reply as unclear. */
import type { IntentData, IntentOption, NluInput } from '../contracts.js';
import { BEATS, CUE_ONLY, FALLBACK, cueText, findCues, type CueHit } from './cues.js';
import { cleanEnglish, romanizeHindi, tokenize, weight, type Tokens } from './normalize.js';
import { DEFAULT_OVERRIDE_IDS, detectOverride, optionForOverride, overrideOfOption, type OverrideKind } from './overrides.js';
import { detectRepair, IS_REPAIR, REPAIR_FALLBACK, type Repair, type RepairId } from './repair.js';
import { CORRECTION, parseAmounts, parseLanguage, parseOrdinal, parsePriceChoice, parseTime, resolveTime, timeFit, type TimeRef } from './values.js';

export type Polarity = 'yes' | 'no' | null;

/** a second thing said in the same answer ("yes renew it, send it on WhatsApp"): the script applies it when the
    next point would ask for it. Kernel's IntentData gains `then` in C1's change; typed here until then. */
export interface FollowUp { id: string; data?: IntentData }
export type IntentDataThen = IntentData & { then?: FollowUp };
export interface Scored { id: string; score: number; data?: IntentDataThen }
export interface RulesOutcome {
  /** best first */
  ranked: Scored[];
  /** an override request matched an offered option */
  override?: { kind: OverrideKind; id: string };
  /** nothing but fillers or silence was heard */
  empty: boolean;
  /** a repair was heard ("you're not listening", "wait", "hello?", see repair.ts): the option chosen for it, if any
      was on offer. A strong repair with nothing on offer for it is not understood as anything else. */
  repair?: { id: RepairId; weak: boolean; target?: string };
}

/** answers that end the call or close the renewal: understood only from their own clear words (a cue), one of their
    examples said word for word, or a bare "no" as the whole answer. A "not" or "nahi" inside a longer sentence
    ("why were you not listening to me") is never one of them. */
export const TERMINAL = /^(notint|not_interested|dnc|stop|do_not_call|sold|elsewhere|wrongnum)$/;
/** the most an ending may score when the answer also held a repair or only a bare "no": the script confirms it */
const UNSURE_END = 0.75;
/** endings the script confirms when understanding is not sure of them (do not call and wrong number are honoured at once) */
const HEDGED_END = /^(notint|not_interested|sold|elsewhere)$/;
/** the customer is not sure of what they say: "I think", "maybe", "not sure", "shayad", "pata nahi" */
const HEDGE = /\b(?:i think|i guess|i believe|i suppose|maybe|may be|perhaps|probably|possibly|not sure|not certain|i am not sure|no idea|do not know|dont know|shayad|shaayad|lagta hai|lagta h|pata nahi|pata nahin|maloom nahi|malum nahi|confirm nahi|sure nahi)\b/i;
const BARE_NO = /^(?:(?:rehne do|rehne dijiye|rahne do|rahne dijiye|chhodo|chhod do|chodo|jaane do|jane do|leave it|no|nope|nah|nahi|nahin|nai|na|not|never|ji|sir|madam|maam|bhai|yaar|thanks|thank|you|sorry|please|really|illa|illai|illainga|vendam|venda|venaam|வேண்டாம்|வேணாம்|இல்லை|இல்ல|இல்லைங்க|ங்க)\s*)+$/u;

interface Profile {
  option: IntentOption;
  phrases: Tokens[];
  polarity: Polarity;
  override: OverrideKind | null;
  /** an offered slot ("Tomorrow, 11:00 AM", "Call after 6 pm") */
  time?: TimeRef;
  amount?: number;
  /** "option one" / "option two" in the option's own words */
  position?: number;
  /** the language a language option switches to, when it names one ('lang:ta') */
  lang?: string;
}

/** answers that may come with a callback time */
const HANDLER_KINDS: ReadonlySet<OverrideKind> = new Set(['hold', 'angry', 'offtopic', 'trust', 'priceq', 'unsure']);
const TIME_CARRIERS = new Set(['later', 'busy', 'family']);
const YES_IDS = new Set(['yes', 'confirm', 'right', 'ok', 'agree', 'me', 'go']);
const NO_IDS = new Set(['no', 'decline', 'notint', 'not_interested']);
const POLARITY = new Set(['#yes', '#no']);
const WORD_POS: Record<string, number> = { one: 1, two: 2, three: 3, first: 1, second: 2, third: 3, '1': 1, '2': 2, '3': 3 };

const QUESTION_START = /^(does|do|is|are|can|could|will|would|what|how|which|when|why|where|who|kya|kaise|kitna|kab|kaun|kyun)\b/;
function looksLikeQuestion(english: string, native: string): boolean {
  const e = english.trim().toLowerCase();
  return /\?\s*$/.test(e) || /\?\s*$/.test(native.trim()) || QUESTION_START.test(e) || /\b(kya|kaise)\b.*\b(hai|hoga|milega|hota|hogi)\b/.test(e);
}

function polarityOf(tokens: string[]): Polarity {
  // "haan haan, bilkul nahi" / "yeah right, no way": when both are said, the last word stands
  const both = tokens.includes('#yes') && tokens.includes('#no');
  for (const t of both ? [...tokens].reverse() : tokens) {
    if (t === '#yes') return 'yes';
    if (t === '#no') return 'no';
  }
  return tokens[0] === '#not' ? 'no' : null;
}

/** an example's yes or no is the word it starts with ("Yes, go ahead", "No, thanks", "Not interested") */
function leadingPolarity(t: Tokens): Polarity {
  const first = t.tokens[0];
  if (first === '#yes') return 'yes';
  if (first === '#no' || first === '#not') return 'no';
  return null;
}

function profile(o: IntentOption, ids: Record<OverrideKind, string[]>): Profile {
  const texts = [o.label, ...o.examples].filter(s => typeof s === 'string' && s.trim());
  const phrases = texts.map(s => tokenize(s));
  let polarity: Polarity = YES_IDS.has(o.id) ? 'yes' : NO_IDS.has(o.id) ? 'no' : null;
  // asking for a language is neither yes nor no ("I do not understand this language" is not a no)
  if (!polarity && o.takes !== 'language') {
    const votes = phrases.map(leadingPolarity).filter(Boolean);
    const yes = votes.filter(v => v === 'yes').length, no = votes.filter(v => v === 'no').length;
    polarity = yes > no ? 'yes' : no > yes ? 'no' : null;
  }
  // a slot names its time in its label; an option that takes a free time ("Names another time") is not a slot
  const labelTime = o.takes === 'time' || o.takes === 'language' || o.takes === 'quote_choice' ? undefined : parseTime(o.label);
  const time = labelTime && (labelTime.hour !== undefined || labelTime.part) ? labelTime : undefined;
  const amounts = [...new Set(parseAmounts(texts.join(' . ') + ' . ' + (o.hint ?? '')))];
  const pos = /\b(?:option|number) (one|two|three|1|2|3)\b|\bthe (first|second|third)\b/i.exec(o.label + ' . ' + o.hint + ' . ' + o.examples.join(' . '));
  const position = pos ? WORD_POS[(pos[1] ?? pos[2]).toLowerCase()] : undefined;
  const lang = o.takes === 'language' ? (/^lang:([a-z]{2,3})$/.exec(o.id)?.[1] ?? parseLanguage(o.hint ?? '') ?? parseLanguage(o.label)) : undefined;
  return { option: o, phrases, polarity, override: overrideOfOption(o, ids), time, amount: amounts.length === 1 ? amounts[0] : undefined, position, lang };
}

function similarity(u: string[], p: string[]): number {
  const U = new Set(u.filter(t => !POLARITY.has(t)));
  const P = new Set(p.filter(t => !POLARITY.has(t)));
  if (!U.size || !P.size) return 0;
  let inter = 0, wu = 0, wp = 0;
  for (const t of U) { wu += weight(t); if (P.has(t)) inter += weight(t); }
  for (const t of P) wp += weight(t);
  if (!inter) return 0;
  return 0.55 * (inter / wp) + 0.45 * (inter / wu);
}

/** "yes, but call me later": what comes after "but" is what the customer wants */
function mainClause(english: string): string {
  // not "par": in Hinglish it is far more often "on" ("WhatsApp par bhej do") than "but"
  const parts = english.split(/\b(?:but|however|lekin|magar|aana|anaa)\b/i);
  const last = parts[parts.length - 1];
  return parts.length > 1 && tokenize(last).tokens.length ? last : english;
}

/** times named in the agent's last line, in order ("today at 4:30 PM, tomorrow at 11 AM or ...") */
function offeredTimes(line: string): TimeRef[] {
  const out: TimeRef[] = [];
  for (const piece of line.split(/,|\bor\b|;/i)) {
    const r = parseTime(piece);
    if (r && r.hour !== undefined) out.push(r);
  }
  return out;
}

export function classifyByRules(input: NluInput, overrideIds: Record<OverrideKind, string[]> = DEFAULT_OVERRIDE_IDS, now: Date = new Date(), opts: { repair?: boolean } = {}): RulesOutcome {
  /* Hindi in Devanagari is read through its Roman spelling (the Hinglish words); words in any script other than
     Roman are also read as the customer's own words, also when speech to text gave no separate English (the
     browser's recognition, a typed reply) */
  const heardEnglish = input.heard.english ?? '';
  const english = romanizeHindi(heardEnglish);
  const native = input.heard.text && input.heard.text !== heardEnglish ? input.heard.text : /[^\p{Script=Latin}\P{L}]/u.test(heardEnglish) ? heardEnglish : '';
  const whole = tokenize(english, native);
  if (!input.options.length) return { ranked: [], empty: whole.empty };

  const ctext = cueText(heardEnglish, native);
  const hits = findCues(ctext);
  const offered = new Set(input.options.map(o => o.id));
  const kind = detectOverride(english, native);
  // do not call and a request for a person come first, whatever else was said (compliance)
  if (kind === 'stop' || kind === 'human') {
    const o = optionForOverride(kind, input.options, overrideIds);
    if (o) return { ranked: [{ id: o.id, score: 0.95 }], override: { kind, id: o.id }, empty: false };
  }
  let unsureEnd = false;
  const repair = opts.repair === false ? null : detectRepair(heardEnglish, native);
  if (repair) {
    const r = byRepair(input, repair, hits, offered, overrideIds, now);
    if (r) return r;
    unsureEnd = true;
  }
  if (whole.empty) return { ranked: [], empty: true };
  if (kind) {
    // "are you a robot / a real person / AI?" keeps robot when both robot and faq_who are on offer
    const whoIds = kind === 'who'
      ? (/\b(robot|machine|bots?|computers?|recordings?|recorded|chatbots?|chat bots?|ai|artificial|humans?|persons?|insaan|insan)\b/i.test(english)
          || /रोबोट|मशीन|इंसान|रोबो/u.test(native)
        ? ['robot', ...overrideIds.who.filter(id => id !== 'robot')]
        : overrideIds.who)
      : overrideIds.who;
    const ids = kind === 'who' ? { ...overrideIds, who: whoIds } : overrideIds;
    const o = optionForOverride(kind, input.options, ids);
    // a specific FAQ ("is the link safe?", "how did you get my number?") beats a general who/trust override
    const specific = (kind === 'who' || kind === 'repeat' || kind === 'trust')
      && hits.some(h => h.s >= 0.9 && offered.has(h.id) && CUE_ONLY.test(h.id) && h.id !== o?.id);
    if (o && !specific) return { ranked: [{ id: o.id, score: 0.95 }], override: { kind, id: o.id }, empty: false };
  }

  const clause = mainClause(english);
  const u = clause === english ? whole : tokenize(clause, native);
  const pol = polarityOf(whole.tokens);
  const lead = leadingPolarity(whole);
  const pure = u.tokens.every(t => POLARITY.has(t) || t === '#not' || t === '#thanks');
  const heardTime = parseTime(clause) ?? parseTime(english) ?? parseTime(native);
  const ordinal = parseOrdinal(english);
  const priceChoice = parsePriceChoice(english);
  const lang = parseLanguage(english, native);
  const lastLine = input.lastLineEnglish ?? '';
  const profiles = input.options.map(o => profile(o, overrideIds));
  const englishCorrection = CORRECTION.exec(english);
  const nativeCorrection = englishCorrection ? null : CORRECTION.exec(native);
  const correctionTail = englishCorrection
    ? english.slice(englishCorrection.index + englishCorrection[0].length)
    : nativeCorrection ? native.slice(nativeCorrection.index + nativeCorrection[0].length) : '';
  const correctedTime = englishCorrection ? parseTime(correctionTail) : nativeCorrection ? parseTime(correctionTail) : undefined;
  const correctsReadbackTime = profiles.some(p => p.option.id === 'right') && !!correctedTime
    && (correctedTime.hour !== undefined || !!correctedTime.part) && !/\bnot\b/i.test(correctionTail);
  const timeGroup = profiles.filter(p => p.time);
  const quoteGroup = profiles.filter(p => p.amount !== undefined || p.position !== undefined);
  // quotes read out in the last line give the positions their amounts when the options do not
  const lineAmounts = parseAmounts(lastLine);
  const amountOf = (p: Profile): number | undefined =>
    p.amount ?? (p.position !== undefined && lineAmounts.length === quoteGroup.length ? lineAmounts[p.position - 1] : undefined);
  // positions only make sense among two or more options of the same kind
  const groupOf = (p: Profile): Profile[] => (p.time && timeGroup.length > 1 ? timeGroup : quoteGroup.length > 1 && quoteGroup.includes(p) ? quoteGroup : []);
  const slotFits = heardTime ? timeGroup.map(p => timeFit(heardTime, p.time!)) : [];
  const bestSlotFit = slotFits.length ? Math.max(...slotFits) : 0;
  // "at 11 in the morning" when two offered slots are at 11: no slot is meant more than another; the time itself is
  const slotsTie = bestSlotFit > 0 && slotFits.filter(f => f === bestSlotFit).length > 1;

  const scored: Scored[] = profiles.map(p => {
    // best single phrasing, or all of the option's words together ("Insurer A" from the label, "send the link" from an example)
    const union = [...new Set(p.phrases.flatMap(ph => ph.tokens))];
    let score = Math.max(0, similarity(u.tokens, union), ...p.phrases.map(ph => similarity(u.tokens, ph.tokens)));
    // a meaning the customer said that the option never mentions counts against it
    // ("already renewed through my dealer" is not "I will renew through the dealer")
    if (score > 0) {
      const missing = new Set(u.tokens.filter(t => t.startsWith('#') && !POLARITY.has(t) && !union.includes(t)));
      score -= Math.min(0.3, 0.12 * missing.size);
    }
    // the any-time handlers are chosen only by detectOverride above; their examples share words with real
    // answers ("what is the price?" against "too costly") and must not win on word overlap
    if (p.override && HANDLER_KINDS.has(p.override) && overrideIds[p.override].includes(p.option.id)) score = Math.min(score, 0.3);
    // "a question the script cannot answer" needs a question
    if (p.option.id === 'question' && !looksLikeQuestion(english, native)) score = Math.min(score, 0.3);
    // "another time" is chosen by the time heard (below), not by sharing words with its sample times
    if (p.option.takes === 'time') score = Math.min(score, 0.5);
    const data: IntentData = {};
    if (!p.override && pol && p.polarity) {
      if (p.polarity === pol) score = pure ? Math.max(score, 0.75) : score + 0.15;
      else score -= 0.35;
    }
    // an answer that starts with a clear yes or no is that answer, whatever else it says ("haan, kal subah 11 baje")
    if (!p.override && lead && p.polarity === lead) score = Math.max(score, 0.65);
    // a person, do not call, who is this: chosen by detectOverride; a shared word ("office", "call") says little.
    // when the utterance is not that override, keep the option well below a real answer (echo + "talking to Neha")
    if (p.override && score < 0.85) score = Math.min(score, kind === p.override ? 0.5 : 0.35);
    // At the callback read-back step, “no, tomorrow at six” replaces the proposed time.
    // A plain “no” has no time data and keeps the script's existing re-ask behavior.
    if (p.option.id === 'no' && correctsReadbackTime) {
      const corrected = resolveTime(correctedTime!, now);
      if (corrected) { data.time = corrected; score = Math.max(score, 0.9); }
    }
    if (p.time && heardTime) {
      const fit = timeFit(heardTime, p.time);
      if (fit > 0) score = Math.max(score, 0.55 + 0.45 * fit) - (slotsTie && fit === bestSlotFit ? 0.1 : 0);
      else score += fit;
    }
    if (ordinal !== undefined) {
      const group = groupOf(p);
      const target = ordinal === -1 ? group[group.length - 1]
        : group === quoteGroup && p.position !== undefined ? group.find(g => g.position === ordinal) : group[ordinal - 1];
      if (target === p) score = Math.max(score, 0.88);
    }
    if (priceChoice && quoteGroup.length > 1 && quoteGroup.includes(p)) {
      const amounts = quoteGroup.map(amountOf).filter((a): a is number => a !== undefined);
      const mine = amountOf(p);
      const pick = priceChoice === 'cheapest' ? Math.min(...amounts) : Math.max(...amounts);
      if (amounts.length === quoteGroup.length && mine === pick && amounts.filter(a => a === pick).length === 1) score = Math.max(score, 0.88);
    } else if (priceChoice && quoteGroup.length > 1 && !p.override) {
      // "the cheaper one" picks a quote; it is not a price objection
      score -= 0.3;
    }
    // asking for a language is not an answer to the question
    if (lang && p.option.takes !== 'language' && !p.override) score -= 0.3;
    switch (p.option.takes) {
      case 'language':
        if (lang && (!p.lang || p.lang === lang)) { data.lang = lang; score = Math.max(score, 0.95); }
        else if (p.lang && lang && p.lang !== lang) score = Math.min(score, 0.3);
        break;
      case 'time':
        if (heardTime) {
          const t = resolveTime(heardTime, now);
          if (t) {
            data.time = t;
            // a time that matches an offered slot is that slot, not "another time"
            score = Math.max(score, bestSlotFit >= 0.4 && !slotsTie ? 0.6 : 0.85);
          }
        }
        break;
      case 'callback_slot': {
        if (p.time) break; // one option per offered slot: matched by its own time above
        const offered = offeredTimes(lastLine);
        if (ordinal !== undefined && (offered.length === 0 || ordinal === -1 || ordinal <= offered.length)) {
          data.slotIndex = ordinal === -1 ? Math.max(0, offered.length - 1) : ordinal - 1;
          if (ordinal !== -1 || offered.length) score = Math.max(score, 0.85);
        }
        if (heardTime) {
          const t = resolveTime(heardTime, now);
          if (t) data.time = t;
          if (data.slotIndex === undefined && offered.length) {
            const fits = offered.map(o => timeFit(heardTime, o));
            const best = Math.max(...fits);
            if (best > 0.3 && fits.filter(f => f === best).length === 1) data.slotIndex = fits.indexOf(best);
          }
          if (t || data.slotIndex !== undefined) score = Math.max(score, 0.8);
        }
        break;
      }
      case 'quote_choice': {
        if (ordinal !== undefined && ordinal > 0) { data.quoteIndex = ordinal - 1; score = Math.max(score, 0.85); }
        else if (priceChoice && lineAmounts.length > 1) {
          const pick = priceChoice === 'cheapest' ? Math.min(...lineAmounts) : Math.max(...lineAmounts);
          data.quoteIndex = lineAmounts.indexOf(pick);
          score = Math.max(score, 0.85);
        }
        break;
      }
      default:
        // times said with busy/later/family become data.then via followUp (RR-259), not data.time here —
        // so coverage and askCallback both see { then: { id: 'time', data: { time } } }
        break;
    }
    // an option that would carry a value but heard none is weaker than it looks
    if (p.option.takes && !p.time && Object.keys(data).length === 0) score *= 0.9;
    return { id: p.option.id, score: Math.max(0, Math.min(0.99, score)), ...(Object.keys(data).length ? { data } : {}) };
  });
  // "which one is cheaper" among quotes picks one; it is not a price objection
  const choosing = priceChoice && (quoteGroup.length > 1 || profiles.some(p => p.option.takes === 'quote_choice'));
  const cued = applyCues(scored, profiles, choosing ? hits.filter(h => h.id !== 'price') : hits, offered, ctext, whole.clean);
  // a bare "no" as the whole answer ("no", "nahi ji", "no thanks"); "nahi woh wala nahi" says more than no
  const bareNo = pure && pol === 'no' && BARE_NO.test(cleanEnglish(english));
  for (const x of scored) {
    const p = profiles.find(q => q.option.id === x.id)!;
    const exact = p.phrases.some(ph => ph.clean === whole.clean);
    // a repair is understood by detectRepair (above) or one of its examples word for word, never by shared words
    // ("the second one" shares "second" with "one second")
    if (IS_REPAIR.test(x.id)) x.score = exact ? 0.9 : 0;
    else if (TERMINAL.test(x.id) && !p.override) {
      // as sure as its clearest words: the cue's own strength ("not interested this time" is less sure than "not
      // interested"), an example word for word, or a bare "no"
      const own = Math.max(cued.get(x.id) ?? 0, exact ? 0.95 : 0, bareNo && p.polarity === 'no' ? UNSURE_END : 0);
      x.score = own ? Math.min(x.score, Math.max(own, Math.min(0.99, (cued.get(x.id) ?? 0) + 0.06))) : Math.min(x.score, 0.5);
    }
  }
  scored.sort((a, b) => b.score - a.score);
  // "I think my brother sold it, not sure": an ending said with a hedge is taken, and confirmed before the call closes
  if (!unsureEnd && scored[0] && HEDGED_END.test(scored[0].id) && HEDGE.test(english + ' ' + romanizeHindi(native))) unsureEnd = true;
  if (unsureEnd && scored[0] && TERMINAL.test(scored[0].id)) unsure(scored);
  const top = scored[0];
  if (top && top.score >= 0.55 && !(top.data?.time || top.data?.slotIndex !== undefined)) {
    const then = followUp(top.id, hits, heardTime, now, profiles.find(p => p.option.id === top.id)!, ctext, offered);
    if (then) top.data = { ...(top.data ?? {}), then };
  }
  return { ranked: scored, empty: false, ...(repair ? { repair: { id: repair.id, weak: repair.weak } } : {}) };
}

/* ---------- repair (repair.ts): the conversation went wrong ---------- */

/** the best (an ending) lowered to UNSURE_END, still clear of the rest, so it is taken and the script confirms it */
function unsure(ranked: Scored[]): void {
  const [top, ...rest] = ranked;
  top.score = Math.min(top.score, UNSURE_END);
  for (const x of rest) x.score = Math.min(x.score, top.score - 0.15);
}

/** what a repair decides; undefined when the answer is read as usual (a weak repair with nothing on offer for it, or
    "I don't understand what IDV is", which is the question) */
function byRepair(input: NluInput, rep: Repair, hits: CueHit[], offered: Set<string>,
  overrideIds: Record<OverrideKind, string[]>, now: Date): RulesOutcome | undefined {
  // "what do you mean by IDV?", "say again, what is the NCB?": the question is answered (it says the same thing)
  if ((rep.id === 'rep_confused' || rep.id === 'rep_repeat') && hits.some(h => h.s >= 0.9 && offered.has(h.id) && h.id.startsWith('faq_'))) return undefined;
  // its own intent, or the nearest on offer (saying the question again; never for "wait", which wants silence)
  const near = rep.id === 'rep_wait' ? [] : [...REPAIR_FALLBACK[rep.id], ...overrideIds.repeat];
  const target = offered.has(rep.id) ? rep.id : near.find(f => offered.has(f));
  const info = { id: rep.id, weak: rep.weak, ...(target ? { target } : {}) };
  const chosen = (score: number): RulesOutcome => ({
    ranked: [{ id: target!, score }, ...input.options.filter(o => o.id !== target).map(o => ({ id: o.id, score: 0 }))], empty: false, repair: info,
  });
  if (!rep.weak) {
    if (target) return chosen(0.95);
    // "why were you not listening to me" with nothing on offer for it: not understood, and never an ending
    return { ranked: input.options.map(o => ({ id: o.id, score: 0 })), empty: false, repair: info };
  }
  /* a lead-in ("wait, ...", "listen, ...", "hello? ...") followed by a clear answer: the answer is what the customer
     means. A bare yes or no after "hello?" or "ek minute" is a backchannel, not a decision ("haan haan hello hello");
     after "I told you" it is the answer said again ("I said yes", "I said no"). An ending needs its own clear words
     (or that no said again) and is confirmed (UNSURE_END). */
  if (rep.residue) {
    const sub = classifyByRules({ ...input, heard: { ...input.heard, text: rep.residue, english: rep.residue }, options: input.options.filter(o => !IS_REPAIR.test(o.id)) }, overrideIds, now, { repair: false });
    const [a, b] = sub.ranked;
    const t = tokenize(rep.residue).tokens;
    const bare = t.every(x => POLARITY.has(x) || x === '#not' || x === '#thanks');
    const ending = !!a && TERMINAL.test(a.id) && !sub.override;
    // "I said no" after "I told you" is the no said again (and confirmed); after "hello?" it is not
    const saidAgain = rep.id === 'rep_notlistening' && bare;
    if (!sub.empty && a && a.score >= 0.7 && a.score - (b?.score ?? 0) >= 0.1 && (!ending || a.score >= 0.84 || saidAgain)
      && (!target || !bare || rep.id === 'rep_notlistening')) {
      if (ending) unsure(sub.ranked);
      return { ...sub, repair: info };
    }
  }
  if (target) return chosen(0.9);
  return undefined;
}

/* ---------- cues (cues.ts): phrasings that say one intent clearly ---------- */

const BUT = /\b(?:but|however|lekin|magar|par abhi|lekin abhi)\b/g;

/** what each cue heard does to the scores: the clearest cue on offer wins and the rest stay below it */
function applyCues(scored: Scored[], profiles: Profile[], hits: CueHit[], offered: Set<string>, text: string, said: string): Map<string, number> {
  let butAt = -1;
  for (let m = BUT.exec(text); m; m = BUT.exec(text)) butAt = m.index;
  BUT.lastIndex = 0;
  const beaten = new Set(hits.flatMap(h => BEATS[h.id] ?? []));
  // each hit as an offered option: its own intent, or a near one that stands in for it
  const live: Array<{ target: string; s: number; at: number; end: number; own: boolean }> = [];
  for (const h of hits) {
    if (beaten.has(h.id)) continue;
    const target = offered.has(h.id) ? h.id : (FALLBACK[h.id] ?? []).find(f => offered.has(f) && !beaten.has(f));
    if (!target) continue;
    // what comes after "but" is what the customer wants ("too costly but okay, renew it")
    const s = (target === h.id ? h.s : h.s - 0.04) + (butAt >= 0 && h.at > butAt ? 0.03 : 0);
    const prev = live.find(e => e.target === target);
    if (!prev) live.push({ target, s, at: h.at, end: h.end, own: target === h.id });
    else if (s > prev.s) Object.assign(prev, { s, at: h.at, end: h.end, own: target === h.id });
  }
  const hitTargets = new Map(live.map(e => [e.target, e.s] as [string, number]));
  for (const x of scored) {
    // a question or soft objection is understood by its cue, or by one of its examples said word for word
    // (shared words are not enough: "I will never renew" and "What if the link does not work?" share "not" and "renew")
    if (CUE_ONLY.test(x.id) && !hitTargets.has(x.id) && !profiles.find(q => q.option.id === x.id)?.phrases.some(ph => ph.clean === said)) x.score = Math.min(x.score, 0.5);
    if (beaten.has(x.id) && !hitTargets.has(x.id)) x.score = Math.min(x.score, 0.45);
  }
  if (!live.length) return hitTargets;
  // the strongest cue; between two as strong, the one said first ("too high, call me tomorrow" is the price first)
  let winner = live.reduce((a, b) => (b.s > a.s + 0.005 || (Math.abs(b.s - a.s) <= 0.005 && b.at < a.at) ? b : a));
  /* a question asked along with a decision ("okay renew it, can I pay by UPI?"): the decision is the answer and the
     question goes with it as the follow-up (see followUp), so the script answers it and moves on */
  if (winner.target.startsWith('faq_')) {
    const decision = live.find(e => e.own && e.s >= 0.8 && !CUE_ONLY.test(e.target) && (e.end <= winner.at || e.at >= winner.end));
    if (decision) winner = { ...decision, s: winner.s };
  }
  const ws = Math.min(0.99, winner.s);
  for (const x of scored) {
    if (x.id === winner.target) { x.score = Math.max(x.score, ws); continue; }
    const p = profiles.find(q => q.option.id === x.id);
    // a time, a slot, a quote or a language heard in the answer is not overruled by a word
    if (p && (p.option.takes || p.time) && x.score >= ws) continue;
    x.score = Math.min(x.score, ws - (hitTargets.has(x.id) ? 0.11 : 0.15));
  }
  return hitTargets;
}

/** intents after which a channel said in the same breath is worth keeping ("yes renew it, on WhatsApp") */
const CHANNEL_LEADS = new Set(['renew', 'yes', 'go', 'ok', 'q1', 'q2', 'details', 'think', 'me', 'faq_pay', 'faq_link', 'faq_docs']);
/** intents after which a time said in the same breath is the callback time ("yes, tomorrow at 5") */
const TIME_LEADS = new Set(['yes', 'no', 'later', 'busy', 'price', 'discount', 'family', 'ask_family', 'think', 'salary', 'lastdate', 'details',
  'me', 'notint', 'dealer', 'agent', 'faq_lapse']);
/** intents after which "call me later" said in the same breath is kept */
const LATER_LEADS = /^(price|discount|dealer|agent|think|ask_family|salary|lastdate|me|details|faq_.*)$/;

/** the insurer in "renewed it with Insurer A" / "Insurer A se karwa liya" / "through my bank"; undefined when none is named */
const NOT_NAME = /^(it|that|this|my|the|me|you|him|her|last|week|month|year|yesterday|today|online|already|only|itself|and|but|so|then|also|on|in|at|for|policy|insurance|renewal|whatsapp|sms)$/;
function insurerNamed(text: string): string | undefined {
  const t = text.split(' | ')[0];
  const words = (s: string) => s.split(' ').filter(Boolean);
  let m = /\b(?:with|from|through|via|by)\s+((?:\S+\s*){1,4})/.exec(t);
  let ws = m ? words(m[1]) : [];
  if (!m) {
    m = /((?:\S+\s+){1,3})(?:se|say|mein|me) (?:karwa|kara|karva|kar|renew|le|liya|li|ho gaya|ho gayi|karwaya|karaya)\b/.exec(t);
    ws = m ? words(m[1]) : [];
  }
  while (ws.length && /^(my|the|a|an|mera|meri|apne|apni|hamare)$/.test(ws[0])) ws.shift();
  const cut = ws.findIndex(w => NOT_NAME.test(w) || /^(renew|karwa|kara|kar|liya|li|done|se|last|ago|pehle|hi)\w*$/.test(w));
  const name = (cut === -1 ? ws : ws.slice(0, cut)).join(' ').trim();
  return name && !/^(already|pehle)$/.test(name) ? name.replace(/\b\w/g, c => c.toUpperCase()) : undefined;
}

const GO_ON = /\b(go ahead|tell me what|what is it|kya baat hai|kya kaam hai|time hai|have time|have a minute|got a minute|i am free|free (hoon|hu|hun))\b/;

/** the second thing said in one answer, as the script would hear it at the next point */
function followUp(primary: string, hits: CueHit[], heardTime: TimeRef | undefined, now: Date, p: Profile, text: string, offered: Set<string>): FollowUp | undefined {
  const other = hits.filter(h => h.id !== primary);
  const beaten = new Set(hits.flatMap(h => BEATS[h.id] ?? []));
  const has = (id: string) => other.some(h => h.id === id && !beaten.has(id));
  /* a question with another answer on offer ("is the link safe? ok renew it"; "zero dep hai kya, nahi toh rehne do"):
     the script answers the question, then takes the other answer. The ordinary answer is preferred as the follow-up;
     two questions give the second one. */
  const isFaq = (id: string) => id.startsWith('faq_');
  // (the bare word "renew" in a question is not a yes to renewing; words that are part of the question are not a second answer)
  const mine = hits.find(h => h.id === primary);
  const apart = (h: CueHit) => !mine || h.end <= mine.at || h.at >= mine.end;
  const offeredOther = other.filter(h => offered.has(h.id) && !beaten.has(h.id) && (h.id !== 'renew' || h.s > 0.8) && apart(h));
  // "already renewed with Insurer A": which insurer, so it is not asked again
  if (primary === 'elsewhere') {
    const name = insurerNamed(text);
    if (name) return { id: 'insother', data: { text: name } };
  }
  if (isFaq(primary)) {
    const pick = offeredOther.find(h => !isFaq(h.id)) ?? offeredOther.find(h => isFaq(h.id));
    if (pick) return { id: pick.id };
  } else {
    const faq = offeredOther.find(h => isFaq(h.id));
    if (faq) return { id: faq.id };
  }
  if (CHANNEL_LEADS.has(primary) && primary !== 'wa' && primary !== 'sms') {
    if (has('sms')) return { id: 'sms' };
    if (has('wa')) return { id: 'wa' };
  }
  const time = heardTime && !p.option.takes && !p.time ? resolveTime(heardTime, now) : undefined;
  if (primary === 'me') {
    if (has('busy') || has('later')) return { id: 'busy', ...(time ? { data: { time } } : {}) };
    // "yes, go ahead" (not just "haan bolo", which is how a Hindi speaker says yes)
    if (has('go') && GO_ON.test(text)) return { id: 'go' };
  }
  if (time && TIME_LEADS.has(primary)) return { id: 'time', data: { time } };
  if (LATER_LEADS.test(primary) && (has('later') || has('busy'))) return { id: 'later' };
  return undefined;
}
