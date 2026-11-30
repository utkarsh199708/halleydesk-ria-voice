/* The work the loop does for itself on a clock:

   plan        every minute: run calls.runPlanned for each policy the planner has something due
               for now (inside or outside calling hours; the planner keeps calls inside them).
               It also closes calls that were asked for and never made, keeps a team member
               record for every account, and checks script versions every few minutes.
   handovers   every few seconds: handovers nobody accepted in time become urgent tasks.
   retention   once a day: personal audio, recordings, finished jobs, old sessions, and the
               transcript text of old calls. */
import { existsSync } from 'node:fs';
import { readdir, stat, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { CommandError, SYSTEM } from '../../core/kernel.js';
import { isDoNotCall, planNext } from '../../core/calls/index.js';
import { callingPausedReason } from '../../core/calls/eligibility.js';
import { scriptStates } from '../../core/compliance/script.js';
import { dueHandovers } from '../../core/people/handover.js';
import { getPack, hasPack } from '../../core/langs/index.js';
import type { CallRecord, Lead, Policy } from '../../core/types.js';
import { audioCacheFor } from '../wiring/audio.js';
import type { OpsContext } from './context.js';
import { approvalLine } from '../wiring/rules.js';
import { browserCallsOnly, runPlannedFor } from './effects.js';
import { cancelledStart, openJobsForCall, waitingStartJobs, withLock } from './records.js';
import { errorLine } from './retry.js';

const DAY = 86_400_000;
/** a call that has not reported after this long is not running any more: the call itself is cut off at 11 minutes */
export const START_GIVE_UP_MS = 20 * 60_000;
/** at most this many messages and hand-overs per pass, so one pass stays short */
const OTHER_PER_PASS = 100;

/* ---------- plan ---------- */

/** said once per server run, not every minute */
const toldNoCalls = new WeakSet<OpsContext>();

export interface PlanResult { due: number; calls: number; other: number; /** set while all calling is paused: the reason, in the Rules screen's words */ paused?: string }

export async function plan(ctx: OpsContext): Promise<PlanResult> {
  const now = ctx.now();
  /* while all calling is paused the tick plans nothing: no call, no message, no hand-over. Calls queued before the
     switch are closed by the start_call check; calls in progress finish. */
  const paused = await ctx.runner.read(async (_s, rules) => callingPausedReason(rules)?.explain ?? null);
  if (paused) return { due: 0, calls: 0, other: 0, paused };
  const due = await ctx.runner.read(async (store, rules) => {
    const policies = await store.list('policy');
    const calls = await store.list('call');
    const leads = await store.list('lead');
    const starts = [...(await store.list('callStart', { where: { state: 'dialling' } })), ...(await store.list('callStart', { where: { state: 'stopping' } }))];
    const callsOf = new Map<string, CallRecord[]>();
    for (const c of calls) (callsOf.get(c.policyNo) ?? callsOf.set(c.policyNo, []).get(c.policyNo)!).push(c);
    const leadById = new Map(leads.map((l) => [l.id, l]));
    const leadOf = new Map<string, Lead>();
    for (const l of leads) if (!leadOf.has(l.policyNo)) leadOf.set(l.policyNo, l);
    const live = new Set(starts.map((s) => s.policyNo));
    const out: { no: string; kind: string; expiry: string }[] = [];
    for (const p of policies) {
      // the planner returns nothing for these; skip them without asking it
      if (live.has(p.no) || p.status === 'Renewed' || p.status === 'Do not call' || p.paused || isDoNotCall(p)) continue;
      const lead = (p.leadId ? leadById.get(p.leadId) : undefined) ?? leadOf.get(p.no) ?? null;
      const a = planNext(p as Policy, lead, callsOf.get(p.no) ?? [], rules, now);
      if (a && Date.parse(a.at) <= now.getTime()) out.push({ no: p.no, kind: a.kind, expiry: p.expiry });
    }
    return out.sort((x, y) => x.expiry.localeCompare(y.expiry) || x.no.localeCompare(y.no));
  });
  /* calls only as many as there are free lines, so the queue never fills with calls that wait */
  let free = ctx.config.voice.maxConcurrentCalls - ctx.calls.size() - (await waitingStartJobs(ctx.db));
  let callsStarted = 0, other = 0;
  // browser calls start only from a person's own browser: the planner starts none (messages and hand-overs still go)
  const noCalls = browserCallsOnly(ctx.config);
  if (noCalls && due.some((d) => d.kind === 'call') && !toldNoCalls.has(ctx)) {
    toldNoCalls.add(ctx);
    ctx.log.info({}, 'planned calls are not started: browser calls start only when a person starts them (CARRIER=livekit, LIVEKIT_MODE=browser)');
  }
  for (const d of due) {
    if (d.kind === 'call') { if (noCalls || free <= 0) continue; free--; callsStarted++; }
    else { if (other >= OTHER_PER_PASS) continue; other++; }
    await runPlannedFor(ctx, d.no);
  }
  return { due: due.length, calls: callsStarted, other };
}

/* ---------- calls asked for and never made ---------- */

export async function closeStaleStarts(ctx: OpsContext): Promise<number> {
  const now = ctx.now().getTime();
  const open = await ctx.runner.read(async (store) => [
    ...(await store.list('callStart', { where: { state: 'dialling' } })),
    ...(await store.list('callStart', { where: { state: 'stopping' } })),
  ]);
  let closed = 0;
  for (const s of open) {
    if (ctx.calls.has(s.id) || (await openJobsForCall(ctx.db, s.id)) > 0) continue;
    let reason: string;
    if (await cancelledStart(ctx.db, s.id)) reason = 'it was cancelled before it was dialled (the customer was put on the do-not-call list, paid, or no more calls were planned).';
    else if (now - Date.parse(s.at) < START_GIVE_UP_MS) continue;
    else {
      const dialled = await ctx.runner.read((store) => store.get('opsDial', s.id));
      reason = dialled ? 'it was dialled, but no result came back (the server may have stopped during the call). Check with the customer before calling again.' : 'it was not dialled within 20 minutes.';
    }
    const r = await ctx.ops.run('ops.closeStart', { callId: s.id, reason }, SYSTEM) as { changed: boolean };
    if (r.changed) closed++;
  }
  return closed;
}

/* ---------- team member records for accounts ---------- */

const reportedClash = new Set<string>();

/** Every account gets a team member record under the same id (the People area's team.add), so
    the first administrator and anyone added on the Accounts screen appear on the team. */
export async function syncTeam(ctx: OpsContext): Promise<number> {
  const { rows } = await ctx.db.query<{ id: string; name: string; role: 'admin' | 'desk' | 'posp'; disabled: boolean }>(
    'SELECT id, name, role, disabled FROM users ORDER BY created_at, id');
  if (!rows.length) return 0;
  const members = await ctx.runner.read((store) => store.list('teamMember'));
  const ids = new Set(members.map((m) => m.id));
  const names = new Set(members.filter((m) => m.active).map((m) => m.name.trim().toLowerCase()));
  let added = 0;
  for (const u of rows) {
    if (u.disabled || ids.has(u.id)) continue;
    if (names.has(u.name.trim().toLowerCase())) {
      if (!reportedClash.has(u.id)) {
        reportedClash.add(u.id);
        ctx.log.info({ account: u.id }, 'an account has the same name as a team member without an account; the two are kept apart. If they are the same person, an administrator uses Give an account beside the team member on the Rules screen (Team and accounts) with this account\'s email address: the two become one and the customers stay with them.');
      }
      continue;
    }
    try {
      await ctx.runner.run('team.add', { id: u.id, name: u.name, role: u.role }, SYSTEM);
      added++;
    } catch (err) {
      if (!(err instanceof CommandError)) throw err;
      ctx.log.warn({ account: u.id }, 'no team member record could be made for an account: ' + errorLine(err));
    }
  }
  return added;
}

/* ---------- script versions and the languages line of the status ---------- */

export interface LanguageStatus { ok: boolean; detail: string; /** whether a script must be approved before a language is used */ approval: { ok: boolean; detail: string } }

export async function checkScripts(ctx: OpsContext): Promise<void> {
  await ctx.runner.run('script.checkVersions', {}, SYSTEM);
}

export async function languageStatus(ctx: OpsContext): Promise<LanguageStatus> {
  return ctx.runner.read(async (store, rules) => {
    const states = await scriptStates({ store, rules });
    const approval = approvalLine(rules, ctx.config.demo);
    if (!states.length) return { ok: false, detail: 'No language is switched on in Rules.', approval };
    const name = (l: string) => (hasPack(l) ? getPack(l).meta.name : l);
    const drafts = states.filter((s) => s.packStatus === 'draft').map((s) => name(s.lang));
    const unapproved = states.filter((s) => !s.approved).map((s) => name(s.lang));
    let detail = 'Enabled: ' + states.map((s) => name(s.lang)).join(', ') + '.';
    if (drafts.length) detail += ' Draft translations not yet reviewed by a native speaker: ' + drafts.join(', ') + '.';
    if (unapproved.length) detail += ' Not approved by your compliance lead: ' + unapproved.join(', ') + (ctx.native ? '. Ria makes no real calls in a language until its script is approved.' : '.');
    else detail += ' All approved.';
    return { ok: !unapproved.length && !drafts.length, detail, approval };
  });
}

/* ---------- handovers ---------- */

export async function expireHandovers(ctx: OpsContext): Promise<number> {
  const now = ctx.now();
  const due = await ctx.runner.read((store) => dueHandovers(store, now));
  let n = 0;
  for (const h of due) {
    try {
      const r = await withLock(ctx.db, 'handover:' + h.id, () => ctx.runner.run('handover.expire', { id: h.id }, SYSTEM)) as { changed?: boolean };
      if (r?.changed) n++;
    } catch (err) {
      if (!(err instanceof CommandError)) throw err;
    }
  }
  return n;
}

/* ---------- retention ---------- */

export interface RetentionResult { audioPolicies: number; recordings: number; jobs: number; sessions: number; transcripts: number }

/** when a policy stopped being worked on this cycle, or null while it is still open */
export function closedSince(p: Policy, now: Date): number | null {
  const ended = !!p.closed || p.status === 'Renewed' || p.status === 'Do not call' || p.link?.status === 'paid';
  if (ended) {
    const times = [...(p.events ?? []).map((e) => Date.parse(e.at)), p.link?.paidAt ? Date.parse(p.link.paidAt) : NaN, p.dncAt ? Date.parse(p.dncAt) : NaN].filter(Number.isFinite);
    return times.length ? Math.max(...times) : null;
  }
  // past its end date the policy is closed for this cycle whatever its status says
  const end = Date.parse(p.expiry + 'T23:59:59+05:30');
  return Number.isFinite(end) && end < now.getTime() ? end : null;
}

export async function retention(ctx: OpsContext): Promise<RetentionResult> {
  const now = ctx.now();
  const r = ctx.config.retention;
  const out: RetentionResult = { audioPolicies: 0, recordings: 0, jobs: 0, sessions: 0, transcripts: 0 };
  const dir = ctx.config.dataDir === ':memory:' ? null : ctx.config.dataDir;

  /* personal audio of customers whose policy closed more than personalAudioDays ago */
  if (dir && existsSync(join(dir, 'audio'))) {
    const cache = audioCacheFor(dir);
    const policies = await ctx.runner.read((store) => store.list('policy'));
    for (const p of policies) {
      const since = closedSince(p, now);
      if (since !== null && now.getTime() - since > r.personalAudioDays * DAY) {
        if ((await cache.removeScope('policy:' + p.no)) > 0) out.audioPolicies++;
      }
    }
  }
  /* recordings older than recordingDays (the call record keeps its outcome and transcript) */
  if (dir && existsSync(join(dir, 'recordings'))) {
    const rec = join(dir, 'recordings');
    for (const f of await readdir(rec)) {
      if (!/^[\w.-]+\.wav$/.test(f)) continue;
      const st = await stat(join(rec, f));
      if (now.getTime() - st.mtimeMs > r.recordingDays * DAY) { await unlink(join(rec, f)); out.recordings++; }
    }
  }
  const weekAgo = new Date(now.getTime() - 7 * DAY).toISOString();
  const jobs = await ctx.db.query<{ id: string }>(
    `DELETE FROM jobs WHERE (status IN ('done', 'cancelled') AND updated_at < $1::timestamptz)
       OR (status = 'failed' AND updated_at < $2::timestamptz) RETURNING id::text AS id`,
    [weekAgo, new Date(now.getTime() - 90 * DAY).toISOString()]);
  out.jobs = jobs.rows.length;
  const sessions = await ctx.db.query<{ token_hash: string }>(
    `DELETE FROM sessions WHERE expires_at < $1::timestamptz OR revoked_at < $1::timestamptz RETURNING token_hash`, [weekAgo]);
  out.sessions = sessions.rows.length;
  await ctx.db.query(`DELETE FROM docs WHERE kind IN ('opsDial', 'opsInbound') AND updated_at < $1::timestamptz`, [new Date(now.getTime() - 30 * DAY).toISOString()]);
  const t = await ctx.ops.run('ops.trimTranscripts', { days: r.transcriptDays }, SYSTEM) as { removed: number };
  out.transcripts = t.removed;
  if (out.audioPolicies || out.recordings) {
    await ctx.ops.record(SYSTEM, 'retention', 'Retention: removed the cached personal audio of ' + out.audioPolicies + ' closed ' + (out.audioPolicies === 1 ? 'policy' : 'policies') +
      ' and ' + out.recordings + ' call ' + (out.recordings === 1 ? 'recording' : 'recordings') + ' older than the retention settings.');
  }
  return out;
}

export const TICK_EVERY_MS = { plan: 60_000, retention: DAY } as const;
