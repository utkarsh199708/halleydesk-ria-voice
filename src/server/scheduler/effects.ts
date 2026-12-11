/* Carrying out the effects the core recorded. Each handler checks again, at the moment of
   doing it, whatever may have changed since the command ran (do not call, consent, calling
   hours, pause), using the core's own checks. A handler returns normally when the job is done,
   returns { postponeUntil } when it must wait without counting an attempt, and throws when it
   failed (the loop decides whether to try again: see retry.ts). */
import { CommandError, SYSTEM, type CallReport, type Effect } from '../../core/kernel.js';
import { applyCallStartInputs } from '../integrations/call-start.js';
import { buildDialogueInput, callingWindowReason, noCallReason, sendBlock } from '../../core/calls/index.js';
import { scriptStates } from '../../core/compliance/script.js';
import { getPack, hasPack, MESSAGE_NAMES, renderMessage } from '../../core/langs/index.js';
import { istIso } from '../../core/time.js';
import type { DialogueInput } from '../../core/types.js';
import type { QueuedJob } from '../contracts.js';
import { PgStore } from '../db/store.js';
import { ProviderError } from '../providers/http.js';
import { isMessageKey } from '../providers/messaging/templates.js';
import { maskPhoneNumbers } from '../vault.js';
import type { OpsContext } from './context.js';
import { claimMarker, dropMarker, withLock, type MessageDelivery } from './records.js';
import { errorLine, GiveUpError } from './retry.js';

export type Handled = { postponeUntil: Date; note: string } | void;

const BUSY_WAIT_SEC = 20;
const channelWord = (c: 'whatsapp' | 'sms') => (c === 'sms' ? 'SMS' : 'WhatsApp');

export async function runEffect(ctx: OpsContext, q: QueuedJob): Promise<Handled> {
  if (q.job.kind === 'report') return applyKept(ctx, q.job.report);
  if (q.job.kind !== 'effect') throw new GiveUpError('A ' + q.job.kind + ' job is not an effect.');
  const e = q.job.effect;
  switch (e.type) {
    case 'start_call': return startCall(ctx, q.id, e);
    case 'send_message': return sendMessage(ctx, q.id, e);
    case 'create_payment_link': await ctx.linkAddress(e.linkId, e.policyNo); return;
    case 'schedule_call':
      // a planned call would open a room nobody joins; browser calls start only from a person's browser
      if (browserCallsOnly(ctx.config)) { ctx.log.info({ policyNo: e.policyNo }, 'scheduled call not started: browser calls start only when a person starts them'); return; }
      return runPlannedFor(ctx, e.policyNo);
    case 'notify': return notify(ctx, e);
    case 'transfer_call':
      // the voice runtime transfers at the end of the call itself; the effect is the record of it
      ctx.log.info({ callId: e.callId }, 'transfer to a person recorded; the voice runtime carries it out on the call');
      return;
    case 'cancel_scheduled':
      // the runner carries these out inside the command; one found here has nothing left to do
      return;
    default: {
      const never: never = e;
      throw new GiveUpError('This kind of job is not known to the scheduler: ' + String((never as { type?: string }).type));
    }
  }
}

/* ---------- start_call ---------- */

/** LiveKit browser calls (demo only): a person's own browser takes the call, so a call starts only when that
    person starts it; the scheduler never starts one by itself */
export function browserCallsOnly(config: OpsContext['config']): boolean {
  const v = config.voice;
  return v.mode === 'native' && v.carrier === 'livekit' && (v.livekit?.mode ?? 'browser') === 'browser';
}
export const BROWSER_ONLY_REASON = 'in browser calls a call starts only when a person starts it from their own browser.';

interface StartView {
  exists: boolean;
  made: boolean;
  state: 'dialling' | 'stopping' | 'finished' | null;
  name: string;
  block: string | null;
  input: DialogueInput | null;
}

/** the core's own checks, on a consistent snapshot, at the moment of dialling */
async function startView(ctx: OpsContext, e: Extract<Effect, { type: 'start_call' }>, now: Date): Promise<StartView> {
  return ctx.runner.read(async (store, rules) => {
    const start = await store.get('callStart', e.callId);
    const made = !!(await store.get('call', e.callId));
    const policy = await store.get('policy', e.policyNo);
    const base = { exists: !!policy, made, state: start?.state ?? null, name: policy?.name ?? e.policyNo, block: null, input: null };
    if (!policy || made || start?.state === 'finished' || start?.state === 'stopping') return base;
    const calls = await store.list('call', { where: { policyNo: e.policyNo } });
    /* demo browser calls dial nobody: the calling hours do not stop them (the call record says when they were outside) */
    const hoursApply = !(ctx.config.demo && browserCallsOnly(ctx.config));
    const why = noCallReason(policy, rules, now, calls) ?? (hoursApply ? callingWindowReason(rules, now, policy.name) : null);
    if (why) return { ...base, block: why.explain };
    let input: DialogueInput;
    try {
      input = await buildDialogueInput({ store, rules, now }, policy, {
        callId: e.callId, lang: start?.lang ?? e.lang ?? null,
        ...(start && start.reason !== 'manual' ? { reason: start.reason } : {}),
        ...(start ? { attempt: start.attempt } : {}),
      });
    } catch (err) {
      /* no language Ria may speak now (a script went back to draft, a language was switched off): trying again
         cannot help until an administrator acts, and the sentence says what to do */
      if (err instanceof CommandError && err.code === 'blocked') return { ...base, block: err.message };
      throw err;
    }
    /* demo mode with browser calls dials nobody: like the simulator it follows the Rules screen's approval switch */
    const demoBrowser = ctx.config.demo && browserCallsOnly(ctx.config) && rules.languages?.requireApproval === false;
    if (ctx.native && !demoBrowser) {
      /* Ria says only approved lines: on a real call, only languages whose script the broker approved */
      const states = await scriptStates({ store, rules });
      const approved = new Set(states.filter((s) => s.approved).map((s) => s.lang));
      if (!approved.has(input.lang)) {
        const word = hasPack(input.lang) ? getPack(input.lang).meta.name : input.lang;
        return { ...base, block: 'the ' + word + ' script is not approved. An administrator approves it on the Script screen; until then Ria does not make real calls in ' + word + '.' };
      }
      input.langs = input.langs.filter((l) => approved.has(l));
    }
    return { ...base, input };
  });
}

function failedReport(e: { callId: string; policyNo: string }, now: Date, failure: string): CallReport {
  const at = istIso(now);
  return {
    callId: e.callId, policyNo: e.policyNo, status: 'failed', startedAt: at, endedAt: at, durationSec: 0, langsUsed: [], transcript: [],
    usage: { telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 }, failure,
  };
}

async function closeStart(ctx: OpsContext, callId: string, reason: string, cancelled = false): Promise<void> {
  await ctx.ops.run('ops.closeStart', { callId, reason: reason.slice(0, 400), ...(cancelled ? { cancelled: true } : {}) }, SYSTEM);
}

async function startCall(ctx: OpsContext, jobId: string, e: Extract<Effect, { type: 'start_call' }>): Promise<Handled> {
  const now = ctx.now();
  if (ctx.stopping()) return { postponeUntil: new Date(now.getTime() + 60_000), note: 'the server is stopping; the call waits for the next start' };
  const v = await startView(ctx, e, now);
  if (v.made || v.state === 'finished') return;
  if (!v.exists) { if (v.state) await closeStart(ctx, e.callId, 'the policy is no longer on the list.'); return; }
  if (v.state === 'stopping') { await closeStart(ctx, e.callId, 'it was stopped before it was dialled.'); return; }
  if (v.block) { await closeStart(ctx, e.callId, v.block, true); return; }
  /* the planner does not start browser calls (ticks.ts); one queued some other way, before a restart for example,
     is closed here as not made, without a report and without another try */
  if (e.reason === 'queue' && browserCallsOnly(ctx.config)) {
    ctx.log.info({ callId: e.callId, policyNo: e.policyNo }, 'automatic call not started: browser calls start only when a person starts them');
    await closeStart(ctx, e.callId, BROWSER_ONLY_REASON, true);
    return;
  }
  if (ctx.calls.size() >= ctx.config.voice.maxConcurrentCalls) {
    return { postponeUntil: new Date(now.getTime() + BUSY_WAIT_SEC * 1000), note: 'all ' + ctx.config.voice.maxConcurrentCalls + ' lines are busy; the call waits for one to end' };
  }
  /* agent builder: inputs the agent fetches from its call-start API (its timeout and "skip or use the list's
     values" rule apply) */
  if (ctx.integrations && v.input?.agent) {
    const filled = await applyCallStartInputs(v.input, ctx.integrations);
    if ('skip' in filled) { await closeStart(ctx, e.callId, filled.skip, true); return; }
    v.input = filled.input;
  }
  let to = '';
  // a LiveKit browser call connects a person's own browser and dials nobody, so no number is read
  if (ctx.native && !browserCallsOnly(ctx.config)) {
    to = (await ctx.vault.get(e.policyNo)) ?? '';
    if (!to) {
      await ctx.report(failedReport(e, now, 'No phone number is stored for ' + v.name + '. Load the renewal list again with the customer\'s mobile number, then start the call.'));
      return;
    }
  }
  /* the marker is written (and committed) before dialling: a second worker that takes this job,
     after a crash or a lock timeout, finds it and does not call the customer again */
  if (!(await claimMarker(ctx.db, 'opsDial', e.callId, { id: e.callId, policyNo: e.policyNo, jobId, at: istIso(now) }))) {
    ctx.log.warn({ callId: e.callId, policyNo: e.policyNo }, 'this call was dialled once already; it is not dialled again');
    return;
  }
  ctx.calls.add(e.callId, e.policyNo, !!e.interactive && !!ctx.simulator, now.getTime());
  try {
    await ctx.voice.start({ callId: e.callId, policyNo: e.policyNo, to, input: v.input! });
  } catch (err) {
    ctx.calls.remove(e.callId);
    if (err instanceof CommandError && err.code === 'conflict') return;
    await dropMarker(ctx.db, 'opsDial', e.callId);
    if (err instanceof CommandError && err.code === 'blocked') {
      return { postponeUntil: new Date(now.getTime() + BUSY_WAIT_SEC * 1000), note: errorLine(err) };
    }
    throw err;
  }
}

/* ---------- send_message ---------- */

const FINAL: ReadonlySet<MessageDelivery['status']> = new Set(['sent', 'delivered', 'read', 'failed', 'skipped']);

export async function putDelivery(ctx: OpsContext, d: MessageDelivery, status: MessageDelivery['status'], note?: string, extra: Partial<MessageDelivery> = {}): Promise<MessageDelivery> {
  const at = istIso(ctx.now());
  const next: MessageDelivery = { ...d, ...extra, status, updatedAt: at, history: [...d.history, { status, at, ...(note ? { note } : {}) }] };
  if (note && (status === 'failed' || status === 'skipped' || status === 'retrying')) next.reason = note;
  await new PgStore(ctx.db).put('messageDelivery', d.id, next);
  return next;
}

async function sendMessage(ctx: OpsContext, jobId: string, e: Extract<Effect, { type: 'send_message' }>): Promise<Handled> {
  const now = ctx.now();
  const store = new PgStore(ctx.db);
  const prior = await store.get('messageDelivery', jobId);
  if (prior && FINAL.has(prior.status)) return;
  if (prior?.status === 'sending') {
    throw new GiveUpError('The server stopped while this message was being handed to the provider, so it may already have been sent. Check with the provider before sending it by hand.');
  }
  const provider = ctx.messaging[e.channel];
  const title = isMessageKey(e.template) ? MESSAGE_NAMES[e.template] : e.template;
  /* everything the core checked when it recorded the message, again, now, on one snapshot: calling may have been
     paused, the customer may have said stop or joined the comparison group, the script may be back to draft */
  const { policy, block } = await ctx.runner.read(async (s, rules) => {
    const p = await s.get('policy', e.policyNo);
    return { policy: p, block: await sendBlock({ store: s, rules }, p, e.channel, e.lang) };
  });
  let d: MessageDelivery = prior ?? {
    id: jobId, policyNo: e.policyNo, channel: e.channel, template: e.template, lang: e.lang, provider: provider.name, providerId: null,
    status: 'retrying', reason: null, to: '', at: istIso(now), updatedAt: istIso(now), history: [],
  };
  if (!policy || block) {
    const why = block?.why ?? 'the policy is no longer on the list';
    await putDelivery(ctx, d, 'skipped', why);
    await ctx.ops.record(SYSTEM, 'message', 'The ' + channelWord(e.channel) + ' message "' + title + '" to ' + (policy?.name ?? e.policyNo) + ' was not sent: ' + why + '.', e.policyNo);
    return;
  }
  if (!isMessageKey(e.template)) throw new GiveUpError('There is no message template named ' + e.template + '.');
  if (!hasPack(e.lang)) throw new GiveUpError('There is no language pack for ' + e.lang + '.');
  const vars = { ...e.vars };
  /* the core leaves the address to the sender while no link address is set in Rules */
  if (vars.link_id) vars.payment_link = await ctx.linkAddress(vars.link_id, e.policyNo);
  const text = renderMessage(getPack(e.lang), e.template, vars);
  if (/\{\{\w+\}\}/.test(text) && provider.name !== 'log') {
    throw new GiveUpError('The message is missing a value (' + /\{\{(\w+)\}\}/.exec(text)![1] + '), so it was not sent.');
  }
  const to = (await ctx.vault.get(e.policyNo)) ?? '';
  if (!to && provider.name !== 'log') {
    throw new GiveUpError('No phone number is stored for ' + policy.name + '. Load the renewal list again with the customer\'s mobile number.');
  }
  d = await putDelivery(ctx, d, 'sending', undefined, { provider: provider.name, to: to ? maskPhoneNumbers(to) : '' });
  try {
    const { providerId } = await provider.send({ channel: e.channel, to, policyNo: e.policyNo, template: e.template, lang: e.lang, vars, text });
    await putDelivery(ctx, d, 'sent', undefined, { providerId });
  } catch (err) {
    await putDelivery(ctx, d, 'retrying', errorLine(err));
    throw err;
  }
}

/* ---------- the others ---------- */

/** calls.runPlanned for one policy, one worker at a time; a refusal means there is nothing to do now */
export async function runPlannedFor(ctx: OpsContext, policyNo: string): Promise<Handled> {
  try {
    await withLock(ctx.db, 'policy:' + policyNo, () => ctx.runner.run('calls.runPlanned', { policyNo }, SYSTEM));
  } catch (err) {
    if (err instanceof CommandError) { ctx.log.debug({ policyNo, code: err.code }, 'planned action not carried out: ' + errorLine(err)); return; }
    throw err;
  }
}

function notify(ctx: OpsContext, e: Extract<Effect, { type: 'notify' }>): Handled {
  if (e.kind === 'handover') ctx.bus.publish({ type: 'handover', policyNo: e.policyNo ?? '', target: e.to, text: e.text });
  else ctx.bus.publish(e.policyNo ? { type: 'changed', policyNo: e.policyNo } : { type: 'changed' });
}

async function applyKept(ctx: OpsContext, report: CallReport): Promise<Handled> {
  if (!report || typeof report.callId !== 'string' || typeof report.policyNo !== 'string') throw new ProviderError('Call report', 'the kept report is damaged', false);
  await ctx.applyReport(report);
}
