/* The agent builder on the server: the sample agents on a real database (once), and connection secrets sealed by
   the runner with the server's key. */
import { afterAll, describe, expect, it } from 'vitest';
import type { Actor } from '../../src/core/kernel.js';
import { commands } from '../../src/core/commands.js';
import { defaultRules } from '../../src/core/types.js';
import { createBus } from '../../src/server/bus.js';
import type { PlatformDb } from '../../src/server/db/index.js';
import { PgStore } from '../../src/server/db/store.js';
import { seedAgents } from '../../src/server/demo/agents.js';
import { createRunner } from '../../src/server/runner.js';
import { createSecrets } from '../../src/server/secrets.js';
import { engines, FIXED_NOW, TEST_KEY } from '../server/helpers.js';

const admin: Actor = { id: 'u1', name: 'Asha', role: 'admin' };
const FIELDS = {
  name: 'Claims API', kind: 'http', method: 'POST', url: 'https://api.example.in/claims', auth: { type: 'bearer' },
};

describe.each(engines)('agent builder on $name', (engine) => {
  const dbs: PlatformDb[] = [];
  afterAll(async () => { for (const d of dbs) await d.close(); });

  it('adds the sample agents once, with an Activity entry, and the sample connection in demo mode only', async () => {
    const db = await engine.open(); dbs.push(db);
    expect(await seedAgents(db, { demo: true, now: FIXED_NOW, defaultRules })).toBe(true);
    expect(await seedAgents(db, { demo: true, now: FIXED_NOW, defaultRules })).toBe(false);
    const store = new PgStore(db, { defaultRules });
    expect((await store.list('agent')).map(a => [a.id, a.draft.overview.name, a.liveVersion]).sort()).toEqual([['ag-1', 'Motor renewals', 1], ['ag-2', 'Customer support', null]]);
    expect((await store.get('agentVersion', 'ag-1:v1'))!.config.overview.isDefault).toBe(true);
    expect((await store.list('connection')).map(c => c.name)).toEqual(['Policy lookup (sample)']);
    const audit = await store.listAudit();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ who: 'Automatic', action: 'agent' });

    const real = await engine.open(); dbs.push(real);
    expect(await seedAgents(real, { demo: false, now: FIXED_NOW, defaultRules })).toBe(true);
    expect(await new PgStore(real, { defaultRules }).list('connection')).toEqual([]);
  });

  it('the runner gives commands the server\'s sealing; the stored secret opens only with that key', async () => {
    const db = await engine.open(); dbs.push(db);
    const secrets = createSecrets(TEST_KEY);
    const runner = createRunner({ db, commands, bus: createBus(), now: () => FIXED_NOW, defaultRules, secrets });
    const r = await runner.run('connections.create', { fields: FIELDS, secret: 'tok-123' }, admin) as { id: string };
    const doc = (await new PgStore(db).get('connection', r.id))!;
    expect(doc.secretSealed).toMatch(/^v1\./);
    expect(secrets.open(doc.secretSealed!)).toBe('tok-123');
    const { rows } = await db.query<{ data: unknown }>('SELECT data FROM docs WHERE kind = $1', ['connection']);
    expect(JSON.stringify(rows)).not.toContain('tok-123');
    // without sealing, a secret is refused and nothing is stored
    const bare = createRunner({ db, commands, bus: createBus(), now: () => FIXED_NOW, defaultRules });
    await expect(bare.run('connections.create', { fields: { ...FIELDS, name: 'Other' }, secret: 'x' }, admin)).rejects.toThrow(/cannot store secrets/);
    expect(await new PgStore(db).list('connection')).toHaveLength(1);
  });
});

describe.each(engines)('agent builder commands at the same time on $name', (engine) => {
  const dbs: PlatformDb[] = [];
  afterAll(async () => { for (const d of dbs) await d.close(); });

  it('two saves of the same draft revision: one is saved, the other is refused as a conflict; two publishes make two versions', async () => {
    const db = await engine.open(); dbs.push(db);
    await seedAgents(db, { demo: true, now: FIXED_NOW, defaultRules });
    const runner = createRunner({ db, commands, bus: createBus(), now: () => FIXED_NOW, defaultRules, secrets: createSecrets(TEST_KEY) });
    const store = new PgStore(db, { defaultRules });
    const before = (await store.get('agent', 'ag-1'))!;
    const save = (desc: string) => runner.run('agents.update', { id: 'ag-1', rev: before.draftRev, patch: { overview: { ...before.draft.overview, description: desc } } }, admin);
    const results = await Promise.allSettled([save('first'), save('second')]);
    expect(results.filter(r => r.status === 'fulfilled')).toHaveLength(1);
    const refused = results.find(r => r.status === 'rejected') as PromiseRejectedResult;
    expect(String(refused.reason.message)).toMatch(/saved changes to Motor renewals after you opened it/);
    expect((await store.get('agent', 'ag-1'))!.draftRev).toBe(before.draftRev + 1);

    const publish = () => runner.run('agents.publish', { id: 'ag-1' }, admin);
    const pubs = await Promise.allSettled([publish(), publish()]);
    // the first publishes version 2; the second finds the draft the same as live version 2 and is refused
    expect(pubs.map(p => p.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect((await store.list('agentVersion')).map(v => v.id).sort()).toEqual(['ag-1:v1', 'ag-1:v2']);
  });
});
