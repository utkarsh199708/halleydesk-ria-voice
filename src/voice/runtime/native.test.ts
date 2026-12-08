import { describe, expect, it } from 'vitest';
import { CommandError } from '../../core/kernel.js';
import { NotConfiguredError } from '../contracts.js';
import { FakeDialogue } from '../sim/fakes.js';
import { loopbackRig, sampleInput } from '../sim/harness.js';
import type { VoiceLog } from './log.js';

const NUMBER = '+919876543210';

describe('the native voice runtime', () => {
  it('reports no answer, busy and failed from the carrier, without synthesizing anything', async () => {
    for (const answer of ['no_answer', 'busy', 'failed'] as const) {
      const rig = loopbackRig({ script: { answer } });
      const r = await rig.call();
      expect(r.status).toBe(answer);
      expect(r.answeredAt).toBeUndefined();
      expect(r.durationSec).toBe(0);
      expect(r.transcript).toEqual([]);
      expect(r.usage).toEqual({ telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 });
      // nothing is paid for a call that was not answered
      expect(rig.voice.requests).toHaveLength(0);
      expect(rig.dialogues).toHaveLength(0);
      expect(rig.reports).toHaveLength(1);
    }
  });

  it('refuses calls over the limit of calls in progress, and takes them again when one ends', async () => {
    const rig = loopbackRig({ script: { steps: [{ silence: true }, { silence: true }] }, runtime: { maxConcurrentCalls: 1 } });
    await rig.runtime.start({ callId: 'A', policyNo: 'P1', to: NUMBER, input: sampleInput('P1') });
    expect(rig.runtime.active()).toBe(1);
    await expect(rig.runtime.start({ callId: 'B', policyNo: 'P2', to: NUMBER, input: sampleInput('P2') })).rejects.toBeInstanceOf(CommandError);
    await rig.clock.run(() => rig.reports.length === 1);
    expect(rig.runtime.active()).toBe(0);
    await rig.runtime.start({ callId: 'C', policyNo: 'P3', to: NUMBER, input: sampleInput('P3') });
    await rig.clock.run(() => rig.reports.length === 2);
    expect(rig.reports.map((r) => r.callId)).toEqual(['A', 'C']);
  });

  it('refuses the same call id twice and a missing caller id', async () => {
    const rig = loopbackRig({ script: {} });
    await rig.runtime.start({ callId: 'A', policyNo: 'P1', to: NUMBER, input: sampleInput('P1') });
    await expect(rig.runtime.start({ callId: 'A', policyNo: 'P1', to: NUMBER, input: sampleInput('P1') })).rejects.toThrow(/already in progress/);
    const bare = loopbackRig({ script: {}, runtime: { callerId: '' } });
    await expect(bare.runtime.start({ callId: 'A', policyNo: 'P1', to: NUMBER, input: sampleInput('P1') })).rejects.toBeInstanceOf(NotConfiguredError);
  });

  it('never puts the dialled number in a report, an event or a log entry', async () => {
    const lines: string[] = [];
    const log: VoiceLog = { info: (o, m) => lines.push(JSON.stringify(o) + m), warn: (o, m) => lines.push(JSON.stringify(o) + m), error: (o, m) => lines.push(JSON.stringify(o) + m) };
    const rig = loopbackRig({ script: { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] }, heard: [{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }], runtime: { log } });
    rig.stt.failOn = 3; // an error path writes to the log too
    await rig.call();
    const all = JSON.stringify(rig.reports) + JSON.stringify(rig.events) + lines.join('\n');
    expect(lines.length).toBeGreaterThan(0);
    for (const form of [NUMBER, '9876543210', '98765 43210']) expect(all).not.toContain(form);
  });

  it('reports each call exactly once, also when the server stops in the middle of it', async () => {
    const rig = loopbackRig({ script: { steps: [{ silence: true }, { silence: true }] } });
    await rig.runtime.start({ callId: 'A', policyNo: 'P1', to: NUMBER, input: sampleInput('P1') });
    await rig.runtime.start({ callId: 'B', policyNo: 'P2', to: NUMBER, input: sampleInput('P2') });
    await rig.clock.advance(3_000); // A and B answered
    const closing = rig.runtime.close();
    await rig.clock.run(() => rig.reports.length === 2);
    await closing;
    expect(rig.reports.map((r) => r.callId).sort()).toEqual(['A', 'B']);
    for (const r of rig.reports) { expect(r.status).toBe('failed'); expect(r.failure).toMatch(/server was stopping/); }
    await rig.clock.run();
    expect(rig.reports).toHaveLength(2);
    await expect(rig.runtime.start({ callId: 'C', policyNo: 'P3', to: NUMBER, input: sampleInput('P3') })).rejects.toThrow(/stopping/);
  });

  it('stops a call on request, before or after the answer', async () => {
    const rig = loopbackRig({ script: { answerAfterMs: 5_000, steps: [{ silence: true }, { silence: true }] } });
    await rig.runtime.start({ callId: 'A', policyNo: 'P1', to: NUMBER, input: sampleInput('P1') });
    await rig.clock.advance(1_000);
    await rig.runtime.stop('A');
    expect(rig.reports[0]).toMatchObject({ callId: 'A', status: 'failed' });
    await rig.runtime.start({ callId: 'B', policyNo: 'P2', to: NUMBER, input: sampleInput('P2') });
    await rig.clock.advance(7_000);
    const stopped = rig.runtime.stop('B');
    await rig.clock.run(() => rig.reports.length === 2);
    await stopped;
    expect(rig.reports[1]).toMatchObject({ callId: 'B', status: 'completed', failure: 'Stopped from the Live call screen.' });
    expect(rig.carrier.stats.get('B')?.hungUpBy).toBe('ria');
  });

  it('reports a failure when the script engine cannot start, and hangs up', async () => {
    const rig = loopbackRig({ script: {}, createDialogue: () => { throw new Error('no language pack for xx'); } });
    const r = await rig.call();
    expect(r.status).toBe('failed');
    expect(r.failure).toMatch(/script engine could not start/);
    expect(rig.carrier.stats.get('CALL-1')?.closed).toBe(true);
  });

  it('keeps going when a report listener fails', async () => {
    const rig = loopbackRig({ script: { answer: 'busy' } });
    rig.runtime.onFinished(async () => { throw new Error('database down'); });
    const r = await rig.call();
    expect(r.status).toBe('busy');
    expect(rig.runtime.active()).toBe(0);
  });
  it('logs a failed carrier webhook by its route name only: the rest of the path can hold the webhook secret', async () => {
    const lines: string[] = [];
    const log: VoiceLog = { info: (o, m) => lines.push(JSON.stringify(o) + m), warn: (o, m) => lines.push(JSON.stringify(o) + m), error: (o, m) => lines.push(JSON.stringify(o) + m) };
    const rig = loopbackRig({ script: {}, runtime: { log } });
    rig.carrier.http = async () => { throw new Error('the status body could not be read'); };
    const out = await rig.runtime.http.http({ method: 'POST', path: '/voice/loopback/status/CALL-1/s3cr3t-webhook-token', query: {}, headers: {}, body: '' });
    expect(out.status).toBe(500);
    expect(lines).toHaveLength(1);
    expect(lines[0]).not.toContain('s3cr3t-webhook-token');
    expect(lines[0]).not.toContain('CALL-1/');
    expect(JSON.parse(lines[0]!.slice(0, lines[0]!.indexOf('}') + 1))).toMatchObject({ carrier: 'loopback', route: 'status' });
  });
});

describe('greeting prewarm (RR-223)', () => {
  it('requests the greeting audio while the phone rings, before the answer', async () => {
    const rig = loopbackRig({
      script: { answerAfterMs: 5_000, steps: [{ silence: true }, { silence: true }] },
      runtime: { previewGreeting: (input) => new FakeDialogue({ lang: input.lang }).start().say },
    });
    await rig.runtime.start({ callId: 'A', policyNo: 'P1', to: NUMBER, input: sampleInput('P1') });
    await rig.clock.advance(1_000);
    expect(rig.reports).toHaveLength(0);
    // asked during the ring, from the policy scope (fixed lines land in shared anyway)
    expect(rig.voice.prewarmed).toEqual(['policy:P1|open1', 'policy:P1|open2']);
    // the call's own dialogue is still built only once the audio connects
    expect(rig.dialogues).toHaveLength(0);
    await rig.clock.run(() => rig.reports.length === 1);
    expect(rig.dialogues).toHaveLength(1);
    expect(rig.linesSaid('A').slice(0, 2)).toEqual(['open1', 'open2']);
    // the greeting is fetched once, when answered
    expect(rig.voice.requests.filter((r) => r.key === 'open1')).toHaveLength(1);
  });

  it('logs how long after dialling the greeting was asked for', async () => {
    const entries: object[] = [];
    const rig = loopbackRig({
      script: { steps: [{ silence: true }, { silence: true }] },
      runtime: {
        previewGreeting: (input) => new FakeDialogue({ lang: input.lang }).start().say,
        log: { info: (o) => { entries.push(o); }, warn: () => undefined, error: () => undefined },
      },
    });
    const place = rig.carrier.placeCall.bind(rig.carrier);
    rig.carrier.placeCall = async (r) => { await rig.clock.advance(700); return place(r); };
    await rig.call();
    expect(entries.find((e) => 'msSinceDial' in e)).toMatchObject({ msSinceDial: 700 });
  });

  it('a preview that fails changes nothing: the greeting is fetched when answered', async () => {
    const rig = loopbackRig({
      script: { steps: [{ silence: true }, { silence: true }] },
      runtime: { previewGreeting: () => { throw new Error('no language pack for xx'); } },
    });
    const r = await rig.call();
    expect(r.transcript.length).toBeGreaterThan(0);
    expect(rig.voice.prewarmed).toEqual([]);
  });

  it('without a preview nothing is asked before the answer', async () => {
    const rig = loopbackRig({ script: { answerAfterMs: 5_000, steps: [{ silence: true }, { silence: true }] } });
    await rig.runtime.start({ callId: 'A', policyNo: 'P1', to: NUMBER, input: sampleInput('P1') });
    await rig.clock.advance(1_000);
    expect(rig.voice.prewarmed).toEqual([]);
    expect(rig.voice.requests).toEqual([]);
    await rig.clock.run(() => rig.reports.length === 1);
  });
});
