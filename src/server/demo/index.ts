/* Demo mode: when DEMO=true and there are no policies yet, the sample policies (the twelve, and three customers
   who prefer Hindi or Hinglish; made-up names, vehicles and numbers), the default rules (call languages English,
   Hindi, Hinglish and Tamil), accounts for the sample team with one
   password printed in the start-up log, and a team member record for each of them and for the
   first administrator, so every screen has something on it. No call history comes with them.

   Demo mode never dials and never sends: the operations wiring uses the simulator and writes
   messages to the log whatever else is configured. */
import type { Actor, Role } from '../../core/kernel.js';
import { SYSTEM } from '../../core/kernel.js';
import { demoPolicies } from '../../core/sample/index.js';
import { defaultRules } from '../../core/types.js';
import { createAuth } from '../auth/index.js';
import { generatePassword, type ScryptParams } from '../auth/passwords.js';
import type { ServerDeps } from '../contracts.js';
import type { PlatformDb } from '../db/index.js';
import { PgStore } from '../db/store.js';
import type { PlatformRunner } from '../runner.js';
import { istIso } from '../../core/time.js';
import { assignedFact } from '../../core/calls/facts.js';
import { inComparisonGroup, shareChosen } from '../../core/calls/holdout.js';
import { HdOutbox } from '../hd-events/outbox.js';

/** the sample team of the demo, with the titles the screens show */
export const DEMO_TEAM: readonly { name: string; role: Role; title: string; email: string }[] = [
  { name: 'Deepa Rani', role: 'desk', title: 'SSG renewal desk', email: 'deepa@demo.invalid' },
  { name: 'Kowsalya Ravi', role: 'desk', title: 'SSG renewal desk', email: 'kowsalya@demo.invalid' },
  { name: 'Vasanth Raj', role: 'posp', title: 'POSP, Tambaram', email: 'vasanth@demo.invalid' },
  { name: 'Arun Kumar Pandian', role: 'posp', title: 'POSP, Anna Nagar', email: 'arun@demo.invalid' },
];

export interface DemoSeedResult {
  seeded: boolean;
  /** the one password of the sample team's accounts, shown once */
  password?: string;
  accounts: { email: string; name: string; role: Role }[];
}

export async function seedDemo(deps: ServerDeps & { ops: PlatformRunner }, o: { scrypt?: ScryptParams } = {}): Promise<DemoSeedResult> {
  if (!deps.config.demo) return { seeded: false, accounts: [] };
  const db = deps.db as PlatformDb;
  const any = await deps.runner.read((s) => s.list('policy', { limit: 1 }));
  if (any.length) return { seeded: false, accounts: [] };
  const now = deps.now();
  const policies = demoPolicies(now);

  await db.tx(async () => {
    const store = new PgStore(db, { defaultRules });
    const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM rules');
    if (!Number(rows[0]?.n ?? 0)) await store.saveRules(defaultRules());
    /* The sample list is this mode's list import. With HD_EVENTS=on each sample policy is placed in its group as the
       import does it (calls/holdout.ts): reported here only when the share is already final, otherwise when an
       administrator chooses it or Ria first calls the customer. */
    const rules = await store.rules();
    const report = !!deps.config.hdEvents && shareChosen(rules);
    for (const p of policies) {
      if (deps.config.hdEvents) {
        p.holdout = inComparisonGroup(p.no, rules.holdoutPct);
        p.assignment = { endDate: p.expiry, group: report ? (p.holdout ? 'holdout' : 'ria') : null };
      }
      await store.put('policy', p.no, { ...p, addedAt: istIso(now), source: 'sample' });
    }
    if (deps.config.hdEvents && report) {
      await new HdOutbox(deps.config.hdEvents, deps.log, deps.now).record(db, policies.map((p) => assignedFact(p, rules.holdoutPct, istIso(now))));
    }
  });

  const auth = createAuth({ db, now: deps.now, record: deps.ops.record, ...(o.scrypt ? { scrypt: o.scrypt } : {}) });
  const given = deps.config.demoTeamPassword;
  const password = given ?? generatePassword();
  const existing = new Set((await auth.listUsers()).map((u) => u.email));
  const made: DemoSeedResult['accounts'] = [];
  for (const t of DEMO_TEAM) {
    if (existing.has(t.email)) continue;
    await auth.createUser(SYSTEM as Actor, { email: t.email, name: t.name, role: t.role, password });
    made.push({ email: t.email, name: t.name, role: t.role });
  }
  if (made.length) {
    // a demo is for looking around: the printed password works without choosing a new one first
    await db.query('UPDATE users SET must_change_password = false WHERE email = ANY($1::text[])', [made.map((m) => m.email)]);
  }

  const members = new Set((await deps.runner.read((s) => s.list('teamMember'))).map((m) => m.id));
  for (const u of await auth.listUsers()) {
    if (members.has(u.id) || u.disabled) continue;
    const t = DEMO_TEAM.find((x) => x.email === u.email);
    await deps.runner.run('team.add', { id: u.id, name: u.name, role: u.role, ...(t ? { title: t.title } : {}) }, SYSTEM);
  }
  await deps.ops.record(SYSTEM, 'import', 'Demo data loaded: ' + policies.length + ' sample policies with made-up names, vehicles and numbers, and accounts for the sample team. Calls are simulated and messages are only written to the server log.');
  // a password that came from the settings is not handed back: it is never printed
  return { seeded: true, ...(made.length && !given ? { password } : {}), accounts: made };
}
