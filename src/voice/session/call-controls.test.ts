/* RR-224 end the call, RR-225 mute and reconnect, RR-312 agent state: the session and runtime behind the
   Live call controls, on the loopback carrier with a virtual clock. */
import { describe, expect, it } from 'vitest';
import { loopbackRig, sampleInput } from '../sim/harness.js';

const happy = { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] };
const happyHeard = [{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }];

async function startAndRunUntil(rig: ReturnType<typeof loopbackRig>, until: () => boolean, callId = 'CALL-1') {
  await rig.runtime.start({ callId, policyNo: 'HD-MOT-2026-00102', to: '+919876543210', input: sampleInput() });
  await rig.clock.run(until);
}

describe('RR-224 ending the call', () => {
  it('End mid-sentence stops the audio at once and the call is reported as stopped by the person', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await startAndRunUntil(rig, () => rig.states().includes('speaking'));
    expect(rig.reports).toHaveLength(0);
    const stopped = rig.runtime.stop('CALL-1');
    await rig.clock.run(() => rig.reports.length > 0);
    await stopped;
    expect(rig.carrier.stats.get('CALL-1')?.clears).toBeGreaterThan(0);
    expect(rig.reports).toHaveLength(1);
    expect(rig.reports[0].failure).toBe('Stopped from the Live call screen.');
    expect(rig.reports[0].transcript.length).toBeGreaterThan(0);
    // the screen's state indicator is not left on speaking or thinking
    expect(rig.states().at(-1)).toBe('ending');
  });

  it('End pressed twice is not an error and makes one report', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await startAndRunUntil(rig, () => rig.states().includes('speaking'));
    const a = rig.runtime.stop('CALL-1');
    const b = rig.runtime.stop('CALL-1');
    await rig.clock.run(() => rig.reports.length > 0);
    await Promise.all([a, b]);
    await expect(rig.runtime.stop('CALL-1')).resolves.toBeUndefined();
    await rig.clock.advance(5_000);
    expect(rig.reports).toHaveLength(1);
  });

  it('when the script reaches its close the goodbye is heard in full before the hang-up', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    const r = await rig.call();
    expect(r.failure).toBeUndefined();
    const last = rig.linesSaid().at(-1);
    expect(last).toBe('linkDone');
    expect(rig.carrier.stats.get('CALL-1')?.hungUpBy).toBe('ria');
    // nothing was cut off: no clear after the last line began
    expect(rig.carrier.stats.get('CALL-1')?.clears).toBe(0);
    expect(rig.states().at(-1)).toBe('ending');
  });

  it('the customer side closing (a closed browser tab) ends the call and saves it', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await startAndRunUntil(rig, () => rig.states().includes('listening'));
    const s = (rig.carrier as unknown as { calls: Map<string, { stream: { close(): void } }> }).calls.values().next().value!.stream;
    s.close();
    await rig.clock.run(() => rig.reports.length > 0);
    expect(rig.reports).toHaveLength(1);
    expect(rig.reports[0].transcript.length).toBeGreaterThan(0);
  });
});

describe('RR-225 mute', () => {
  it('while muted nothing is transcribed; after unmuting the next utterance is', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await rig.runtime.start({ callId: 'CALL-1', policyNo: 'HD-MOT-2026-00102', to: '+919876543210', input: sampleInput() });
    await rig.clock.run(() => rig.states().includes('answered'));
    await expect(rig.runtime.mute('CALL-1', true)).resolves.toBe(true);
    expect(rig.events.some((e) => e.type === 'state' && (e.data as { state: string; muted?: boolean }).state === 'mute' && (e.data as { muted?: boolean }).muted === true)).toBe(true);
    // Ria finishes her lines; the customer speaks into the muted line
    await rig.clock.run(() => rig.states().includes('listening'));
    await rig.clock.advance(2_500);
    expect(rig.stt.received).toHaveLength(0);
    await rig.runtime.mute('CALL-1', false);
    await rig.clock.run(() => rig.stt.received.length > 0 || rig.reports.length > 0);
    expect(rig.stt.received.length).toBeGreaterThan(0);
    await rig.runtime.stop('CALL-1');
    await rig.clock.run(() => rig.reports.length > 0);
  });

  it('a call with no live audio cannot be muted', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await expect(rig.runtime.mute('nope', true)).resolves.toBe(false);
  });
});

describe('RR-225 reconnect', () => {
  it('a drop of 4 s resumes the same call with its history intact', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await startAndRunUntil(rig, () => rig.linesSaid().length >= 2);
    const before = rig.linesSaid().length;
    rig.carrier.dropLink('CALL-1', 4_000);
    await rig.clock.advance(100);
    expect(rig.states()).toContain('reconnecting');
    await rig.clock.advance(4_500);
    expect(rig.states()).toContain('reconnected');
    expect(rig.reports).toHaveLength(0);
    await rig.clock.run(() => rig.reports.length > 0);
    const r = rig.reports[0];
    expect(r.failure).toBeUndefined();
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(rig.linesSaid().length).toBeGreaterThanOrEqual(before);
  });

  it('a drop of 30 s ends the call cleanly and the transcript is saved', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await startAndRunUntil(rig, () => rig.linesSaid().length >= 2);
    rig.carrier.dropLink('CALL-1', 30_000);
    await rig.clock.run(() => rig.reports.length > 0);
    expect(rig.reports).toHaveLength(1);
    expect(rig.reports[0].transcript.length).toBeGreaterThan(0);
    expect(rig.states()).not.toContain('reconnected');
    expect(rig.carrier.stats.get('CALL-1')?.closed).toBe(true);
  });
});
