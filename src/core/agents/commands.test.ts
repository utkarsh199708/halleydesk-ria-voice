import { describe, expect, it } from 'vitest';
import { CommandError, type Actor, type Ctx } from '../kernel.js';
import { ADMIN, DEEPA, NOW, SYSTEM_ACTOR, VASANTH, code, exec, world } from '../people/fixtures.js';
import {
  archiveAgent, createAgent, createConnection, discardDraft, duplicateAgent, publishAgent, recordConnectionTest, removeConnection,
  rollbackAgent, updateAgent, updateConnection,
} from './commands.js';
import { sampleAgents } from './sample.js';
import type { ConnectionFields } from './types.js';
import { hasPack } from '../langs/index.js';
import { defaultRules } from '../types.js';

/** the demo's call languages that have a pack (Hinglish once its pack is there) */
const CALL_LANGS = defaultRules().languages.enabled.filter(hasPack);

/** stands in for the server's AES-GCM sealing (src/server/secrets.ts has its own tests) */
const fakeSecrets: NonNullable<Ctx['secrets']> = { seal: (p) => 'sealed:' + [...p].reverse().join(''), open: (s) => [...s.slice(7)].reverse().join('') };

function setup() {
  const w = world();
  const as = (actor: Actor, secrets = true) => { const t = w.ctx(actor); if (secrets) t.ctx.secrets = fakeSecrets; return t; };
  return { w, as, store: w.store };
}

const FIELDS: ConnectionFields = {
  name: 'Claims API', kind: 'http', description: 'Looks up a claim.', method: 'POST', url: 'https://api.example.in/claims',
  headers: {}, auth: { type: 'bearer', headerName: '' }, timeoutMs: 3000, params: [], model: '',
};

async function supportAgent(s: ReturnType<typeof setup>): Promise<string> {
  const t = s.as(ADMIN);
  const { id } = await exec(createAgent, t, { name: 'Support', purpose: 'support', mode: 'prompted' });
  const a = (await s.store.get('agent', id))!;
  await exec(updateAgent, t, { id, rev: a.draftRev, patch: { script: { ...a.draft.script, prompt: 'Help {{customer_name}} with their policy {{policy_no}}.' } } });
  return id;
}

describe('agents commands', () => {
  it('only an administrator creates and changes agents', async () => {
    const s = setup();
    for (const who of [DEEPA, VASANTH]) {
      expect(await code(exec(createAgent, s.as(who), { name: 'X', purpose: 'support', mode: 'prompted' }))).toBe('forbidden');
    }
    const t = s.as(ADMIN);
    const { id } = await exec(createAgent, t, { name: 'Support', purpose: 'support', mode: 'prompted' });
    expect(id).toBe('ag-1');
    const a = (await s.store.get('agent', id))!;
    expect(a).toMatchObject({ status: 'active', draftRev: 1, liveVersion: null, lastVersion: 0, createdBy: 'Lalitha Sekar' });
    expect(a.draft.overview).toMatchObject({ name: 'Support', purpose: 'support', mode: 'prompted', isDefault: false });
    expect(t.audits.map(x => x.text)).toEqual(['Added the agent Support. It is a draft until it is published.']);
    expect(await code(exec(createAgent, t, { name: ' support ', purpose: 'other', mode: 'scripted' }))).toBe('conflict');
    expect(await code(exec(updateAgent, s.as(DEEPA), { id, rev: 1, patch: {} }))).toBe('forbidden');
  });

  it('a stale draft revision is refused with a message to reload', async () => {
    const s = setup();
    const id = await supportAgent(s);
    const a = (await s.store.get('agent', id))!;
    expect(a.draftRev).toBe(2);
    const err = await exec(updateAgent, s.as(ADMIN), { id, rev: 1, patch: { conversation: { ...a.draft.conversation, maxCallMin: 5 } } }).catch(e => e);
    expect(err).toBeInstanceOf(CommandError);
    expect(err.code).toBe('conflict');
    expect(err.message).toMatch(/Lalitha Sekar saved changes to Support after you opened it. Reload/);
    const t = s.as(ADMIN);
    expect(await exec(updateAgent, t, { id, rev: 2, patch: { conversation: { ...a.draft.conversation, maxCallMin: 5 } } })).toEqual({ rev: 3 });
    expect(t.audits[0].text).toBe('Changed the draft of Support: conversation.');
    // nothing changed: no new revision, no Activity entry
    const t2 = s.as(ADMIN);
    expect(await exec(updateAgent, t2, { id, rev: 3, patch: { conversation: { ...a.draft.conversation, maxCallMin: 5 } } })).toEqual({ rev: 3 });
    expect(t2.audits).toEqual([]);
  });

  it('publish is refused while a check says fix, then numbers the versions; rollback and discard', async () => {
    const s = setup();
    const t = s.as(ADMIN);
    const { id } = await exec(createAgent, t, { name: 'Support', purpose: 'support', mode: 'prompted' });
    const err = await exec(publishAgent, t, { id }).catch(e => e);
    expect(err.code).toBe('blocked');
    expect(err.message).toMatch(/^Support cannot be published yet. Fix these first: 1\) Write the prompt/);
    expect(err.details.issues[0]).toMatchObject({ section: 'script', level: 'fix' });

    let a = (await s.store.get('agent', id))!;
    await exec(updateAgent, t, { id, rev: a.draftRev, patch: { script: { ...a.draft.script, prompt: 'Help {{customer_name}}.' } } });
    const t1 = s.as(ADMIN);
    expect(await exec(publishAgent, t1, { id, note: 'First' })).toEqual({ version: 1 });
    expect(t1.audits[0].text).toBe('Published Support version 1: First. Calls use it from now on.');
    expect(await code(exec(publishAgent, t1, { id }))).toBe('blocked'); // nothing changed since version 1

    a = (await s.store.get('agent', id))!;
    await exec(updateAgent, t, { id, rev: a.draftRev, patch: { conversation: { ...a.draft.conversation, maxCallMin: 4 } } });
    expect(await exec(publishAgent, t, { id })).toEqual({ version: 2 });
    a = (await s.store.get('agent', id))!;
    expect(a).toMatchObject({ liveVersion: 2, lastVersion: 2 });
    expect((await s.store.get('agentVersion', id + ':v2'))!.config.conversation.maxCallMin).toBe(4);

    expect(await code(exec(rollbackAgent, t, { id, version: 7 }))).toBe('not_found');
    const tr = s.as(ADMIN);
    expect(await exec(rollbackAgent, tr, { id, version: 1 })).toEqual({ liveVersion: 1 });
    expect(tr.audits[0].text).toBe('Made version 1 of Support live again (it was version 2). The draft is unchanged.');
    expect((await s.store.get('agent', id))!).toMatchObject({ liveVersion: 1, lastVersion: 2 });

    // the draft (maxCallMin 4) goes back to the live version 1
    const td = s.as(ADMIN);
    const before = (await s.store.get('agent', id))!.draftRev;
    expect(await exec(discardDraft, td, { id })).toEqual({ rev: before + 1 });
    expect((await s.store.get('agent', id))!.draft.conversation.maxCallMin).toBe(10);
    expect(td.audits[0].text).toMatch(/Discarded the draft changes of Support/);
  });

  it('discard is refused before the first publish; duplicate copies the draft; archive and restore', async () => {
    const s = setup();
    const id = await supportAgent(s);
    const t = s.as(ADMIN);
    expect(await code(exec(discardDraft, t, { id }))).toBe('blocked');
    const copy = await exec(duplicateAgent, t, { id, name: 'Support (Tamil)' });
    const c = (await s.store.get('agent', copy.id))!;
    expect(c.draft.overview.name).toBe('Support (Tamil)');
    expect(c.draft.script.prompt).toMatch(/Help \{\{customer_name\}\}/);
    expect(c.liveVersion).toBeNull();
    expect(await code(exec(duplicateAgent, t, { id, name: 'Support' }))).toBe('conflict');
    await exec(archiveAgent, t, { id, archived: true });
    expect((await s.store.get('agent', id))!.status).toBe('archived');
    expect(await code(exec(updateAgent, t, { id, rev: 2, patch: {} }))).toBe('blocked');
    expect(await code(exec(publishAgent, t, { id }))).toBe('blocked');
    await exec(archiveAgent, t, { id, archived: false });
    expect((await s.store.get('agent', id))!.status).toBe('active');
    expect(t.audits.map(x => x.text)).toContain('Archived Support. No call uses it until it is restored.');
  });

  it('isDefault takes effect from the published version: a create or a copy never starts as the default', async () => {
    const s = setup();
    const t = s.as(ADMIN);
    await sampleAgents(s.store, await s.store.rules(), NOW, { demo: false });
    const { id } = await exec(createAgent, t, { name: 'Renewals 2', purpose: 'renewals', mode: 'scripted', fromAgentId: 'ag-1' });
    expect((await s.store.get('agent', id))!.draft.overview.isDefault).toBe(false);
    expect((await s.store.get('agent', id))!.draft.voice.langs).toEqual(CALL_LANGS);
  });
});

describe('connections commands', () => {
  it('seals the secret, never stores it in the open, and keeps or clears it on update', async () => {
    const s = setup();
    const t = s.as(ADMIN);
    const { id } = await exec(createConnection, t, { fields: FIELDS, secret: 'tok-123' });
    expect(id).toBe('cn-1');
    const c = (await s.store.get('connection', id))!;
    expect(c.secretSealed).toBe('sealed:321-kot');
    expect(JSON.stringify(c)).not.toContain('tok-123');
    expect(t.audits[0].text).toBe('Added the API connection Claims API, with its secret stored sealed.');
    expect(JSON.stringify(t.audits)).not.toContain('tok-123');

    await exec(updateConnection, t, { id, fields: { ...FIELDS, timeoutMs: 5000 } });
    expect((await s.store.get('connection', id))!).toMatchObject({ timeoutMs: 5000, secretSealed: 'sealed:321-kot' });
    await exec(updateConnection, t, { id, fields: FIELDS, secret: 'new' });
    expect((await s.store.get('connection', id))!.secretSealed).toBe('sealed:wen');
    await exec(updateConnection, t, { id, fields: FIELDS, secret: null });
    expect((await s.store.get('connection', id))!.secretSealed).toBeNull();
    expect(t.audits.map(a => a.text)).toContain('Changed the API connection Claims API. Its secret was removed.');
  });

  it('refuses a secret when the server cannot seal, people other than an administrator, and a name taken', async () => {
    const s = setup();
    const err = await exec(createConnection, s.as(ADMIN, false), { fields: FIELDS, secret: 'x' }).catch(e => e);
    expect(err.code).toBe('blocked');
    expect(err.message).toMatch(/cannot store secrets/);
    expect(await exec(createConnection, s.as(ADMIN, false), { fields: FIELDS })).toEqual({ id: 'cn-1' });
    expect(await code(exec(createConnection, s.as(ADMIN), { fields: FIELDS }))).toBe('conflict');
    expect(await code(exec(createConnection, s.as(DEEPA), { fields: { ...FIELDS, name: 'Other' } }))).toBe('forbidden');
    expect(await code(exec(createConnection, s.as(ADMIN), { fields: { ...FIELDS, name: 'H', auth: { type: 'header', headerName: '' } } }))).toBe('bad_request');
    expect(await code(exec(createConnection, s.as(ADMIN), { fields: { ...FIELDS, name: 'Bad', url: 'not a url' } }))).toBe('bad_request');
  });

  it('refuses to remove a connection an agent uses, saying which, and removes it once free', async () => {
    const s = setup();
    const t = s.as(ADMIN);
    const { id: cn } = await exec(createConnection, t, { fields: FIELDS });
    const id = await supportAgent(s);
    let a = (await s.store.get('agent', id))!;
    await exec(updateAgent, t, { id, rev: a.draftRev, patch: { tools: { connectionIds: [cn], allowTransfer: true } } });
    await exec(publishAgent, t, { id });
    let err = await exec(removeConnection, t, { id: cn }).catch(e => e);
    expect(err.code).toBe('blocked');
    expect(err.message).toBe('Claims API is used by Support (draft), Support (live version 1). Take it out of those agents and publish, then remove it.');
    // out of the draft, still in the live version
    a = (await s.store.get('agent', id))!;
    await exec(updateAgent, t, { id, rev: a.draftRev, patch: { tools: { connectionIds: [], allowTransfer: true } } });
    err = await exec(removeConnection, t, { id: cn }).catch(e => e);
    expect(err.message).toMatch(/^Claims API is used by Support \(live version 1\)\./);
    await exec(publishAgent, t, { id });
    await exec(removeConnection, t, { id: cn });
    expect(await s.store.get('connection', cn)).toBeUndefined();
    expect(await code(exec(removeConnection, t, { id: cn }))).toBe('not_found');
    // version 1 used the removed connection: it can no longer be made live, and the live version stays as it is
    const rb = await exec(rollbackAgent, s.as(ADMIN), { id, version: 1 }).catch(e => e);
    expect(rb.code).toBe('blocked');
    expect(rb.message).toBe('Version 1 of Support uses an API connection that was removed since (' + cn + '), so it cannot be made live. Choose another version, or change the draft and publish it.');
    expect((await s.store.get('agent', id))!.liveVersion).toBe(2);
  });

  it('an archived agent keeps its live version until it is restored', async () => {
    const s = setup();
    const t = s.as(ADMIN);
    const id = await supportAgent(s);
    await exec(publishAgent, t, { id });
    let a = (await s.store.get('agent', id))!;
    await exec(updateAgent, t, { id, rev: a.draftRev, patch: { conversation: { ...a.draft.conversation, maxCallMin: 4 } } });
    await exec(publishAgent, t, { id });
    await exec(archiveAgent, t, { id, archived: true });
    expect(await code(exec(rollbackAgent, s.as(ADMIN), { id, version: 1 }))).toBe('blocked');
    expect(await code(exec(publishAgent, s.as(ADMIN), { id }))).toBe('blocked');
    a = (await s.store.get('agent', id))!;
    expect(await code(exec(updateAgent, s.as(ADMIN), { id, rev: a.draftRev, patch: {} }))).toBe('blocked');
    expect(a.liveVersion).toBe(2);
  });

  it('a connection test is recorded by the server only', async () => {
    const s = setup();
    const { id } = await exec(createConnection, s.as(ADMIN), { fields: FIELDS });
    const test = { at: '2026-11-22T11:00:00+05:30', ok: true, status: 200, ms: 341.6, detail: 'Answered with JSON.' };
    expect(await code(exec(recordConnectionTest, s.as(ADMIN), { id, test }))).toBe('forbidden');
    const t = s.as(SYSTEM_ACTOR);
    await exec(recordConnectionTest, t, { id, test });
    expect((await s.store.get('connection', id))!.lastTest).toEqual({ ...test, ms: 342 });
    expect(t.audits[0].text).toBe('Tested the API connection Claims API: it answered with status 200 in 342 ms.');
    expect(await code(exec(recordConnectionTest, { ...t, ctx: { ...t.ctx, actor: { id: 'ria', name: 'Ria', role: 'ai' } } }, { id, test }))).toBe('forbidden');
  });
});

