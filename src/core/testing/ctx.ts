/* A command context for tests: fixed clock, an actor, rules and a store, and the Activity entries and side
   effects the command recorded, so a test can check what a command did without any IO. */
import type { Actor, AuditEntry, Ctx, Effect, Store } from '../kernel.js';
import { defaultRules, type Rules } from '../types.js';
import { istIso } from '../time.js';
import { MemoryStore } from './memory-store.js';

export const TEST_ADMIN: Actor = { id: 'u-admin', name: 'Deepa Rani', role: 'admin' };

export interface TestCtx {
  ctx: Ctx;
  store: Store;
  /** Activity entries in the order recorded (not yet in the store; call flush to write them) */
  audits: Array<Omit<AuditEntry, 'id'>>;
  effects: Effect[];
  /** write the collected Activity entries to the store, as the server does when a command commits */
  flush(): Promise<AuditEntry[]>;
}

export function makeCtx(opts: { now: Date; actor?: Actor; rules?: Rules; store?: Store }): TestCtx {
  const rules = opts.rules ?? defaultRules();
  const store = opts.store ?? new MemoryStore({ rules });
  const actor = opts.actor ?? TEST_ADMIN;
  const audits: Array<Omit<AuditEntry, 'id'>> = [];
  const effects: Effect[] = [];
  const ctx: Ctx = {
    now: opts.now,
    actor,
    store,
    rules,
    audit(action: string, text: string, policyNo?: string): void {
      audits.push({ at: istIso(opts.now), who: actor.name, role: actor.role, action, text, ...(policyNo ? { policyNo } : {}) });
    },
    effect(e: Effect): void { effects.push(e); },
  };
  return {
    ctx, store, audits, effects,
    async flush(): Promise<AuditEntry[]> {
      const out: AuditEntry[] = [];
      for (const a of audits.splice(0)) out.push(await store.appendAudit(a));
      return out;
    },
  };
}
