/* Understanding against the real script engine's options (src/core/script), so the ids,
   labels, examples and value formats the two sides use stay in step. */
import { describe, expect, it } from 'vitest';
import type { Turn } from '../../core/kernel.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import { buildSlots, istMoment, slotFromTime } from '../../core/time.js';
import { samplePolicies } from '../../core/sample/index.js';
import { createDialogue } from '../../core/script/index.js';
import { createNlu } from './index.js';

const now = istMoment('2026-11-22', 10 * 60 + 30); // Sunday 10:30 AM India time
const rules = defaultRules();
const policy = samplePolicies(now).find(p => p.no === 'HD-MOT-2026-00101')!;
const input = (): DialogueInput => ({
  policy, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
  handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta'], checks: { dnc: true, window: true },
} as DialogueInput);
function at(path: string[]): Turn {
  const d = createDialogue(input());
  let t = d.start();
  for (const id of path) t = d.handle(id);
  return t;
}
const nlu = createNlu({ clock: () => now });
async function understand(t: Turn, english: string, text = english) {
  const last = t.say.map(l => l.text).join(' ');
  return nlu.classify({ heard: { text, english, lang: 'en', audioSec: 1, ms: 1 }, options: t.expect, lang: 'en', lastLineEnglish: last });
}

describe('understanding the real script', () => {
  const cases: Array<[string[], string, string | null]> = [
    [[], 'Yes, speaking.', 'me'],
    [[], 'Haan ji, main hi bol raha hoon.', 'me'],
    [[], 'He is not at home.', 'family'],
    [[], 'Wrong number.', 'wrongnum'],
    [[], 'Who is this?', 'faq_who'],
    [[], 'Tamil la pesunga.', 'lang:ta'],
    [[], 'Speak in Hindi please.', null], // only Tamil is offered on this call
    [['me'], 'Sure, go ahead.', 'go'],
    [['me'], "I'm driving.", 'busy'],
    [['me', 'go'], 'Okay, renew it.', 'renew'],
    [['me', 'go'], 'Too costly.', 'price'],
    [['me', 'go'], 'Already renewed through my dealer.', 'elsewhere'],
    [['me', 'go'], 'Please stop calling me.', 'dnc'],
    [['me', 'go'], 'Let me talk to a human.', 'human'],
    [['me', 'go', 'price'], 'The second one.', 'q2'],
    [['me', 'go', 'price'], 'The cheaper one.', 'q2'],
    [['me', 'go', 'price'], 'Can you reduce it a bit more?', 'discount'],
    [['me', 'busy'], 'Tomorrow at 11.', 'slot1'],
    [['me', 'busy'], 'Tomorrow evening, half past four.', 'slot2'],
    [['me', 'busy'], 'Wednesday at 3 pm.', 'time'],
    [['me', 'busy'], 'Tomorrow.', null],
    [['family'], 'After six.', 'eve'],
    [['family'], 'Tomorrow morning.', 'mor'],
  ];
  it.each(cases)('after %j: %s', async (path, english, expected) => {
    const r = await understand(at(path), english);
    expect(r.intent).toBe(expected);
  });

  it('gives the "another time" option a time the script engine can book', async () => {
    const r = await understand(at(['me', 'busy']), 'Wednesday at 3 pm.');
    expect(r.data?.time).toBe('2026-11-25T15:00:00+05:30');
    const slot = slotFromTime(now, String(r.data?.time), rules);
    expect(slot).toMatchObject({ h: 15, m: 0 });
    const r2 = await understand(at(['me', 'busy']), 'Call me at 5 in the evening.');
    expect(slotFromTime(now, String(r2.data?.time), rules)).toMatchObject({ h: 17, m: 0 });
    // a real customer's words, the same phrase the person playing the customer may type
    const r3 = await understand(at(['me', 'busy']), 'Call me tomorrow after six.');
    expect(r3.intent).toBe('time');
    expect(slotFromTime(now, String(r3.data?.time), rules)).toMatchObject({ day: 1, h: 18, m: 30 });
  });

  it('switches language through the option the script offers', async () => {
    const r = await understand(at([]), 'Can we talk in Tamil?');
    expect(r).toMatchObject({ intent: 'lang:ta', data: { lang: 'ta' } });
  });
});
