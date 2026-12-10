/* Starting and stopping a call. A person starts one from Renewals due or the lead card; the scheduler starts
   the ones the planner says are due (calls.runPlanned). Every start checks the same things the demo checks
   before dialling: do not call, the call limit, the other reasons Ria does not call, and calling hours. */
import { z } from 'zod';
import { CommandError, defineCommand, type Ctx, type LangCode } from '../kernel.js';
import type { CallReason, DialogueInput, Lead, Policy } from '../types.js';
import type { CallStart, StartReason } from '../types.calls.js';
import { buildSlots, callIdFor, inCallingWindow, istIso } from '../time.js';
import { hasPack, getPack } from '../langs/index.js';
import { chooseLang, noLanguageWords, speakableLangs } from '../compliance/script.js';
import { seesPolicy } from '../people/permissions.js';
import { transferTarget } from '../people/routing.js';
import { callingWindowReason, noCallReason } from './eligibility.js';
import { milestoneAt, planNext, type PlannedAction } from './cadence.js';
import { reportAssignment } from './holdout.js';
import { syncInList } from './links.js';
import { sendTemplate } from './messages.js';
import { agentConfigFor, defaultAgentFor, resolvedAgent } from '../agents/resolve.js';
import type { AgentConfig, AgentDoc } from '../agents/types.js';

/** Languages Ria may speak on a call now: switched on in Rules, with a pack, and approved at the current script
    version while Rules require approval (compliance/script.ts speakableLangs). */
export async function callLangs(ctx: Pick<Ctx, 'store' | 'rules'>): Promise<LangCode[]> {
  return speakableLangs(ctx);
}

/** the agent a call is asked to run with: a published version, or 'draft' for a test call from the builder */
export interface AgentChoice { id: string; version: number | 'draft' }

/** Which agent a call runs with when nobody chose one: the default agent for renewals (its live version), or none
    (the built-in script). */
export async function defaultAgentChoice(ctx: Pick<Ctx, 'store'>): Promise<AgentChoice | null> {
  const d = await defaultAgentFor(ctx.store, 'renewals');
  return d ? { id: d.agent.id, version: d.version.version } : null;
}

const langWord = (l: LangCode): string => (hasPack(l) ? getPack(l).meta.name : l);
const listWords = (xs: string[]): string => (xs.length <= 1 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1]);

/** What the script engine needs for one call (exported for the scheduler). The call starts in the language
    asked for, else the customer's preferred language, else the agent's default language, else the default,
    whichever Ria may speak now; the customer may switch only among the languages she may speak (and, with an
    agent, only among the agent's languages). Refused, with a reason that says what to approve, when there is none.

    The agent: the one given in `o.agent` (null: none); else the one recorded on the call's start (calls.start
    records the chosen agent, or the default renewals agent, when the call is asked for); else, for a call with no
    start record, the default renewals agent. Without one the built-in script runs as before. */
export async function buildDialogueInput(
  ctx: Pick<Ctx, 'store' | 'rules' | 'now'>, policy: Policy,
  o: { callId?: string; lang?: LangCode | null; reason?: CallReason; attempt?: number; agent?: AgentChoice | null } = {},
): Promise<DialogueInput> {
  const { rules, now } = ctx;
  let choice: AgentChoice | null;
  if (o.agent !== undefined) choice = o.agent;
  else {
    const start = o.callId ? await ctx.store.get('callStart', o.callId) : undefined;
    if (start?.agentId && start.agentVersion !== undefined) choice = { id: start.agentId, version: start.agentVersion };
    else if (start?.agentId) { const lv = (await ctx.store.get('agent', start.agentId))?.liveVersion; choice = lv != null ? { id: start.agentId, version: lv } : null; }
    else if (start) choice = null;
    else choice = await defaultAgentChoice(ctx);
  }
  let agent: { doc: AgentDoc; version: number | 'draft'; config: AgentConfig } | null = null;
  if (choice) { const a = await agentConfigFor(ctx.store, choice.id, choice.version); agent = { doc: a.agent, version: a.version, config: a.config }; }

  const speakable = await speakableLangs(ctx);
  const langs = agent ? speakable.filter(l => agent!.config.voice.langs.map(x => x.toLowerCase()).includes(l)) : speakable;
  if (agent && !langs.length) {
    throw new CommandError('blocked', 'The agent ' + agent.config.overview.name + ' speaks ' + listWords(agent.config.voice.langs.map(langWord)) +
      ', and ' + (agent.config.voice.langs.length > 1 ? 'none of them is' : 'it is not') + ' switched on with a script Ria may use now. An administrator switches the language on and approves its script, or adds another language to the agent.', { code: 'language' });
  }
  const lang = chooseLang(langs, rules, o.lang, policy.lang, agent?.config.voice.defaultLang);
  if (!lang) throw new CommandError('blocked', noLanguageWords(rules, langs, policy.lang), { code: 'language' });
  const calls = await ctx.store.list('call', { where: { policyNo: policy.no } });
  const reason: CallReason = o.reason ?? (policy.callbackAt && Date.parse(policy.callbackAt.at) <= now.getTime() + 30 * 60_000 ? 'callback' : 'first');
  const attempt = o.attempt ?? (milestoneAt(policy, calls, rules, istIso(now)).calls.length + 1);
  return {
    ...(o.callId ? { callId: o.callId } : {}),
    policy, rules, now,
    lang,
    attempt,
    reason: attempt > 1 && reason === 'first' ? 'retry' : reason,
    slots: buildSlots(now, rules),
    handoverTo: await transferTarget(ctx, policy),
    langs,
    /* true unless the call starts outside the calling hours (only a browser demo call can) */
    checks: { dnc: true, window: inCallingWindow(now, rules.callingWindow) },
    ...(agent ? { agent: resolvedAgent(agent.doc, agent.version, agent.config, policy, rules) } : {}),
  };
}

/** the agent a person asked for on calls.start, checked: it exists, is not archived, and has a live version unless
    the draft is tested */
async function chosenAgent(ctx: Ctx, agentId: string, useDraft: boolean): Promise<AgentChoice> {
  const a = await ctx.store.get('agent', agentId);
  if (!a) throw new CommandError('not_found', 'There is no agent ' + agentId + '. Reload the Agents screen.');
  const name = a.draft.overview.name;
  if (a.status === 'archived') throw new CommandError('blocked', name + ' is archived, so it makes no calls. Restore it on the Agents screen first.');
  if (useDraft) return { id: a.id, version: 'draft' };
  if (a.liveVersion == null) throw new CommandError('blocked', name + ' has not been published yet, so it has no live version to call with. Publish it, or an administrator tests the draft from the builder.');
  return { id: a.id, version: a.liveVersion };
}

async function allocateCallId(ctx: Ctx, policyNo: string): Promise<string> {
  const taken = [
    ...(await ctx.store.list('call', { where: { policyNo } })).map(c => c.id),
    ...(await ctx.store.list('callStart', { where: { policyNo } })).map(c => c.id),
  ];
  return callIdFor(ctx.now, policyNo, taken);
}

/** checks and records a start; shared by calls.start and the scheduler's planned calls */
export async function startCall(ctx: Ctx, policy: Policy, o: { lang?: LangCode | null; reason: StartReason; attempt?: number; interactive?: boolean; agentId?: string; useDraft?: boolean }): Promise<{ callId: string; input: DialogueInput }> {
  const calls = await ctx.store.list('call', { where: { policyNo: policy.no } });
  /* the same reasons, in the same order, as the screens show (state: noCall); then the calling hours, which the
     screens show once for everyone */
  const live = (await ctx.store.list('callStart', { where: { policyNo: policy.no } })).find(s => s.state !== 'finished') ?? null;
  const langs = await speakableLangs(ctx);
  const why = noCallReason(policy, ctx.rules, ctx.now, calls, { live, langs });
  if (why) throw new CommandError(why.code === 'call_in_progress' ? 'conflict' : 'blocked', why.explain, { code: why.code, word: why.word });
  const hours = ctx.browserDemo && o.reason === 'manual' ? null : callingWindowReason(ctx.rules, ctx.now, policy.name);
  if (hours) throw new CommandError('blocked', hours.explain, { code: hours.code, word: hours.word });
  if (o.lang && !langs.includes(o.lang.toLowerCase())) {
    throw new CommandError('blocked', 'The ' + (hasPack(o.lang) ? getPack(o.lang).meta.name : o.lang) + ' script is not switched on or not approved, so ' +
      (ctx.rules.agentName || 'Ria') + ' does not call in it. An administrator approves it on the Script screen, or choose another language.', { code: 'language' });
  }
  const agent = o.agentId ? await chosenAgent(ctx, o.agentId, !!o.useDraft) : await defaultAgentChoice(ctx);
  if (o.lang && agent) {
    const { config } = await agentConfigFor(ctx.store, agent.id, agent.version);
    if (!config.voice.langs.map(l => l.toLowerCase()).includes(o.lang.toLowerCase())) {
      throw new CommandError('blocked', 'The agent ' + config.overview.name + ' does not speak ' + langWord(o.lang) + '. Choose one of its languages (' + listWords(config.voice.langs.map(langWord)) + '), or add ' + langWord(o.lang) + ' to the agent.', { code: 'language' });
    }
  }
  const callId = await allocateCallId(ctx, policy.no);
  const input = await buildDialogueInput(ctx, policy, { callId, lang: o.lang, reason: o.reason === 'manual' ? undefined : o.reason, attempt: o.attempt, agent });
  const start: CallStart = {
    id: callId, policyNo: policy.no, at: istIso(ctx.now), by: ctx.actor.name, byId: ctx.actor.id, byRole: ctx.actor.role,
    reason: o.reason, lang: input.lang, attempt: input.attempt, state: 'dialling', stoppedBy: null,
    ...(agent ? { agentId: agent.id, agentVersion: agent.version } : {}),
  };
  await ctx.store.put('callStart', callId, start);
  /* outcome events: Ria's first call makes a waiting renewal's group final; the checks above passed, so it is hers */
  if (reportAssignment(ctx, policy, ctx.rules.holdoutPct, false)) await ctx.store.put('policy', policy.no, policy);
  ctx.effect({
    type: 'start_call', policyNo: policy.no, callId, lang: input.lang, reason: o.reason === 'manual' ? 'manual' : 'queue', ...(o.interactive ? { interactive: true } : {}),
    ...(agent ? { agentId: agent.id, ...(agent.version === 'draft' ? { useDraft: true } : {}) } : {}),
  });
  const with_ = input.agent ? ' with the agent ' + input.agent.name + (input.agent.version === 'draft' ? ' (draft, test call)' : ' (version ' + input.agent.version + ')') : '';
  ctx.audit('call', 'Started an AI call to ' + policy.name + ' in ' + getPack(input.lang).meta.name + with_ + ' (' + callId + ').', policy.no);
  return { callId, input };
}

export const startCallCommand = defineCommand({
  name: 'calls.start',
  summary: 'Start an AI call to a customer now',
  allow: 'any',
  schema: z.object({
    policyNo: z.string().min(1).max(64), lang: z.string().min(2).max(8).optional(), interactive: z.boolean().optional(),
    agentId: z.string().min(1).max(40).optional(), useDraft: z.boolean().optional(),
  }),
  async run(ctx, a): Promise<{ callId: string; lang: LangCode }> {
    if (a.useDraft) {
      if (!a.agentId) throw new CommandError('bad_request', 'Say which agent\'s draft to test.');
      if (ctx.actor.role !== 'admin') throw new CommandError('forbidden', 'Only an administrator can test the draft of an agent. The renewal desk can test its live version.');
      if (!ctx.browserDemo) throw new CommandError('forbidden', 'A draft runs only on a test call taken in your own browser (demo mode with browser calls). Publish the agent to use it on real calls.');
    }
    if (a.agentId && ctx.actor.role === 'posp') throw new CommandError('forbidden', 'Choosing the agent for a call is for the renewal desk and administrators. Start the call without choosing one.');
    const p = await ctx.store.get('policy', a.policyNo);
    if (!p) throw new CommandError('not_found', 'No policy ' + a.policyNo + ' on the list. Reload Renewals due.');
    if (!seesPolicy(ctx.actor, p)) throw new CommandError('forbidden', 'This customer is not one of yours. Ask the renewal desk or the administrator to call them.');
    if (a.lang && !hasPack(a.lang)) throw new CommandError('bad_request', 'Ria cannot speak that language yet. Choose one of the languages on the Rules screen.');
    const { callId, input } = await startCall(ctx, p, { lang: a.lang ?? null, reason: 'manual', interactive: a.interactive, ...(a.agentId ? { agentId: a.agentId, useDraft: !!a.useDraft } : {}) });
    return { callId, lang: input.lang };
  },
});

export const stopCallCommand = defineCommand({
  name: 'calls.stop',
  summary: 'Ask a live call to end',
  allow: 'any',
  schema: z.object({ callId: z.string().min(1).max(64) }),
  async run(ctx, a): Promise<{ callId: string; stop: boolean }> {
    const s = await ctx.store.get('callStart', a.callId);
    if (!s) throw new CommandError('not_found', 'No call ' + a.callId + ' is in progress.');
    const p = await ctx.store.get('policy', s.policyNo);
    if (p && !seesPolicy(ctx.actor, p)) throw new CommandError('forbidden', 'This customer is not one of yours, so you cannot stop the call.');
    if (s.state === 'finished') return { callId: s.id, stop: false };
    if (s.state !== 'stopping') {
      s.state = 'stopping'; s.stoppedBy = ctx.actor.name;
      await ctx.store.put('callStart', s.id, s);
      ctx.audit('call', 'Asked the AI call to ' + (p?.name ?? s.policyNo) + ' to end (' + s.id + ').', s.policyNo);
    }
    return { callId: s.id, stop: true };
  },
});

/* ---------- What the scheduler runs ---------- */
export type RunResult =
  | { done: 'call'; callId: string; input: DialogueInput; action: PlannedAction }
  | { done: 'message' | 'hand_to_owner'; action: PlannedAction }
  | { done: 'nothing'; next: PlannedAction | null };

/** Carry out what the planner has due for one policy now: a call, the follow-up message, the payment reminder,
    or handing the unpaid link to its owner. Plans again from the stored state, so a stale queue entry does
    nothing. */
export async function runPlanned(ctx: Ctx, policyNo: string): Promise<RunResult> {
  const p = await ctx.store.get('policy', policyNo);
  if (!p) throw new CommandError('not_found', 'No policy ' + policyNo + ' on the list.');
  const calls = await ctx.store.list('call', { where: { policyNo } });
  let lead: Lead | undefined = p.leadId ? await ctx.store.get('lead', p.leadId) : undefined;
  if (!lead) lead = (await ctx.store.list('lead', { where: { policyNo } }))[0];
  const a = planNext(p, lead ?? null, calls, ctx.rules, ctx.now);
  if (!a || Date.parse(a.at) > ctx.now.getTime()) return { done: 'nothing', next: a };
  if (a.kind === 'call') {
    const { callId, input } = await startCall(ctx, p, { reason: a.callReason, attempt: a.attempt });
    return { done: 'call', callId, input, action: a };
  }
  if (a.kind === 'message') {
    const link = a.template === 'reminder' || a.template === 'payment' ? p.link : null;
    const out = await sendTemplate(ctx, p, a.template, { channel: a.channel, lang: p.lang, reason: a.reason, link, quote: link ? p.agreed : null });
    const m = out.sent;
    if (link && m) { link.reminderAt = istIso(ctx.now); syncInList(p, link); }
    if (m && a.template === 'missed') {
      const last = calls.sort((x, y) => Date.parse(x.at) - Date.parse(y.at))[calls.length - 1];
      if (last) { last.messages = (last.messages || []).concat([m]); await ctx.store.put('call', last.id, last); }
    }
    await ctx.store.put('policy', p.no, p);
    const what = a.template === 'reminder' || a.template === 'payment' ? 'payment reminder' : 'missed-call message';
    ctx.audit('message', (m ? 'Sent the ' + what + ' to ' + p.name + ' by ' + (m.channel === 'sms' ? 'SMS' : 'WhatsApp') : 'No ' + what + ' sent to ' + p.name + ': ' + out.why) + '.', p.no);
    return { done: 'message', action: a };
  }
  const link = p.link!;
  link.handedAt = istIso(ctx.now);
  syncInList(p, link);
  await ctx.store.put('policy', p.no, p);
  ctx.effect({ type: 'notify', to: a.owner, kind: 'task', policyNo: p.no, text: a.text + ': ' + a.reason });
  ctx.audit('task', 'Payment link ' + link.id + ' for ' + p.name + ' handed to ' + a.owner + ' as a task. ' + a.reason, p.no);
  return { done: 'hand_to_owner', action: a };
}

export const runPlannedCommand = defineCommand({
  name: 'calls.runPlanned',
  summary: 'Carry out what is due now for one policy (scheduler)',
  allow: [],
  schema: z.object({ policyNo: z.string().min(1).max(64) }),
  run: (ctx, a) => runPlanned(ctx, a.policyNo),
});
