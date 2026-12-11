import { describe, expect, it } from 'vitest';
import { RIA } from '../../core/kernel.js';
import { ADMIN, ARUN, DEEPA, NOW, exec, world } from '../../core/people/fixtures.js';
import { createConnection, publishAgent, updateAgent } from '../../core/agents/commands.js';
import { sampleAgents } from '../../core/agents/sample.js';
import { startCallCommand } from '../../core/calls/start.js';
import { applyReport } from '../../core/calls/outcomes.js';
import { report, result } from '../../core/calls/testkit.js';
import { clientState } from './index.js';
import { agentEnvOf } from './agents.js';

const STATUS = [{ part: 'Calls and messages', ok: false, detail: 'not connected' }];

async function seeded() {
  const w = world();
  await sampleAgents(w.store, await w.store.rules(), NOW, { demo: true });
  return w;
}

describe('agent builder in the state', () => {
  it('administrators and the desk see the agents with checks, changes, versions and last week\'s calls; a POSP sees none', async () => {
    const w = await seeded();
    // a call with the default agent, connected
    const t = w.ctx(DEEPA);
    const r = await exec(startCallCommand, t, { policyNo: 'HD-MOT-2026-00107' });
    await applyReport(w.ctx(RIA).ctx, report('HD-MOT-2026-00107', NOW.toISOString(), { callId: r.callId, result: result('transferred_to_human', { handover: 'asked' }) }));
    // an older call (8 days ago) is not counted
    const old = (await w.store.get('call', r.callId))!;
    await w.store.put('call', 'C-OLD', { ...old, id: 'C-OLD', callId: 'C-OLD', at: new Date(NOW.getTime() - 8 * 86_400_000).toISOString() });
    // the support draft changed after nothing was published, and the renewals draft changed after version 1
    const a1 = (await w.store.get('agent', 'ag-1'))!;
    await exec(updateAgent, w.ctx(ADMIN), { id: 'ag-1', rev: a1.draftRev, patch: { conversation: { ...a1.draft.conversation, maxCallMin: 6 } } });

    const s = await clientState(w.store, await w.store.rules(), ADMIN, NOW, { demo: true, status: STATUS, agents: { serverLlm: false, speech: 'offline' } });
    expect(s.agents.map(a => a.draft.overview.name)).toEqual(['Customer support', 'Motor renewals']);
    const ren = s.agents.find(a => a.id === 'ag-1')!;
    expect(ren).toMatchObject({ liveVersion: 1, lastVersion: 1, changed: ['conversation'], stats: { calls: 1, connected: 1, transferred: 1 } });
    expect(ren.live!.conversation.maxCallMin).toBe(10);
    expect(ren.versions).toEqual([{ version: 1, publishedAt: expect.any(String), publishedBy: 'Automatic', note: expect.any(String) }]);
    const sup = s.agents.find(a => a.id === 'ag-2')!;
    expect(sup).toMatchObject({ live: null, versions: [], changed: [], stats: { calls: 0, connected: 0, transferred: 0 } });
    // no language model on this server: a warning only
    expect(sup.issues).toEqual([expect.objectContaining({ section: 'voice', level: 'warn' })]);
    expect(s.agentCatalog).toMatchObject({ serverLlm: false, speech: 'offline' });
    expect(s.agentCatalog.langs.find(l => l.code === 'ta')).toMatchObject({ name: 'Tamil' });
    expect(s.agentCatalog.builtinVars.find(v => v.key === 'company')!.sample).toBe('SSG Insurance Brokers');
    expect(s.agentCatalog.stt[0].models.find(m => m.id === 'saaras:v3')!.costPerMin).toBe(0.49);
    expect(s.integrations).toEqual([expect.objectContaining({ id: 'cn-1', name: 'Policy lookup (sample)', secretSet: false, usedBy: [{ agentId: 'ag-2', name: 'Customer support' }] })]);

    const d = await clientState(w.store, await w.store.rules(), DEEPA, NOW, { demo: true, status: STATUS });
    expect(d.agents).toHaveLength(2);
    expect(d.agentCatalog).toMatchObject({ serverLlm: false, speech: 'none' });
    const p = await clientState(w.store, await w.store.rules(), ARUN, NOW, { demo: true, status: STATUS });
    expect(p.agents).toEqual([]);
    expect(p.integrations).toEqual([]);
  });

  it('never sends a connection\'s secret, sealed or not; only whether one is set', async () => {
    const w = await seeded();
    const t = w.ctx(ADMIN);
    t.ctx.secrets = { seal: (x) => 'SEALED(' + x + ')', open: (x) => x.slice(7, -1) };
    await exec(createConnection, t, { fields: { name: 'Claims API', kind: 'http', url: 'https://api.example.in/claims', auth: { type: 'bearer' } }, secret: 'tok-123' });
    const s = await clientState(w.store, await w.store.rules(), ADMIN, NOW, { demo: true, status: STATUS });
    const c = s.integrations.find(x => x.name === 'Claims API')!;
    expect(c.secretSet).toBe(true);
    expect(c).not.toHaveProperty('secretSealed');
    expect(JSON.stringify(s)).not.toMatch(/tok-123|SEALED/);
  });

  it('a published agent shows no changes until its draft is edited', async () => {
    const w = await seeded();
    const a = (await w.store.get('agent', 'ag-2'))!;
    await exec(updateAgent, w.ctx(ADMIN), { id: 'ag-2', rev: a.draftRev, patch: { tools: { connectionIds: [], allowTransfer: true } } });
    await exec(publishAgent, w.ctx(ADMIN), { id: 'ag-2' });
    const s = await clientState(w.store, await w.store.rules(), ADMIN, NOW, { demo: true, status: STATUS });
    expect(s.agents.find(x => x.id === 'ag-2')).toMatchObject({ liveVersion: 1, changed: [] });
    expect(s.integrations[0].usedBy).toEqual([]);
  });

  it('reads the server\'s language model and speech from its settings', () => {
    const v = { mode: 'native' as const, maxConcurrentCalls: 1, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false };
    expect(agentEnvOf({ voice: { ...v, sarvamApiKey: 'k', llm: { baseUrl: 'https://x', apiKey: 'k', model: 'm' } } })).toEqual({ serverLlm: true, serverLlmModel: 'm', speech: 'sarvam' });
    expect(agentEnvOf({ voice: { ...v, speech: 'offline' } })).toEqual({ serverLlm: false, speech: 'offline' });
    expect(agentEnvOf({ voice: { ...v, mode: 'simulated' } })).toEqual({ serverLlm: false, speech: 'none' });
    expect(agentEnvOf({ voice: { ...v } })).toEqual({ serverLlm: false, speech: 'none' });
  });
});
