/* One whole call with the real script engine (src/core/script) over the loopback carrier. */
import { describe, expect, it } from 'vitest';
import { createDialogue } from '../../core/script/index.js';
import { samplePolicies } from '../../core/sample/index.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import { loopbackRig } from '../sim/harness.js';

const now = istMoment('2026-11-23', 11 * 60);
const rules = defaultRules();
const policy = samplePolicies(now).find((p) => p.no === 'HD-MOT-2026-00101')!;
const input: DialogueInput = {
  policy, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
  handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta'], checks: { dnc: true, window: true },
};

describe('a call with the real script engine', () => {
  it('runs from the greeting to the payment link over the loopback carrier', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: 900 }, { say: 700 }, { say: 900 }, { say: 700 }, { say: 700 }, { say: 700 }] },
      heard: [{ text: 'me' }, { text: 'go' }, { text: 'renew' }, { text: 'wa' }, { text: 'wa' }],
      createDialogue: () => createDialogue(input),
    });
    const r = await rig.call('CALL-REAL', policy.no);
    expect(r.status).toBe('completed');
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(rig.linesSaid('CALL-REAL').slice(0, 2)).toEqual(['open1', 'open2']);
    expect(r.flags).toMatchObject({ ai: true, rec: true, id: true, nopay: true });
    // personal lines (with the customer's name or policy details) are cached for this policy only
    expect(rig.voice.requests.find((x) => x.key === 'open2')?.scope).toBe('policy:' + policy.no);
    expect(r.transcript.filter((t) => t.who === 'cust').map((t) => t.intent)).toEqual(['me', 'go', 'renew', 'wa']);
    expect(JSON.stringify(r)).not.toContain('9876543210');
  });
});
