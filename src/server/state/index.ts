/* What the screens receive (GET /api/state): everything the signed-in person needs, already
   filtered by what they may see. A POSP gets only their own customers, leads, calls, tasks and
   Activity entries; the desk and the administrator see the whole cycle.

   The shape follows the demo's screens, so their code can stay much as it was: the collections
   the demo kept in its state object (policies, leads, calls, audit, handovers, inbound,
   complaints), the rules in the shape the screens read from CONFIG, the team with who is away,
   and the signed-in person. Figures the server also decides on or exports come from the core's
   own selectors, never worked out a second time in the browser: the dashboard (with cost from
   measured usage), the renewal estimate, team tasks, why Ria is not calling a customer, the
   reminder line, consent and the checks on every call.

   Nothing here carries a full phone number: policies hold only the masked form, and the phone
   store is never read. */
import type { Actor, AuditEntry, Store } from '../../core/kernel.js';
import type { CallRecord, Lead, Policy, Rules } from '../../core/types.js';
import type { BuildClientState } from '../contracts.js';
import { istDate, istIso, inCallingWindow, windowLabel } from '../../core/time.js';
import { can, seesCall, seesLead, seesPolicy, type Action } from '../../core/people/permissions.js';
import { loadTeam } from '../../core/people/roster.js';
import { buildTasks, handoverRuleText, loadTaskInput, taskView, type Task } from '../../core/people/tasks.js';
import { noCallReason, callingWindowReason, dialCount } from '../../core/calls/eligibility.js';
import { timeline } from '../../core/calls/cadence.js';
import { heldOut } from '../../core/calls/holdout.js';
import { payable } from '../../core/calls/book.js';
import { computeBook } from '../../core/dashboard/index.js';
import { renewalScore, scoreSummary, scoreOrder, speedToLeadBonus, leadAgeMinutes, type RenewalScore } from '../../core/scoring/index.js';
import { callChecks, hasException } from '../../core/compliance/checks.js';
import { consentOf, consentRegister } from '../../core/compliance/consent.js';
import { complianceStatus } from '../../core/compliance/status.js';
import { incidentsView } from '../../core/compliance/incidents.js';
import { scriptFor, scriptStates, speakableLangs } from '../../core/compliance/script.js';
import { contractColumns } from '../../core/data/contract.js';
import { windowDaysOf } from '../../core/data/import.js';
import { CADENCE_CHOICES, GAP_CHOICES, WAIT_CHOICES, rulesChanged, rulesFootnote } from '../../core/data/rules.js';
import { defaultRules } from '../../core/types.js';
import { getPack, hasPack, listPacks, MESSAGE_KEYS, MESSAGE_NAMES } from '../../core/langs/index.js';
import { LIST_PRICES } from './prices.js';
import { reviewReasons, REVIEW_WORDS } from '../../core/scoring/lead-qual.js';
import { leadRow } from '../../core/data/lead-list.js';
import { advisorBrief, advisorOffer, freeAdvisor } from '../../core/people/advisor.js';
import { followUpPreview } from '../../core/calls/followup.js';
import { agentState, NO_AGENT_ENV, type AgentEnv } from './agents.js';

/** the newest Activity entries a screen loads; older ones are in the Activity export */
export const AUDIT_LIMIT = 3000;

const ACTIONS: Action[] = [
  'rules', 'import', 'export', 'pay', 'reassign', 'undoDnc', 'seeAll', 'allowOutsideHours',
  'team', 'approveScript', 'setAwayOthers', 'complaintUpdate', 'note', 'pause', 'lost', 'complaint', 'task', 'accept', 'dnc',
];

/** The renewal estimate in a compact form: the screens take labels and groups from the model they already hold. */
export type ScoreView =
  | { scored: false; reason: string; handling: RenewalScore['handling'] }
  | {
    scored: true; prob: number; band: { key: string; label: string };
    /** supplied inputs as [key, value in words, percentage points, direction, where it came from] */
    factors: Array<[string, string, number, string, string]>;
    /** inputs not supplied as [key, why, percentage points, direction] */
    missing: Array<[string, string, number, string]>;
    handling: RenewalScore['handling'];
    callHelp: { pp: number; premium: number; prob: number; reached: boolean } | null;
    calls: { tries: number; answered: number };
  };

const round1 = (n: number): number => Math.round(n * 10) / 10;

function compactScore(sc: RenewalScore): ScoreView {
  if (!sc.scored) return { scored: false, reason: sc.reason, handling: sc.handling };
  return {
    scored: true, prob: Math.round(sc.prob * 10000) / 10000, band: sc.band,
    factors: sc.factors.map((f): [string, string, number, string, string] => [f.key, f.value, round1(f.pp), f.direction, f.source]),
    missing: sc.missing.map((f): [string, string, number, string] => [f.key, f.why, round1(f.pp), f.direction]),
    handling: sc.handling,
    callHelp: sc.callHelp ? { pp: round1(sc.callHelp.pp), premium: Math.round(sc.callHelp.premium), prob: Math.round(sc.callHelp.prob * 10000) / 10000, reached: sc.callHelp.reached } : null,
    calls: { tries: sc.calls.tries, answered: sc.calls.answered },
  };
}

/** what is connected, read from the server's status list; a part that is not listed counts as not connected.
    `real` is false when the part works but reaches nobody (demo mode writes messages to the log, simulated calls). */
export interface Connection { ok: boolean; real: boolean; detail: string }
const NOT_REAL = /not connected|not configured|never sent|server log|reaches nobody|simulated|nobody is dialled/i;
function connection(parts: { part: string; ok: boolean; detail: string }[], re: RegExp): Connection {
  const hit = parts.filter(p => re.test(p.part));
  if (!hit.length) {
    const any = parts.find(p => /calls and messages/i.test(p.part));
    return { ok: false, real: false, detail: any ? any.detail : 'not connected' };
  }
  const ok = hit.every(p => p.ok), detail = hit.map(p => p.detail).join('; ');
  return { ok, real: ok && !NOT_REAL.test(detail), detail };
}

function byNewest<T extends { at: string }>(a: T, b: T): number { return a.at < b.at ? 1 : a.at > b.at ? -1 : 0; }

/** The Rules screen's settings in the shape the screens read them (the demo's CONFIG). */
function configOf(rules: Rules, adminName: string) {
  return {
    brokerName: rules.brokerName,
    agentVoiceName: rules.agentName || 'Ria',
    agentNameByLang: rules.agentNameByLang ?? {},
    insurers: rules.insurers,
    cadenceDays: rules.cadenceDays.slice(),
    callingWindow: { start: rules.callingWindow.start, end: rules.callingWindow.end, tzLabel: 'IST', utcOffsetMin: rules.callingWindow.utcOffsetMin ?? 330 },
    maxAttempts: rules.maxAttempts,
    retryGapHours: rules.retryGapHours,
    maxCallsPerCycle: rules.maxCallsPerCycle,
    transferDesk: rules.transferDesk,
    transferBackup: rules.transferBackup,
    handoverWaitSecs: rules.handoverWaitSecs,
    holdoutPct: rules.holdoutPct,
    money: { brokeragePct: rules.money?.brokeragePct ?? null, costPerMinute: rules.money?.costPerMinute ?? null, pilotFee: rules.money?.pilotFee ?? null },
    /* the fact sheet (RR-217); rules stored before it existed carry none */
    facts: { ...(rules.facts ?? { company: '', plans: '', offerTerms: '', neverPromise: '' }) },
    /* a missing setting counts as required (the core's approvalRequired) */
    languages: { enabled: rules.languages.enabled.slice(), default: rules.languages.default, requireApproval: rules.languages.requireApproval !== false },
    /* Stop all calling: every screen shows a bar while it is on */
    callingPaused: rules.callingPaused === true
      ? { on: true, reason: rules.callingPausedReason ?? '', by: rules.callingPausedBy ?? '', at: rules.callingPausedAt ?? null }
      : { on: false, reason: '', by: '', at: null },
    paymentLinkBase: rules.paymentLinkBase,
    callerId: rules.callerId,
    team: rules.team,
    admin: { name: adminName },
  };
}

export interface StateExtra {
  demo: boolean; status: { part: string; ok: boolean; detail: string }[];
  /** demo mode taking calls in a browser over LiveKit: calls are real conversations, not simulated */
  browserCalls?: boolean;
  /** the server's settings the agent builder shows (language model, speech); absent: none of them set */
  agents?: AgentEnv;
  /** this server keeps the audio of its calls, so the Live call screen shows the notice */
  recording?: boolean;
}

/* ---------- estimates kept between requests ----------
   The estimate of a policy depends on the policy, its calls this cycle, the rules and the day. It is worked out
   once and kept until one of those changes, so a delta (and the whole-list figures in it) costs the touched
   policies only, and the full state works each one out once instead of three times. */
const SCORE_CACHE_MAX = 50_000;
const scoreCache = new Map<string, { head: string; sig: string; score: RenewalScore }>();
function scoreKeeper(rules: Rules, now: Date) {
  const head = istDate(now) + '|' + JSON.stringify(rules);
  return (p: Policy, c: { now: Date; rules: Rules; calls: readonly CallRecord[] }): RenewalScore => {
    /* a new lead's estimate also changes by the minute: the bonus ends five minutes after arrival (RR-221) */
    const fresh = speedToLeadBonus(p, now) ? '|new ' + Math.round(leadAgeMinutes(p, now) ?? 0) : '';
    const sig = JSON.stringify(p) + (c.calls.length ? '|' + JSON.stringify(c.calls) : '') + fresh;
    const hit = scoreCache.get(p.no);
    if (hit && hit.head === head && hit.sig === sig) return hit.score;
    const score = renewalScore(p, { ...c, now, rules });
    if (scoreCache.size >= SCORE_CACHE_MAX) scoreCache.clear();
    scoreCache.set(p.no, { head, sig, score });
    return score;
  };
}
/** for tests: forget every kept estimate */
export function forgetKeptEstimates(): void { scoreCache.clear(); }

/** everything the state is made from, read in one snapshot */
async function readAll(store: Store, rules: Rules) {
  const [allPolicies, allLeads, allCalls, starts, handovers, inbound, complaints, consentLog, imports, status, team, taskStates] = await Promise.all([
    store.list('policy'), store.list('lead'), store.list('call'), store.list('callStart'), store.list('handover'),
    store.list('inboundReply'), store.list('complaint'), store.list('consentChange'),
    store.list('importBatch', { orderBy: 'at', desc: true, limit: 5 }), complianceStatus(store), loadTeam(store, rules), store.list('taskState'),
  ]);
  /* the languages Ria may speak now; the policies are already read, so they are not read again */
  const reuse = { get: store.get.bind(store), list: ((kind: string, q?: unknown) => (kind === 'policy' && !q ? Promise.resolve(allPolicies) : store.list(kind as 'policy', q as undefined))) } as unknown as Store;
  const [langs, postCalls] = await Promise.all([speakableLangs({ store: reuse, rules }), store.list('postCall')]);
  return { allPolicies, allLeads, allCalls, starts, handovers, inbound, complaints, consentLog, imports, status, team, taskStates, langs, postCalls };
}
type All = Awaited<ReturnType<typeof readAll>>;

/** who sees what, and the per-policy and whole-list pieces of the state, shared by the full state and the delta */
function viewer(all: All, rules: Rules, actor: Actor, now: Date) {
  const byNo = new Map(all.allPolicies.map(p => [p.no, p]));
  const sees = (no: string | undefined, owner?: string | null): boolean => {
    const p = no ? byNo.get(no) : undefined;
    return seesPolicy(actor, p ?? (owner != null ? { agent: owner } : null));
  };
  const callsOf = new Map<string, CallRecord[]>();
  for (const c of all.allCalls) { const l = callsOf.get(c.policyNo); if (l) l.push(c); else callsOf.set(c.policyNo, [c]); }
  const scoreOf = scoreKeeper(rules, now);
  const liveOf = new Map(all.starts.filter(s => s.state !== 'finished').map(s => [s.policyNo, s]));
  const policyView = (p: Policy, idx: number) => {
    const own = callsOf.get(p.no) ?? [];
    return {
      ...p,
      idx,
      /* from the rules as they are now, not the flag stored when the share was last set; a group already reported
         to Halley Desk (outcome events on) stays */
      holdout: heldOut(p, rules.holdoutPct),
      payable: payable(p),
      dials: dialCount(own),
      /* the reason calls.start would give, in the same order (eligibility.ts) */
      noCall: noCallReason(p, rules, now, own, { live: liveOf.get(p.no) ?? null, langs: all.langs }),
      score: compactScore(scoreOf(p, { now, rules, calls: own })),
      /* the lead score and the spec's lead fields (RR-290, RR-294); the order is score.leadOrder */
      lead: leadFields(p, own),
      timeline: timeline(p, rules, now, own).map(({ title: _t, ...it }) => it),
      consentRow: consentOf(p, all.status),
    };
  };
  const repliedNos = new Set(all.inbound.filter(m => m.kind !== 'missed').map(m => m.policyNo));
  const leadById = new Map(all.allLeads.map(l => [l.id, l]));
  const leadByNo = new Map(all.allLeads.map(l => [l.policyNo, l]));
  const fieldsKept = new Map<string, ReturnType<typeof leadRow>>();
  const leadFields = (p: Policy, own: CallRecord[]) => {
    const sc = scoreOf(p, { now, rules, calls: own });
    const mine = (p.leadId ? leadById.get(p.leadId) : undefined) ?? leadByNo.get(p.no);
    const r = fieldsKept.get(p.no) ?? leadRow(p, { rules, now, leads: mine ? [mine] : [],
      estimate: () => (sc.scored ? sc.prob : null), opened: (no) => repliedNos.has(no) });
    fieldsKept.set(p.no, r);
    return { score: r.score, state: r.state, city: r.city, source: r.source, last_event: r.last_event, current_plan: r.current_plan };
  };
  /* what the lead card shows beside the call's outcome (RR-299, RR-301, RR-302, RR-305) */
  const leadView = (l: Lead) => {
    const p = byNo.get(l.policyNo);
    const q = l.qualification ?? null;
    const why = reviewReasons(q);
    return {
      ...l,
      review: why.length ? { waiting: true, why: why.map(w => REVIEW_WORDS[w]) } : null,
      brief: p ? advisorBrief(p, l, rules) : null,
      offer: q && p ? advisorOffer(q.evaluation, { rules, now, advisor: freeAdvisor(all.team, rules, p.agent) }) : null,
      followUp: p ? followUpPreview(l, p, rules, now) : null,
    };
  };
  /* RR-313: the post-call summary goes with its call, so a reloaded screen still shows it */
  const postCallOf = new Map(all.postCalls.map(x => [x.callId, x]));
  const callView = (c: CallRecord) => { const k = callChecks(c); const pc = postCallOf.get(c.id); return { ...c, checks: k, exception: hasException(k, c), ...(pc ? { postCall: pc } : {}) }; };
  const seesLeadRec = (l: Lead) => seesLead(actor, l, byNo.get(l.policyNo));
  const seesCallRec = (c: CallRecord) => seesCall(actor, c, byNo.get(c.policyNo));
  const seesHandover = (h: All['handovers'][number]) => sees(h.policyNo, h.owner) || h.target === actor.name || h.backup === actor.name;
  const seesInbound = (m: All['inbound'][number]) => sees(m.policyNo);
  const seesComplaint = (k: All['complaints'][number]) => sees(k.policyNo, byNo.get(k.policyNo)?.agent ?? k.by);
  const seesConsent = (x: All['consentLog'][number]) => sees(x.policyNo);
  const seesAudit = (e: AuditEntry) => can(actor.role, 'seeAll') || e.who === actor.name || (!!e.policyNo && sees(e.policyNo));
  const auditView = (e: AuditEntry) => ({ ...e, name: e.policyNo ? byNo.get(e.policyNo)?.name ?? '' : '' });
  const visiblePolicies = all.allPolicies.filter(p => seesPolicy(actor, p)).sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.no.localeCompare(b.no)));

  /** the figures over the whole list: recomputed on every delta, from estimates already kept */
  const figures = () => {
    const tasks = buildTasks({ now, rules, leads: all.allLeads, policies: all.allPolicies, handovers: all.handovers, inbound: all.inbound, complaints: all.complaints, states: all.taskStates });
    const tv = taskView(tasks, all.allPolicies, actor, now, 'all');
    const taskList: Array<Task & { group: string }> = [];
    for (const g of tv.groups) for (const t of g.tasks) taskList.push({ ...t, group: g.key });
    const batch = { now, rules, calls: all.allCalls, scoreOf };
    const register = consentRegister(all.allPolicies, actor, all.status);
    const incidents = incidentsView(all.complaints, all.allPolicies, actor, all.status);
    const me = all.team.find(m => m.id === actor.id) ?? all.team.find(m => m.name === actor.name) ?? null;
    return {
      now: istIso(now),
      today: istDate(now),
      user: {
        id: actor.id, name: actor.name, role: actor.role, title: me?.title ?? '', away: !!me?.away, memberId: me?.id ?? null,
        can: Object.fromEntries(ACTIONS.map(a => [a, can(actor.role, a)])) as Record<Action, boolean>,
      },
      team: all.team.map(m => ({ id: m.id, name: m.name, role: m.role, title: m.title, away: m.away })),
      handoverRule: handoverRuleText(all.team, rules),
      tasks: { list: taskList, open: tv.open },
      dashboard: computeBook({ now, rules, actor, policies: all.allPolicies, leads: all.allLeads, calls: all.allCalls, prices: LIST_PRICES, chartDays: 7 }),
      score: {
        summary: scoreSummary(visiblePolicies, batch), order: scoreOrder(visiblePolicies, batch).map(p => p.no),
        /* RR-292: the lead list worked highest lead score first; equal scores keep the list's order */
        leadOrder: visiblePolicies.map((p, i) => ({ no: p.no, i, s: leadFields(p, callsOf.get(p.no) ?? []).score.score }))
          .sort((a, b) => (b.s - a.s) || (a.i - b.i)).map(x => x.no),
      },
      compliance: {
        status: all.status,
        consent: { counts: register.counts, notes: register.notes },
        incidents: { rows: incidents.rows, counts: incidents.counts, routing: incidents.routing },
      },
      imports: all.imports.map(({ rejectsCsv, ...b }) => ({ ...b, hasRejects: !!rejectsCsv })),
      live: { calls: all.starts.filter(s => s.state !== 'finished' && sees(s.policyNo)).map(s => ({ ...s, name: byNo.get(s.policyNo)?.name ?? '' })) },
      rulesInfo: { callingNow: inCallingWindow(now, rules.callingWindow), hoursReason: callingWindowReason(rules, now)?.explain ?? '' },
    };
  };
  return {
    byNo, sees, visiblePolicies, policyView, leadView, callView, seesLeadRec, seesCallRec, seesHandover, seesInbound, seesComplaint, seesConsent,
    seesAudit, auditView, figures,
  };
}

export async function clientState(store: Store, rules: Rules, actor: Actor, now: Date, extra: StateExtra) {
  const [all, audit] = await Promise.all([readAll(store, rules), store.listAudit({ limit: AUDIT_LIMIT })]);
  const v = viewer(all, rules, actor, now);
  const admin = all.team.find(m => m.role === 'admin' && !m.away) ?? all.team.find(m => m.role === 'admin');
  const fig = v.figures();
  const policies = v.visiblePolicies;

  /* the script, worded for one of the person's own customers (the demo's choice: one with quotes and a no-claim bonus) */
  const states = await scriptStates({ store, rules });
  const sample = policies.find(p => (p.quotes || []).length >= 2 && p.ncb > 0 && !p.dnc) ?? policies[0] ?? null;
  const scriptLines: Record<string, ReturnType<typeof scriptFor>> = {};
  /* a language whose lines cannot be listed (a pack being edited, a line without a value) must not take every
     screen down with it: the Script screen says which language could not be shown, the rest of the state is sent */
  const scriptErrors: string[] = [];
  if (sample) {
    for (const s of states) {
      try { scriptLines[s.lang] = scriptFor(s.lang, rules, sample, all.allPolicies, now); }
      catch { scriptErrors.push(s.lang); }
    }
  }

  const enabled = rules.languages.enabled.filter(hasPack);
  const messages: Record<string, Record<string, string>> = {};
  for (const l of enabled) messages[l] = { ...getPack(l).messages };

  const builder = await agentState({ store, rules, actor, now, policies: all.allPolicies, calls: all.allCalls, env: extra.agents ?? NO_AGENT_ENV });

  const parts = extra.status;
  const calling = connection(parts, /voice|carrier|telephon/i);
  const simulator = !extra.browserCalls && (extra.demo || parts.some(p => /simulat/i.test(p.part + ' ' + p.detail) && p.ok));

  return {
    version: 1,
    now: fig.now,
    today: fig.today,
    demo: extra.demo,
    user: fig.user,
    config: configOf(rules, admin?.name ?? ''),
    rulesInfo: {
      changed: rulesChanged(rules),
      footnote: rulesFootnote(rules),
      defaults: (() => { const d = defaultRules(); return { cadenceDays: d.cadenceDays, maxAttempts: d.maxAttempts, retryGapHours: d.retryGapHours, callingWindow: d.callingWindow }; })(),
      choices: { cadenceDays: [...CADENCE_CHOICES], retryGapHours: [...GAP_CHOICES], handoverWaitSecs: [...WAIT_CHOICES] },
      callingNow: fig.rulesInfo.callingNow,
      windowLabel: windowLabel(rules.callingWindow),
      hoursReason: fig.rulesInfo.hoursReason,
    },
    langs: listPacks().map(p => ({
      code: p.meta.code, name: p.meta.name, nativeName: p.meta.nativeName, status: p.meta.status,
      enabled: enabled.includes(p.meta.code), unreviewed: p.meta.unreviewed.length,
    })),
    messages: { names: { ...MESSAGE_NAMES }, keys: [...MESSAGE_KEYS], byLang: messages },
    team: fig.team,
    handoverRule: fig.handoverRule,
    policies: policies.map(v.policyView),
    leads: all.allLeads.filter(v.seesLeadRec).sort(byNewest).map(v.leadView),
    calls: all.allCalls.filter(v.seesCallRec).sort(byNewest).map(v.callView),
    audit: audit.filter(v.seesAudit).map(v.auditView),
    handovers: all.handovers.filter(v.seesHandover).sort((a, b) => (a.raisedAt < b.raisedAt ? 1 : -1)),
    inbound: all.inbound.filter(v.seesInbound).sort(byNewest),
    complaints: all.complaints.filter(v.seesComplaint).sort(byNewest),
    consentLog: all.consentLog.filter(v.seesConsent).sort(byNewest),
    tasks: fig.tasks,
    dashboard: fig.dashboard,
    score: fig.score,
    script: { states, sample: sample ? sample.no : null, lines: scriptLines, unlisted: scriptErrors },
    compliance: fig.compliance,
    imports: fig.imports,
    importContract: { columns: contractColumns(windowDaysOf(rules)).map(c => ({ k: c.k, head: c.head, need: c.need, accepts: c.accepts })) },
    live: { simulator, recording: !!extra.recording, calls: fig.live.calls },
    connections: {
      calls: calling,
      whatsapp: connection(parts, /whatsapp/i),
      sms: connection(parts, /\bsms\b/i),
      payments: connection(parts, /payment/i),
    },
    status: parts,
    /* the agent builder (administrators and the desk; a POSP gets empty lists) */
    agents: builder.agents,
    integrations: builder.integrations,
    agentCatalog: builder.agentCatalog,
  };
}

/** what a page needs to catch up from the change it holds: GET /api/state/delta */
export interface DeltaAsk {
  /** the policies touched since the page's version, each with the names of people who could see it before or after */
  policies: Map<string, Set<string>>;
  /** the newest Activity entry the page holds (its id), so only newer ones are sent */
  auditAfter: number;
}
export const DELTA_AUDIT_LIMIT = 500;

/**
 * The records of the touched policies that this person may see, and the whole-list figures recomputed.
 *
 * A touched policy is named to a person only if they may see it now or could see it before (their name is on
 * the policy or one of its records before or after the change): a POSP never learns even the number of a
 * policy that was never theirs. For each named policy the page drops what it holds for that policy and puts in
 * what is sent (`groups`); `policy: null` means it is no longer theirs to see (or was erased).
 * Returns null when the page should fetch the whole state instead (too many Activity entries to catch up).
 */
export async function clientDelta(store: Store, rules: Rules, actor: Actor, now: Date, extra: StateExtra, ask: DeltaAsk) {
  const [all, audit] = await Promise.all([readAll(store, rules), store.listAudit({ limit: DELTA_AUDIT_LIMIT })]);
  const newer = audit.filter(e => Number(e.id) > ask.auditAfter);
  if (newer.length === audit.length && audit.length === DELTA_AUDIT_LIMIT) return null;
  const v = viewer(all, rules, actor, now);
  const fig = v.figures();
  const order = new Map(v.visiblePolicies.map((p, i) => [p.no, i]));
  const named = [...ask.policies].filter(([no, names]) => v.sees(no) || names.has(actor.name) || can(actor.role, 'seeAll')).map(([no]) => no);
  const want = new Set(named);
  const of = <T extends { policyNo: string }>(xs: T[], ok: (x: T) => boolean) => {
    const m = new Map<string, T[]>();
    for (const x of xs) if (want.has(x.policyNo) && ok(x)) { const l = m.get(x.policyNo); if (l) l.push(x); else m.set(x.policyNo, [x]); }
    return (no: string) => m.get(no) ?? [];
  };
  const leads = of(all.allLeads, v.seesLeadRec), calls = of(all.allCalls, v.seesCallRec), handovers = of(all.handovers, v.seesHandover);
  const inbound = of(all.inbound, v.seesInbound), complaints = of(all.complaints, v.seesComplaint), consentLog = of(all.consentLog, v.seesConsent);
  const groups = named.map(no => {
    const p = v.byNo.get(no);
    return {
      policyNo: no,
      policy: p && order.has(no) ? v.policyView(p, order.get(no)!) : null,
      leads: leads(no).map(v.leadView), calls: calls(no).map(v.callView), handovers: handovers(no), inbound: inbound(no), complaints: complaints(no), consentLog: consentLog(no),
    };
  });
  return {
    full: false as const,
    ...fig,
    live: { calls: fig.live.calls },
    groups,
    audit: newer.filter(v.seesAudit).map(v.auditView),
    status: extra.status,
  };
}
export type ClientDelta = NonNullable<Awaited<ReturnType<typeof clientDelta>>>;

export const buildClientState: BuildClientState = clientState;
/** the state builder with the server's settings for the agent builder (main.ts passes the configuration's) */
export function stateWithAgentEnv(env: AgentEnv): BuildClientState {
  return (store, rules, actor, now, extra) => clientState(store, rules, actor, now, { ...extra, agents: env });
}
export { agentEnvOf, type AgentEnv } from './agents.js';
export type ClientState = Awaited<ReturnType<typeof clientState>>;
export type { Lead, Policy };
