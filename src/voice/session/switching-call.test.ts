/* The product owner's case, end to end: the real call session, script engine and understanding rules (no model), with
   the customer's words as the browser's recogniser writes them (hi-IN on Hindi and Hinglish calls, en-IN on English
   calls). Ria follows English <-> Hindi family as often as the customer moves, understands English written in
   Devanagari, never moves between Hindi and Hinglish on the script alone, and asks again in simpler words before she
   ever hands over to a person. */
import { describe, expect, it } from 'vitest';
import type { CallReport } from '../../core/kernel.js';
import { createDialogue } from '../../core/script/index.js';
import { hindiSamplePolicies, samplePolicies } from '../../core/sample/index.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import type { HeardMessage, HeardTextBus } from '../livekit/contracts.js';
import { createNlu } from '../nlu/index.js';
import { BrowserHeardStt } from '../offline/stt.js';
import { loopbackRig } from '../sim/harness.js';

/** one recognised answer per utterance, in order */
class ReplyBus implements HeardTextBus {
  constructor(private replies: string[]) {}
  publish(): void { /* the replies are given up front */ }
  async next(_callId: string, timeoutMs: number): Promise<HeardMessage | null> {
    if (timeoutMs <= 0) return null;
    const text = this.replies.shift();
    return text === undefined ? null : { text, source: 'speech' };
  }
  clear(): void { this.replies = []; }
}

const now = istMoment('2026-11-23', 11 * 60);
const rules = defaultRules();
const policies = [...samplePolicies(now), ...hindiSamplePolicies(now)];

async function call(policyNo: string, lang: string, replies: string[]) {
  const policy = policies.find((p) => p.no === policyNo)!;
  const input: DialogueInput = {
    policy, rules, lang, now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi', 'hg', 'ta'], checks: { dnc: true, window: true },
  };
  const rig = loopbackRig({
    script: { steps: replies.map(() => ({ say: 900 })) },
    createDialogue: () => createDialogue(input),
    runtime: { stt: new BrowserHeardStt(new ReplyBus([...replies]), { waitMs: 500 }), nlu: createNlu({ clock: () => now }) },
  });
  await rig.runtime.start({ callId: 'CALL-S', policyNo, to: '+919876543210', input });
  await rig.clock.run(() => rig.reports.some((r) => r.callId === 'CALL-S'));
  const r = rig.reports.find((x) => x.callId === 'CALL-S') as CallReport;
  const agent = r.transcript.filter((t) => t.t === 'line' && t.who === 'agent');
  const switches = rig.events.filter((e) => e.type === 'state' && (e.data as { state: string }).state === 'language')
    .map((e) => (e.data as { lang: string; why: string }).lang + ':' + (e.data as { why: string }).why);
  return {
    r, agent,
    keys: agent.map((t) => t.key + '@' + t.lang),
    intents: r.transcript.filter((t) => t.who === 'cust').map((t) => t.intent ?? 'not understood'),
    switches,
  };
}

describe('the product owner\'s call: switching English and Hindi any time, never giving up early', () => {
  it('Neha Gupta (Hinglish): Latin English, Devanagari Hindi, Devanagari English, Roman Hinglish -> renewal, no handover', async () => {
    const c = await call('HD-MOT-2026-00122', 'hg', [
      'Yes, speaking',            // two English words: too little to leave Hinglish
      'हाँ बोलिए, अभी टाइम है',      // Hindi in Devanagari: the same spoken language, the call stays Hinglish
      'यस प्लीज़ रिन्यू इट',          // English written in Devanagari by hi-IN: understood, and the call moves to English
      'WhatsApp pe bhej do',       // Roman Hinglish (en-IN after the switch): back to Hinglish
    ]);
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.r.result?.handover).toBeNull();
    expect(c.intents).toEqual(['me', 'go', 'renew', 'wa']);
    expect(c.switches).toEqual(['en:spoke', 'hg:spoke']);
    expect(c.keys).toEqual([
      'open1@hg', 'open2@hg', 'confirmed@hg', 'offer1@hg', 'offer2@hg',
      'switched@en', 'renew1@en', 'renew2@en',
      'linkDone@hg',
    ]);
    expect(c.r.langsUsed).toEqual(['hg', 'en']);
    expect(c.agent.some((t) => t.key === 'unclear2' || t.key === 'human1')).toBe(false);
  });

  /* "SMS please" after the switch to Hinglish is two English words: Hinglish speakers say that all the time, so the
     call stays in Hinglish (moving to English takes three English words and no Hindi word). The same in Devanagari. */
  for (const sms of ['SMS please', 'एसएमएस प्लीज़']) {
    it('English call: Hinglish answer switches with the bridge; "' + sms + '" stays Hinglish; renewal agreed', async () => {
      const c = await call('HD-MOT-2026-00101', 'en', [
        'Yes speaking',
        'haan bolo mujhe abhi time hai', // en-IN writes Hinglish in Roman letters
        'रिन्यू कर दो',                  // hi-IN from here on
        sms,
      ]);
      expect(c.r.result?.outcome).toBe('renewal_agreed');
      expect(c.r.result?.channel).toBe('sms');
      expect(c.intents).toEqual(['me', 'go', 'renew', 'sms']);
      expect(c.switches).toEqual(['hg:spoke']);
      expect(c.keys).toEqual([
        'open1@en', 'open2@en', 'confirmed@en',
        'switched@hg', 'offer1@hg', 'offer2@hg', 'renew1@hg', 'renew2@hg', 'linkDone@hg',
      ]);
    });
  }

  it('three answers in a row it cannot understand: the simpler question, the choices alone, then a person', async () => {
    const c = await call('HD-MOT-2026-00101', 'en', ['Yes speaking', 'purple monkey dishwasher', 'the blue elephant sings', 'zzz qqq']);
    expect(c.keys).toEqual(['open1@en', 'open2@en', 'confirmed@en', 'rephraseYesNo@en', 'choicesYesNo@en', 'unclear2@en']);
    expect(c.agent.find((t) => t.key === 'rephraseYesNo')?.text).toBe('Sorry, I didn\'t quite get that. Could you just say yes or no?');
    expect(c.agent.find((t) => t.key === 'choicesYesNo')?.text).toBe('Yes, or no?');
    expect(c.r.result).toMatchObject({ outcome: 'transferred_to_human', handover: 'unclear', humanAsked: false });
    expect(c.r.failure).toBeUndefined();
  });

  it('a miss on which the customer changed language does not count: the rephrase comes in the new language, after the bridge', async () => {
    const c = await call('HD-MOT-2026-00122', 'hg', [
      'Yes, speaking',
      'sorry I could not hear you properly', // English, not an answer: switch to English, ask again, not a miss
      'purple monkey dishwasher',
      'the blue elephant sings',
      'zzz qqq',
    ]);
    expect(c.switches).toEqual(['en:spoke']);
    expect(c.keys).toEqual([
      'open1@hg', 'open2@hg', 'confirmed@hg',
      'switched@en', 'rephraseYesNo@en', 'choicesYesNo@en', 'choicesYesNo@en', 'unclear2@en',
    ]);
    expect(c.r.result?.handover).toBe('unclear');
  });

  it('asking for a person hands over at once, in any language', async () => {
    const en = await call('HD-MOT-2026-00101', 'en', ['Yes speaking', 'I want to talk to a real person']);
    expect(en.keys).toEqual(['open1@en', 'open2@en', 'confirmed@en', 'human1@en']);
    expect(en.r.result).toMatchObject({ outcome: 'transferred_to_human', handover: 'asked', humanAsked: true });
    const hg = await call('HD-MOT-2026-00122', 'hg', ['हाँ जी बोल रही हूँ', 'मुझे किसी इंसान से बात करनी है']);
    expect(hg.keys.at(-1)).toBe('human1@hg');
    expect(hg.r.result).toMatchObject({ outcome: 'transferred_to_human', handover: 'asked' });
  });
});
