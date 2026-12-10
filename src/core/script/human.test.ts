/* Talking like a person on the phone: repair ("you're not listening", "what?", "hello?", "wait", "slowly", "I don't
   understand") answered at every point without counting as a miss or ending the call; a check before an answer that
   would end the call (not interested always; vehicle sold and renewed elsewhere when understanding was not sure);
   empathy once for a frustrated customer; closings that say the next step. In English, Hindi, Hinglish and Tamil. */
import { describe, expect, it } from 'vitest';
import type { IntentData, Turn } from '../kernel.js';
import { defaultRules, type DialogueInput, type Policy } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { getPack, LINES, listPacks, type LineKey } from '../langs/index.js';
import { HUMAN_LINE_KEYS, HUMAN_LINES_EN, HUMAN_REPLY_KEYS } from '../langs/en.js';
import { createDialogue, INTENT_META, type ScriptDialogue } from './index.js';
import { HOLD_MS, LISTEN_MS, MISSES_BEFORE_HANDOVER } from './dialogue.js';
import { isSideIntent, REPAIR_INTENTS } from './intents.js';

const now = istMoment('2026-11-22', 10 * 60 + 30);
const rules = defaultRules();
const policies = samplePolicies(now);
const P = (no: string): Policy => policies.find(p => p.no === no)!;

function inp(over: Partial<DialogueInput> = {}): DialogueInput {
  return {
    policy: P('HD-MOT-2026-00101'), rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta', 'hi', 'hg'], checks: { dnc: true, window: true }, ...over,
  };
}
const dlg = (over: Partial<DialogueInput> = {}): ScriptDialogue => createDialogue(inp(over)) as ScriptDialogue;
function play(d: ScriptDialogue, path: Array<string | [string, IntentData]>): Turn {
  let t = d.start();
  for (const s of path) t = typeof s === 'string' ? d.handle(s) : d.handle(s[0], s[1]);
  return t;
}
const ids = (t: Turn): string[] => t.expect.map(o => o.id);
const keys = (t: Turn): string[] => t.say.map(l => l.key);
const ACK = /^ack[123]$/;
const DETAIL = new Set(Object.entries(LINES).filter(([, v]) => v.detail).map(([k]) => k).concat(['offer2', 'quote']));

/* the question points of the call, the line that asks the pending question in short, and the line said again
   for "what did you say?" */
const POINTS: Array<{ name: string; path: string[]; back: LineKey; again: string[]; repeat?: string[] }> = [
  { name: 'identity', path: [], back: 'backIdentity', again: ['open2'] },
  { name: 'identityAgain', path: ['robot'], back: 'backIdentity', again: ['robot'] },
  { name: 'family', path: ['family'], back: 'backTime', again: ['wrong1'] },
  { name: 'goAhead', path: ['me'], back: 'backGoAhead', again: ['confirmed'] },
  { name: 'offer', path: ['me', 'go'], back: 'backOffer', again: ['offer2'] },
  { name: 'channel', path: ['me', 'go', 'renew'], back: 'backChannel', again: ['renew2'] },
  { name: 'quotes', path: ['me', 'go', 'price'], back: 'backQuote', again: ['quote', 'quote', 'priceAsk'] },
  { name: 'quoteOk', path: ['me', 'go', 'price', 'q1'], back: 'backLink', again: ['quoteChosen'] },
  { name: 'advisorAsk', path: ['me', 'go', 'price', 'discount'], back: 'backAdvisor', again: ['discount'] },
  { name: 'callbackTime', path: ['me', 'go', 'later'], back: 'backTime', again: ['later1'] },
  { name: 'callbackConfirm', path: ['me', 'go', 'later', 'slot0'], back: 'laterConfirm', again: ['laterConfirm'] },
  { name: 'elseIns', path: ['me', 'go', 'elsewhere'], back: 'backElseIns', again: ['else1'] },
  { name: 'sold', path: ['me', 'go', 'sold'], back: 'backSold', again: ['sold1'] },
  { name: 'compareAsk', path: ['me', 'go', 'agent'], back: 'backCompare', again: ['objAgent'] },
  // asked to hear it again at the not-interested confirmation, she goes back to the offer itself (the amount)
  { name: 'confirmNotInt', path: ['me', 'go', 'notint'], back: 'confirmNotInt', again: ['confirmNotInt'], repeat: ['offer2'] },
];

describe('repair intents: what they mean, for the understanding layer', () => {
  it('each has an English hint and at least six examples', () => {
    for (const id of REPAIR_INTENTS) {
      expect(INTENT_META[id]?.hint.length, id).toBeGreaterThan(10);
      expect(INTENT_META[id].examples.length, id).toBeGreaterThanOrEqual(6);
      expect(isSideIntent(id)).toBe(true);
    }
  });

  it('are on offer at every point, the identity check included, with a label', () => {
    for (const pt of POINTS) {
      const t = play(dlg(), pt.path);
      for (const id of REPAIR_INTENTS) expect(ids(t), pt.name + ' ' + id).toContain(id);
      for (const o of t.expect.filter(x => x.id.startsWith('rep_'))) expect(o.label).toBe(getPack('en').replies[o.id as 'rep_wait'].label);
    }
  });
});

describe('repair at every point: owns it, asks the pending question again, never a miss and never an outcome', () => {
  for (const pt of POINTS) {
    it(pt.name, () => {
      const base = play(dlg(), pt.path);
      const hello = dlg(); play(hello, pt.path);
      let t = hello.handle('rep_hello');
      expect(keys(t)).toEqual(['repHello', pt.back]);
      expect(t.end).toBeUndefined();
      expect(ids(t)).toEqual(ids(base));
      expect(t.bargeIn).toBe(true);

      const again = dlg(); play(again, pt.path);
      t = again.handle('rep_repeat');
      expect(keys(t)[0]).toMatch(ACK);
      expect(keys(t).slice(1)).toEqual(pt.repeat ?? pt.again);

      const slow = dlg(); play(slow, pt.path);
      expect(keys(slow.handle('rep_slow'))).toEqual(['repSlow', ...pt.again]);

      const confused = dlg(); play(confused, pt.path);
      expect(keys(confused.handle('rep_confused'))).toEqual(['repConfused', pt.back]);

      const deaf = dlg(); play(deaf, pt.path);
      expect(keys(deaf.handle('rep_notlistening'))).toEqual(['empathy1', 'repSorry', pt.back]);

      // no policy detail before the identity check, whatever the repair
      if (pt.name === 'identity' || pt.name === 'identityAgain' || pt.name === 'family') {
        for (const d of [hello, again, slow, confused, deaf]) {
          for (const l of d.transcript().filter(x => x.who === 'agent')) expect(DETAIL.has(l.key!), l.key).toBe(false);
          expect(d.flags().breaches).toEqual([]);
        }
      }
    });
  }

  it('the PO\'s call: "why were you not listening to me" during the offer does not end the call', () => {
    const d = dlg({ lang: 'hg' });
    play(d, ['me', 'go']);
    const t = d.handle('rep_notlistening', { text: 'व्हाय वेयर यू नॉट लिसनिंग टू में' });
    expect(t.end).toBeUndefined();
    expect(t.say.map(l => l.text)).toEqual(['Ji, main samajh sakti hoon.', 'Sorry ji, main sun rahi hoon.', 'Toh, kya main ise renew kar doon?']);
    expect(t.say[1].speak).toBe('सॉरी जी, मैं सुन रही हूँ।');
    expect(keys(d.handle('renew'))).toEqual(['renew1', 'renew2']);
  });

  it('a repair is not a miss: it ends a run of misses, and three misses in a row are still needed to hand over', () => {
    const d = dlg();
    play(d, ['me', 'go']);
    expect(keys(d.unclear('hmm'))).toEqual(['rephraseRenew']);
    expect(keys(d.unclear('hmm'))).toEqual(['choicesYesNo']);
    d.handle('rep_repeat');
    for (let i = 1; i < MISSES_BEFORE_HANDOVER; i++) expect(d.unclear('hmm').end).toBeUndefined();
    expect(d.unclear('hmm').end).toMatchObject({ outcome: 'transferred_to_human' });
  });

  it('many repairs never end the call and never say the same sentence twice in a row', () => {
    const d = dlg();
    play(d, ['me', 'go']);
    for (const id of ['rep_repeat', 'rep_repeat', 'rep_hello', 'rep_hello', 'rep_slow', 'rep_confused', 'rep_notlistening', 'rep_notlistening', 'rep_wait', 'rep_wait']) {
      expect(d.handle(id).end, id).toBeUndefined();
    }
    const said = d.transcript().filter(x => x.who === 'agent').map(x => x.text);
    for (let i = 1; i < said.length; i++) expect(said[i], said[i]).not.toBe(said[i - 1]);
    expect(keys(d.handle('renew'))).toEqual(['renew1', 'renew2']);
  });
});

describe('empathy: once a call, for a customer who sounds frustrated', () => {
  it('a complaint gets "I understand" before the apology; the next complaint only the apology', () => {
    const d = dlg();
    play(d, ['me', 'go']);
    expect(keys(d.handle('rep_notlistening'))).toEqual(['empathy1', 'repSorry', 'backOffer']);
    expect(keys(d.handle('rep_notlistening'))).toEqual(['repSorry', 'backOffer']);
  });

  it('two repairs in a row: "Sorry for the trouble" before the second, once', () => {
    const d = dlg();
    play(d, ['me', 'go']);
    expect(keys(d.handle('rep_repeat'))[0]).toMatch(ACK);
    expect(keys(d.handle('rep_hello'))).toEqual(['empathy2', 'repHello', 'backOffer']);
    expect(keys(d.handle('rep_hello'))).toEqual(['repHello', 'backOffer']);
    expect(d.transcript().filter(x => x.key === 'empathy1' || x.key === 'empathy2')).toHaveLength(1);
  });

  it('repairs apart (an answer between them) are not frustration', () => {
    const d = dlg();
    play(d, ['me']);
    d.handle('rep_repeat');
    d.handle('go');
    expect(keys(d.handle('rep_hello'))).toEqual(['repHello', 'backOffer']);
  });
});

describe('holding: "wait", "ek minute", "hold on"', () => {
  it('says "take your time" and waits longer, silently; the same answers stay on offer', () => {
    const d = dlg();
    const offer = play(d, ['me', 'go']);
    const t = d.handle('rep_wait');
    expect(keys(t)).toEqual(['repWait']);
    expect(t.say[0].text).toBe('Sure, take your time.');
    expect(t.listenMs).toBe(HOLD_MS);
    expect(HOLD_MS).toBeGreaterThanOrEqual(20000);
    for (const id of ids(offer)) expect(ids(t)).toContain(id);
    expect(keys(d.handle('renew'))).toEqual(['renew1', 'renew2']);
  });

  it('still silent after the wait: says she is still there and asks again; that silence does not end the call', () => {
    const d = dlg();
    play(d, ['me', 'go']);
    d.handle('rep_wait');
    const back = d.silence();
    expect(keys(back)).toEqual(['repWaitBack', 'backOffer']);
    expect(back.end).toBeUndefined();
    expect(back.listenMs).toBe(LISTEN_MS);
    expect(keys(d.silence())).toEqual(['silence1']);
    expect(keys(d.silence())).toEqual(['silence1']);
    expect(d.silence().end).toBeDefined();
  });

  it('"haan boliye" after the wait goes on with the pending question, at any point', () => {
    const d = dlg();
    play(d, ['me', 'go']);
    expect(ids(d.handle('rep_wait'))).toContain('go');
    const t = d.handle('go');
    expect(keys(t)[0]).toMatch(ACK);
    expect(keys(t).slice(1)).toEqual(['offer2']);
    expect(t.listenMs).toBe(LISTEN_MS);
    expect(ids(t)).not.toContain('go');
    expect(keys(d.handle('renew'))).toEqual(['renew1', 'renew2']);
  });

  it('asked to wait twice: an acknowledgement first, so the same sentence is not said twice in a row', () => {
    const d = dlg();
    play(d, ['me', 'go']);
    d.handle('rep_wait');
    // the second repair in a row: the empathy line (once a call) comes before it
    expect(keys(d.handle('rep_wait'))).toEqual(['empathy2', 'repWait']);
    const t = d.handle('rep_wait');
    expect(keys(t)[0]).toMatch(ACK);
    expect(keys(t)[1]).toBe('repWait');
    expect(t.listenMs).toBe(HOLD_MS);
  });

  it('works before the identity check too, without any policy detail', () => {
    const d = dlg();
    d.start();
    const t = d.handle('rep_wait');
    expect(keys(t)).toEqual(['repWait']);
    expect(keys(d.silence())).toEqual(['repWaitBack', 'backIdentity']);
    expect(keys(d.handle('me'))).toEqual(['confirmed']);
  });
});

describe('checking before an answer that ends the call', () => {
  const offer = (over: Partial<DialogueInput> = {}): ScriptDialogue => { const d = dlg(over); play(d, ['me', 'go']); return d; };

  it('not interested is checked once; "yes" closes it with the way back, thanks and good wishes', () => {
    const d = offer();
    const check = d.handle('notint');
    expect(keys(check)).toEqual(['confirmNotInt']);
    expect(check.say[0].text).toBe('Just to confirm, you don\'t want to renew this time?');
    expect(check.end).toBeUndefined();
    expect(ids(check)).toEqual(expect.arrayContaining(['right', 'no', 'notint', 'later', 'human', 'dnc', ...REPAIR_INTENTS]));
    // a plain "yes" here confirms the check: no answer that is itself a yes (renew) is on offer next to it
    expect(ids(check)).not.toContain('renew');
    expect(d.likely()).toEqual(['right', 'no']);
    const end = d.handle('right');
    expect(keys(end)).toEqual(['notIntClose']);
    expect(end.say[0].text).toBe('No problem at all. If you change your mind, just call us back on this number. Thank you for your time, and have a good day.');
    expect(end.end).toMatchObject({ outcome: 'not_interested' });
  });

  it('"not interested" again at the check closes too', () => {
    const d = offer();
    d.handle('notint');
    expect(d.handle('notint').end).toMatchObject({ outcome: 'not_interested' });
  });

  it('"no, that\'s not what I meant" goes back to the offer; a second "not interested" then closes without asking again', () => {
    const d = offer();
    d.handle('notint');
    const back = d.handle('no');
    expect(keys(back)[0]).toMatch(ACK);
    expect(keys(back).slice(1)).toEqual(['backOffer']);
    expect(ids(back)).toContain('renew');
    const end = d.handle('notint');
    expect(keys(end)).toEqual(['notIntClose']);
    expect(end.end).toMatchObject({ outcome: 'not_interested' });
  });

  it('a change of mind at the check is taken: "call me later then", "no, renew it", "no, call me later"', () => {
    const a = offer();
    a.handle('notint');
    expect(keys(a.handle('later'))).toEqual(['later1']);
    const r = offer();
    r.handle('notint');
    expect(keys(r.handle('no', { then: { id: 'renew' } }))).toEqual(['renew1', 'renew2']);
    const b = offer();
    b.handle('notint');
    expect(keys(b.handle('no', { then: { id: 'later' } }))).toEqual(['later1']);
    const c = offer();
    c.handle('notint');
    expect(keys(c.handle('no', { then: { id: 'later', data: { time: '17:00' } } }))[1]).toBe('laterConfirm');
  });

  it('"not interested, not interested" (said twice in one answer) closes without the check', () => {
    expect(offer().handle('notint', { then: { id: 'notint' } }).end).toMatchObject({ outcome: 'not_interested' });
  });

  it('is asked wherever not interested can be the answer: after the quotes, to the advisor, to the details', () => {
    for (const path of [['me', 'go', 'price', 'notint'], ['me', 'go', 'price', 'discount', 'no'], ['me', 'go', 'agent', 'no']]) {
      const d = dlg();
      const t = play(d, path);
      expect(keys(t), path.join(' > ')).toEqual(['confirmNotInt']);
      expect(d.handle('right').end).toMatchObject({ outcome: 'not_interested' });
    }
  });

  it('do not call is honoured at once, never checked', () => {
    const t = offer().handle('dnc');
    expect(keys(t)).toEqual(['dnc']);
    expect(t.end).toMatchObject({ outcome: 'do_not_call_requested' });
    const c = offer();
    c.handle('notint');
    expect(c.handle('dnc').end).toMatchObject({ outcome: 'do_not_call_requested' });
  });

  it('vehicle sold: checked only when understanding was not sure (below 0.8)', () => {
    expect(keys(offer().handle('sold'))).toEqual(['sold1']);
    expect(keys(offer().handle('sold', { confidence: 0.9 }))).toEqual(['sold1']);
    const d = offer();
    const check = d.handle('sold', { confidence: 0.6 });
    expect(keys(check)).toEqual(['confirmSold']);
    expect(check.say[0].text).toBe('Just to confirm, you\'ve sold this vehicle?');
    expect(keys(d.handle('right'))).toEqual(['sold1']);
    const n = offer();
    n.handle('sold', { confidence: 0.6 });
    expect(keys(n.handle('no')).slice(1)).toEqual(['backOffer']);
  });

  it('renewed elsewhere: checked only when not sure, and the insurer named with it is kept', () => {
    expect(keys(offer().handle('elsewhere', { confidence: 0.95 }))).toEqual(['else1']);
    const d = offer();
    const check = d.handle('elsewhere', { confidence: 0.55, then: { id: 'insA' } });
    expect(keys(check)).toEqual(['confirmElsewhere']);
    expect(keys(d.handle('elsewhere'))).toEqual(['else2']);
    expect(d.handle('expskip').end).toMatchObject({ outcome: 'already_renewed_elsewhere' });
    expect(d.result().elseIns).toBe('Insurer A');
  });

  it('a check is never the same line twice in a row: a question answered there comes back to it', () => {
    const d = offer();
    d.handle('notint');
    const t = d.handle('faq_link');
    expect(keys(t).slice(1)).toEqual(['faqLink', 'confirmNotInt']);
  });
});

describe('closings that say the next step', () => {
  it('a callback agreed: "I\'ll call you then, as agreed", thanks and good wishes', () => {
    const d = dlg();
    const t = play(d, ['me', 'go', 'later', 'slot0', 'right']);
    expect(keys(t)).toEqual(['laterCloseWarm']);
    expect(t.say[0].text).toBe('Thank you. I\'ll call you then, as agreed. Have a good day.');
    expect(t.end).toMatchObject({ outcome: 'callback_requested' });
  });
});

describe('the new lines in every language', () => {
  it('are in the line catalogue, at its end, and none tells a policy detail', () => {
    const all = Object.keys(LINES);
    expect(all.slice(-HUMAN_LINE_KEYS.length)).toEqual(HUMAN_LINE_KEYS);
    for (const k of HUMAN_LINE_KEYS) expect(LINES[k].detail, k).toBe(false);
  });

  it('have real wording in Hindi, Hinglish (spoken from Devanagari) and Tamil, and English elsewhere, all marked unreviewed', () => {
    for (const pack of listPacks()) {
      for (const k of HUMAN_LINE_KEYS) {
        expect(pack.meta.unreviewed, pack.meta.code + ' ' + k).toContain(k);
        if (['hi', 'hg', 'ta'].includes(pack.meta.code)) expect(pack.lines[k], pack.meta.code + ' ' + k).not.toBe(HUMAN_LINES_EN[k]);
        else expect(pack.lines[k]).toBe(HUMAN_LINES_EN[k]);
      }
      for (const k of HUMAN_REPLY_KEYS) expect(pack.meta.unreviewed, pack.meta.code + ' reply.' + k).toContain('reply.' + k);
    }
    const hg = getPack('hg');
    for (const k of HUMAN_LINE_KEYS) expect(hg.speech?.speakLines[k], k).toMatch(/[ऀ-ॿ]/);
    for (const k of HUMAN_LINE_KEYS) expect(getPack('hi').lines[k], k).toMatch(/[ऀ-ॿ]/);
    for (const k of HUMAN_LINE_KEYS) expect(getPack('ta').lines[k], k).toMatch(/[஀-௿]/);
  });

  it('leaves the recorded English lines as they were', () => {
    const en = getPack('en').lines;
    expect(en.notInt).toBe('Understood. Thank you for your time. Goodbye.');
    expect(en.laterClose).toBe('Thank you. Talk to you then.');
    expect(en.dnc).toBe('Of course. I\'ve noted your request. Sorry for the trouble. Goodbye.');
  });

  for (const lang of ['hi', 'hg', 'ta']) {
    it('a whole repaired and confirmed call in ' + lang + ': every line in the language, no guardrail broken', () => {
      const d = dlg({ lang });
      play(d, ['me', 'go', 'rep_hello', 'rep_repeat', 'rep_wait']);
      d.silence();
      play2(d, ['rep_slow', 'rep_confused', 'rep_notlistening', 'notint', 'no', 'notint']);
      const lines = d.transcript().filter(x => x.who === 'agent');
      for (const l of lines) expect(l.lang, l.key).toBe(lang);
      expect(lines.map(l => l.key)).toEqual(expect.arrayContaining(['repHello', 'empathy2', 'repWait', 'repWaitBack', 'repSlow', 'repConfused', 'repSorry', 'confirmNotInt', 'notIntClose']));
      expect(d.result().outcome).toBe('not_interested');
      expect(d.flags().breaches).toEqual([]);
    });
  }
});

function play2(d: ScriptDialogue, path: string[]): void { for (const id of path) d.handle(id); }
