/* A prompted agent's call over a real LiveKit server: the native runtime, the prompted dialogue with a scripted
   chat model, and the server's real tool runner and request executor calling a local sample endpoint (the demo's
   own sample policy lookup, reached as the server itself). The bot customer types its answers, as a browser does
   with offline speech. Nothing leaves this machine. */
import { createServer, type Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CallReport, CallRequest } from '../../src/core/kernel.js';
import { SAMPLE_CONNECTION_URL } from '../../src/core/agents/sample.js';
import { buildDialogueInput } from '../../src/core/calls/index.js';
import { samplePolicies } from '../../src/core/sample/index.js';
import { createDialogue } from '../../src/core/script/index.js';
import { MemoryStore } from '../../src/core/testing/memory-store.js';
import { defaultRules } from '../../src/core/types.js';
import { createHttpExecutor } from '../../src/server/integrations/http-tool.js';
import { createToolRunner } from '../../src/server/integrations/tool-runner.js';
import { samplePolicy } from '../../src/server/http/integrations-routes.js';
import { MemoryAudioCache } from '../../src/voice/cache/index.js';
import { createNativeVoice, type VoiceEvent } from '../../src/voice/index.js';
import { LIVEKIT_AUDIO, LiveKitCarrier, createLiveKitSdk } from '../../src/voice/livekit/index.js';
import { createNlu } from '../../src/voice/nlu/index.js';
import { FakeToolChat } from '../../src/voice/prompted/fakes.js';
import { httpConnection, promptedAgent } from '../../src/voice/prompted/testkit.js';
import type { ToolChatRequest } from '../../src/voice/prompted/contracts.js';
import { createVoice } from '../../src/voice/voice.js';
import { BusStt, FakeTts, FIXED_NOW } from './call-fixture.js';
import { BotCustomer, hasLiveKitServer, startLiveKit, type LiveKitServer } from './harness.js';

describe.skipIf(!hasLiveKitServer())('a prompted agent\'s call over LiveKit (real server, bot customer, real tool runner)', () => {
  let lk: LiveKitServer;
  let sample: Server;
  let samplePort = 0;
  const asked: string[] = [];

  beforeAll(async () => {
    lk = await startLiveKit();
    sample = createServer((req, res) => {
      asked.push(req.method + ' ' + req.url);
      const no = new URL(req.url ?? '/', 'http://x').searchParams.get('policy_no') ?? '';
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(samplePolicy(no)));
    });
    await new Promise<void>((r) => sample.listen(0, '127.0.0.1', r));
    samplePort = (sample.address() as { port: number }).port;
  }, 60_000);
  afterAll(async () => { await lk?.stop(); await new Promise((r) => sample?.close(r)); }, 30_000);

  it('says the disclosure first, looks the policy up with the sample connection, answers from it and ends resolved', async () => {
    const settings = { url: lk.url, apiKey: lk.apiKey, apiSecret: lk.apiSecret, publicUrl: lk.url, mode: 'browser' as const };
    const carrier = new LiveKitCarrier({ settings, sdk: createLiveKitSdk({ url: lk.url, apiKey: lk.apiKey, apiSecret: lk.apiSecret }) });
    const policy = samplePolicies(FIXED_NOW).find((p) => !p.dnc && p.lang === 'en')!;
    const rules = defaultRules();
    const store = new MemoryStore({ rules, docs: { policy: { [policy.no]: policy } } });
    const callId = 'E2E-PROMPTED-' + process.pid;
    const lookup = httpConnection('cn-1', 'Policy lookup (sample)', { url: SAMPLE_CONNECTION_URL });
    const agent = promptedAgent({ tools: { connectionIds: ['cn-1'] }, script: { closing: 'Thank you for calling {{company}}.' } as never });
    const input = { ...(await buildDialogueInput({ store, rules, now: FIXED_NOW }, policy, { callId, lang: 'en', agent: null })), agent };

    const executor = createHttpExecutor({ openSecret: () => '', demo: true, selfBase: 'http://127.0.0.1:' + samplePort, log: { info() {}, warn() {} } });
    const toolRunner = createToolRunner({ executor, loadConnection: async (id) => (id === 'cn-1' ? lookup : undefined) });
    const toolResults: string[] = [];
    const chat = new FakeToolChat([
      'Thank you. How can I help you today?',
      (req: ToolChatRequest) => ({ text: '', toolCalls: [{ id: 't1', name: req.tools[0]!.name, arguments: JSON.stringify({ policy_no: policy.no }) }], ms: 1 }),
      (req: ToolChatRequest) => {
        const last = req.messages[req.messages.length - 1]!;
        toolResults.push(last.role === 'tool' ? last.content : '');
        return { text: 'Your policy is active with Sample Insurer.', toolCalls: [], ms: 1 };
      },
      { text: 'Glad I could help. Goodbye.', calls: [{ name: 'end_call', args: { outcome: 'resolved', summary: 'Asked for the policy status.' } }] },
    ]);
    const voice = createVoice({ tts: new FakeTts(), cache: new MemoryAudioCache(), format: LIVEKIT_AUDIO });
    const native = createNativeVoice(
      { carrier: 'loopback', publicUrl: '', callerId: 'browser', maxConcurrentCalls: 2 },
      {
        voice, stt: new BusStt(() => carrier), nlu: createNlu({}), createDialogue, carrier,
        loadConnections: async (ids) => (ids.includes('cn-1') ? [lookup] : []), chatFor: () => chat, toolRunner,
      },
    );
    const lines: string[] = [];
    let listening = 0;
    native.runtime.onEvent((e: VoiceEvent) => {
      const d = e.data as { text?: string; lang?: string; state?: string };
      if (e.type === 'line' && typeof d.text === 'string') { lines.push(d.text); carrier.sendLine(e.callId, { text: d.text, lang: d.lang ?? 'en' }); }
      if (e.type === 'state' && d.state === 'listening') listening++;
    });
    const report = new Promise<CallReport>((resolve) => native.runtime.onFinished(async (r) => { resolve(r); }));
    let bot: BotCustomer | undefined;
    try {
      const req: CallRequest = { callId, policyNo: policy.no, to: '', input };
      await native.runtime.start(req);
      const join = await carrier.joinFor(callId);
      bot = await BotCustomer.join(join!.url, join!.token, { mic: true });
      const answer = async (text: string, n: number) => {
        await bot!.until(() => listening >= n, 30_000);
        await bot!.type(text);
      };
      await answer('Yes, speaking.', 1);
      await answer('What is the status of my policy?', 2);
      await answer('That is all, bye.', 3);
      const r = await Promise.race([report, new Promise<never>((_, j) => setTimeout(() => j(new Error('no report')), 60_000))]);

      expect(r.status).toBe('completed');
      expect(r.result?.outcome).toBe('support_resolved');
      expect(lines[0]).toMatch(/^Hello \w+, I am Ria, an AI assistant from SSG Insurance Brokers\. This call may be recorded\.$/);
      expect(lines).toContain('Your policy is active with Sample Insurer.');
      expect(lines.at(-1)).toBe('Thank you for calling SSG Insurance Brokers.');
      expect(asked).toEqual(['GET /api/sample/policy-lookup?policy_no=' + encodeURIComponent(policy.no)]);
      expect(JSON.parse(toolResults[0]!)).toMatchObject({ ok: true });
      expect(toolResults[0]).toContain('Sample Insurer');
      expect(r.transcript.some((t) => t.t === 'note' && /Looked up with "Policy lookup \(sample\)"/.test(t.text))).toBe(true);
      expect(r.flags).toMatchObject({ ai: true, rec: true });
      expect(r.usage.llmCalls).toBe(4);
      expect(carrier.openCalls()).toBe(0);
    } finally {
      await bot?.leave();
      await native.close();
    }
  }, 120_000);
});
