/* Whole renewal conversations in Hinglish (Roman letters) and Hindi (Devanagari), answered with typed words and
   understood by the rules alone (no language model), through the real script engine to each outcome. The words
   come as the browser's recognition or a typed reply gives them: `english` is the same text as `text`. */
import { describe, expect, it } from 'vitest';
import type { SpokenLine, Turn } from '../../core/kernel.js';
import { hasPack } from '../../core/langs/index.js';
import { createDialogue } from '../../core/script/index.js';
import { samplePolicies } from '../../core/sample/index.js';
import { buildSlots, istMoment, slotFromTime } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import { createNlu } from './index.js';

const now = istMoment('2026-11-23', 11 * 60); // Monday 11 AM India time
const rules = defaultRules();
const policy = samplePolicies(now).find(p => p.no === 'HD-MOT-2026-00101')!; // has two other quotes and WhatsApp
const nlu = createNlu({ clock: () => now });
// Hinglish is spoken from P's pack once it is merged; understanding is the same whatever Ria speaks
const HG = hasPack('hg') ? 'hg' : 'en';

type Step = [said: string, intent: string];

async function converse(lang: string, steps: Step[]): Promise<{ turn: Turn; outcome: string | undefined; intents: string[] }> {
  const input: DialogueInput = {
    policy, rules, lang, now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi', 'hg', 'ta'].filter(hasPack), checks: { dnc: true, window: true },
  };
  const d = createDialogue(input);
  let turn = d.start();
  const intents: string[] = [];
  for (const [said, expected] of steps) {
    // the session gives understanding the turn's lines as the English pack words them
    const en = (d as { englishLines?: () => SpokenLine[] }).englishLines?.() ?? turn.say;
    const last = en.map(l => l.text).join(' ');
    const r = await nlu.classify({ heard: { text: said, english: said, audioSec: 1, ms: 1 }, options: turn.expect, lang: d.lang, lastLineEnglish: last });
    expect(r.source, said).toBe('rules');
    expect([said, r.intent]).toEqual([said, expected]);
    intents.push(r.intent!);
    turn = d.handle(r.intent!, { ...r.data, text: r.data?.text ?? said });
  }
  return { turn, outcome: turn.end?.outcome, intents };
}

describe('a renewal call answered in Hinglish, understood by the rules', () => {
  it('agrees to renew and takes the link on WhatsApp', async () => {
    const r = await converse(HG, [
      ['Haan bolo, main hi bol raha hoon.', 'me'],
      ['Haan ji, boliye.', 'go'],
      ['Theek hai, renew kar do.', 'renew'],
      ['WhatsApp pe bhej do.', 'wa'],
    ]);
    expect(r.outcome).toBe('renewal_agreed');
  });

  it('takes the link by SMS', async () => {
    const r = await converse(HG, [['Haan main hoon', 'me'], ['Bataiye', 'go'], ['Link bhej do', 'renew'], ['SMS pe bhejo', 'sms']]);
    expect(r.outcome).toBe('renewal_agreed');
  });

  it('finds it costly, picks the cheaper quote and agrees', async () => {
    const r = await converse(HG, [['Ji, main hi hoon', 'me'], ['Haan bolo', 'go'], ['Bahut mehenga hai yaar', 'price'], ['Sasta wala de do', 'q2'], ['Theek hai', 'ok']]);
    expect(r.outcome).toBe('alternative_quote_chosen');
  });

  it('asks for a discount, then a call from an advisor', async () => {
    const r = await converse(HG, [['Haan ji', 'me'], ['Boliye', 'go'], ['Premium zyada hai', 'price'], ['Thoda kam karo na', 'discount'], ['Haan theek hai', 'yes'], ['Kal subah 11 baje', 'slot1']]);
    expect(r.outcome).toBe('human_followup_needed');
  });

  it('is busy and books a callback at a time they name', async () => {
    const r = await converse(HG, [['Haan main bol raha hoon', 'me'], ['Abhi busy hoon, baad mein call karna', 'busy'], ['Kal shaam 6 baje', 'time'], ['Haan sahi hai', 'right']]);
    expect(r.outcome).toBe('callback_requested');
  });

  it('is not interested', async () => {
    const r = await converse(HG, [['Haan ji bolo', 'me'], ['Haan bataiye', 'go'], ['Interest nahi hai', 'notint'], ['Haan ji, sahi hai', 'right']]);
    expect(r.outcome).toBe('not_interested');
  });

  it('asks not to be called again', async () => {
    const r = await converse(HG, [['Haan main hi hoon', 'me'], ['Mujhe dobara call mat karna', 'dnc']]);
    expect(r.outcome).toBe('do_not_call_requested');
  });

  it('asks for a person', async () => {
    const r = await converse(HG, [['Haan bolo', 'me'], ['Kisi insaan se baat karao', 'human']]);
    expect(r.outcome).toBe('transferred_to_human');
  });

  it('has renewed already, or sold the car', async () => {
    const a = await converse(HG, [['Haan ji', 'me'], ['Bolo', 'go'], ['Maine pehle hi renew kar liya', 'elsewhere'], ['Pata nahi', 'skip'], ['Pata nahi', 'expskip']]);
    expect(a.outcome).toBe('already_renewed_elsewhere');
    const b = await converse(HG, [['Haan ji', 'me'], ['Bolo', 'go'], ['Gaadi bech di maine', 'sold'], ['Nahi, rehne do', 'no']]);
    expect(b.outcome).toBe('vehicle_sold');
  });

  it('says the customer is out, and when to call', async () => {
    const r = await converse(HG, [['Woh ghar pe nahi hain', 'family'], ['Shaam ko', 'eve']]);
    expect(r.outcome).toBe('person_unavailable');
    const t = await converse(HG, [['Main unki wife hoon, woh bahar gaye hain', 'family'], ['Kal subah call karna', 'mor']]);
    expect(t.outcome).toBe('person_unavailable');
  });

  it('says not now with "call mat karo" and a time: a callback, not do not call', async () => {
    const r = await converse(HG, [['Haan main hoon', 'me'], ['Abhi call mat karo, main meeting mein hoon', 'busy']]);
    expect(r.turn.end).toBeUndefined();
  });
});

describe('a renewal call answered in Hindi (Devanagari), understood by the rules', () => {
  const HI = hasPack('hi') ? 'hi' : 'en';

  it('agrees to renew and takes the link on WhatsApp', async () => {
    const r = await converse(HI, [
      ['हाँ जी, मैं ही बोल रहा हूँ।', 'me'],
      ['जी, बोलिए।', 'go'],
      ['ठीक है, रिन्यू कर दो।', 'renew'],
      ['व्हाट्सएप पर भेज दो।', 'wa'],
    ]);
    expect(r.outcome).toBe('renewal_agreed');
  });

  it('takes the link by SMS', async () => {
    const r = await converse(HI, [['हां, मैं हूँ', 'me'], ['बताइए', 'go'], ['हाँ, लिंक भेज दीजिए', 'renew'], ['एसएमएस पर भेजो', 'sms']]);
    expect(r.outcome).toBe('renewal_agreed');
  });

  it('finds it costly and picks the second quote', async () => {
    const r = await converse(HI, [['जी हाँ', 'me'], ['बोलिए', 'go'], ['बहुत महंगा है', 'price'], ['दूसरा वाला', 'q2'], ['ठीक है', 'ok']]);
    expect(r.outcome).toBe('alternative_quote_chosen');
  });

  it('is busy and books a callback', async () => {
    const r = await converse(HI, [['हाँ जी', 'me'], ['अभी मैं बिज़ी हूँ, बाद में कॉल करना', 'busy'], ['कल शाम साढ़े चार बजे', 'slot2'], ['हाँ, सही है', 'right']]);
    expect(r.outcome).toBe('callback_requested');
  });

  it('is not interested', async () => {
    const r = await converse(HI, [['हाँ जी', 'me'], ['बोलिए', 'go'], ['मुझे इंटरेस्ट नहीं है', 'notint'], ['हाँ जी, सही है', 'right']]);
    expect(r.outcome).toBe('not_interested');
  });

  it('asks not to be called again', async () => {
    const r = await converse(HI, [['हाँ', 'me'], ['मुझे दोबारा कॉल मत करना', 'dnc']]);
    expect(r.outcome).toBe('do_not_call_requested');
  });

  it('asks for a person', async () => {
    const r = await converse(HI, [['जी', 'me'], ['किसी इंसान से बात कराओ', 'human']]);
    expect(r.outcome).toBe('transferred_to_human');
  });

  it('has sold the vehicle', async () => {
    const r = await converse(HI, [['हाँ जी', 'me'], ['बोलिए', 'go'], ['गाड़ी बेच दी', 'sold'], ['नहीं', 'no']]);
    expect(r.outcome).toBe('vehicle_sold');
  });
});

describe('Hinglish and Hindi times for a callback', () => {
  it('books the hour that was said', async () => {
    const r = await converse(HG, [['Haan', 'me'], ['Abhi busy hoon', 'busy'], ['Parso subah saadhe das baje', 'time']]);
    expect(r.turn.say.map(l => l.key)).toContain('laterConfirm');
    const t = await nlu.classify({
      heard: { text: '5 baje ke baad', english: '5 baje ke baad', audioSec: 1, ms: 1 },
      options: [{ id: 'time', label: 'Names another time', hint: 'Names another day or time', examples: ['Call me at 5'], takes: 'time' }], lang: 'hg', lastLineEnglish: '',
    });
    expect(slotFromTime(now, String(t.data?.time), rules)).toMatchObject({ h: 17, m: 30 });
  });
});
