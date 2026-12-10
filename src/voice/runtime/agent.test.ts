/* A call runs with its agent's settings: timing, interruptions, silence, understanding, voice, speech to text and
   transfer; prompted agents answer through Dialogue.respond with their model and tools. Loopback carrier, fake
   providers and a virtual clock: no network, no real time. */
import { describe, expect, it } from 'vitest';
import type { CallReport } from '../../core/kernel.js';
import type { ResolvedAgent } from '../../core/agents/types.js';
import type { DialogueInput } from '../../core/types.js';
import type { LineAudio, Voice } from '../contracts.js';
import { loopbackRig, sampleInput, type RigOptions } from '../sim/harness.js';
import { FakeSpeechToText, FakeVoice } from '../sim/fakes.js';
import { NO_MODEL_REASON, PROMPTED_LINES } from '../prompted/dialogue.js';
import { FakeToolChat, FakeToolRunner } from '../prompted/fakes.js';
import { httpConnection, promptedAgent, promptedConfig, promptedInput } from '../prompted/testkit.js';
import type { ToolChatReply } from '../prompted/contracts.js';
import { agentSessionTuning, agentTransfer } from './native.js';

function scriptedAgent(over: Parameters<typeof promptedConfig>[0] = {}): ResolvedAgent {
  const config = promptedConfig({ ...over, overview: { mode: 'scripted', name: 'Motor renewals', purpose: 'renewals', ...over.overview } });
  return { id: 'ag-1', name: 'Motor renewals', version: 1, config, values: {} };
}

async function callWith(rig: ReturnType<typeof loopbackRig>, input: DialogueInput, callId = 'CALL-1'): Promise<CallReport> {
  await rig.runtime.start({ callId, policyNo: input.policy.no, to: '+919876543210', input });
  await rig.clock.run(() => rig.reports.some((r) => r.callId === callId));
  const r = rig.reports.find((x) => x.callId === callId);
  if (!r) throw new Error('no report');
  return r;
}

const withAgent = (agent: ResolvedAgent): DialogueInput => ({ ...sampleInput(), agent });
const lineEvents = (rig: ReturnType<typeof loopbackRig>) => rig.events.filter((e) => e.type === 'line').map((e) => e.data as { key: string; text: string; at: number; voiced?: boolean });

describe('a call with an agent\'s settings', () => {
  it('maps the agent\'s conversation and understanding settings onto the call session', () => {
    const agent = scriptedAgent({
      conversation: { endPauseMs: 900, allowInterrupt: false, interruptMs: 500, silencePromptSec: 5, maxCallMin: 30 },
      voice: { understanding: { rulesFirst: true, minConfidence: 0.7 } } as never,
    });
    expect(agentSessionTuning(agent, 10 * 60_000)).toEqual({
      endPauseMs: 900, allowBargeIn: false, bargeInMs: 500, silenceMs: 5000, minConfidence: 0.7,
      // "Follow the customer's language" at its default: after one answer
      langSwitchAfter: 1,
      // longer than the server allows: the server's limit stays
      maxCallMs: 10 * 60_000,
    });
    expect(agentSessionTuning(scriptedAgent({ conversation: { maxCallMin: 3 } }), 10 * 60_000).maxCallMs).toBe(3 * 60_000);
  });

  it('without an agent, Ria can be interrupted as before; with interruptions off she cannot', async () => {
    const script: RigOptions['script'] = { steps: [{ say: 800 }, { sayDuring: 900, afterMs: 500 }, { say: 700 }] };
    const heard = [{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }];
    const plain = loopbackRig({ script, heard });
    await callWith(plain, sampleInput());
    expect(plain.carrier.stats.get('CALL-1')?.clears).toBeGreaterThanOrEqual(1);

    const strict = loopbackRig({ script, heard });
    const r = await callWith(strict, withAgent(scriptedAgent({ conversation: { allowInterrupt: false } })));
    expect(strict.carrier.stats.get('CALL-1')?.clears).toBe(0);
    expect(r.transcript.some((t) => t.t === 'note' && /spoke over Ria/.test(t.text))).toBe(false);
  });

  it('waits the agent\'s silence before checking the customer is there', async () => {
    const atOfStill = async (input: DialogueInput): Promise<number> => {
      const rig = loopbackRig({ script: { steps: [{ silence: true }, { silence: true }] } });
      await callWith(rig, input);
      const lines = lineEvents(rig);
      return lines.find((l) => l.key === 'still')!.at - lines.find((l) => l.key === 'open2')!.at;
    };
    const usual = await atOfStill(sampleInput());
    const quick = await atOfStill(withAgent(scriptedAgent({ conversation: { silencePromptSec: 3 } })));
    const slow = await atOfStill(withAgent(scriptedAgent({ conversation: { silencePromptSec: 8 } })));
    // the fake script waits 6 s, held to the usual 5 s; the agent's own wait is kept, shorter or longer
    expect(usual - quick).toBeGreaterThan(1.5);
    expect(usual - quick).toBeLessThan(2.5);
    expect(slow - usual).toBeGreaterThan(2.5);
    expect(slow - usual).toBeLessThan(3.5);
  });

  it('keeps an agent\'s longer wait after the customer stops, even at a yes/no question', async () => {
    const answeredAfter = async (input: DialogueInput): Promise<number> => {
      const rig = loopbackRig({ script: { steps: [{ say: 800 }, { silence: true }] }, heard: [{ text: 'yes' }] });
      await callWith(rig, input);
      const lines = lineEvents(rig);
      return lines.find((l) => l.key === 'offer1')!.at - lines.find((l) => l.key === 'open2')!.at;
    };
    const usual = await answeredAfter(sampleInput());
    const patient = await answeredAfter(withAgent(scriptedAgent({ conversation: { endPauseMs: 1_500 } })));
    // "Am I speaking with ...?" is a yes/no question: 400 ms of quiet ends the answer, the agent's 1.5 s when it asks
    expect(patient - usual).toBeGreaterThan(1.0);
    expect(patient - usual).toBeLessThan(1.2);
  });

  it('speaks with the agent\'s voice and hears with its speech to text', async () => {
    const own = new FakeVoice();
    const ownStt = new FakeSpeechToText([{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }]);
    const asked: string[] = [];
    const rig = loopbackRig({
      script: { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] },
      runtime: {
        voiceFor: (a) => { asked.push('voice:' + a.id); return own; },
        sttFor: (a) => { asked.push('stt:' + a.id); return ownStt; },
      },
    });
    const r = await callWith(rig, withAgent(scriptedAgent()));
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(asked).toEqual(['voice:ag-1', 'stt:ag-1']);
    expect(own.requests.length).toBeGreaterThan(3);
    expect(rig.voice.requests).toHaveLength(0);
    expect(ownStt.received).toHaveLength(3);
    expect(rig.stt.received).toHaveLength(0);
  });

  it('falls back to the server\'s voice when the agent\'s cannot be built', async () => {
    const rig = loopbackRig({
      script: { steps: [{ hangup: true }] },
      runtime: { voiceFor: () => { throw new RangeError('no such speaker'); } },
    });
    await callWith(rig, withAgent(scriptedAgent()));
    expect(rig.voice.requests.length).toBeGreaterThan(0);
  });

  it('transfers to the agent\'s own team number, or not at all when its transfers are off', async () => {
    const asksForPerson = { script: { steps: [{ say: 800 }] }, heard: [{ text: 'person' }] };
    const own = loopbackRig(asksForPerson);
    await callWith(own, withAgent(scriptedAgent({ transfer: { to: 'team', number: '+914440000000' } })));
    expect(own.carrier.stats.get('CALL-1')?.transferredTo).toBe('+914440000000');

    const server = loopbackRig(asksForPerson);
    await callWith(server, withAgent(scriptedAgent()));
    expect(server.carrier.stats.get('CALL-1')?.transferredTo).toBe('+911140000000');

    const off = loopbackRig(asksForPerson);
    const r = await callWith(off, withAgent(scriptedAgent({ transfer: { enabled: false } })));
    expect(off.carrier.stats.get('CALL-1')?.transferredTo).toBeNull();
    expect(off.carrier.stats.get('CALL-1')?.hungUpBy).toBe('ria');
    expect(r.result?.outcome).toBe('transferred_to_human');
    expect(r.transcript.some((t) => t.t === 'note' && /Transfers are off for this agent/.test(t.text))).toBe(true);
    expect(agentTransfer(scriptedAgent({ transfer: { to: 'row', rowField: 'mobile' } }), '+911140000000')).toEqual({ to: '+911140000000', off: false });
  });

  it('puts the voice\'s "voiced" mark on the line events (offline speech)', async () => {
    const base = new FakeVoice();
    const voice: Voice = {
      lineAudio: async (line, scope): Promise<LineAudio> => ({ ...(await base.lineAudio(line, scope)), voiced: line.key === 'open1' } as LineAudio),
      prewarm: () => undefined, supports: () => true,
    };
    const rig = loopbackRig({ script: { steps: [{ hangup: true }] }, runtime: { voice } });
    await callWith(rig, sampleInput());
    const lines = lineEvents(rig);
    expect(lines.find((l) => l.key === 'open1')?.voiced).toBe(true);
    expect(lines.find((l) => l.key === 'open2')?.voiced).toBe(false);
    // a voice that says nothing about it leaves the mark out
    const plain = loopbackRig({ script: { steps: [{ hangup: true }] } });
    await callWith(plain, sampleInput());
    expect(lineEvents(plain).every((l) => !('voiced' in l))).toBe(true);
  });
});

describe('a prompted agent\'s call', () => {
  const lookup = httpConnection('cn-1', 'Policy lookup (sample)');
  const agent = promptedAgent({ tools: { connectionIds: ['cn-1'] } });

  function promptedRig(chat: FakeToolChat, steps: RigOptions['script'], heard: { text: string }[], runner = new FakeToolRunner()) {
    return loopbackRig({
      script: steps, heard,
      runtime: { chatFor: () => chat, loadConnections: async (ids) => [lookup].filter((c) => ids.includes(c.id)), toolRunner: runner },
    });
  }

  it('skips understanding: the words go to the dialogue, which answers with its model and a tool, the filler said meanwhile', async () => {
    const chat = new FakeToolChat([
      { calls: [{ name: 'policy_lookup_sample', args: { policy_no: 'HD-MOT-2026-00102' } }] },
      'Your policy is active.',
      { text: 'Happy to help. Goodbye.', calls: [{ name: 'end_call', args: { outcome: 'resolved', summary: 'Checked the policy' } }] },
    ]);
    const runner = new FakeToolRunner();
    const rig = promptedRig(chat, { steps: [{ say: 800 }, { say: 600 }] }, [{ text: 'Is my policy active?' }, { text: 'No, thanks, that is all.' }], runner);
    const r = await callWith(rig, promptedInput(agent));
    expect(r.status).toBe('completed');
    expect(rig.nlu.inputs).toHaveLength(0);
    expect(rig.linesSaid()).toEqual(['open1', 'filler', 'llm', 'llm', 'llm']);
    expect(lineEvents(rig).map((l) => l.text)).toEqual([
      expect.stringMatching(/AI assistant/), 'One moment, let me check that.', 'Your policy is active.', 'Happy to help.', 'Goodbye.',
    ]);
    expect(runner.runs.map((x) => x.connectionId)).toEqual(['cn-1']);
    expect(r.usage.llmCalls).toBe(3);
    expect(r.result).toMatchObject({ outcome: 'support_resolved', stage: 'CALL_ENDED' });
    expect(r.flags).toMatchObject({ ai: true, nopay: true, breaches: [] });
    // the transcript is in order and timed: the filler after the question and before the answer
    const items = r.transcript.filter((t) => t.t === 'line');
    expect(items.map((t) => t.key ?? t.who)).toEqual(['open1', 'cust', 'filler', 'llm', 'cust', 'llm', 'llm']);
    const ats = r.transcript.map((t) => t.at ?? -1);
    expect(ats.every((a) => a >= 0)).toBe(true);
    for (let i = 1; i < ats.length; i++) expect(ats[i]).toBeGreaterThanOrEqual(ats[i - 1]!);
    const heard = rig.events.filter((e) => e.type === 'heard').map((e) => e.data as { intent: string | null; source: string | null });
    expect(heard[0]).toMatchObject({ intent: 'free', source: 'model' });
  });

  it('says the fixed "say it again" line when the model is too slow or fails, and goes on', async () => {
    const never = (): Promise<ToolChatReply> => new Promise<ToolChatReply>(() => undefined);
    const chat = new FakeToolChat([never, new Error('model down'), { calls: [{ name: 'end_call', args: { outcome: 'other', summary: '' } }] }]);
    const rig = promptedRig(chat, { steps: [{ say: 700 }, { say: 700 }, { say: 700 }] }, [{ text: 'hello?' }, { text: 'hello again' }, { text: 'bye' }]);
    const r = await callWith(rig, promptedInput(agent));
    expect(rig.linesSaid()).toEqual(['open1', 'unclear1', 'unclear1', 'closing']);
    expect(lineEvents(rig)[1]!.text).toBe(PROMPTED_LINES.unclear);
    expect(r.result?.outcome).toBe('human_followup_needed');
    expect(r.status).toBe('completed');
    // the slow answer waited the respond timeout (12 s) on the call's clock
    const lines = lineEvents(rig);
    expect(lines[1]!.at - lines[0]!.at).toBeGreaterThan(12);
  });

  it('is not dialled when no language model is set up, and the call record says why', async () => {
    const rig = loopbackRig({ script: { steps: [] }, runtime: { chatFor: () => null } });
    const r = await callWith(rig, promptedInput(agent));
    expect(r.status).toBe('failed');
    expect(r.failure).toBe(NO_MODEL_REASON);
    expect(rig.carrier.stats.size).toBe(0);
    expect(rig.runtime.active()).toBe(0);
    expect(rig.events.map((e) => e.type)).toEqual(['ended']);
  });

  it('runs a scripted agent through the script, not the model', async () => {
    const chat = new FakeToolChat();
    const rig = loopbackRig({ script: { steps: [{ hangup: true }] }, runtime: { chatFor: () => chat } });
    await callWith(rig, withAgent(scriptedAgent()));
    expect(chat.requests).toHaveLength(0);
    expect(rig.dialogues).toHaveLength(1);
  });
});
