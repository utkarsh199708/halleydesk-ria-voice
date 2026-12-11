/* The script as the compliance lead reads and approves it: every line Ria can say, per
   language, worded for a chosen customer, with a version worked out from the wording itself.
   Same wording, same version; any change (a line, a word the lines use, the broker's or an
   insurer's name, a quote description in the list) gives a new version, which starts as a
   draft. A language counts as approved only at its current version. */
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx, type LangCode } from '../kernel.js';
import { getPack, hasPack, listPacks, scriptListing, agentName, type LangPack, type ListedLine } from '../langs/index.js';
import { istLong } from '../format.js';
import { buildSlots, istIso } from '../time.js';
import type { Policy, Rules } from '../types.js';
import type { ScriptApproval, ScriptApprovalMark, ScriptNames } from '../types.people.js';

export type { ScriptNames };

/** FNV-1a, 32 bits, as hex: a short fingerprint of the wording, not a security measure */
export function fingerprint(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

function sortedObject<T>(o: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const k of Object.keys(o).sort()) out[k] = o[k];
  return out;
}

export function scriptNames(pack: LangPack, rules: Rules): ScriptNames {
  return { broker: rules.brokerName, agent: agentName(rules, pack.meta.code), insurers: sortedObject(rules.insurers) };
}

/** the quote descriptions Ria says in this language, from the policies on the list */
export function quoteWords(pack: LangPack, policies: readonly Policy[]): string[] {
  const seen = new Set<string>();
  for (const p of policies) for (const q of p.quotes ?? []) { const w = pack.grammar.quote(q).highlight; if (w) seen.add(w); }
  return [...seen].sort();
}

/** Everything the version covers, in a fixed order. */
export function scriptSource(pack: LangPack, rules: Rules, policies: readonly Policy[]): string {
  const lines = Object.keys(pack.lines).sort().map(k => k + ' ' + pack.lines[k as keyof LangPack['lines']]).join('\n');
  const w = pack.words;
  const words = JSON.stringify({
    greeting: w.greeting, due: w.due, honorific: w.honorific, ordinals: w.ordinals, months: w.months,
    vehicles: sortedObject(w.vehicles), languageNames: sortedObject(w.languageNames),
  });
  return lines + '\n' + words + '\n' + JSON.stringify(scriptNames(pack, rules)) + '\n' + quoteWords(pack, policies).join('\n');
}

/** six hex characters, as the screen shows it */
export function scriptVersion(pack: LangPack, rules: Rules, policies: readonly Policy[]): string {
  return fingerprint(scriptSource(pack, rules, policies)).slice(0, 6);
}

export interface ScriptLangState {
  lang: LangCode;
  name: string;
  version: string;
  approved: boolean;
  /** who approved this version, when it is approved */
  approval: ScriptApprovalMark | null;
  /** an earlier version was approved and the wording has changed since */
  returned: { was: string; why: string; at: string | null } | null;
  /** the pack's own review state: a translation stays a draft until a native speaker reviewed it */
  packStatus: 'reviewed' | 'draft';
  unreviewed: string[];
  /** the words on screen */
  words: string;
}

/** Why a version went back to draft, in plain words. */
export function driftWhy(was: ScriptApprovalMark, now: ScriptNames, quoteMark: string): string {
  const why: string[] = [];
  const old = was.names;
  if (old) {
    if (old.broker !== now.broker) why.push('the broker name changed from ' + old.broker + ' to ' + now.broker);
    if (old.agent !== now.agent) why.push('the assistant name changed from ' + old.agent + ' to ' + now.agent);
    for (const k of Object.keys({ ...old.insurers, ...now.insurers }).sort()) {
      const a = old.insurers[k], b = now.insurers[k];
      if (a && b && a !== b) why.push('an insurer name changed from ' + a + ' to ' + b);
      else if (a && !b) why.push(a + ' is no longer in the list');
      else if (!a && b) why.push(b + ' was added');
    }
  }
  if (was.quoteWords != null && was.quoteWords !== quoteMark) why.push('the quote descriptions in the list changed');
  return why.length ? why.slice(0, 3).join(', ') : 'the wording changed';
}

export function scriptState(pack: LangPack, rules: Rules, policies: readonly Policy[], rec: ScriptApproval | undefined): ScriptLangState {
  const version = scriptVersion(pack, rules, policies);
  const mark = rec?.approved ?? null;
  const approved = !!mark && mark.version === version;
  const last = mark ?? (rec?.history.length ? rec.history[rec.history.length - 1] : null);
  const returned = !approved && last
    ? { was: last.version, why: driftWhy(last, scriptNames(pack, rules), fingerprint(quoteWords(pack, policies).join('\n'))), at: rec?.draft?.at ?? null }
    : null;
  return {
    lang: pack.meta.code, name: pack.meta.name, version, approved, approval: approved ? mark : null, returned,
    packStatus: pack.meta.status, unreviewed: [...pack.meta.unreviewed],
    words: approved && mark ? 'Approved by ' + mark.by + ' on ' + istLong(mark.at) + '.' : 'Draft, not yet approved by your compliance lead',
  };
}

/** Approval state of every language Ria may speak (the enabled languages that have a pack). */
export async function scriptStates(ctx: Pick<Ctx, 'store' | 'rules'>): Promise<ScriptLangState[]> {
  const policies = await ctx.store.list('policy');
  const langs = enabledPacks(ctx.rules);
  const out: ScriptLangState[] = [];
  for (const pack of langs) out.push(scriptState(pack, ctx.rules, policies, await ctx.store.get('scriptApproval', pack.meta.code)));
  return out;
}

function enabledPacks(rules: Rules): LangPack[] {
  const on = new Set(rules.languages?.enabled ?? []);
  const packs = listPacks();
  return on.size ? packs.filter(p => on.has(p.meta.code)) : packs;
}

/** Every line of one language, worded for one customer, with the version it belongs to. */
export function scriptFor(lang: LangCode, rules: Rules, policy: Policy, policies: readonly Policy[], now: Date): { lang: LangCode; version: string; lines: ListedLine[] } {
  const pack = getPack(lang);
  return { lang: pack.meta.code, version: scriptVersion(pack, rules, policies), lines: scriptListing(pack, { policy, rules, now, slots: buildSlots(now, rules) }) };
}

const LANG_WORD = (lang: LangCode): string => (hasPack(lang) ? getPack(lang).meta.name : lang);

export const approveScript = defineCommand({
  name: 'script.approve',
  summary: 'Approve the script of one language at the version on screen (administrator)',
  allow: ['admin'],
  schema: z.object({ lang: z.string().trim().toLowerCase().min(2).max(3), version: z.string().trim().min(1).max(16) }),
  async run(ctx, a) {
    if (!hasPack(a.lang)) throw new CommandError('bad_request', 'There is no script in that language.');
    const pack = getPack(a.lang);
    const policies = await ctx.store.list('policy');
    const now = scriptVersion(pack, ctx.rules, policies);
    if (now !== a.version) {
      throw new CommandError('conflict', 'The ' + pack.meta.name + ' wording changed after you opened it: it is now version ' + now + '. Read it again before you approve it.');
    }
    const rec: ScriptApproval = (await ctx.store.get('scriptApproval', pack.meta.code)) ?? { id: pack.meta.code, lang: pack.meta.code, approved: null, draft: null, history: [] };
    if (rec.approved?.version === now) throw new CommandError('conflict', 'The ' + pack.meta.name + ' script version ' + now + ' is already approved.');
    const mark: ScriptApprovalMark = {
      version: now, by: ctx.actor.name, role: ctx.actor.role, at: istIso(ctx.now),
      names: scriptNames(pack, ctx.rules), quoteWords: fingerprint(quoteWords(pack, policies).join('\n')),
    };
    rec.approved = mark; rec.draft = null; rec.history.push(mark);
    await ctx.store.put('scriptApproval', rec.id, rec);
    ctx.audit('script', 'Approved the ' + pack.meta.name + ' script, version ' + now + '.');
    return { state: scriptState(pack, ctx.rules, policies, rec) };
  },
});

/** Run after Rules change, a list is loaded or the product is updated: an approved version that no
    longer matches the wording returns to draft, once, with an Activity entry saying why. */
export const checkScriptVersions = defineCommand({
  name: 'script.checkVersions',
  summary: 'Return an approved script to draft when its wording has changed',
  allow: [],
  schema: z.object({}),
  async run(ctx) {
    const policies = await ctx.store.list('policy');
    const returned: string[] = [];
    for (const rec of await ctx.store.list('scriptApproval')) {
      if (!rec.approved || !hasPack(rec.lang)) continue;
      const pack = getPack(rec.lang);
      const now = scriptVersion(pack, ctx.rules, policies);
      if (rec.approved.version === now) continue;
      const why = driftWhy(rec.approved, scriptNames(pack, ctx.rules), fingerprint(quoteWords(pack, policies).join('\n')));
      const was = rec.approved.version;
      rec.approved = null; rec.draft = { at: istIso(ctx.now), was, now };
      await ctx.store.put('scriptApproval', rec.id, rec);
      ctx.audit('script', LANG_WORD(rec.lang) + ' script version ' + was + ' returned to draft because ' + why + '. New version ' + now + ' needs approval.');
      returned.push(rec.lang);
    }
    return { returned };
  },
});

export const scriptCommands = [approveScript, checkScriptVersions];

/* ---------- Which languages Ria may speak now ---------- */

/** Whether a language must be approved before Ria uses it; a missing setting counts as required. */
export function approvalRequired(rules: Pick<Rules, 'languages'>): boolean {
  return rules.languages?.requireApproval !== false;
}

/** The languages Ria may speak on a call or write in a message right now: switched on in Rules, with a pack, and,
    while Rules require approval, approved by the compliance lead at the script's current version. In the order
    of the enabled list. Empty when none is. */
export async function speakableLangs(ctx: Pick<Ctx, 'store' | 'rules'>): Promise<LangCode[]> {
  const rules = ctx.rules;
  const on = Array.isArray(rules.languages?.enabled) ? rules.languages.enabled : [];
  const packs = [...new Set(on.map(l => String(l).toLowerCase()))].filter(hasPack);
  if (!packs.length || !approvalRequired(rules)) return packs;
  const policies = await ctx.store.list('policy');
  const out: LangCode[] = [];
  for (const lang of packs) {
    const state = scriptState(getPack(lang), rules, policies, await ctx.store.get('scriptApproval', lang));
    if (state.approved) out.push(lang);
  }
  return out;
}

/** The first wanted language Ria may speak, else the default language when she may speak it; null when neither. */
export function chooseLang(available: readonly LangCode[], rules: Pick<Rules, 'languages'>, ...wanted: Array<LangCode | null | undefined>): LangCode | null {
  for (const l of wanted) { const c = l ? String(l).toLowerCase() : ''; if (c && available.includes(c)) return c; }
  const d = rules.languages?.default ? String(rules.languages.default).toLowerCase() : '';
  return d && available.includes(d) ? d : null;
}

/** The sentence given when no language may be used, for the person or the scheduler that asked. */
export function noLanguageWords(rules: Pick<Rules, 'languages' | 'agentName'>, available: readonly LangCode[] = [], customerLang?: LangCode | null): string {
  const ria = rules.agentName || 'Ria';
  const on = (rules.languages?.enabled ?? []).filter(hasPack);
  if (!on.length) return 'No call language with a script is switched on, so ' + ria + ' cannot call or send messages. An administrator switches one on on the Rules screen.';
  if (!available.length) {
    return 'No call language has an approved script, so ' + ria + ' cannot call or send messages. An administrator approves the script of ' +
      orList(on.map(LANG_WORD)) + ' on the Script screen first.';
  }
  const d = rules.languages?.default;
  const named = [customerLang ? LANG_WORD(customerLang) + ' (the customer\'s language)' : '', d ? LANG_WORD(d) + ' (the default language)' : ''].filter(Boolean);
  return 'The script is not approved in ' + (orList(named) || 'this language') + ', so ' + ria + ' does not use it. An administrator approves it on the Script screen first.';
}

/** 'English', 'English or Hindi', 'English, Hindi, Hinglish or Tamil' */
function orList(words: readonly string[]): string {
  return words.length < 3 ? words.join(' or ') : words.slice(0, -1).join(', ') + ' or ' + words[words.length - 1];
}
