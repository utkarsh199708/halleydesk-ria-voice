/* Looking ahead in the script engine: peek() and likely() say what would come next and change nothing;
   englishLines() gives the latest turn's lines in English for understanding. */
import { describe, expect, it } from 'vitest';
import type { IntentData, Turn } from '../kernel.js';
import { defaultRules, type DialogueInput, type Policy } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { createDialogue, type ScriptDialogue } from './index.js';

const now = istMoment('2026-11-22', 10 * 60 + 30);
const rules = defaultRules();
const policies = samplePolicies(now);
const P = (no: string): Policy => policies.find(p => p.no === no)!;

function inp(over: Partial<DialogueInput> = {}): DialogueInput {
  return {
    policy: P('HD-MOT-2026-00101'), rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta'], checks: { dnc: true, window: true }, ...over,
  };
}
const dlg = (over: Partial<DialogueInput> = {}): ScriptDialogue => createDialogue(inp(over)) as ScriptDialogue;

type Move = string | { id: string; data: IntentData } | 'UNCLEAR' | 'SILENCE' | { lang: string };
function apply(d: ScriptDialogue, m: Move): Turn | null {
  if (m === 'UNCLEAR') return d.unclear('mumble');
  if (m === 'SILENCE') return d.silence();
  if (typeof m === 'string') return d.handle(m);
  if ('lang' in m) { d.setLang(m.lang); return null; }
  return d.handle(m.id, m.data);
}

/** everything a caller can see of a conversation */
function snapshot(d: ScriptDialogue) {
  let result: unknown;
  try { result = d.result(); } catch (e) { result = 'not ended: ' + (e as Error).message; }
  return { transcript: d.transcript(), flags: d.flags(), lang: d.lang, stage: d.stage, result, likely: d.likely(), english: d.englishLines() };
}

/** peek at every answer on offer (and a few that are not), as the call session would */
function peekAll(d: ScriptDialogue, t: Turn): void {
  for (const o of t.expect) {
    d.peek(o.id);
    d.peek(o.id, { text: 'something' });
  }
  d.peek('time', { time: '17:00' });
  d.peek('slot', { slotIndex: 1 });
  d.peek('quote', { quoteIndex: 0 });
  d.peek('lang', { lang: 'ta' });
  d.peek('nonsense');
  for (const id of d.likely()) d.peek(id);
}

const PATHS: Move[][] = [
  ['me', 'go', 'renew', 'wa'],
  ['me', 'go', 'price', 'q2', 'card', 'sms'],
  ['me', 'go', 'price', 'discount', 'yes', 'slot0'],
  ['me', 'go', 'later', 'slot1', 'no', { id: 'time', data: { time: '17:00' } }, 'right'],
  ['robot', 'UNCLEAR', 'me', 'SILENCE', 'go', 'elsewhere', 'skip', 'expsame'],
  ['family', 'eve'],
  ['me', { lang: 'ta' }, 'go', 'lang:en', 'sold', 'yes'],
  ['me', 'go', 'UNCLEAR', 'UNCLEAR'],
];

describe('peek and likely change nothing', () => {
  for (const path of PATHS) {
    it('on the path ' + path.map(m => typeof m === 'string' ? m : 'id' in m ? m.id : 'lang' in m ? 'setLang:' + m.lang : '?').join(' > '), () => {
      const plain = dlg();
      const peeked = dlg();
      let a: Turn | null = plain.start();
      let b: Turn | null = peeked.start();
      for (const m of path) {
        if (b && !b.end) {
          const before = snapshot(peeked);
          peekAll(peeked, b);
          expect(snapshot(peeked)).toEqual(before);
        }
        a = apply(plain, m) ?? a;
        b = apply(peeked, m) ?? b;
        expect(b).toEqual(a);
        expect(snapshot(peeked)).toEqual(snapshot(plain));
      }
      // after the end there is nothing to prepare for
      if (b?.end) {
        expect(peeked.likely()).toEqual([]);
        expect(peeked.peek('me')).toEqual([]);
        expect(snapshot(peeked)).toEqual(snapshot(plain));
      }
    });
  }

  it('does not count a peeked line as spoken: the first real line is still checked as the first', () => {
    const d = dlg();
    expect(d.peek('me')).toEqual([]);
    expect(d.likely()).toEqual([]);
    expect(d.transcript()).toEqual([]);
    const t = d.start();
    expect(t.say.map(l => l.key)).toEqual(['open1', 'open2']);
    expect(d.flags().breaches).toEqual([]);
  });

  it('keeps a hang-up and a voicemail as they are', () => {
    const d = dlg();
    d.start();
    d.hangup();
    expect(d.likely()).toEqual([]);
    expect(d.peek('me')).toEqual([]);
    const v = dlg();
    v.start();
    v.voicemail();
    expect(v.peek('me')).toEqual([]);
    expect(v.result().outcome).toBe('no_answer_voicemail');
  });
});

describe('peek says what handle would say', () => {
  it('for every answer on offer along the way to a renewal', () => {
    const path = ['me', 'go', 'renew', 'wa'];
    const d = dlg();
    let t = d.start();
    for (let i = 0; i < path.length; i++) {
      for (const o of t.expect) {
        const fresh = dlg();
        fresh.start();
        for (const id of path.slice(0, i)) fresh.handle(id);
        expect(d.peek(o.id)).toEqual(fresh.handle(o.id).say);
      }
      t = d.handle(path[i]);
    }
  });

  it('carries the answer\'s data: a slot by index, a time, a quote by index, a language', () => {
    const d = dlg();
    d.start(); d.handle('me'); d.handle('go');
    expect(d.peek('quote', { quoteIndex: 1 })).toEqual([]); // not on offer before the quotes
    const quotes = d.handle('price');
    expect(quotes.say.map(l => l.key)).toEqual(['price1', 'quote', 'quote', 'priceAsk']);
    const second = d.peek('quote', { quoteIndex: 1 });
    expect(second.map(l => l.key)).toEqual(['quoteChosen']);
    expect(second[0].text).toBe(d.peek('q2')[0].text);
    expect(second[0].personal).toBe(true);
    expect(d.peek('lang:ta')[0].lang).toBe('ta');
    expect(d.lang).toBe('en');
    d.handle('details');
    expect(d.peek('slot', { slotIndex: 0 })[0].key).toBe('laterConfirm');
    expect(d.peek('time', { time: '17:00' })[0].key).toBe('laterConfirm');
    // a time outside calling hours is not an answer on offer
    expect(d.peek('time', { time: '23:00' })).toEqual([]);
    expect(d.peek('time')).toEqual([]);
  });

  it('speaks the call\'s current language, also after a switch', () => {
    const d = dlg();
    d.start(); d.handle('me');
    d.setLang('ta');
    const lines = d.peek('go');
    expect(lines.map(l => l.key)).toEqual(['offer1', 'offer2']);
    expect(lines.every(l => l.lang === 'ta')).toBe(true);
    expect(lines.every(l => l.personal)).toBe(true);
  });
});

describe('likely', () => {
  const at = (path: string[], over: Partial<DialogueInput> = {}): string[] => {
    const d = dlg(over);
    d.start();
    for (const id of path) d.handle(id);
    return d.likely();
  };

  it('puts the way to a renewal first, then the usual alternatives', () => {
    expect(at([])).toEqual(['me', 'family', 'robot']);
    expect(at(['me'])).toEqual(['go', 'busy']);
    expect(at(['me', 'go'])).toEqual(['renew', 'price', 'later', 'elsewhere', 'notint']);
    expect(at(['me', 'go', 'renew'])).toEqual(['wa', 'sms']);
    expect(at(['me', 'go', 'price'])).toEqual(['q1', 'q2', 'details', 'discount']);
    expect(at(['me', 'go', 'price', 'q1'])).toEqual(['ok']);
    expect(at(['me', 'go', 'later'])[0]).toBe('slot0');
    expect(at(['me', 'go', 'later', 'slot0'])).toEqual(['right', 'no']);
    expect(at(['family'])[0]).toBe('eve');
  });

  it('names only answers that are on offer, so each can be peeked', () => {
    for (const path of [[], ['me'], ['me', 'go'], ['me', 'go', 'price'], ['me', 'go', 'elsewhere'], ['me', 'go', 'sold'], ['me', 'go', 'price', 'discount']]) {
      const d = dlg();
      let t = d.start();
      for (const id of path) t = d.handle(id);
      const offered = t.expect.map(o => o.id);
      expect(d.likely().length).toBeGreaterThan(0);
      for (const id of d.likely()) {
        expect(offered).toContain(id);
        expect(d.peek(id).length).toBeGreaterThan(0);
      }
    }
  });
});

describe('englishLines', () => {
  it('gives the latest turn\'s lines in English on a Tamil call, with the same amounts', () => {
    const ta = dlg({ lang: 'ta' });
    const en = dlg();
    ta.start(); en.start();
    for (const id of ['me', 'go', 'price']) { ta.handle(id); en.handle(id); }
    const english = ta.englishLines();
    expect(english.map(l => l.text)).toEqual(en.englishLines().map(l => l.text));
    expect(english.every(l => l.lang === 'en')).toBe(true);
    expect(english.map(l => l.key)).toEqual(['price1', 'quote', 'quote', 'priceAsk']);
    expect(english.map(l => l.text).join(' ')).toMatch(/₹[\d,]+.*₹[\d,]+/);
    // the transcript keeps the Tamil wording
    expect(ta.transcript().filter(t => t.t === 'line' && t.who === 'agent').at(-1)?.lang).toBe('ta');
  });

  it('follows the turn: after an unclear answer it is the line asking again', () => {
    const d = dlg({ lang: 'ta' });
    d.start(); d.handle('me');
    d.unclear('?');
    expect(d.englishLines().map(l => l.key)).toEqual(['rephraseYesNo']);
    expect(d.englishLines()[0].lang).toBe('en');
  });
});
