/* Follow-ups from the two reviews that cross the core and the server: what is checked again when a queued call or
   message is carried out, stop all calling, a call refused for want of an approved language, live calls of a
   customer who says stop, and one number on policies from several files. */
import { afterEach, describe, expect, it } from 'vitest';
import { SYSTEM, type CallReport, type CallRequest, type Effect, type VoiceRuntime } from '../../src/core/kernel.js';
import { hashNum } from '../../src/core/calls/holdout.js';
import { scriptVersion } from '../../src/core/compliance/script.js';
import { PgStore } from '../../src/server/db/store.js';
import { startingRules } from '../../src/server/compose.js';
import { ensureRules } from '../../src/server/wiring/rules.js';
import { engines, testConfig } from '../server/helpers.js';
import { buildNative } from '../../src/server/wiring/voice.js';
import { closingLine, getPack } from '../../src/core/langs/index.js';
import { ADMIN, DESK, FakeClock, HoldingVoice, importList, jobRows, world, type World } from './helpers.js';

const open: World[] = [];
afterEach(async () => { while (open.length) await open.pop()!.close(); });
async function make(...a: Parameters<typeof world>): Promise<World> { const w = await world(...a); open.push(w); return w; }

const missed = (policyNo: string, over: Partial<Extract<Effect, { type: 'send_message' }>> = {}): Effect => ({
  type: 'send_message', channel: 'whatsapp', policyNo, template: 'missed', lang: 'en',
  vars: { customer_name: 'Asha Rao', broker_name: 'SSG', expiry_date: '15 December' }, reason: 'test', ...over,
});

async function queueMessage(w: World, e: Effect): Promise<void> {
  await w.jobs.enqueue({ kind: 'effect', effect: e, by: SYSTEM }, { runAt: w.clock.now() });
}

async function skipped(w: World, policyNo: string): Promise<string[]> {
  return (await w.store.list('messageDelivery', { where: { policyNo } })).filter((d) => d.status === 'skipped').map((d) => d.reason ?? '');
}

describe('a message queued before a change does not go out after it', () => {
  it('is not sent once all calling is paused', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-F-0101', name: 'Asha Rao', phone: '9876500101', expiresInDays: 25 }]);
    await queueMessage(w, missed('HD-F-0101'));
    await w.runner.run('rules.update', { callingPaused: true, callingPausedReason: 'carrier check' }, ADMIN);
    await w.ops.scheduler.runOnce();
    expect(w.wa.sent).toEqual([]);
    expect(await skipped(w, 'HD-F-0101')).toEqual(['all calling and messages are paused']);
    const activity = await w.store.listAudit({ policyNo: 'HD-F-0101' });
    expect(activity.some((a) => /was not sent: all calling and messages are paused/.test(a.text))).toBe(true);
  });

  it('is not sent once the customer is in the comparison group', async () => {
    const w = await make();
    const no = 'HD-F-0102';
    await importList(w, [{ no, name: 'Asha Rao', phone: '9876500102', expiresInDays: 25 }]);
    await queueMessage(w, missed(no));
    const rules = await w.runner.read(async (_s, r) => r);
    await w.store.saveRules({ ...rules, holdoutPct: (hashNum('holdout|' + no) % 100) + 1 });
    await w.ops.scheduler.runOnce();
    expect(w.wa.sent).toEqual([]);
    expect(await skipped(w, no)).toEqual(['Asha Rao is in the comparison group']);
  });

  it('is not sent in a language whose script is no longer one Ria may use', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-F-0103', name: 'Asha Rao', phone: '9876500103', expiresInDays: 25 }]);
    await queueMessage(w, missed('HD-F-0103'));
    await w.runner.run('rules.update', { languages: { requireApproval: true } }, ADMIN);
    await w.ops.scheduler.runOnce();
    expect(w.wa.sent).toEqual([]);
    expect((await skipped(w, 'HD-F-0103'))[0]).toMatch(/English script is not switched on or not approved/);
  });

  it('still goes out when nothing changed', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-F-0104', name: 'Asha Rao', phone: '9876500104', expiresInDays: 25 }]);
    await queueMessage(w, missed('HD-F-0104'));
    await w.ops.scheduler.runOnce();
    expect(w.wa.sent.map((m) => m.policyNo)).toEqual(['HD-F-0104']);
  });
});

describe('stop all calling', () => {
  it('stops calls queued before the switch, the plan tick does nothing while it is on, and the planner picks the customer up again after', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-F-0201', name: 'Bala Murugan', phone: '9876500201', expiresInDays: 5 }]);
    const { callId } = await w.runner.run('calls.start', { policyNo: 'HD-F-0201' }, DESK) as { callId: string };
    await w.runner.run('rules.update', { callingPaused: true, callingPausedReason: 'carrier check' }, ADMIN);
    // a planned call already waiting in the queue, as the planner would have left it
    await w.jobs.enqueue({ kind: 'effect', effect: { type: 'schedule_call', policyNo: 'HD-F-0201', at: w.clock.now().toISOString(), reason: 'cadence' }, by: SYSTEM }, { runAt: w.clock.now() });
    await w.ops.scheduler.runOnce();
    w.clock.advance(61_000);
    await w.ops.scheduler.runOnce();

    expect(w.customers).toEqual([]);
    const starts = await w.store.list('callStart', { where: { policyNo: 'HD-F-0201' } });
    expect(starts.map((s) => [s.id, s.state])).toEqual([[callId, 'finished']]);
    expect((await w.store.listAudit({ policyNo: 'HD-F-0201' })).some((a) => a.text.includes('was not made: All calling is paused'))).toBe(true);
    expect(await w.store.list('call')).toEqual([]);
    expect(w.ops.status().find((s) => s.part === 'Calling')).toMatchObject({ ok: false, detail: expect.stringMatching(/^All calling is paused by Lalitha Sekar: carrier check\./) });

    await w.runner.run('rules.update', { callingPaused: false }, ADMIN);
    w.clock.advance(61_000);
    await w.ops.scheduler.runOnce();
    expect(w.customers.map((c) => c.policyNo)).toEqual(['HD-F-0201']);
    expect(w.ops.status().find((s) => s.part === 'Calling')).toBeUndefined();
  });

  it('lets a call already in progress finish', async () => {
    const voice = new HoldingVoice(new FakeClock(0));
    const w = await make({ overrides: { voice: { runtime: voice } } });
    await importList(w, [{ no: 'HD-F-0202', name: 'Chitra K', phone: '9876500202', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-F-0202' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => r.policyNo)).toEqual(['HD-F-0202']);
    await w.runner.run('rules.update', { callingPaused: true }, ADMIN);
    await w.ops.scheduler.runOnce();
    expect(voice.active()).toBe(1);
    await voice.finish(voice.started[0]!.callId, 'completed');
    expect((await w.store.list('call', { where: { policyNo: 'HD-F-0202' } })).length).toBe(1);
  });
});

async function approve(w: World, lang: string): Promise<void> {
  const version = await w.runner.read(async (store, rules) => scriptVersion(getPack(lang), rules, await store.list('policy')));
  await w.runner.run('script.approve', { lang, version }, ADMIN);
}

describe('a call refused because no approved language is available', () => {
  it('is closed with the reason, written once to the Activity log for an administrator, and not tried again', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-F-0301', name: 'Divya N', phone: '9876500301', expiresInDays: 5 }]);
    await w.runner.run('rules.update', { languages: { requireApproval: true } }, ADMIN);
    await approve(w, 'en');
    const { callId } = await w.runner.run('calls.start', { policyNo: 'HD-F-0301' }, DESK) as { callId: string };
    // the broker's name changes before the call is dialled: the approved English script is a draft again
    await w.runner.run('rules.update', { brokerName: 'SSG Insurance Brokers Private Limited' }, ADMIN);
    await w.ops.scheduler.runOnce();
    w.clock.advance(31_000);
    await w.ops.scheduler.runOnce();

    expect(w.customers).toEqual([]);
    const start = await w.store.get('callStart', callId);
    expect(start?.state).toBe('finished');
    expect(start?.cancelled?.reason).toMatch(/No call language has an approved script/);
    const jobs = (await jobRows(w.db)).filter((j) => j.effect_type === 'start_call');
    expect(jobs.map((j) => [j.status, j.attempts])).toEqual([['done', 0]]);
    const said = (await w.store.listAudit({ policyNo: 'HD-F-0301' })).filter((a) => a.text.includes(callId) && a.text.includes('was not made'));
    expect(said).toHaveLength(1);
    // every call language of the demo rules is named, English first and Tamil last
    expect(said[0]!.text).toMatch(/An administrator approves the script of English, .*or Tamil on the Script screen first/);
  });
});

describe('script approval outside demo mode', () => {
  it('is required in the rules a real deployment first saves, is left alone once rules exist, and is said in the status', async () => {
    const db = await engines[0]!.open();
    try {
      expect((await ensureRules(db, true)).state).toBe('demo');
      expect((await db.query('SELECT 1 FROM rules')).rows).toEqual([]);
      expect((await ensureRules(db, false)).state).toBe('created');
      const saved = await new PgStore(db).rules();
      expect(saved.languages.requireApproval).toBe(true);
      await new PgStore(db).saveRules({ ...saved, brokerName: 'Own Name Brokers' });
      expect((await ensureRules(db, false)).state).toBe('kept');
      expect((await new PgStore(db).rules()).brokerName).toBe('Own Name Brokers');

      const w = await make({ db });
      expect(w.ops.status().find((s) => s.part === 'Script approval')).toMatchObject({ ok: true, detail: expect.stringMatching(/^Required\. Ria dials nobody .* on the Script and consent screen\.$/) });
      // and it holds: with nothing approved, nobody is dialled
      await importList(w, [{ no: 'HD-F-0401', name: 'Elango V', phone: '9876500401', expiresInDays: 5 }]);
      await w.ops.scheduler.runOnce();
      expect(w.customers).toEqual([]);
      await w.close(); open.pop();
    } finally {
      await db.close();
    }
  });

  it('the demo keeps the core defaults, which do not require it', () => {
    expect(startingRules(true)().languages.requireApproval).toBe(false);
    expect(startingRules(false)().languages.requireApproval).toBe(true);
  });
});

/** a voice runtime whose calls ring until the test answers or ends them */
class RingingVoice implements VoiceRuntime {
  readonly name = 'ringing';
  started: CallRequest[] = [];
  stopped: string[] = [];
  private live = new Map<string, CallRequest>();
  private done: ((r: CallReport) => Promise<void>) | null = null;
  private events: ((e: { callId: string; type: 'ringing' | 'answered' | 'line' | 'heard' | 'state' | 'ended'; data: unknown }) => void)[] = [];
  onFinished(cb: (r: CallReport) => Promise<void>): void { this.done = cb; }
  onEvent(cb: (e: { callId: string; type: 'ringing' | 'answered' | 'line' | 'heard' | 'state' | 'ended'; data: unknown }) => void): void { this.events.push(cb); }
  active(): number { return this.live.size; }
  async start(req: CallRequest): Promise<void> {
    this.started.push(req); this.live.set(req.callId, req);
    for (const cb of this.events) cb({ callId: req.callId, type: 'ringing', data: {} });
  }
  answer(callId: string): void { for (const cb of this.events) cb({ callId, type: 'answered', data: { machine: false } }); }
  async stop(callId: string): Promise<void> { this.stopped.push(callId); await this.end(callId, 'failed'); }
  async end(callId: string, status: CallReport['status']): Promise<void> {
    const req = this.live.get(callId);
    if (!req) return;
    this.live.delete(callId);
    const at = '2026-11-20T10:00:00+05:30';
    await this.done?.({ callId, policyNo: req.policyNo, status, startedAt: at, endedAt: at, durationSec: 0, langsUsed: [], transcript: [], usage: { telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 }, ...(status === 'failed' ? { failure: 'Stopped before the call was answered.' } : {}) });
  }
}

describe('a live call of a customer who must not be called any more', () => {
  async function ringing(no: string, phone: string): Promise<{ w: World; voice: RingingVoice; callId: string }> {
    const voice = new RingingVoice();
    const w = await make({ overrides: { voice: { runtime: voice } } });
    await importList(w, [{ no, name: 'Farida Begum', phone, expiresInDays: 5 }]);
    const { callId } = await w.runner.run('calls.start', { policyNo: no }, DESK) as { callId: string };
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => r.callId)).toEqual([callId]);
    return { w, voice, callId };
  }

  it('is hung up while it rings when the customer is put on the do-not-call list', async () => {
    const { w, voice, callId } = await ringing('HD-F-0601', '9876500601');
    await w.runner.run('dnc.add', { policyNo: 'HD-F-0601' }, DESK);
    await w.ops.guard.idle();
    expect(voice.stopped).toEqual([callId]);
    const said = (await w.store.listAudit({ policyNo: 'HD-F-0601' })).filter((a) => a.text.includes('was hung up before it was answered'));
    expect(said.map((a) => a.text)).toEqual(['The AI call to Farida Begum (' + callId + ') was hung up before it was answered, because Farida Begum was put on the do-not-call list while it was ringing.']);
  });

  it('is hung up while it rings when Ria is paused for the customer', async () => {
    const { w, voice, callId } = await ringing('HD-F-0602', '9876500602');
    const p = (await w.store.get('policy', 'HD-F-0602'))!;
    await w.store.put('policy', p.no, { ...p, paused: { by: 'Deepa Rani', at: '2026-11-20T10:00:00+05:30' } });
    await w.ops.scheduler.runOnce(); // the plan tick is the backstop when no command announced the change
    w.clock.advance(61_000);
    await w.ops.scheduler.runOnce();
    expect(voice.stopped).toEqual([callId]);
  });

  it('is allowed to finish once answered', async () => {
    const { w, voice, callId } = await ringing('HD-F-0603', '9876500603');
    voice.answer(callId);
    await w.runner.run('dnc.add', { policyNo: 'HD-F-0603' }, DESK);
    await w.ops.guard.idle();
    expect(voice.stopped).toEqual([]);
    expect(voice.active()).toBe(1);
    await voice.end(callId, 'completed');
  });
});

describe('the native voice runtime as the server builds it', () => {
  it('is given the core\'s closing line, so a call that must end early says it', async () => {
    const quiet = { debug() {}, info() {}, warn() {}, error() {} };
    const config = testConfig({ voice: { mode: 'native', carrier: 'loopback', callerId: '1600123456', maxConcurrentCalls: 1, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false } });
    const built = buildNative({ ...config, dataDir: '/tmp/hd-native-test' }, quiet);
    try {
      const given = (built.runtime as unknown as { o: { closingLine?: (l: string) => unknown } }).o.closingLine;
      expect(given).toBeTypeOf('function');
      for (const lang of ['en', 'ta', 'hi']) expect(given!(lang)).toEqual(closingLine(lang));
      expect(closingLine('ta')).toMatchObject({ key: 'endEarly', personal: false });
    } finally {
      await built.native!.close();
    }
  });
});
