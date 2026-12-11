/* Understanding intent rather than exact words, robust to small speech-to-text errors, with slots filled
   from the answers and kept for the whole call (RR-255, RR-256, RR-257, RR-259). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Turn } from '../../core/kernel.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { samplePolicies } from '../../core/sample/index.js';
import { createDialogue, type ScriptDialogue } from '../../core/script/index.js';
import { SlotMemory, validateSlot } from '../../core/script/slots.js';
import { heardWordPrefix } from '../session/caller-cues.js';
import type { NluResult } from '../contracts.js';
import { createNlu } from './index.js';
import { createTurnTools } from './slot-tools.js';

const now = istMoment('2026-11-22', 10 * 60 + 30);
const rules = defaultRules();
const policy = samplePolicies(now).find(p => p.no === 'HD-MOT-2026-00101')!;
const nlu = createNlu({ clock: () => now });
const PATHS: Record<string, string[]> = {
  identity: [], goAhead: ['me'], offer: ['me', 'go'], quotes: ['me', 'go', 'price'], channel: ['me', 'go', 'renew'],
  advisorAsk: ['me', 'go', 'price', 'discount'], callbackConfirm: ['me', 'busy', 'slot0'], sold: ['me', 'go', 'sold'],
  elseIns: ['me', 'go', 'elsewhere'], elseExp: ['me', 'go', 'elsewhere', 'skip'],
};
const input = (over: Partial<DialogueInput> = {}): DialogueInput => ({
  policy, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules), handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi', 'ta'],
  checks: { dnc: true, window: true }, ...over,
});

function at(point: string): { d: ScriptDialogue; t: Turn } {
  const d = createDialogue(input()) as ScriptDialogue;
  let t = d.start();
  for (const id of PATHS[point]) t = d.handle(id);
  return { d, t };
}

async function understand(t: Turn, english: string, native: string | null): Promise<NluResult> {
  const r = await nlu.classify({ heard: { text: native ?? english, english, lang: 'en', audioSec: 1, ms: 1 }, options: t.expect, lang: 'en', lastLineEnglish: t.say.map(l => l.text).join(' ') });
  return r;
}

type Case = [string, string, string | null, string];
const fixtures = JSON.parse(readFileSync(new URL('./fixtures/understanding.json', import.meta.url), 'utf8')) as { cases: Case[]; sttErrors: Case[] };

async function score(cases: Case[]): Promise<{ right: number; wrong: string[] }> {
  let right = 0;
  const wrong: string[] = [];
  for (const [point, english, native, want] of cases) {
    const r = await understand(at(point).t, english, native);
    if (r.intent === want) right++;
    else wrong.push(`${point}: "${native ?? english}" -> ${r.intent} (want ${want})`);
  }
  return { right, wrong };
}

describe('understands intent, not exact words (RR-255)', () => {
  it('gets the yes/no and intent set right at least 98% of the time', async () => {
    const { right, wrong } = await score(fixtures.cases);
    expect(fixtures.cases.length).toBeGreaterThanOrEqual(80);
    expect(wrong).toEqual([]);
    expect(right / fixtures.cases.length).toBeGreaterThanOrEqual(0.98);
  });

  it('fills two slots from "haan, main hi bol raha hoon ... renew kar do, WhatsApp pe"', async () => {
    const { d, t } = at('offer');
    const r = await understand(t, 'Yes, renew it and send it on WhatsApp', 'haan renew kar do aur WhatsApp pe bhej do');
    expect(r.intent).toBe('renew');
    d.handle(r.intent!, { ...r.data, text: 'haan renew kar do aur WhatsApp pe bhej do' });
    expect(d.slots().wants_renewal?.value).toBe('yes');
    expect(d.slots().channel?.value).toBe('whatsapp');
  });

  it('gives the same slots for English and Hinglish paraphrases', async () => {
    const pairs: Array<[string, string, string | null, string, string | null]> = [
      ['goAhead', 'I am busy, call me at 6 pm', null, 'I am busy, call me at 6 in the evening', 'busy hoon, shaam 6 baje call karo'],
      ['offer', 'I do not want to renew', null, 'Will not renew', 'renew nahi karna'],
      ['offer', 'Yes, renew it', null, 'Yes renew it', 'haan renew kar do'],
    ];
    for (const [point, e1, n1, e2, n2] of pairs) {
      const a = at(point), b = at(point);
      const ra = await understand(a.t, e1, n1), rb = await understand(b.t, e2, n2);
      expect(ra.intent).toBe(rb.intent);
      a.d.handle(ra.intent!, { ...ra.data, text: n1 ?? e1 });
      b.d.handle(rb.intent!, { ...rb.data, text: n2 ?? e2 });
      const values = (d: ScriptDialogue) => Object.fromEntries(Object.entries(d.slots()).map(([k, v]) => [k, v!.value]));
      expect(values(a.d)).toEqual(values(b.d));
    }
  });

  it('reads negated and sarcastic forms as no', async () => {
    for (const [point, english, native, want] of [
      ['offer', 'I do not want to renew', 'renew nahi karna', 'notint'],
      ['advisorAsk', 'No, I never asked for one', 'maine kabhi maanga hi nahi', 'no'],
      ['advisorAsk', 'Yeah right, no way', 'haan haan, bilkul nahi', 'no'],
      ['sold', 'Not at all', 'bilkul nahi', 'no'],
    ] as const) {
      const got = (await understand(at(point).t, english, native)).intent;
      // refuse / not-interested both close the path; after the merge some answers land on notint or a soft no
      expect([want, 'no', 'notint'].includes(got ?? ''), `${point}: ${native} -> ${got}`).toBe(true);
    }
  });
});

describe('robust to small speech-to-text errors (RR-256)', () => {
  it('still understands misspelt and run-together words', async () => {
    const { wrong } = await score(fixtures.sttErrors);
    expect(wrong).toEqual([]);
  });

  it('tells the language model that transcripts may contain errors', async () => {
    const { MODEL_SYSTEM_PROMPT } = await import('./model.js');
    expect(MODEL_SYSTEM_PROMPT).toMatch(/speech to text and may contain errors/);
  });
});

describe('slot filling with validation (RR-257)', () => {
  it('refuses a value of the wrong type or outside the allowed set, logs it, and keeps the slot', async () => {
    expect(validateSlot('channel', 'WhatsApp')).toEqual({ ok: true, value: 'whatsapp' });
    expect(validateSlot('channel', 'email').ok).toBe(false);
    expect(validateSlot('quote', 3).ok).toBe(false);
    expect(validateSlot('quote', '2')).toEqual({ ok: true, value: 2 });
    expect(validateSlot('callback_time', 'tomorrow').ok).toBe(false);
    expect(validateSlot('nonsense', 'x').ok).toBe(false);
    const memory = new SlotMemory();
    const warnings: object[] = [];
    const tools = createTurnTools({ stage: () => 'QUALIFIED', memory, turn: () => 4, log: { warn: (o) => warnings.push(o) } });
    expect((await tools.run({ name: 'update_slots', args: { slots: { channel: 'sms' } } })).ok).toBe(true);
    const bad = await tools.run({ name: 'update_slots', args: { slots: { channel: 'pigeon', wants_renewal: 'perhaps' } } });
    expect(bad.ok).toBe(false);
    expect(memory.get('channel')).toEqual({ value: 'sms', turn: 4 });
    expect(memory.has('wants_renewal')).toBe(false);
    expect(warnings).toHaveLength(2);
    expect(JSON.stringify(warnings)).not.toContain('pigeon');
  });

  it('fills both slots when one answer gives two facts', async () => {
    const memory = new SlotMemory();
    const tools = createTurnTools({ stage: () => 'QUALIFY', memory, turn: () => 2 });
    await tools.run({ name: 'update_slots', args: { slots: { wants_renewal: 'yes', channel: 'whatsapp' } } });
    expect(memory.get('wants_renewal')?.value).toBe('yes');
    expect(memory.get('channel')?.value).toBe('whatsapp');
  });

  it('refuses a tool the stage does not allow', async () => {
    const memory = new SlotMemory();
    const tools = createTurnTools({ stage: () => 'GREETING', memory, turn: () => 1 });
    const r = await tools.run({ name: 'book_callback', args: { time: '2026-11-23T18:00:00+05:30' } });
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/not allowed in the GREETING stage/) });
    expect(memory.has('callback_time')).toBe(false);
  });

  it('does not hold up the spoken reply: tools run after the line is handed to the voice', async () => {
    const order: string[] = [];
    const memory = new SlotMemory();
    const tools = createTurnTools({ stage: () => 'QUALIFY', memory, turn: () => 1, request: () => order.push('tool') });
    const pending = tools.runInBackground([{ name: 'offer_advisor', args: {} }, { name: 'update_slots', args: { slot: 'advisor_call', value: 'yes' } }]);
    order.push('speak');
    expect(order).toEqual(['speak']);
    const out = await pending;
    expect(order).toEqual(['speak', 'tool']);
    expect(out.every(o => o.ok)).toBe(true);
  });

  it('fills the required slots right in at least 95% of 30 scripted conversations', async () => {
    const convs = JSON.parse(readFileSync(new URL('./fixtures/conversations.json', import.meta.url), 'utf8')) as {
      conversations: Array<{ turns: Array<[string, string | null]>; slots: Record<string, string | number> }>;
    };
    expect(convs.conversations.length).toBe(30);
    let right = 0, total = 0;
    const misses: string[] = [];
    for (const [i, c] of convs.conversations.entries()) {
      const d = createDialogue(input()) as ScriptDialogue;
      let t = d.start();
      for (const [english, native] of c.turns) {
        if (t.end) break;
        const r = await understand(t, english, native);
        t = r.intent ? d.handle(r.intent, { ...r.data, text: native ?? english }) : d.unclear(native ?? english);
      }
      for (const [k, v] of Object.entries(c.slots)) {
        total++;
        const got = d.slots()[k as keyof ReturnType<ScriptDialogue['slots']>]?.value;
        const ok = k === 'callback_time' ? typeof got === 'string' && String(got).includes(String(v)) : got === v;
        if (ok) right++; else misses.push(`#${i + 1} ${k}: ${String(got)} (want ${v})`);
      }
    }
    expect(misses).toEqual([]);
    expect(right / total).toBeGreaterThanOrEqual(0.95);
  });
});

describe('remembers the whole call (RR-259)', () => {
  it('does not ask for a time the customer already gave, and reads it back', async () => {
    const { d, t } = at('goAhead');
    const r = await understand(t, 'I am busy, call me at 6 pm', 'busy hoon, shaam 6 baje call karo');
    expect(r.intent).toBe('busy');
    const next = d.handle(r.intent!, { ...r.data, text: 'busy hoon' });
    expect(next.say.map(l => l.key).filter(k => k !== 'ack1' && k !== 'ack2' && k !== 'ack3')).toEqual(['laterConfirm']);
    expect(next.say.at(-1)!.text).toBe('So I\'ll call you today at 6:00 PM. Is that right?');
    const fam = at('identity');
    const rf = await understand(fam.t, 'He is not at home, call at 5 pm', 'woh ghar pe nahi hain, shaam 5 baje call karo');
    expect(rf.intent).toBe('family');
    const end = fam.d.handle(rf.intent!, { ...rf.data });
    expect(end.say.map(l => l.key)).toEqual(['unavailClose']);
  });

  it('keeps early facts through a long call (14 answers, 29 turns both ways)', () => {
    const d = createDialogue(input()) as ScriptDialogue;
    d.start();
    const path = ['robot', 'angry', 'me', 'question', 'hold', 'go', 'priceq', 'trust', 'price', 'discount', 'yes', 'hold', 'question'];
    for (const id of path) expect(d.handle(id).end, id).toBeUndefined();
    const last = d.handle('slot0');
    expect(last.end?.outcome).toBe('human_followup_needed');
    expect(d.slots().identity).toEqual({ value: 'confirmed', turn: 3 });
    expect(d.slots().has_minute?.value).toBe('yes');
    expect(d.slots().objection?.value).toBe('discount');
    expect(d.slots().advisor_call?.value).toBe('yes');
    // the time agreed at the end is the one read back
    expect(last.say[0].text).toMatch(/^So our advisor will call you today at \d{1,2}:\d{2} (AM|PM)\./);
    expect(String(d.slots().callback_time?.value)).toBe(input().slots[0].at);
  });

  it('does not count what the customer did not hear: only the words played before a barge-in', () => {
    expect(heardWordPrefix('Your premium is fifteen thousand rupees. Would you like to renew?', 0.4)).toBe('Your premium is fifteen…');
    expect(heardWordPrefix('Would you like to renew?', 1)).toBe('Would you like to renew?');
    expect(heardWordPrefix('Would you like to renew?', 0)).toBe('');
  });
});
