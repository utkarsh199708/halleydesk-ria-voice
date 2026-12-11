/* Running commands. One command is one transaction: its record changes, its Activity
   entries (through the hash chain) and its effects (as jobs) commit together or not at
   all. The bus hears about it only after the commit. */
import { createHash } from 'node:crypto';
import type { ZodError } from 'zod';
import type { Actor, AuditEntry, CommandDef, Ctx, Effect, Store } from '../core/kernel.js';
import { CommandError } from '../core/kernel.js';
import type { Rules } from '../core/types.js';
import type { Bus, Runner } from './contracts.js';
import type { PlatformDb } from './db/index.js';
import { PgJobQueue } from './db/jobs.js';
import { PgStore } from './db/store.js';
import { istIso } from './db/time.js';
import { maskPhoneNumbers } from './vault.js';
import { Touches } from './changes.js';
import type { OutcomeFact } from '../core/types.outcomes.js';
import type { OutcomeSink } from './hd-events/outbox.js';

export interface RunnerDeps {
  db: PlatformDb;
  commands: CommandDef<any, any>[];
  bus: Bus;
  now: () => Date;
  defaultRules?: () => Rules;
  /** demo mode with browser calls over LiveKit (see Ctx.browserDemo) */
  browserDemo?: boolean;
  /** seals the secrets of API connections (secrets.ts); commands that store one refuse without it */
  secrets?: Ctx['secrets'];
  /** where the outcome facts a command states are stored (HD_EVENTS=on); absent, commands are given no way to state one */
  outcomes?: OutcomeSink;
}

/** what code running inside a command's transaction may use */
export interface TxView { db: PlatformDb; store: PgStore; jobs: PgJobQueue; rules: Rules }

export interface PlatformRunner extends Runner {
  /** run a command, then `after` inside the same transaction (the import stores phone numbers this way) */
  runWith<R>(name: string, args: unknown, actor: Actor, after: (tx: TxView, result: unknown) => Promise<R>): Promise<{ result: unknown; after: R }>;
  /** write one Activity entry outside a command (sign-ins, downloads) */
  record(actor: Pick<Actor, 'name' | 'role'>, action: string, text: string, policyNo?: string): Promise<AuditEntry>;
}

const ROLE_WORDS: Record<string, string> = { admin: 'an administrator', desk: 'the renewal desk', posp: 'a POSP', customer: 'a customer' };

export function mayRun(def: Pick<CommandDef, 'allow'>, actor: Actor): boolean {
  if (actor.role === 'system' || actor.role === 'ai') return true;
  if (actor.role !== 'admin' && actor.role !== 'desk' && actor.role !== 'posp') return false;
  return def.allow === 'any' || def.allow.includes(actor.role);
}

export function readableZodError(err: ZodError): string {
  const parts = err.issues.slice(0, 5).map((i) => {
    const where = i.path.length ? i.path.join('.') : 'the request';
    const msg = i.message === 'Required' ? 'is missing' : i.message.charAt(0).toLowerCase() + i.message.slice(1);
    return `${where}: ${msg}`;
  });
  return 'Please check the request. ' + parts.join('; ') + '.';
}

/* The agent builder's commands read a record and write it back (agents.update checks the draft revision it was
   given; publish numbers the next version; connections.remove checks that no agent uses it). On PostgreSQL two of
   them at once in READ COMMITTED would both pass their check and the second would overwrite the first, so they
   take one transaction lock between them and run one at a time. They are rare, so one lock is enough. */
const SERIAL_AREAS = ['agents.', 'connections.'];
export const serialLock = (name: string): string | null => (SERIAL_AREAS.some((p) => name.startsWith(p)) ? 'commands:agent-builder' : null);

const digest = (v: unknown) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 32);

/* Keys make a retried command unable to double what reaches a customer: while the first
   job is pending, the same call or message for the same policy is not queued again. */
function effectKey(e: Effect): string | undefined {
  switch (e.type) {
    case 'start_call': return `start_call:${e.policyNo}`;
    case 'send_message': return `send_message:${e.policyNo}:${e.channel}:${e.template}:${digest(e.vars)}`;
    case 'schedule_call': return `schedule_call:${e.policyNo}:${e.at}`;
    case 'create_payment_link': return `create_payment_link:${e.linkId}`;
    case 'transfer_call': return `transfer_call:${e.callId}`;
    default: return undefined;
  }
}

function effectRunAt(e: Effect, now: Date): Date {
  if (e.type !== 'schedule_call') return now;
  const t = Date.parse(e.at);
  if (Number.isNaN(t)) throw new Error(`schedule_call for ${e.policyNo} has a time that cannot be read`);
  return new Date(t);
}

export function createRunner(deps: RunnerDeps): PlatformRunner {
  const byName = new Map<string, CommandDef<any, any>>();
  for (const c of deps.commands) {
    if (byName.has(c.name)) throw new Error(`Two commands are registered under the name ${c.name}`);
    byName.set(c.name, c);
  }
  const storeOpts = { defaultRules: deps.defaultRules };

  async function execute<R>(name: string, rawArgs: unknown, actor: Actor, after?: (tx: TxView, result: unknown) => Promise<R>): Promise<{ result: unknown; after: R | undefined }> {
    const def = byName.get(name);
    if (!def) throw new CommandError('not_found', `There is no action named ${name}.`);
    if (!mayRun(def, actor)) throw new CommandError('forbidden', `This needs a different role: ${ROLE_WORDS[actor.role] ?? 'this account'} may not do it.`);
    const parsed = def.schema.safeParse(rawArgs);
    if (!parsed.success) throw new CommandError('bad_request', readableZodError(parsed.error));

    const now = deps.now();
    const at = istIso(now);
    const touches = new Touches();
    const lock = serialLock(name);
    const out = await deps.db.tx(async (db) => {
      if (lock) await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [lock]);
      const store = new PgStore(db, { ...storeOpts, track: touches });
      const jobs = new PgJobQueue(db);
      const rules = await store.rules();
      const audits: { action: string; text: string; policyNo?: string }[] = [];
      const effects: Effect[] = [];
      const facts: OutcomeFact[] = [];
      const ctx: Ctx = {
        now, actor, store, rules,
        ...(deps.browserDemo ? { browserDemo: true } : {}),
        ...(deps.secrets ? { secrets: deps.secrets } : {}),
        audit: (action, text, policyNo) => { audits.push({ action, text, ...(policyNo ? { policyNo } : {}) }); },
        effect: (e) => { effects.push(e); },
        ...(deps.outcomes ? { outcome: (f: OutcomeFact) => { facts.push(f); } } : {}),
      };
      const result = await def.run(ctx, parsed.data);
      for (const a of audits) {
        await store.appendAudit({ at, who: actor.name, role: actor.role, ...a });
        if (a.policyNo) touches.policy(a.policyNo);
      }
      for (const e of effects) {
        if (e.type === 'cancel_scheduled') {
          // done here, not queued: a call planned later in this same command must survive it
          await jobs.cancelForPolicy(e.policyNo, ['schedule_call', 'start_call']);
          continue;
        }
        // a notification's text quotes what a person typed; the job is kept for days after it ran
        const stored: Effect = e.type === 'notify' ? { ...e, text: maskPhoneNumbers(e.text) } : e;
        await jobs.enqueue({ kind: 'effect', effect: stored, by: actor }, { runAt: effectRunAt(e, now), key: effectKey(e) });
      }
      // outcome events ride in this transaction; storing them cannot fail the command (hd-events/outbox.ts)
      if (deps.outcomes && facts.length) await deps.outcomes.record(db, facts);
      const extra = after ? await after({ db, store, jobs, rules }, result) : undefined;
      const policies = new Set([...audits.map((a) => a.policyNo), ...effects.map((e) => (e as { policyNo?: string }).policyNo)].filter(Boolean));
      return { result, extra, policyNo: policies.size === 1 ? [...policies][0] : undefined };
    });
    deps.bus.publish(out.policyNo ? { type: 'changed', policyNo: out.policyNo, touches } : { type: 'changed', touches });
    return { result: out.result, after: out.extra };
  }

  return {
    async run(name, args, actor) {
      return (await execute(name, args, actor)).result;
    },
    async runWith(name, args, actor, after) {
      const r = await execute(name, args, actor, after);
      return { result: r.result, after: r.after as Awaited<ReturnType<typeof after>> };
    },
    read(fn) {
      return deps.db.tx(async (db) => {
        const store = new PgStore(db, storeOpts);
        return fn(store as Store, await store.rules());
      }, { readOnly: true });
    },
    async record(actor, action, text, policyNo) {
      const at = istIso(deps.now());
      return deps.db.tx((db) => new PgStore(db, storeOpts).appendAudit({ at, who: actor.name, role: actor.role, action, text, ...(policyNo ? { policyNo } : {}) }));
    },
    list() {
      return [...byName.values()].map((c) => ({ name: c.name, summary: c.summary, allow: c.allow === 'any' ? 'any' : [...c.allow] }));
    },
  };
}
