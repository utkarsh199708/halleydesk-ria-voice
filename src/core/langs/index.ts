/* The language packs. Adding a language is adding its file (copy en.ts, translate) and one line below. */
import type { LangCode, SpokenLine } from '../kernel.js';
import { fillSpoken, type LangPack } from './pack.js';
import { en } from './en.js';
import { ta } from './ta.js';
import { hi } from './hi.js';
import { hg } from './hg.js';
import { bn } from './bn.js';
import { te } from './te.js';
import { kn } from './kn.js';
import { ml } from './ml.js';
import { mr } from './mr.js';
import { gu } from './gu.js';
import { pa } from './pa.js';
import { or } from './or.js';
import { as } from './as.js';

const PACKS: readonly LangPack[] = [
  en,
  ta,
  hi,
  hg,
  bn,
  te,
  kn,
  ml,
  mr,
  gu,
  pa,
  or,
  as,
];

const BY_CODE = new Map<LangCode, LangPack>(PACKS.map(p => [p.meta.code, p]));

export function hasPack(lang: LangCode): boolean { return BY_CODE.has(String(lang).toLowerCase()); }
/** the pack for a language; throws for a language without one (check hasPack first) */
export function getPack(lang: LangCode): LangPack {
  const p = BY_CODE.get(String(lang).toLowerCase());
  if (!p) throw new Error('No language pack for "' + lang + '"');
  return p;
}
/** The line Ria says when a call must end at once (a speech or voice service failed mid-call). It has no
    placeholder and no policy detail, so it may be said wherever the call has got to; the voice runtime takes
    this function as its closingLine. Undefined for a language without a pack. */
export function closingLine(lang: LangCode): SpokenLine | undefined {
  const pack = BY_CODE.get(String(lang ?? '').toLowerCase());
  if (!pack) return undefined;
  const r = fillSpoken(pack.lines.endEarly, pack.speech?.speakLines.endEarly ?? pack.lines.endEarly, {});
  return { key: 'endEarly', lang: pack.meta.code, text: r.text, speak: r.speak, personal: false };
}

/** every pack, English first */
export function listPacks(): LangPack[] { return [...PACKS]; }
/** the pack every other pack is checked against, and whose labels the screens show */
export const BASE_LANG: LangCode = 'en';

export { checkPack, scriptListing } from './check.js';
export type { PackCheck, ListedLine } from './check.js';
export * from './pack.js';
export { renderLine, renderOffer2, renderQuote, lineVars, replyText, replyLabel, messageVars, renderMessage, agentName, insurerName } from './render.js';
export type { LineArgs, LineCtx, MessageExtra } from './render.js';
