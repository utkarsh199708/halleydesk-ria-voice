/* The three uses of an API connection: a tool of a prompted agent, inputs at call start, results after a call. */
import { createHmac } from 'node:crypto';
import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { agentConfigSchema, type AgentConfig, type AgentDoc, type AgentVersionDoc, type ConnectionDoc } from '../../src/core/agents/types.js';
import type { CallReport, Store } from '../../src/core/kernel.js';
import { afterCallPayload, afterCallSigningKey, createAfterCallHook, findCallAgent, sendCallResults } from '../../src/server/integrations/after-call.js';
import { applyCallStartInputs, fetchCallStartInputs, readPath } from '../../src/server/integrations/call-start.js';
import { createToolRunner, MAX_TOOL_RESULT_CHARS } from '../../src/server/integrations/tool-runner.js';
import { connection, executorWith, json, memoryLog } from './helpers.js';

const KEY = randomBytes(32).toString('base64');

function agentConfig(over: { inputs?: Partial<AgentConfig['inputs']>; afterCall?: Partial<AgentConfig['afterCall']> } = {}): AgentConfig {
  return agentConfigSchema.parse({
    overview: { name: 'Customer support', purpose: 'support', mode: 'prompted' },
    voice: {
      langs: ['en'], defaultLang: 'en',
      stt: { provider: 'sarvam', model: 'saaras:v3', mode: 'transcribe' }, understanding: {},
      llm: { model: 'sarvam-m' }, tts: { provider: 'sarvam', model: 'bulbul:v3', speaker: 'ishita' },
    },
    inputs: { fields: [], callStartApi: {}, ...over.inputs },
    script: {}, conversation: {}, tools: {}, transfer: {},
    afterCall: { fields: [], ...over.afterCall },
  });
}

const byId = (list: ConnectionDoc[]) => async (id: string) => list.find((c) => c.id === id);

describe('tool runner', () => {
  it('returns compact JSON with phone numbers masked', async () => {
    const { ex } = executorWith(() => json({ policy: { status: 'active', contact: '+91 98765 43210', alt: '9876543210' } }));
    const tools = createToolRunner({ executor: ex, loadConnection: byId([connection()]) });
    const r = await tools.run('cn-1', { policy_no: 'P1' }, { callId: 'C-1' });
    expect(r.ok).toBe(true);
    expect(r.result).toBe('{"policy":{"status":"active","contact":"98XXX XX210","alt":"98XXX XX210"}}');
  });

  it('never sends a full mobile number the model put in the arguments', async () => {
    const { ex, seen } = executorWith(() => json({ ok: true }));
    await createToolRunner({ executor: ex, loadConnection: byId([connection()]) }).run('cn-1', { policy_no: 'reach me on +91 98765 43210' });
    expect(seen[0]!.url).not.toMatch(/43210/);
    expect(decodeURIComponent(seen[0]!.url)).toMatch(/98XXX\+XX210|98XXX XX210/);
  });

  it('masks numbers in a text answer and cuts long answers to 4,000 characters', async () => {
    const { ex } = executorWith(() => new Response('call 9876543210 ' + 'x'.repeat(10_000), { headers: { 'content-type': 'text/plain' } }));
    const r = await createToolRunner({ executor: ex, loadConnection: byId([connection()]) }).run('cn-1', { policy_no: 'P1' });
    expect(r.result.length).toBe(MAX_TOOL_RESULT_CHARS);
    expect(r.result.startsWith('call 98XXX XX210 ')).toBe(true);
    expect(r.result.endsWith('…(cut)')).toBe(true);
  });

  it('a failure gives the model the plain sentence; an unknown or llm connection is not available', async () => {
    const { ex } = executorWith(() => json({}, 401));
    const tools = createToolRunner({ executor: ex, loadConnection: byId([connection(), connection({ id: 'cn-2', kind: 'llm' })]) });
    expect(await tools.run('cn-1', { policy_no: 'P1' })).toMatchObject({ ok: false, result: 'Answered 401: the key was not accepted.', error: 'Answered 401: the key was not accepted.', status: 401 });
    expect(await tools.run('cn-9', {})).toMatchObject({ ok: false, result: 'This tool is not available.', error: 'This tool is not available.' });
    expect(await tools.run('cn-2', {})).toMatchObject({ ok: false, result: 'This tool is not available.' });
    expect(await tools.run('cn-1', {})).toMatchObject({ ok: false, result: 'The value "policy_no" is required.', status: null });
  });
});

describe('call-start inputs', () => {
  const fields: AgentConfig['inputs']['fields'] = [
    { key: 'customer_name', label: 'Name', type: 'name', required: true, source: 'list', field: 'name', spokenAs: 'as_is' },
    { key: 'policy_status', label: 'Policy status', type: 'text', required: true, source: 'api', field: 'data.policy.status', spokenAs: 'as_is' },
    { key: 'claim', label: 'Claim', type: 'text', required: false, source: 'api', field: 'data.claims.0.state', spokenAs: 'as_is' },
    { key: 'company', label: 'Company', type: 'text', required: false, source: 'fixed', value: 'Halley Desk', spokenAs: 'as_is' },
  ];
  const conn = connection({
    params: [
      { key: 'policy_no', type: 'string', required: true, description: '' },
      { key: 'mobile', type: 'string', required: false, description: '' },
    ],
  });

  it('reads api inputs by path from the answer and sends list values as params, never a full number', async () => {
    const { ex, seen } = executorWith(() => json({ data: { policy: { status: 'lapsed' }, claims: [{ state: 'open' }] } }));
    const cfg = agentConfig({ inputs: { fields, callStartApi: { connectionId: 'cn-1', timeoutMs: 2_000, onFail: 'skip' } } });
    const r = await fetchCallStartInputs(cfg, { name: 'Ravi', policy_no: 'MOT-1', mobile: '9876543210' }, ex, byId([conn]));
    expect(r).toEqual({ values: { customer_name: 'Ravi', company: 'Halley Desk', policy_status: 'lapsed', claim: 'open' } });
    expect(seen[0]!.url).toBe('https://api.example.in/policy?policy_no=MOT-1&mobile=98XXX+XX210');
  });

  it('uses the shorter of the agent\'s and the connection\'s time limits', async () => {
    const { ex } = executorWith((_r, signal) => new Promise<Response>((_res, rej) => { signal?.addEventListener('abort', () => rej(new Error('aborted'))); }));
    const cfg = agentConfig({ inputs: { fields, callStartApi: { connectionId: 'cn-1', timeoutMs: 200, onFail: 'skip' } } });
    const t0 = Date.now();
    const r = await fetchCallStartInputs(cfg, { name: 'Ravi', policy_no: 'MOT-1' }, ex, byId([conn]));
    expect(Date.now() - t0).toBeLessThan(2_000);
    expect(r.skipped).toBe('the call-start information could not be fetched: no answer within 0.2 s.');
    expect(r.values).toEqual({ customer_name: 'Ravi', company: 'Halley Desk' });
  });

  it('fallback: a failure calls with the list values only', async () => {
    const { ex } = executorWith(() => json({ error: 'down' }, 503));
    const cfg = agentConfig({ inputs: { fields, callStartApi: { connectionId: 'cn-1', timeoutMs: 2_000, onFail: 'fallback' } } });
    const r = await fetchCallStartInputs(cfg, { name: 'Ravi', policy_no: 'MOT-1' }, ex, byId([conn]));
    expect(r.skipped).toBeUndefined();
    expect(r.failed).toBe('answered 503: the server had a problem with the request.');
    expect(r.values).toEqual({ customer_name: 'Ravi', company: 'Halley Desk' });
  });

  it('a required api input missing from the answer counts as a failure', async () => {
    const { ex } = executorWith(() => json({ data: {} }));
    const cfg = agentConfig({ inputs: { fields, callStartApi: { connectionId: 'cn-1', timeoutMs: 2_000, onFail: 'skip' } } });
    const r = await fetchCallStartInputs(cfg, { policy_no: 'MOT-1' }, ex, byId([conn]));
    expect(r.skipped).toMatch(/no value for "Policy status" \(data\.policy\.status\)/);
  });

  it('a removed connection: skip or fallback as set', async () => {
    const { ex, seen } = executorWith(() => json({}));
    const skip = agentConfig({ inputs: { fields, callStartApi: { connectionId: 'cn-7', timeoutMs: 2_000, onFail: 'skip' } } });
    expect((await fetchCallStartInputs(skip, {}, ex, byId([]))).skipped).toMatch(/cn-7 no longer exists/);
    const fb = agentConfig({ inputs: { fields, callStartApi: { connectionId: 'cn-7', timeoutMs: 2_000, onFail: 'fallback' } } });
    expect((await fetchCallStartInputs(fb, {}, ex, byId([]))).skipped).toBeUndefined();
    expect(seen).toHaveLength(0);
  });

  it('no call-start connection: nothing is fetched', async () => {
    const { ex, seen } = executorWith(() => json({}));
    expect(await fetchCallStartInputs(agentConfig({ inputs: { fields } }), { name: 'Ravi' }, ex, byId([conn]))).toEqual({ values: { customer_name: 'Ravi', company: 'Halley Desk' } });
    expect(seen).toHaveLength(0);
  });

  it('readPath reads objects and array items and nothing inherited', () => {
    const body = { a: { b: [{ c: 1 }] } };
    expect(readPath(body, 'a.b.0.c')).toBe(1);
    expect(readPath(body, 'a.x.c')).toBeUndefined();
    expect(readPath(body, 'a.b.first')).toBeUndefined();
    expect(readPath(body, 'a.constructor')).toBeUndefined();
  });

  it('applyCallStartInputs puts the values on the agent, or says why the call is skipped', async () => {
    const ok = executorWith(() => json({ data: { policy: { status: 'active' } } }));
    const cfg = agentConfig({ inputs: { fields, callStartApi: { connectionId: 'cn-1', timeoutMs: 2_000, onFail: 'skip' } } });
    const input = {
      callId: 'C-1', policy: { no: 'MOT-9', name: 'Ravi Kumar', first: 'Ravi', reg: 'TN 01 AB 1234', ins: 'tata', renewal: 16600, expiry: '2026-12-20' },
      rules: { insurers: { tata: 'Tata AIG' } }, agent: { id: 'ag-2', name: 'Customer support', version: 1, config: cfg, values: { customer_name: 'Ravi Kumar' } },
    } as never;
    const done = await applyCallStartInputs(input, { executor: ok.ex, loadConnection: byId([conn]) });
    expect('input' in done && done.input.agent!.values).toEqual({ customer_name: 'Ravi Kumar', company: 'Halley Desk', policy_status: 'active' });
    expect(ok.seen[0]!.url).toBe('https://api.example.in/policy?policy_no=MOT-9');
    const bad = executorWith(() => json({}, 500));
    expect(await applyCallStartInputs(input, { executor: bad.ex, loadConnection: byId([conn]) })).toEqual({ skip: 'the call-start information could not be fetched: answered 500: the server had a problem with the request.' });
  });
});

describe('after-call results', () => {
  const report: CallReport = {
    callId: 'C-261120-1005-00001', policyNo: 'MOT-1', status: 'completed', startedAt: '2026-11-20T10:05:00+05:30', endedAt: '2026-11-20T10:07:00+05:30',
    durationSec: 120, langsUsed: ['en'], transcript: [], usage: { telephonySec: 120, sttSec: 60, ttsChars: 100, ttsCachedChars: 0, llmCalls: 2 },
    result: { outcome: 'callback', lang: 'en' } as never,
  };
  const cfg = agentConfig({ afterCall: {
    sendToConnectionId: 'cn-5',
    fields: [
      { key: 'reason', label: 'Reason', type: 'text', group: 'said', description: '' },
      { key: 'happy', label: 'Happy', type: 'yesno', group: 'assessment', description: '' },
    ],
  } });
  const target = connection({ id: 'cn-5', method: 'GET', params: [{ key: 'x', type: 'string', required: true, description: '' }], url: 'https://hooks.example.in/ria' });
  const payload = afterCallPayload({ ...report, fields: { reason: 'call me on 9876543210', happy: true, other: 'dropped' } } as never,
    { agent: { id: 'ag-2', name: 'Customer support', version: 3 }, config: cfg, summary: 'Asked for a callback.' });

  it('builds the payload with the declared fields only, numbers masked', () => {
    expect(payload).toEqual({
      callId: report.callId, agent: { id: 'ag-2', name: 'Customer support', version: 3 }, outcome: 'callback', startedAt: report.startedAt,
      durationSec: 120, lang: 'en', fields: { reason: 'call me on 98XXX XX210', happy: true }, summary: 'Asked for a callback.',
    });
  });

  it('reads the fields a prompted call put on its result (end_call), and its outcome', () => {
    const fromResult = afterCallPayload({ ...report, result: { outcome: 'support_resolved', lang: 'en', fields: { reason: 'Claim', happy: false } } } as never,
      { agent: { id: 'ag-2', name: 'Customer support', version: 'draft' }, config: cfg });
    expect(fromResult).toMatchObject({ outcome: 'support_resolved', fields: { reason: 'Claim', happy: false }, agent: { version: 'draft' } });
  });

  it('POSTs the JSON with a signature the receiver can check', async () => {
    const { ex, seen } = executorWith(() => json({ received: true }));
    const r = await sendCallResults({ executor: ex, loadConnection: byId([target]), dataKey: KEY, log: memoryLog().log, now: () => new Date('2026-11-20T04:40:00Z') }, { connectionId: 'cn-5', payload });
    expect(r).toMatchObject({ sent: true, attempts: 1 });
    const req = seen[0]!;
    expect(req.method).toBe('POST');
    expect(req.url).toBe('https://hooks.example.in/ria');
    expect(JSON.parse(req.body!)).toEqual(payload);
    expect(req.headers['x-ria-timestamp']).toBe(String(Date.parse('2026-11-20T04:40:00Z') / 1000));
    // what a receiver does: HMAC-SHA-256 of the raw body under the connection's signing key
    const key = afterCallSigningKey(KEY, 'cn-5');
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(req.headers['x-ria-signature']).toBe('sha256=' + createHmac('sha256', key).update(req.body!).digest('hex'));
    // another connection has another key
    expect(afterCallSigningKey(KEY, 'cn-6')).not.toBe(key);
  });

  it('tries once more after 5 s on a 5xx or a network failure, and records a failure', async () => {
    let n = 0;
    const { ex, seen } = executorWith(() => { n++; return n === 1 ? json({}, 502) : json({ ok: 1 }); });
    const waits: number[] = [];
    const r = await sendCallResults({ executor: ex, loadConnection: byId([target]), dataKey: KEY, log: memoryLog().log, now: () => new Date(), sleep: async (ms) => { waits.push(ms); } }, { connectionId: 'cn-5', payload });
    expect(r).toMatchObject({ sent: true, attempts: 2 });
    expect(waits).toEqual([5_000]);
    expect(seen).toHaveLength(2);

    const down = executorWith(() => { throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } }); });
    const recorded: string[] = [];
    const log = memoryLog();
    const r2 = await sendCallResults({ executor: down.ex, loadConnection: byId([target]), dataKey: KEY, log: log.log, now: () => new Date(), sleep: async () => undefined, record: async (t) => { recorded.push(t); } }, { connectionId: 'cn-5', payload });
    expect(r2).toMatchObject({ sent: false, attempts: 2 });
    expect(down.seen).toHaveLength(2);
    expect(recorded).toEqual([`The results of call ${report.callId} could not be sent to "Policy lookup": The server closed the connection before answering.`]);
    expect(log.lines.some((l) => l.level === 'error')).toBe(true);
  });

  it('a 4xx or a refused address is not tried again', async () => {
    const bad = executorWith(() => json({}, 400));
    const r = await sendCallResults({ executor: bad.ex, loadConnection: byId([target]), dataKey: KEY, log: memoryLog().log, now: () => new Date(), sleep: async () => undefined }, { connectionId: 'cn-5', payload });
    expect(r).toMatchObject({ sent: false, attempts: 1 });
    const priv = executorWith(() => json({}), { resolveHost: async () => ['10.0.0.8'] });
    const r2 = await sendCallResults({ executor: priv.ex, loadConnection: byId([target]), dataKey: KEY, log: memoryLog().log, now: () => new Date(), sleep: async () => undefined }, { connectionId: 'cn-5', payload });
    expect(r2).toMatchObject({ sent: false, attempts: 1, detail: 'This address is on a private network and cannot be called.' });
    expect(priv.seen).toHaveLength(0);
  });

  function fakeStore(docs: Record<string, Record<string, unknown>>): Store {
    return {
      async get(kind: string, id: string) { return docs[kind]?.[id]; },
      async list(kind: string) { return Object.values(docs[kind] ?? {}); },
    } as unknown as Store;
  }
  const agentDoc = (over: Partial<AgentDoc> = {}): AgentDoc => ({
    id: 'ag-2', status: 'active', draft: { ...cfg, overview: { ...cfg.overview, name: 'Support (draft)' } }, draftRev: 4, draftEditedAt: '', draftEditedBy: '',
    liveVersion: 3, lastVersion: 3, createdAt: '', createdBy: '', ...over,
  });
  const version: AgentVersionDoc = { id: 'ag-2:v3', agentId: 'ag-2', version: 3, config: cfg, publishedAt: '', publishedBy: '', note: '' };

  it('finds the agent and version a call ran with from its start record', async () => {
    const s = fakeStore({
      callStart: { 'C-1': { id: 'C-1', agentId: 'ag-2', agentVersion: 3 }, 'C-2': { id: 'C-2', agentId: 'ag-2', agentVersion: 'draft' }, 'C-3': { id: 'C-3' }, 'C-4': { id: 'C-4' } },
      // a default renewals agent exists now, but C-3 ran with the built-in script
      agent: { 'ag-2': agentDoc(), 'ag-1': agentDoc({ id: 'ag-1', draft: { ...cfg, overview: { ...cfg.overview, purpose: 'renewals', isDefault: true } } }) },
      agentVersion: { 'ag-2:v3': version },
      call: { 'C-1': { summary: 'Will pay today.', agentId: 'ag-2', agentVersion: 3 }, 'C-4': { summary: '', agentId: 'ag-2', agentVersion: 3 } },
    });
    expect(await findCallAgent(s, 'C-1')).toEqual({ agent: { id: 'ag-2', name: 'Customer support', version: 3 }, config: cfg, summary: 'Will pay today.' });
    expect((await findCallAgent(s, 'C-2'))?.agent).toEqual({ id: 'ag-2', name: 'Support (draft)', version: 'draft' });
    // no agent on the start record or the call: the built-in script, nothing is sent, whatever the default agent is now
    expect(await findCallAgent(s, 'C-3')).toBeUndefined();
    // the call record alone is enough
    expect((await findCallAgent(s, 'C-4'))?.agent).toEqual({ id: 'ag-2', name: 'Customer support', version: 3 });
  });

  it('the hook sends only when the agent names a connection, and never throws', async () => {
    const { ex, seen } = executorWith(() => json({}));
    const docs = {
      callStart: { [report.callId]: { id: report.callId, agentId: 'ag-2', agentVersion: 3 } },
      agent: { 'ag-2': agentDoc() }, agentVersion: { 'ag-2:v3': version }, connection: { 'cn-5': target },
    };
    const hook = createAfterCallHook({ executor: ex, read: async (fn) => fn(fakeStore(docs)), dataKey: KEY, log: memoryLog().log, now: () => new Date() });
    await hook(report);
    expect(seen).toHaveLength(1);
    expect(JSON.parse(seen[0]!.body!).agent).toEqual({ id: 'ag-2', name: 'Customer support', version: 3 });

    const none = agentConfig();
    const quiet = createAfterCallHook({
      executor: ex, dataKey: KEY, log: memoryLog().log, now: () => new Date(),
      read: async (fn) => fn(fakeStore({ ...docs, agentVersion: { 'ag-2:v3': { ...version, config: none } } })),
    });
    await quiet(report);
    expect(seen).toHaveLength(1);
    const broken = createAfterCallHook({ executor: ex, dataKey: KEY, log: memoryLog().log, now: () => new Date(), read: async () => { throw new Error('db down'); } });
    await expect(broken(report)).resolves.toBeUndefined();
  });
});
