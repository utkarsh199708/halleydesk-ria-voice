/* A whole call in the browser demo's set-up: the customer's words come typed or recognised by the browser
   (BrowserHeardStt), understood by the rules (no model), with the real script engine. The customer answers an
   English call in Hindi; Ria switches after that first answer and the call goes on to the renewal in Hindi. */
import { describe, expect, it } from 'vitest';
import { createDialogue } from '../../core/script/index.js';
import { hasPack } from '../../core/langs/index.js';
import { samplePolicies } from '../../core/sample/index.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import type { HeardMessage, HeardTextBus } from '../livekit/contracts.js';
import { createNlu } from '../nlu/index.js';
import { BrowserHeardStt } from '../offline/stt.js';
import { loopbackRig } from '../sim/harness.js';

/** one reply per utterance, in order: what the person types after each of Ria's turns */
class ReplyBus implements HeardTextBus {
  constructor(private replies: string[]) {}
  publish(): void { /* the replies are given up front */ }
  async next(_callId: string, timeoutMs: number): Promise<HeardMessage | null> {
    if (timeoutMs <= 0) return null;
    const text = this.replies.shift();
    return text === undefined ? null : { text, source: 'typed' };
  }
  clear(): void { this.replies = []; }
}

const now = istMoment('2026-11-23', 11 * 60);
const rules = defaultRules();
const policy = samplePolicies(now).find((p) => p.no === 'HD-MOT-2026-00101')!;

describe('a call answered in Hindi in the browser demo', () => {
  it.runIf(hasPack('hi'))('switches to Hindi after the first answer and renews', async () => {
    const input: DialogueInput = {
      policy, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
      handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi', 'ta'], checks: { dnc: true, window: true },
    };
    const bus = new ReplyBus(['हाँ जी, मैं ही बोल रहा हूँ।', 'जी, बोलिए।', 'ठीक है, रिन्यू कर दो।', 'व्हाट्सएप पर भेज दो।']);
    const rig = loopbackRig({
      script: { steps: [{ say: 900 }, { say: 700 }, { say: 900 }, { say: 700 }, { say: 700 }] },
      createDialogue: () => createDialogue(input),
      runtime: { stt: new BrowserHeardStt(bus, { waitMs: 500 }), nlu: createNlu({ clock: () => now }) },
    });
    await rig.runtime.start({ callId: 'CALL-HI', policyNo: policy.no, to: '+919876543210', input });
    await rig.clock.run(() => rig.reports.some((r) => r.callId === 'CALL-HI'));
    const r = rig.reports.find((x) => x.callId === 'CALL-HI')!;
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(r.transcript.filter((t) => t.who === 'cust').map((t) => t.intent)).toEqual(['me', 'go', 'renew', 'wa']);
    // the greeting was English; everything after the first Hindi answer is Hindi
    const agent = r.transcript.filter((t) => t.who === 'agent' && t.t === 'line');
    expect(agent.find((t) => t.key === 'open1')?.lang).toBe('en');
    expect(agent.find((t) => t.key === 'renew1')?.lang).toBe('hi');
    expect(r.langsUsed).toEqual(['en', 'hi']);
    const states = rig.events.filter((e) => e.callId === 'CALL-HI' && e.type === 'state' && (e.data as { state: string }).state === 'language');
    expect(states.map((e) => e.data)).toEqual([{ state: 'language', lang: 'hi', why: 'spoke' }]);
    const heard = rig.events.filter((e) => e.callId === 'CALL-HI' && e.type === 'heard').map((e) => (e.data as { lang: string }).lang);
    expect(heard).toEqual(['hi', 'hi', 'hi', 'hi']);
  });
});
