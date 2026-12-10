/* The agent a call runs with: chosen on calls.start, or the default renewals agent; recorded on the start and on
   the call record; its inputs filled for the customer without a full phone number. */
import { describe, expect, it } from 'vitest';
import { RIA, type Actor } from '../kernel.js';
import { ADMIN, ARUN, DEEPA, NOW, code, exec, world } from '../people/fixtures.js';
import { buildDialogueInput, startCallCommand } from '../calls/start.js';
import { applyReport } from '../calls/outcomes.js';
import { report, result } from '../calls/testkit.js';
import { archiveAgent, createAgent, publishAgent, updateAgent } from './commands.js';
import { inputValues } from './resolve.js';
import { sampleAgents } from './sample.js';
import type { AgentConfig } from './types.js';
import { hasPack } from '../langs/index.js';
import { defaultRules } from '../types.js';

/** the demo's call languages that have a pack (Hinglish once its pack is there) */
const CALL_LANGS = defaultRules().languages.enabled.filter(hasPack);

const ANITHA = 'HD-MOT-2026-00106'; // prefers Tamil, Kowsalya's customer
const REVATHI = 'HD-MOT-2026-00107'; // prefers English
const FULL_PHONE = /(?<!\d)(\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)/;

async function seeded(o: { demo?: boolean } = {}) {
  const w = world();
  await sampleAgents(w.store, await w.store.rules(), NOW, { demo: o.demo ?? true });
  const as = (actor: Actor, browserDemo = false) => { const t = w.ctx(actor); if (browserDemo) t.ctx.browserDemo = true; return t; };
  return { w, as, store: w.store };
}

/** publish the sample Customer support agent (ag-2) after giving it one input of each source */
async function publishSupport(s: Awaited<ReturnType<typeof seeded>>, change: (c: AgentConfig) => Partial<AgentConfig> = () => ({})) {
  const t = s.as(ADMIN);
  const a = (await s.store.get('agent', 'ag-2'))!;
  await exec(updateAgent, t, { id: 'ag-2', rev: a.draftRev, patch: change(a.draft) });
  return exec(publishAgent, t, { id: 'ag-2' });
}

describe('the agent on a call', () => {
  it('nobody chose one: the default renewals agent\'s live version, recorded on the start, the effect and the call record', async () => {
    const s = await seeded();
    const t = s.as(DEEPA);
    const r = await exec(startCallCommand, t, { policyNo: ANITHA });
    expect(r.lang).toBe('ta'); // the customer's own language, which the agent speaks
    expect(t.effects[0]).toEqual({ type: 'start_call', policyNo: ANITHA, callId: r.callId, lang: 'ta', reason: 'manual', agentId: 'ag-1' });
    expect(await s.store.get('callStart', r.callId)).toMatchObject({ agentId: 'ag-1', agentVersion: 1 });
    expect(t.audits[0].text).toMatch(/with the agent Motor renewals \(version 1\)/);

    const input = await buildDialogueInput(t.ctx, s.w.policy('00106'), { callId: r.callId });
    expect(input.agent).toMatchObject({ id: 'ag-1', name: 'Motor renewals', version: 1 });
    expect(input.agent!.config.overview.mode).toBe('scripted');
    expect(input.agent!.values).toMatchObject({ customer_name: 'Anitha Dharshini', first_name: 'Anitha', company: 'SSG Insurance Brokers', agent_name: 'Ria', vehicle_no: 'TN 12 AJ 5336', insurer: 'Insurer A' });
    expect(input.langs).toEqual(CALL_LANGS);

    await applyReport(s.w.ctx(RIA).ctx, report(ANITHA, input.now.toISOString(), { callId: r.callId, result: result('callback_requested') }));
    expect(await s.store.get('call', r.callId)).toMatchObject({ agentId: 'ag-1', agentVersion: 1 });
  });

  it('without any agent the call runs as before, with no agent fields', async () => {
    const w = world();
    const t = w.ctx(DEEPA);
    const r = await exec(startCallCommand, t, { policyNo: REVATHI });
    expect(t.effects[0]).toEqual({ type: 'start_call', policyNo: REVATHI, callId: r.callId, lang: 'en', reason: 'manual' });
    const start = (await w.store.get('callStart', r.callId))!;
    expect('agentId' in start).toBe(false);
    expect((await buildDialogueInput(t.ctx, w.policy('00107'), { callId: r.callId })).agent).toBeUndefined();
  });

  it('a chosen agent: only its languages, its default language when the customer\'s is not one of them', async () => {
    const s = await seeded();
    // the sample speaks the broker's call languages; here it is made an English-only agent
    await publishSupport(s, c => ({ voice: { ...c.voice, langs: ['en'], defaultLang: 'en' } }));
    const t = s.as(DEEPA);
    const r = await exec(startCallCommand, t, { policyNo: ANITHA, agentId: 'ag-2' });
    expect(r.lang).toBe('en');
    expect(t.effects[0]).toMatchObject({ agentId: 'ag-2' });
    expect(t.effects[0]).not.toHaveProperty('useDraft');
    const input = await buildDialogueInput(t.ctx, s.w.policy('00106'), { callId: r.callId });
    expect(input.langs).toEqual(['en']);
    expect(input.agent).toMatchObject({ id: 'ag-2', name: 'Customer support', version: 1 });
    // asking for a language the agent does not speak
    const err = await exec(startCallCommand, s.as(DEEPA), { policyNo: REVATHI, agentId: 'ag-2', lang: 'ta' }).catch(e => e);
    expect(err.code).toBe('blocked');
    expect(err.message).toBe('The agent Customer support does not speak Tamil. Choose one of its languages (English), or add Tamil to the agent.');
  });

  it('the draft: an administrator, only in the browser demo; the desk and real calls are refused', async () => {
    const s = await seeded();
    const t = s.as(ADMIN, true);
    const r = await exec(startCallCommand, t, { policyNo: REVATHI, agentId: 'ag-2', useDraft: true });
    expect(t.effects[0]).toMatchObject({ agentId: 'ag-2', useDraft: true });
    expect(await s.store.get('callStart', r.callId)).toMatchObject({ agentId: 'ag-2', agentVersion: 'draft' });
    const input = await buildDialogueInput(t.ctx, s.w.policy('00107'), { callId: r.callId });
    expect(input.agent).toMatchObject({ id: 'ag-2', version: 'draft' });
    expect(input.agent!.config.script.prompt).toMatch(/customer support desk/);

    let err = await exec(startCallCommand, s.as(DEEPA, true), { policyNo: ANITHA, agentId: 'ag-2', useDraft: true }).catch(e => e);
    expect(err.code).toBe('forbidden');
    expect(err.message).toMatch(/Only an administrator can test the draft/);
    err = await exec(startCallCommand, s.as(ADMIN, false), { policyNo: ANITHA, agentId: 'ag-2', useDraft: true }).catch(e => e);
    expect(err.code).toBe('forbidden');
    expect(err.message).toMatch(/only on a test call taken in your own browser/);
    expect(await code(exec(startCallCommand, s.as(ADMIN, true), { policyNo: ANITHA, useDraft: true }))).toBe('bad_request');
  });

  it('outside calling hours, a call a person starts in the browser demo still goes, with a chosen agent or its draft; nowhere else', async () => {
    const s = await seeded();
    await publishSupport(s);
    const late = new Date('2026-11-23T22:30:00+05:30');
    const at = (actor: Actor, browserDemo: boolean) => { const t = s.as(actor, browserDemo); t.ctx.now = late; return t; };
    const draft = await exec(startCallCommand, at(ADMIN, true), { policyNo: REVATHI, agentId: 'ag-2', useDraft: true });
    expect(await s.store.get('callStart', draft.callId)).toMatchObject({ agentId: 'ag-2', agentVersion: 'draft' });
    const input = await buildDialogueInput({ ...s.w.ctx(ADMIN).ctx, now: late }, s.w.policy('00107'), { callId: draft.callId });
    // the record still says it was outside the calling hours
    expect(input.checks).toEqual({ dnc: true, window: false });
    const live = await exec(startCallCommand, at(DEEPA, true), { policyNo: ANITHA, agentId: 'ag-2' });
    expect(await s.store.get('callStart', live.callId)).toMatchObject({ agentId: 'ag-2', agentVersion: 1 });
    // a real deployment (no browser demo): the calling hours stop it, with or without an agent
    const real = await seeded();
    await publishSupport(real);
    for (const args of [{ policyNo: REVATHI }, { policyNo: ANITHA, agentId: 'ag-2' }]) {
      const t = real.as(DEEPA, false); t.ctx.now = late;
      const err = await exec(startCallCommand, t, args).catch(e => e);
      expect(err.code).toBe('blocked');
      expect(err.message).toMatch(/calling hours/i);
    }
  });

  it('refuses an agent with no live version, an archived agent, an unknown one, and a POSP choosing one', async () => {
    const s = await seeded();
    let err = await exec(startCallCommand, s.as(DEEPA), { policyNo: REVATHI, agentId: 'ag-2' }).catch(e => e);
    expect(err.code).toBe('blocked');
    expect(err.message).toMatch(/Customer support has not been published yet/);
    await exec(archiveAgent, s.as(ADMIN), { id: 'ag-1', archived: true });
    err = await exec(startCallCommand, s.as(DEEPA), { policyNo: REVATHI, agentId: 'ag-1' }).catch(e => e);
    expect(err.code).toBe('blocked');
    expect(err.message).toBe('Motor renewals is archived, so it makes no calls. Restore it on the Agents screen first.');
    // an archived default is no longer the default: the call runs with the built-in script
    const t = s.as(DEEPA);
    const r = await exec(startCallCommand, t, { policyNo: REVATHI });
    expect(t.effects[0]).not.toHaveProperty('agentId');
    expect((await s.store.get('callStart', r.callId))!.agentId).toBeUndefined();
    expect(await code(exec(startCallCommand, s.as(DEEPA), { policyNo: ANITHA, agentId: 'ag-9' }))).toBe('not_found');
    expect(await code(exec(startCallCommand, s.as(ARUN), { policyNo: 'HD-MOT-2026-00105', agentId: 'ag-1' }))).toBe('forbidden');
  });

  it('the newest published default of a purpose wins', async () => {
    const s = await seeded();
    const t = s.as(ADMIN);
    const { id } = await exec(createAgent, t, { name: 'Renewals B', purpose: 'renewals', mode: 'scripted', fromAgentId: 'ag-1' });
    const a = (await s.store.get('agent', id))!;
    await exec(updateAgent, t, { id, rev: a.draftRev, patch: { overview: { ...a.draft.overview, isDefault: true } } });
    // not yet published: the old default stays
    expect((await buildDialogueInput(t.ctx, s.w.policy('00107'))).agent!.id).toBe('ag-1');
    await exec(publishAgent, s.w.ctx(ADMIN, new Date(NOW.getTime() + 60_000)), { id });
    expect((await buildDialogueInput(t.ctx, s.w.policy('00107'))).agent!.id).toBe(id);
  });

  it('fills inputs from the list, fixed values and leaves API inputs empty; never a full phone number', async () => {
    const s = await seeded();
    const a = (await s.store.get('agent', 'ag-2'))!;
    const config: AgentConfig = {
      ...a.draft,
      inputs: {
        ...a.draft.inputs,
        fields: [
          { key: 'cust', label: 'Customer', type: 'name', required: true, source: 'list', field: 'customer_name', spokenAs: 'as_is' },
          { key: 'pol', label: 'Policy', type: 'text', required: true, source: 'list', field: 'policyNo', spokenAs: 'digits' },
          { key: 'reg', label: 'Vehicle', type: 'vehicle', required: true, source: 'list', field: 'regNo', spokenAs: 'as_is' },
          { key: 'prem', label: 'Premium', type: 'amount', required: true, source: 'list', field: 'premium', spokenAs: 'amount' },
          { key: 'ends', label: 'Ends', type: 'date', required: true, source: 'list', field: 'expiry', spokenAs: 'date' },
          { key: 'mobile', label: 'Mobile', type: 'phone', required: true, source: 'list', field: 'phone', spokenAs: 'digits' },
          { key: 'desk', label: 'Desk number', type: 'phone', required: false, source: 'fixed', value: '9876543210', spokenAs: 'digits' },
          { key: 'note', label: 'Note', type: 'text', required: false, source: 'fixed', value: 'Call 98765 43210 for help', spokenAs: 'as_is' },
          { key: 'claim', label: 'Claim', type: 'text', required: false, source: 'api', field: 'claim.no', spokenAs: 'digits' },
          { key: 'odd', label: 'Odd', type: 'text', required: false, source: 'list', field: 'no_such_column', spokenAs: 'as_is' },
        ],
      },
    };
    const p = s.w.policy('00107');
    const v = inputValues(config, p, await s.store.rules());
    expect(v).toEqual({
      cust: 'Revathi Chellappa', pol: REVATHI, reg: 'TN 10 CB 3094', prem: '14640', ends: p.expiry, mobile: p.phone,
      desk: '98XXX XX210', note: 'Call 98XXX XX210 for help', claim: '', odd: '',
    });
    expect(JSON.stringify(v)).not.toMatch(FULL_PHONE);
    // through a call too
    await publishSupport(s, () => ({ inputs: config.inputs, script: { ...config.script, prompt: config.script.prompt + ' Their mobile is {{mobile}}.' } }));
    const t = s.as(DEEPA);
    const r = await exec(startCallCommand, t, { policyNo: REVATHI, agentId: 'ag-2' });
    const input = await buildDialogueInput(t.ctx, p, { callId: r.callId });
    expect(input.agent!.values.mobile).toBe(p.phone);
    expect(JSON.stringify(input.agent!.values)).not.toMatch(FULL_PHONE);
  });
});
