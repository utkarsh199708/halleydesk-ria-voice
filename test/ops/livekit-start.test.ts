/* A LiveKit browser call connects a person's own browser and dials nobody: starting it needs no stored number,
   and the runtime is not handed one. A phone call over LiveKit still needs the number. */
import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../../src/server/contracts.js';
import { SYSTEM } from '../../src/core/kernel.js';
import { ADMIN, DESK, FakeClock, FIXED_NOW, HoldingVoice, importList, jobRows, world, type World } from './helpers.js';

let w: World | undefined;
afterEach(async () => { await w?.close(); w = undefined; });

const LK = { url: 'ws://127.0.0.1:7880', apiKey: 'devkey', apiSecret: 'secret', publicUrl: 'ws://127.0.0.1:7880' };
const voiceConfig = (mode: 'browser' | 'sip'): AppConfig['voice'] => ({
  mode: 'native', carrier: 'livekit', maxConcurrentCalls: 1, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false,
  livekit: { ...LK, mode, ...(mode === 'sip' ? { sipTrunkId: 'ST_trunk' } : {}) },
});

async function englishVersion(x: World): Promise<string> {
  const { scriptStates } = await import('../../src/core/compliance/script.js');
  const states = await x.runner.read((store, rules) => scriptStates({ store, rules }));
  return states.find((s) => s.lang === 'en')!.version;
}

describe('starting a LiveKit call', () => {
  it('browser mode: starts without a stored number and hands no number to the runtime', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    w = await world({ config: { voice: voiceConfig('browser') }, overrides: { voice: { runtime: voice, native: true } } });
    await importList(w, [{ no: 'HD-T-0101', name: 'Nisha R', phone: '9876543213', expiresInDays: 5 }]);
    await w.runner.run('script.approve', { lang: 'en', version: await englishVersion(w) }, ADMIN);
    await w.db.query('DELETE FROM phone_vault');
    await w.runner.run('calls.start', { policyNo: 'HD-T-0101' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => [r.policyNo, r.to])).toEqual([['HD-T-0101', '']]);
  });

  it('demo mode with browser calls follows the Rules screen\'s approval switch: a draft script is enough when approval is off', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    w = await world({ config: { demo: true, voice: voiceConfig('browser') }, overrides: { voice: { runtime: voice, native: true } } });
    await importList(w, [{ no: 'HD-T-0104', name: 'Ravi K', phone: '9876543214', expiresInDays: 5 }]);
    await w.runner.run('rules.update', { languages: { requireApproval: false } }, ADMIN);
    expect((await w.runner.read(async (_s, r) => r)).languages?.requireApproval).toBe(false);
    await w.runner.run('calls.start', { policyNo: 'HD-T-0104' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => r.policyNo)).toEqual(['HD-T-0104']);
  });

  it('SIP mode: still needs the stored number', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    w = await world({ config: { voice: voiceConfig('sip') }, overrides: { voice: { runtime: voice, native: true } } });
    await importList(w, [{ no: 'HD-T-0102', name: 'Arjun V', phone: '9876543214', expiresInDays: 5 }]);
    await w.runner.run('script.approve', { lang: 'en', version: await englishVersion(w) }, ADMIN);
    await w.db.query('DELETE FROM phone_vault');
    await w.runner.run('calls.start', { policyNo: 'HD-T-0102' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started).toEqual([]);
    const calls = await w.store.list('call', { where: { policyNo: 'HD-T-0102' } });
    expect(calls[0]!.failure).toMatch(/^No phone number is stored for Arjun V/);
  });

  it('browser mode: the scheduler starts no call by itself, opens no room and reports nothing, however often it runs', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    w = await world({ config: { voice: voiceConfig('browser') }, overrides: { voice: { runtime: voice, native: true } } });
    await importList(w, [{ no: 'HD-T-0103', name: 'Ravi Kumar', phone: '9876543210', expiresInDays: 5 }]);
    await w.runner.run('script.approve', { lang: 'en', version: await englishVersion(w) }, ADMIN);
    for (let i = 0; i < 3; i++) await w.ops.scheduler.runOnce();
    expect(voice.started).toEqual([]);
    expect(await w.store.list('callStart', { where: { policyNo: 'HD-T-0103' } })).toEqual([]);
    expect(await w.store.list('call', { where: { policyNo: 'HD-T-0103' } })).toEqual([]);
    expect((await jobRows(w.db)).filter((j) => j.effect_type === 'start_call')).toEqual([]);
    expect(w.logs.filter((l) => l.msg?.startsWith('planned calls are not started: browser calls'))).toHaveLength(1);

    // a call the planner queued some other way (before a restart) is closed as not made: no report, no retry
    await w.runner.run('calls.runPlanned', { policyNo: 'HD-T-0103' }, SYSTEM);
    await w.ops.scheduler.runOnce();
    await w.ops.scheduler.runOnce();
    expect(voice.started).toEqual([]);
    expect(await w.store.list('call', { where: { policyNo: 'HD-T-0103' } })).toEqual([]);
    const starts = await w.store.list('callStart', { where: { policyNo: 'HD-T-0103' } });
    expect(starts.map((x) => x.state)).toEqual(['finished']);
    const jobs = (await jobRows(w.db)).filter((j) => j.effect_type === 'start_call');
    expect(jobs.map((j) => [j.status, j.attempts])).toEqual([['done', 0]]);
    const activity = (await w.store.listAudit({ policyNo: 'HD-T-0103' })).map((a) => a.text);
    expect(activity.some((t) => /was not made: .*in browser calls a call starts only when a person starts it/.test(t))).toBe(true);

    // a scheduled call (a callback the customer asked for) does not start one either
    await w.jobs.enqueue({ kind: 'effect', effect: { type: 'schedule_call', policyNo: 'HD-T-0103', at: FIXED_NOW.toISOString(), reason: 'callback' }, by: SYSTEM }, { runAt: w.clock.now() });
    await w.ops.scheduler.runOnce();
    expect(voice.started).toEqual([]);
    expect(await w.store.list('callStart', { where: { policyNo: 'HD-T-0103' } })).toHaveLength(1);

    // a person can still start one
    await w.runner.run('calls.start', { policyNo: 'HD-T-0103' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => r.policyNo)).toEqual(['HD-T-0103']);
  });
});

describe('a test call of an agent in the browser demo, through the scheduler', () => {
  it('an administrator tests the prompted draft at 10:30 PM: it is dialled with the draft, its call-start inputs filled, and the record says it ran outside the hours', async () => {
    const { createBus } = await import('../../src/server/bus.js');
    const { createRunner } = await import('../../src/server/runner.js');
    const { createSecrets } = await import('../../src/server/secrets.js');
    const { commands } = await import('../../src/core/commands.js');
    const { defaultRules } = await import('../../src/core/types.js');
    const { engines, TEST_KEY } = await import('../server/helpers.js');
    const { seedAgents } = await import('../../src/server/demo/agents.js');
    const late = new Date('2026-11-20T22:30:00+05:30');
    const db = await engines[0]!.open();
    const runner = createRunner({ db, commands, bus: createBus(), now: () => late, defaultRules, secrets: createSecrets(TEST_KEY), browserDemo: true });
    const voice = new HoldingVoice(new FakeClock(late.getTime()));
    const asked: string[] = [];
    w = await world({
      db, runner, now: late, config: { demo: true, voice: voiceConfig('browser') },
      overrides: {
        voice: { runtime: voice, native: true },
        integrations: {
          resolveHost: async () => ['93.184.216.34'],
          fetchImpl: (async (u: string) => { asked.push(String(u)); return new Response(JSON.stringify({ data: { status: 'lapsed' } }), { headers: { 'content-type': 'application/json' } }); }) as unknown as typeof fetch,
        },
      },
    });
    await seedAgents(db, { demo: true, now: late, defaultRules });
    await importList(w, [{ no: 'HD-T-0201', name: 'Meena S', phone: '9876543215', expiresInDays: 5 }]);
    await w.runner.run('rules.update', { languages: { requireApproval: false } }, ADMIN);
    // the draft fetches one input at call start, from an https connection
    const { id: cn } = await w.runner.run('connections.create', {
      fields: { name: 'Status API', kind: 'http', method: 'GET', url: 'https://api.example.in/status', auth: { type: 'none' }, params: [{ key: 'policy_no', type: 'string', required: true }] },
    }, ADMIN) as { id: string };
    const a = (await w.store.get('agent', 'ag-2'))!;
    await w.runner.run('agents.update', {
      id: 'ag-2', rev: a.draftRev,
      patch: { inputs: { fields: [{ key: 'policy_status', label: 'Policy status', type: 'text', required: true, source: 'api', field: 'data.status' }], callStartApi: { connectionId: cn, timeoutMs: 2000, onFail: 'skip' } } },
    }, ADMIN);
    const r = await w.runner.run('calls.start', { policyNo: 'HD-T-0201', agentId: 'ag-2', useDraft: true }, ADMIN) as { callId: string };
    await w.ops.scheduler.runOnce();
    expect(voice.started).toHaveLength(1);
    const req = voice.started[0]!;
    expect(req.to).toBe('');
    expect(req.input.agent).toMatchObject({ id: 'ag-2', version: 'draft', values: { policy_status: 'lapsed', policy_no: 'HD-T-0201' } });
    expect(req.input.checks).toEqual({ dnc: true, window: false });
    expect(asked).toEqual(['https://api.example.in/status?policy_no=HD-T-0201']);
    // the call record keeps the agent and the draft
    await voice.finish(r.callId, 'completed');
    expect(await w.store.get('call', r.callId)).toMatchObject({ agentId: 'ag-2', agentVersion: 'draft' });
  });
});
