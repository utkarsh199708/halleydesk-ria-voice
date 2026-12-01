/* The after-call hook where finished calls are saved (src/server/wiring): a call that ran with an agent naming a
   results connection sends them there once the call record is saved; a call without one sends nothing. */
import { afterEach, describe, expect, it } from 'vitest';
import { agentConfigSchema, type AgentDoc } from '../../src/core/agents/types.js';
import { loadSecretOpener } from '../../src/server/integrations/index.js';
import { DESK, FakeClock, FIXED_NOW, HoldingVoice, importList, world, type World } from '../ops/helpers.js';
import { connection, fakeFetch, fakeOpen, json } from './helpers.js';

const config = agentConfigSchema.parse({
  overview: { name: 'Motor renewals', purpose: 'renewals', mode: 'scripted', isDefault: true },
  voice: {
    langs: ['en'], defaultLang: 'en', stt: { provider: 'sarvam', model: 'saaras:v3', mode: 'transcribe' }, understanding: {},
    llm: { model: 'sarvam-m' }, tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'ishita' },
  },
  inputs: { fields: [], callStartApi: {} }, script: {}, conversation: {}, tools: {}, transfer: {},
  afterCall: { fields: [], sendToConnectionId: 'cn-5' },
});

describe('after-call results from the operations wiring', () => {
  let w: World | undefined;
  afterEach(async () => { await w?.close(); w = undefined; });

  it('posts the results of a finished call once its record is saved', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    const ff = fakeFetch(() => json({ received: true }));
    w = await world({ overrides: { voice: { runtime: voice }, integrations: { fetchImpl: ff.fetch, resolveHost: async () => ['93.184.216.34'], openSecret: fakeOpen, sleep: async () => undefined } } });
    await importList(w, [{ no: 'HD-T-0101', name: 'Meena S', phone: '9876543299', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-T-0101' }, DESK);
    await w.ops.scheduler.runOnce();
    const callId = voice.started[0]!.callId;

    // what the agent builder's core records (owner A): the agent and version on the call's start record
    const start = await w.store.get('callStart', callId);
    await w.store.put('callStart', callId, { ...start!, agentId: 'ag-1', agentVersion: 1 } as never);
    const agent: AgentDoc = { id: 'ag-1', status: 'active', draft: config, draftRev: 1, draftEditedAt: '', draftEditedBy: '', liveVersion: 1, lastVersion: 1, createdAt: '', createdBy: '' };
    await w.store.put('agent', 'ag-1', agent);
    await w.store.put('agentVersion', 'ag-1:v1', { id: 'ag-1:v1', agentId: 'ag-1', version: 1, config, publishedAt: '', publishedBy: '', note: '' });
    await w.store.put('connection', 'cn-5', connection({ id: 'cn-5', url: 'https://hooks.example.in/ria' }));

    await voice.finish(callId, 'no_answer');
    for (let i = 0; i < 50 && ff.seen.length === 0; i++) await new Promise((r) => setTimeout(r, 20));
    expect(ff.seen).toHaveLength(1);
    const body = JSON.parse(ff.seen[0]!.body!);
    expect(body).toMatchObject({ callId, agent: { id: 'ag-1', name: 'Motor renewals', version: 1 }, outcome: expect.any(String), fields: {} });
    expect(ff.seen[0]!.headers['x-ria-signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(await w.store.get('call', callId)).toBeTruthy();
  });

  it('sends nothing for a call that ran without an agent', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    const ff = fakeFetch(() => json({}));
    w = await world({ overrides: { voice: { runtime: voice }, integrations: { fetchImpl: ff.fetch, resolveHost: async () => ['93.184.216.34'], openSecret: fakeOpen } } });
    await importList(w, [{ no: 'HD-T-0102', name: 'Ravi K', phone: '9876543298', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-T-0102' }, DESK);
    await w.ops.scheduler.runOnce();
    await voice.finish(voice.started[0]!.callId, 'no_answer');
    await new Promise((r) => setTimeout(r, 100));
    expect(ff.seen).toHaveLength(0);
  });
});

describe('opening saved keys', () => {
  it('without DATA_KEY, a saved key cannot be opened and the error says what is missing', async () => {
    const open = await loadSecretOpener(undefined);
    expect(() => open('v1.x')).toThrow(/DATA_KEY/);
  });
});
