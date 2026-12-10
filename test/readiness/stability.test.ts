/* RR-321, the part a program can do: 20 calls back to back over the loopback carrier, with interruptions at different
   points, hang-ups, silence and a failing service, and afterwards no call is stuck, none is unreported, and every
   completed call kept its transcript.

   NOT covered here, because it needs a person and a room (docs/READINESS.md, RR-321):
     - the 300 ms stop time of Ria's voice after a real interruption, measured on the meeting laptop;
     - no self-interruption on laptop speakers, and the projector-audio room test. */
import { describe, expect, it } from 'vitest';
import { loopbackRig } from '../../src/voice/sim/harness.js';
import type { LoopbackScript } from '../../src/voice/telephony/loopback.js';

const happy: LoopbackScript = { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] };
const HEARD = [{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }];

function scriptFor(n: number): { script: LoopbackScript; kind: string } {
  switch (n % 5) {
    case 0: return { script: happy, kind: 'happy' };
    // interruptions at 20 different points into Ria's lines
    case 1: return { script: { steps: [{ sayDuring: 700, afterMs: 100 + n * 37 }, { say: 900 }, { say: 700 }] }, kind: 'interrupt' };
    case 2: return { script: { steps: [{ say: 800 }, { hangup: true, duringLine: true, afterMs: 200 + n * 11 }] }, kind: 'hangup mid-line' };
    case 3: return { script: { steps: [{ silence: true }, { say: 800 }, { say: 900 }, { say: 700 }] }, kind: 'silence first' };
    default: return { script: { steps: [{ say: 800 }, { say: 900 }, { say: 700 }, { say: 700 }] }, kind: 'long' };
  }
}

describe('20 back-to-back calls (RR-321)', () => {
  it('no crash, no stuck call, no lost transcript', async () => {
    const first = scriptFor(0);
    let current = first.script;
    const rig = loopbackRig({ script: () => current, heard: [] });
    const kinds: string[] = [];
    for (let n = 0; n < 20; n++) {
      const s = scriptFor(n);
      current = s.script; kinds.push(s.kind);
      rig.stt.push(...HEARD, ...HEARD);
      const r = await rig.call('CALL-' + (n + 1));
      expect(['completed', 'failed'], s.kind + ' #' + (n + 1)).toContain(r.status);
      // the transcript is never lost: Ria's opening is there, whatever happened after
      expect(r.transcript.length, s.kind + ' #' + (n + 1)).toBeGreaterThan(0);
      expect(r.transcript[0]!.who).toBe('agent');
      expect(rig.runtime.active(), 'nothing left running after call ' + (n + 1)).toBe(0);
    }
    expect(rig.reports.map((r) => r.callId)).toEqual(Array.from({ length: 20 }, (_, i) => 'CALL-' + (i + 1)));
    expect(new Set(rig.reports.map((r) => r.callId)).size).toBe(20);
    // every call's line was closed at the carrier too
    for (let n = 1; n <= 20; n++) expect(rig.carrier.stats.get('CALL-' + n)?.closed, 'CALL-' + n).toBe(true);
    expect(rig.clock.pending()).toBe(0);
    expect(kinds.filter((k) => k === 'interrupt')).toHaveLength(4);
  });

  it('a service that fails in the middle ends that call politely and the next call is fine', async () => {
    const rig = loopbackRig({ script: happy, heard: [...HEARD] });
    rig.voice.failOn = 3;
    const bad = await rig.call('CALL-1');
    expect(bad.status).toBe('failed');
    expect(bad.transcript.length).toBeGreaterThan(0);
    rig.voice.failOn = null;
    rig.stt.push(...HEARD);
    const ok = await rig.call('CALL-2');
    expect(ok.status).toBe('completed');
    expect(rig.runtime.active()).toBe(0);
  });
});
