/* The Rules screen: every setting an administrator can change, checked field by field, each
   change written to the Activity log in words, and "Restore defaults", which keeps the
   broker's own figures as they are. */
import { maskNumbersIn } from './phone.js';
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx } from '../kernel.js';
import type { LangCode } from '../kernel.js';
import { defaultRules, type MoneyRules, type Rules } from '../types.js';
import { fmtTime, grp } from '../format.js';
import { istIso, LEGAL_WINDOW, parseHM, windowLabel } from '../time.js';
import { hasPack } from '../langs/index.js';
import { loadTeam } from '../people/roster.js';
import { languageName } from './languages.js';

export const CADENCE_CHOICES = [45, 30, 21, 15, 10, 7, 3, 1] as const;
export const GAP_CHOICES = [2, 3, 4, 6] as const;
export const WAIT_CHOICES = [20, 30, 45, 60, 90, 120, 180] as const;
export const ATTEMPTS_RANGE = [1, 5] as const;
export const CYCLE_CALLS_RANGE = [1, 15] as const;
export const MONEY_MAX = { brokeragePct: 100, costPerMinute: 1000, pilotFee: 10_000_000 } as const;

/* ---------- what may be sent ---------- */
const hm = z.string().regex(/^\d{2}:\d{2}$/, 'Give times as HH:MM, for example 10:00.');
const figure = z.union([z.number(), z.string(), z.null()]).optional();
export const rulesPatchSchema = z.object({
  cadenceDays: z.array(z.number().int()).optional(),
  callingWindow: z.object({ start: hm, end: hm }).strict().optional(),
  maxAttempts: z.number().int().optional(),
  retryGapHours: z.number().optional(),
  maxCallsPerCycle: z.number().int().optional(),
  transferDesk: z.string().max(80).optional(),
  transferBackup: z.string().max(80).optional(),
  handoverWaitSecs: z.number().int().optional(),
  brokerName: z.string().max(200).optional(),
  agentName: z.string().max(200).optional(),
  insurers: z.record(z.string().max(20), z.string().max(200)).optional(),
  languages: z.object({ enabled: z.array(z.string().max(12)).max(30).optional(), default: z.string().max(12).optional(), requireApproval: z.boolean().optional() }).strict().optional(),
  /** stop all calling at once (true) or resume it (false) */
  callingPaused: z.boolean().optional(),
  /** why calling is paused, shown with the pause */
  callingPausedReason: z.string().max(300).optional(),
  money: z.object({ brokeragePct: figure, costPerMinute: figure, pilotFee: figure }).strict().optional(),
  /** the fact sheet (RR-217): free text, capped so one field cannot flood the Activity log */
  facts: z.object({
    company: z.string().max(2000, 'Keep each fact under 2000 characters.').optional(),
    plans: z.string().max(2000, 'Keep each fact under 2000 characters.').optional(),
    offerTerms: z.string().max(2000, 'Keep each fact under 2000 characters.').optional(),
    neverPromise: z.string().max(2000, 'Keep each fact under 2000 characters.').optional(),
  }).strict().optional(),
}).strict();
export type RulesPatch = z.infer<typeof rulesPatchSchema>;

const bad = (msg: string): never => { throw new CommandError('bad_request', msg); };

export function cleanName(s: unknown): string { return String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 48); }

/** One of the broker's figures: empty stays empty (never defaulted), otherwise a number from 0 to max with
    at most two decimals. Rupee signs, commas and percent signs are allowed around it. */
export function readFigure(v: unknown, key: keyof typeof MONEY_MAX): number | null {
  if (v === null || v === undefined) return null;
  const raw = String(v).replace(/[₹,%\s]/g, '').replace(/^rs\.?/i, '');
  if (raw === '') return null;
  const max = MONEY_MAX[key];
  if (!/^\d+(\.\d{1,2})?$/.test(raw) || Number(raw) > max) {
    bad(key === 'brokeragePct' ? 'Enter brokerage as a percent between 0 and 100, for example 15 or 17.5.'
      : key === 'costPerMinute' ? 'Enter the cost per minute in rupees, for example 6 or 7.50.'
        : 'Enter the fee in rupees, for example 75000.');
  }
  return Number(raw);
}

export interface RulesCheckEnv {
  /** names of the people on the team */
  team: readonly string[];
  /** whether a language has a pack */
  hasPack: (lang: LangCode) => boolean;
  /** who makes the change and when (India time ISO), for a pause of calling */
  by?: string;
  at?: string;
}

/** The rules after the patch, every field checked; throws a CommandError that says what to fix. */
export function applyRulesPatch(cur: Rules, patch: RulesPatch, env: RulesCheckEnv): Rules {
  const next: Rules = structuredClone(cur);
  if (patch.cadenceDays) {
    const off = patch.cadenceDays.filter((d) => !(CADENCE_CHOICES as readonly number[]).includes(d));
    if (off.length) bad('Reminder days can be ' + CADENCE_CHOICES.join(', ') + ' days before expiry.');
    const days = [...new Set(patch.cadenceDays)].sort((a, b) => b - a);
    if (!days.length) bad('Keep at least one reminder day.');
    next.cadenceDays = days;
  }
  if (patch.callingWindow) {
    const s = parseHM(patch.callingWindow.start), e = parseHM(patch.callingWindow.end);
    if (s >= 24 * 60 || e > 24 * 60 || patch.callingWindow.start.slice(3) > '59' || patch.callingWindow.end.slice(3) > '59') bad('Give times as HH:MM, for example 10:00.');
    if (s >= e) bad('Calling hours must end after they start.');
    if (s < LEGAL_WINDOW.start || e > LEGAL_WINDOW.end) bad('Calling hours can only be set between 9 AM and 9 PM.');
    next.callingWindow = { ...next.callingWindow, start: patch.callingWindow.start, end: patch.callingWindow.end };
  }
  if (patch.maxAttempts !== undefined) {
    if (patch.maxAttempts < ATTEMPTS_RANGE[0] || patch.maxAttempts > ATTEMPTS_RANGE[1]) bad('Attempts per reminder can be 1 to 5.');
    next.maxAttempts = patch.maxAttempts;
  }
  if (patch.retryGapHours !== undefined) {
    if (!(GAP_CHOICES as readonly number[]).includes(patch.retryGapHours)) bad('Hours between attempts can be ' + GAP_CHOICES.join(', ') + '.');
    next.retryGapHours = patch.retryGapHours;
  }
  if (patch.maxCallsPerCycle !== undefined) {
    if (patch.maxCallsPerCycle < CYCLE_CALLS_RANGE[0] || patch.maxCallsPerCycle > CYCLE_CALLS_RANGE[1]) bad('Most calls to one customer per cycle can be 1 to 15.');
    next.maxCallsPerCycle = patch.maxCallsPerCycle;
  }
  if (patch.transferDesk !== undefined) {
    if (!env.team.includes(patch.transferDesk)) bad('The renewal desk for handovers must be someone on your team. Add them on the Team screen first.');
    next.transferDesk = patch.transferDesk;
  }
  if (patch.transferBackup !== undefined) {
    if (patch.transferBackup !== '' && !env.team.includes(patch.transferBackup)) bad('The handover backup must be someone on your team, or no backup.');
    next.transferBackup = patch.transferBackup;
  }
  if (patch.handoverWaitSecs !== undefined) {
    if (!(WAIT_CHOICES as readonly number[]).includes(patch.handoverWaitSecs)) bad('The wait before a handover becomes a task can be ' + WAIT_CHOICES.join(', ') + ' seconds.');
    next.handoverWaitSecs = patch.handoverWaitSecs;
  }
  if (patch.brokerName !== undefined) {
    const n = cleanName(patch.brokerName);
    if (!n) bad('Enter the broker name Ria calls on behalf of.');
    next.brokerName = n;
  }
  if (patch.agentName !== undefined) {
    const n = cleanName(patch.agentName);
    if (!n) bad('Enter the name the AI assistant uses.');
    next.agentName = n;
  }
  if (patch.insurers) {
    for (const [k, v] of Object.entries(patch.insurers)) {
      if (!(k in cur.insurers)) bad('There is no insurer ' + k + ' to rename.');
      const n = cleanName(v);
      if (!n) bad('Give each insurer a name.');
      next.insurers[k] = n;
    }
    const names = Object.values(next.insurers).map((x) => x.toLowerCase());
    const clash = names.find((x, i) => names.indexOf(x) !== i);
    if (clash) bad('Another insurer is already called ' + Object.values(next.insurers).find((x) => x.toLowerCase() === clash) + '. Give each insurer its own name.');
  }
  if (patch.languages) {
    const curL = cur.languages ?? { enabled: [], default: 'en' };
    const enabled = [...new Set((patch.languages.enabled ?? curL.enabled ?? []).map((x) => String(x).toLowerCase()))];
    if (!enabled.length) bad('Keep at least one call language.');
    const none = enabled.filter((l) => !env.hasPack(l));
    if (none.length) bad('There is no language pack for ' + none.map(languageName).join(', ') + ', so Ria cannot speak it yet.');
    const def = String(patch.languages.default ?? curL.default ?? '').toLowerCase();
    if (!enabled.includes(def)) bad('The default language must be one of the call languages.');
    const requireApproval = patch.languages.requireApproval ?? (curL.requireApproval !== false);
    next.languages = { enabled, default: def, requireApproval };
  }
  if (patch.callingPausedReason !== undefined && patch.callingPaused === undefined && cur.callingPaused !== true) {
    bad('A reason can only be given when calling is paused.');
  }
  if (patch.callingPaused === true) {
    const reason = maskNumbersIn(String(patch.callingPausedReason ?? '').replace(/\s+/g, ' ').trim()).slice(0, 300);
    if (cur.callingPaused !== true) {
      next.callingPaused = true;
      next.callingPausedBy = env.by ?? '';
      next.callingPausedAt = env.at ?? null;
    }
    next.callingPausedReason = reason || (cur.callingPaused === true ? cur.callingPausedReason ?? '' : '');
  } else if (patch.callingPaused === false) {
    next.callingPaused = false; next.callingPausedReason = ''; next.callingPausedBy = ''; next.callingPausedAt = null;
  } else if (patch.callingPausedReason !== undefined) {
    next.callingPausedReason = maskNumbersIn(String(patch.callingPausedReason).replace(/\s+/g, ' ').trim()).slice(0, 300);
  }
  if (patch.money) {
    const m: MoneyRules = { ...next.money };
    for (const k of ['brokeragePct', 'costPerMinute', 'pilotFee'] as const) {
      if (k in patch.money) m[k] = readFigure(patch.money[k], k);
    }
    next.money = m;
  }
  if (patch.facts) {
    const known = ['company', 'plans', 'offerTerms', 'neverPromise'] as const;
    for (const k of Object.keys(patch.facts)) {
      if (!(known as readonly string[]).includes(k)) bad('There is no fact sheet field ' + k + ' to change.');
    }
    const f = { ...(next.facts ?? { company: '', plans: '', offerTerms: '', neverPromise: '' }) };
    for (const k of known) {
      if (k in patch.facts) {
        const t = String(patch.facts[k] ?? '').replace(/\s+/g, ' ').trim();
        if (t.length > 2000) bad('Keep each fact under 2000 characters.');
        f[k] = t;
      }
    }
    next.facts = f;
  }
  return next;
}

/* ---------- words for the Activity log ---------- */

function hmWords(s: string, e: string): string {
  const f = (x: string): string => { const v = parseHM(x); return fmtTime(Math.floor(v / 60), v % 60).replace(':00', ''); };
  return f(s) + ' to ' + f(e) + ' IST';
}
export function figWords(v: number | null | undefined, kind?: 'pct'): string {
  if (v == null) return 'not set';
  if (kind === 'pct') return v + '%';
  const paise = Math.round(v * 100) % 100;
  return '₹' + grp(Math.floor(v)) + (paise ? '.' + String(paise).padStart(2, '0') : '');
}
/** A fact-sheet field in the Activity log: empty reads 'not set', long text is cut to 80 characters. */
export function factWords(v: string | null | undefined): string {
  const t = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!t) return 'not set';
  return t.length > 80 ? t.slice(0, 77) + '...' : t;
}
function langsWords(r: Rules): string { return r.languages.enabled.map(languageName).join(', ') + '; calls start in ' + languageName(r.languages.default) + ' when no preference is known'; }

/** Old and new value of every rule that changed, one sentence each, in the demo's words. */
export function ruleDiff(a: Rules, b: Rules): string[] {
  const out: string[] = [];
  const add = (label: string, x: string, y: string): void => { if (x !== y) out.push(label + ' changed from ' + x + ' to ' + y); };
  add('Reminder days', a.cadenceDays.join(', ') + ' days before expiry', b.cadenceDays.join(', ') + ' days before expiry');
  add('Calling hours', hmWords(a.callingWindow.start, a.callingWindow.end), hmWords(b.callingWindow.start, b.callingWindow.end));
  add('Attempts per reminder', String(a.maxAttempts), String(b.maxAttempts));
  add('Hours between attempts', String(a.retryGapHours), String(b.retryGapHours));
  add('Most calls to one customer per cycle', String(a.maxCallsPerCycle), String(b.maxCallsPerCycle));
  add('Renewal desk for handovers', a.transferDesk, b.transferDesk);
  add('Handover backup', a.transferBackup || 'no backup', b.transferBackup || 'no backup');
  add('Wait before a handover becomes a task', a.handoverWaitSecs + ' seconds', b.handoverWaitSecs + ' seconds');
  add('Broker name', a.brokerName, b.brokerName);
  add('AI assistant name', a.agentName, b.agentName);
  for (const k of Object.keys(b.insurers)) add('Insurer name', a.insurers[k] ?? 'none', b.insurers[k]);
  add('Call languages', langsWords(a), langsWords(b));
  add('Script approval before a language is used', a.languages?.requireApproval === false ? 'not required' : 'required', b.languages?.requireApproval === false ? 'not required' : 'required');
  add('Brokerage, percent of premium', figWords(a.money.brokeragePct, 'pct'), figWords(b.money.brokeragePct, 'pct'));
  add('Cost per connected minute', figWords(a.money.costPerMinute), figWords(b.money.costPerMinute));
  add('Fixed monthly or pilot fee', figWords(a.money.pilotFee), figWords(b.money.pilotFee));
  /* rules stored before the fact sheet existed carry no facts: read them as empty */
  const af = a.facts ?? { company: '', plans: '', offerTerms: '', neverPromise: '' };
  const bf = b.facts ?? { company: '', plans: '', offerTerms: '', neverPromise: '' };
  /* compared in full, not as the cut words: a change past the cut must still be saved and logged */
  const fact = (label: string, x = '', y = ''): void => {
    if (x === y) return;
    const was = factWords(x), now = factWords(y);
    out.push(was === now ? label + ' changed further on in the text beginning ' + now : label + ' changed from ' + was + ' to ' + now);
  };
  fact('Company facts', af.company, bf.company);
  fact('Plans facts', af.plans, bf.plans);
  fact('Offer-terms facts', af.offerTerms, bf.offerTerms);
  fact('Never-promise facts', af.neverPromise, bf.neverPromise);
  return out;
}

/** The Activity sentence for pausing or resuming all calling ('' when that did not change). */
export function pauseWords(a: Rules, b: Rules, ria = 'Ria'): string {
  const was = a.callingPaused === true, now = b.callingPaused === true;
  if (!was && now) {
    return 'All calling paused by ' + (b.callingPausedBy || 'an administrator') + (b.callingPausedReason ? ': ' + b.callingPausedReason : '') +
      '. ' + ria + ' dials nobody and no message goes to any customer until calling is resumed. Calls already in progress finish.';
  }
  if (was && !now) return 'All calling resumed. Calls and messages go out again as planned, inside calling hours.';
  if (was && now && (a.callingPausedReason ?? '') !== (b.callingPausedReason ?? '')) return 'Reason for the pause of all calling changed to: ' + (b.callingPausedReason || 'none given') + '.';
  return '';
}

/** The whole change as one sentence ('' when nothing changed). */
export function ruleChangeSummary(a: Rules, b: Rules): string {
  const d = ruleDiff(a, b);
  return d.length ? d.join('; ') + '.' : '';
}

/* ---------- defaults ---------- */

/** The rule fields "Restore defaults" puts back. The broker's figures, the fact sheet, the team, the
    comparison group, languages, provider settings and insurer names the broker's lists added are kept. */
export function restoredRules(cur: Rules, team: readonly string[]): Rules {
  const d = defaultRules();
  const next: Rules = structuredClone(cur);
  next.cadenceDays = d.cadenceDays.slice();
  next.callingWindow = { ...d.callingWindow };
  next.maxAttempts = d.maxAttempts;
  next.retryGapHours = d.retryGapHours;
  next.maxCallsPerCycle = d.maxCallsPerCycle;
  next.handoverWaitSecs = d.handoverWaitSecs;
  next.brokerName = d.brokerName;
  next.agentName = d.agentName;
  if (team.includes(d.transferDesk)) next.transferDesk = d.transferDesk;
  next.transferBackup = d.transferBackup && team.includes(d.transferBackup) ? d.transferBackup : '';
  for (const k of Object.keys(d.insurers)) if (k in next.insurers) next.insurers[k] = d.insurers[k];
  return next;
}

/** True when any rule differs from the defaults (the broker's figures and fact sheet do not count), or a comparison group is set. */
export function rulesChanged(r: Rules): boolean {
  const d = defaultRules();
  const pick = (x: Rules): unknown => ({
    cadenceDays: x.cadenceDays, start: x.callingWindow.start, end: x.callingWindow.end, maxAttempts: x.maxAttempts, retryGapHours: x.retryGapHours,
    maxCallsPerCycle: x.maxCallsPerCycle, transferDesk: x.transferDesk, transferBackup: x.transferBackup || '', handoverWaitSecs: x.handoverWaitSecs,
    brokerName: x.brokerName, agentName: x.agentName, insurers: Object.keys(d.insurers).map((k) => x.insurers[k] ?? null),
  });
  return JSON.stringify(pick(r)) !== JSON.stringify(pick(d)) || !!Number(r.holdoutPct);
}

/** The sentence under the Rules screen, as the demo words it. */
export function rulesFootnote(r: Rules): string {
  const d = defaultRules();
  return (rulesChanged(r) ? 'Some rules differ from the defaults.' : 'All rules are at their defaults.') +
    ' Defaults: reminders ' + d.cadenceDays.join(', ') + ' days before expiry, ' + d.maxAttempts + ' attempts, ' + d.retryGapHours + ' hours apart, calling hours ' +
    windowLabel(d.callingWindow) + '. Your figures are kept as they are.';
}

/* ---------- commands ---------- */

async function save(ctx: Ctx, before: Rules, after: Rules): Promise<string[]> {
  const pause = pauseWords(before, after, after.agentName || 'Ria');
  const lines = [...(pause ? [pause] : []), ...ruleDiff(before, after)];
  if (!lines.length) return lines;
  await ctx.store.saveRules(after);
  Object.assign(ctx.rules, structuredClone(after));
  for (const t of lines) ctx.audit('rule', t);
  return lines;
}

export const rulesUpdate = defineCommand({
  name: 'rules.update',
  summary: 'Change one or more rules',
  allow: ['admin'],
  schema: rulesPatchSchema,
  async run(ctx, patch): Promise<{ rules: Rules; changed: string[] }> {
    const before = await ctx.store.rules();
    const team = (await loadTeam(ctx.store, before)).map((m) => m.name);
    const after = applyRulesPatch(before, patch, { team, hasPack, by: ctx.actor.name, at: istIso(ctx.now) });
    const changed = await save(ctx, before, after);
    return { rules: after, changed };
  },
});

export const rulesRestoreDefaults = defineCommand({
  name: 'rules.restoreDefaults',
  summary: 'Put the rules back to their defaults; the broker\'s own figures are kept',
  allow: ['admin'],
  schema: z.object({}).strict(),
  async run(ctx): Promise<{ rules: Rules; changed: string[] }> {
    const before = await ctx.store.rules();
    const team = (await loadTeam(ctx.store, before)).map((m) => m.name);
    const after = restoredRules(before, team);
    const changed = await save(ctx, before, after);
    if (changed.length) ctx.audit('rule', 'Rules restored to their defaults. Your figures are kept.');
    return { rules: after, changed };
  },
});

export const rulesCommands = [rulesUpdate, rulesRestoreDefaults];
