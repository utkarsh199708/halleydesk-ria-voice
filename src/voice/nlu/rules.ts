/* Choosing among the options the script offers, by rules. Fast, free, and deliberately
   cautious: when two options are close, the result is "not confident" and the caller may ask
   the language model or treat the reply as unclear. */
import type { IntentData, IntentOption, NluInput } from '../contracts.js';
import { tokenize, weight, type Tokens } from './normalize.js';
import { DEFAULT_OVERRIDE_IDS, detectOverride, optionForOverride, overrideOfOption, type OverrideKind } from './overrides.js';
import { CORRECTION, parseAmounts, parseLanguage, parseOrdinal, parsePriceChoice, parseTime, resolveTime, timeFit, type TimeRef } from './values.js';

export type Polarity = 'yes' | 'no' | null;

export interface Scored { id: string; score: number; data?: IntentData }
export interface RulesOutcome {
  /** best first */
  ranked: Scored[];
  /** an override request matched an offered option */
  override?: { kind: OverrideKind; id: string };
  /** nothing but fillers or silence was heard */
  empty: boolean;
}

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
  // asking for a language is neither a yes nor a no, whatever its examples start with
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
  const parts = english.split(/\b(?:but|however|lekin|par|aana|anaa)\b/i);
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

export function classifyByRules(input: NluInput, overrideIds: Record<OverrideKind, string[]> = DEFAULT_OVERRIDE_IDS, now: Date = new Date()): RulesOutcome {
  const english = input.heard.english ?? '';
  const native = input.heard.text && input.heard.text !== english ? input.heard.text : '';
  const whole = tokenize(english, native);
  if (whole.empty || !input.options.length) return { ranked: [], empty: whole.empty };

  const kind = detectOverride(english, native);
  if (kind) {
    const o = optionForOverride(kind, input.options, overrideIds);
    if (o) return { ranked: [{ id: o.id, score: 0.95 }], override: { kind, id: o.id }, empty: false };
  }

  const clause = mainClause(english);
  const u = clause === english ? whole : tokenize(clause, native);
  const pol = polarityOf(whole.tokens);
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
    const data: IntentData = {};
    if (!p.override && pol && p.polarity) {
      if (p.polarity === pol) score = pure ? Math.max(score, 0.75) : score + 0.15;
      else score -= 0.35;
    }
    // At the callback read-back step, “no, tomorrow at six” replaces the proposed time.
    // A plain “no” has no time data and keeps the script's existing re-ask behavior.
    if (p.option.id === 'no' && correctsReadbackTime) {
      const corrected = resolveTime(correctedTime!, now);
      if (corrected) { data.time = corrected; score = Math.max(score, 0.9); }
    }
    if (p.time && heardTime) {
      const fit = timeFit(heardTime, p.time);
      if (fit > 0) score = Math.max(score, 0.55 + 0.45 * fit);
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
            score = Math.max(score, bestSlotFit >= 0.4 ? 0.6 : 0.85);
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
        // "busy, call me at 6" or "he is out, try after 7": the time comes with the answer, so the script
        // does not have to ask for it again (RR-259)
        if (TIME_CARRIERS.has(p.option.id) && heardTime) {
          const t = resolveTime(heardTime, now);
          if (t) data.time = t;
        }
        break;
    }
    // an option that would carry a value but heard none is weaker than it looks
    if (p.option.takes && !p.time && Object.keys(data).length === 0) score *= 0.9;
    return { id: p.option.id, score: Math.max(0, Math.min(0.99, score)), ...(Object.keys(data).length ? { data } : {}) };
  });
  scored.sort((a, b) => b.score - a.score);
  return { ranked: scored, empty: false };
}
