/* What the server does at once when something changes, without waiting for the next pass of the loop:

   - a call that is ringing (dialled, not yet answered) to a customer who has just been put on the do-not-call
     list, or for whom Ria has just been paused, is hung up; an answered call is allowed to finish.
   - one phone number on policies from several renewal lists: only the phone vault knows they are the same
     person, so a do-not-call request on one is applied to the others through the core's own command.

   Both run after any command changed something (the bus says so after the commit) and with the plan tick. */
import { AsyncLocalStorage } from 'node:async_hooks';
import { CommandError, SYSTEM } from '../../core/kernel.js';
import { isDoNotCall } from '../../core/calls/index.js';
import type { Policy } from '../../core/types.js';
import type { PhoneVault, Runner } from '../contracts.js';
import { PgStore } from '../db/store.js';
import type { OpsContext } from './context.js';
import { errorLine } from './retry.js';

/* ---------- calls ringing for a customer who must not be called now ---------- */

function stopReason(p: Policy | undefined, ria: string): string | null {
  if (!p) return 'the policy was taken off the list';
  if (isDoNotCall(p)) return p.name + ' was put on the do-not-call list';
  if (p.registryCheck?.listed === true) return p.name + '\'s number was found on the national do-not-call registry';
  if (p.paused) return ria + ' was paused for ' + p.name;
  return null;
}

/** Hang up every call of this process that is not yet answered and whose customer may no longer be called.
    Returns the call ids hung up. */
export async function hangUpBlocked(ctx: OpsContext): Promise<string[]> {
  const ids = ctx.calls.ids().filter((id) => !ctx.calls.answered(id));
  if (!ids.length) return [];
  const blocked = await ctx.runner.read(async (store, rules) => {
    const out: { id: string; policyNo: string; name: string; why: string }[] = [];
    for (const id of ids) {
      const policyNo = ctx.calls.policyOf(id);
      if (!policyNo) continue;
      const p = await store.get('policy', policyNo);
      const why = stopReason(p, rules.agentName || 'Ria');
      if (why) out.push({ id, policyNo, name: p?.name ?? policyNo, why });
    }
    return out;
  });
  const stopped: string[] = [];
  for (const b of blocked) {
    // answered (or ended) since the check: an answered call is allowed to finish
    if (!ctx.calls.has(b.id) || ctx.calls.answered(b.id)) continue;
    await ctx.voice.stop(b.id);
    stopped.push(b.id);
    await ctx.ops.record(SYSTEM, 'call', 'The AI call to ' + b.name + ' (' + b.id + ') was hung up before it was answered, because ' + b.why + ' while it was ringing.', b.policyNo);
  }
  return stopped;
}

/* ---------- one number on several policies, across renewal lists ---------- */

/** on the list because the person asked (on a call, by a reply, to the team), not only because a list said so */
const askedNotToBeCalled = (p: Policy | undefined): boolean => !!p && p.dnc === true && !p.dncFromList && !p.forgottenAt;

export interface SameNumberDeps {
  runner: Pick<Runner, 'run' | 'read'>;
  vault: Pick<PhoneVault, 'get' | 'findPolicies'>;
}

/** For each of these policies, find every policy stored with the same phone number; when one of them is on the
    do-not-call list at the person's request, put the others on it too, through the core's dnc.add as the system,
    with a note saying why (one Activity entry per policy). Returns the policies added. */
export async function spreadDoNotCall(d: SameNumberDeps, policyNos: Iterable<string>): Promise<string[]> {
  const added: string[] = [];
  const seen = new Set<string>();
  for (const no of policyNos) {
    if (seen.has(no)) continue;
    const e164 = await d.vault.get(no);
    if (!e164) continue;
    const group = [...new Set([no, ...(await d.vault.findPolicies(e164))])].sort();
    for (const g of group) seen.add(g);
    if (group.length < 2) continue;
    const policies = await d.runner.read(async (store) => Promise.all(group.map((g) => store.get('policy', g))));
    const source = policies.find((p): p is Policy => askedNotToBeCalled(p));
    if (!source) continue;
    for (const p of policies) {
      if (!p || askedNotToBeCalled(p)) continue;
      try {
        await d.runner.run('dnc.add', {
          policyNo: p.no,
          note: 'Same phone number as policy ' + source.no + ', which is on the do-not-call list at the customer\'s request.',
        }, SYSTEM);
        added.push(p.no);
      } catch (err) {
        // already on the list (another worker, or the core's own spread within one file)
        if (!(err instanceof CommandError)) throw err;
      }
    }
  }
  return added;
}

/** a do-not-call request already looked at for other policies on its number */
interface SameNumberMark { id: string; reason: string; at: string }
declare module '../../core/kernel.js' {
  interface DocKinds { opsSameNumber: SameNumberMark }
}

/** Every do-not-call request not yet looked at (a new one, or a later one after an undo), spread to the policies on
    the same number. */
export async function spreadNewRequests(ctx: Pick<OpsContext, 'runner' | 'vault' | 'db' | 'now'>): Promise<string[]> {
  const { asked, marks } = await ctx.runner.read(async (store) => ({
    asked: (await store.list('policy', { where: { dnc: true } })).filter((p) => askedNotToBeCalled(p)),
    marks: new Map((await store.list('opsSameNumber')).map((m) => [m.id, m.reason])),
  }));
  const fresh = asked.filter((p) => marks.get(p.no) !== (p.dncReason ?? ''));
  if (!fresh.length) return [];
  const added = await spreadDoNotCall(ctx, fresh.map((p) => p.no));
  const store = new PgStore(ctx.db);
  const at = ctx.now().toISOString();
  for (const p of fresh) await store.put('opsSameNumber', p.no, { id: p.no, reason: p.dncReason ?? '', at });
  return added;
}

/* ---------- running them after a change ---------- */

/** Runs the two checks after a change, one run at a time, outside whatever transaction published the change. */
export class ChangeGuard {
  private running: Promise<void> | null = null;
  private again = false;
  private closed = false;
  /* the bus publishes from inside the command's call chain, sometimes inside an outer transaction; the checks run
     in the context the guard was made in, so they never join that transaction */
  private readonly detached = AsyncLocalStorage.snapshot();

  constructor(private ctx: OpsContext) {}

  kick(): void {
    if (this.closed) return;
    if (this.running) { this.again = true; return; }
    this.running = this.detached(() => this.loop());
  }

  /** resolves when no check is running (tests, and stop) */
  async idle(): Promise<void> {
    while (this.running) await this.running;
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.idle();
  }

  /** both checks once, now */
  async runOnce(): Promise<void> {
    await hangUpBlocked(this.ctx);
    await spreadNewRequests(this.ctx);
  }

  private async loop(): Promise<void> {
    try {
      do {
        this.again = false;
        try { await this.runOnce(); } catch (err) {
          this.ctx.log.error({ err: errorLine(err) }, 'the checks after a change could not be made; they run again at the next change or plan');
        }
      } while (this.again && !this.closed);
    } finally {
      this.running = null;
    }
  }
}
