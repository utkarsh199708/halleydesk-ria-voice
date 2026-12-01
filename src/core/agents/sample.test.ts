import { describe, expect, it } from 'vitest';
import { NOW, world } from '../people/fixtures.js';
import { agentIssues } from './checks.js';
import { checkContext } from './commands.js';
import { templateVars } from './config.js';
import { sampleAgents, SAMPLE_CONNECTION_URL } from './sample.js';
import { hasPack } from '../langs/index.js';
import { defaultRules } from '../types.js';

/** the demo's call languages that have a pack (Hinglish once its pack is there) */
const CALL_LANGS = defaultRules().languages.enabled.filter(hasPack);

describe('sample agents', () => {
  it('adds Motor renewals (published, live, the default) and Customer support (a draft) once', async () => {
    const w = world();
    const rules = await w.store.rules();
    const first = await sampleAgents(w.store, rules, NOW, { demo: true });
    expect(first!.agents.map(a => [a.id, a.draft.overview.name, a.draft.overview.mode, a.liveVersion])).toEqual([
      ['ag-1', 'Motor renewals', 'scripted', 1], ['ag-2', 'Customer support', 'prompted', null],
    ]);
    const renewals = first!.agents[0].draft;
    expect(renewals.overview).toMatchObject({ purpose: 'renewals', isDefault: true });
    expect(renewals.voice).toMatchObject({ langs: CALL_LANGS, defaultLang: 'en', stt: { provider: 'sarvam', model: 'saaras:v3', mode: 'transcribe' }, tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'ishita', pace: 1 } });
    expect(first!.versions.map(v => v.id)).toEqual(['ag-1:v1']);
    expect(first!.connections.map(c => [c.id, c.name, c.kind, c.method, c.url])).toEqual([['cn-1', 'Policy lookup (sample)', 'http', 'GET', SAMPLE_CONNECTION_URL]]);
    const support = first!.agents[1].draft;
    expect(support.tools.connectionIds).toEqual(['cn-1']);
    expect(support.script.opening).toBe('Hello, this is {{agent_name}}, an AI assistant from {{company}}. This call may be recorded. Am I speaking with {{customer_name}}?');
    expect(templateVars(support.script.prompt)).toEqual(expect.arrayContaining(['customer_name', 'policy_no', 'insurer', 'vehicle_no']));

    // neither needs fixing before it is published
    const ctx = await checkContext({ store: w.store, rules });
    for (const a of first!.agents) expect(agentIssues(a.draft, ctx).filter(i => i.level === 'fix')).toEqual([]);

    expect(await sampleAgents(w.store, rules, NOW, { demo: true })).toBeNull();
    expect(await w.store.list('agent')).toHaveLength(2);
    expect(await w.store.list('connection')).toHaveLength(1);
  });

  it('takes the speech settings the server runs with, so an upgrade changes nothing on renewal calls', async () => {
    const w = world();
    const r = await sampleAgents(w.store, await w.store.rules(), NOW, { demo: false, voice: { tts: { model: 'bulbul:v2', speaker: 'anushka', pace: 1.1 }, sttModel: 'saaras:v4' } });
    expect(r!.agents[0].draft.voice).toMatchObject({ stt: { model: 'saaras:v4' }, tts: { model: 'bulbul:v2', speaker: 'anushka', pace: 1.1 } });
  });

  it('a real installation gets the agents without the sample connection', async () => {
    const w = world();
    const r = await sampleAgents(w.store, await w.store.rules(), NOW, { demo: false });
    expect(r!.connections).toEqual([]);
    expect(r!.agents[1].draft.tools.connectionIds).toEqual([]);
    expect(await w.store.list('connection')).toEqual([]);
  });
});
