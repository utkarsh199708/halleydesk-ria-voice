/* Following the customer into another language: the switched line, and whole calls in Hindi and Hinglish. */
import { describe, expect, it } from 'vitest';
import type { Turn } from '../kernel.js';
import { defaultRules, type DialogueInput, type Policy } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { getPack } from '../langs/index.js';
import { walkDialogue } from '../testing/walk.js';
import { createDialogue, type ScriptDialogue, type SwitchingDialogue } from './index.js';

const now = istMoment('2026-11-22', 10 * 60 + 30); // Sunday 10:30 AM India time
const rules = defaultRules();
const policies = samplePolicies(now);
const P = (no: string): Policy => policies.find(p => p.no === no)!;

function inp(over: Partial<DialogueInput> = {}): DialogueInput {
  return {
    policy: P('HD-MOT-2026-00101'), rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi', 'hg', 'ta'], checks: { dnc: true, window: true }, ...over,
  };
}
const dlg = (over: Partial<DialogueInput> = {}): ScriptDialogue => createDialogue(inp(over)) as ScriptDialogue;
const keys = (t: Turn): string[] => t.say.map(l => l.key);
const LEFTOVER = /\{\{|\}\}|\[\[|\]\]|undefined|NaN/;

describe('the switched line', () => {
  it('opens the next turn once, in the new language, when the customer spoke another language', () => {
    const d = dlg();
    d.start(); d.handle('me');
    expect(d.setLang('hg', 'spoke')).toBe(true);
    const t = d.handle('go');
    expect(keys(t)).toEqual(['switched', 'offer1', 'offer2']);
    expect(t.say.every(l => l.lang === 'hg')).toBe(true);
    expect(t.say[0]).toMatchObject({ text: 'Haan ji, bilkul, Hindi mein baat karte hain.', personal: false });
    expect(t.say[1].text).toBe('Aapka sedan insurance Insurer B ke saath hai, aur yeh 6 din mein khatam ho raha hai. Gaadi ka number 6924 pe end hota hai.');
    expect(keys(d.handle('renew'))).toEqual(['renew1', 'renew2']);
    expect(d.flags().breaches).toEqual([]);
  });

  it('is said in each language as that pack words it', () => {
    for (const [lang, text] of [['hi', 'जी, बिल्कुल, हिन्दी में बात करते हैं।'], ['ta', 'சரி, தமிழிலேயே பேசலாம்.']] as const) {
      const d = dlg(); d.start(); d.handle('me');
      d.setLang(lang, 'spoke');
      expect(d.handle('go').say[0]).toMatchObject({ key: 'switched', lang, text });
    }
    const back = dlg({ lang: 'hg' }); back.start(); back.handle('me');
    back.setLang('en', 'asked');
    expect(back.handle('go').say[0]).toMatchObject({ key: 'switched', lang: 'en', text: 'Sure, let\'s continue in English.' });
  });

  it('follows an "asked" switch made by the call session, then the language intent, with one bridge', () => {
    const d = dlg();
    d.start(); d.handle('me');
    const before = d.handle('go');
    expect(before.expect.map(o => o.id)).toContain('lang:hi');
    expect(d.setLang('hi', 'asked')).toBe(true);
    const t = d.handle('lang:hi');
    expect(keys(t)).toEqual(['switched', 'offer1', 'offer2']);
    expect(t.say[0].text).toBe('जी, बिल्कुल, हिन्दी में बात करते हैं।');
  });

  it('is not said when the language changes without a reason, or does not change at all', () => {
    const d = dlg(); d.start(); d.handle('me');
    d.setLang('hg');
    expect(keys(d.handle('go'))).toEqual(['offer1', 'offer2']);
    const same = dlg(); same.start(); same.handle('me');
    same.setLang('en', 'spoke');
    expect(keys(same.handle('go'))).toEqual(['offer1', 'offer2']);
    const refused = dlg({ langs: ['en'] }); refused.start(); refused.handle('me');
    expect(refused.setLang('hg', 'spoke')).toBe(false);
    expect(keys(refused.handle('go'))).toEqual(['offer1', 'offer2']);
  });

  it('never comes before the AI disclosure and the recording notice', () => {
    // a switch before the call starts: the call simply opens in that language
    const early = dlg();
    early.setLang('hg', 'spoke');
    const t0 = early.start();
    expect(keys(t0)).toEqual(['open1', 'open2']);
    expect(t0.say[0].text).toBe('Namaste, main Ria, ek AI assistant, SSG Insurance Brokers ki taraf se bol rahi hoon.');
    expect(keys(early.handle('me'))).toEqual(['confirmed']);
    // asking for another language at the opening repeats the opening in it, disclosure first
    const asked = dlg(); asked.start();
    asked.setLang('hi', 'asked');
    expect(keys(asked.handle('lang:hi'))).toEqual(['open1', 'open2']);
    expect(keys(asked.handle('me'))).toEqual(['confirmed']);
    const direct = dlg(); direct.start();
    expect(keys(direct.handle('lang:hg'))).toEqual(['open1', 'open2']);
    // after the opening it may come at the identity point
    const later = dlg(); later.start();
    later.setLang('hg', 'spoke');
    expect(keys(later.handle('me'))).toEqual(['switched', 'confirmed']);
    for (const d of [early, asked, direct, later]) expect(d.flags().breaches).toEqual([]);
  });

  it('is left out of a closing turn, so Ria goes straight to goodbye', () => {
    const d = dlg(); d.start(); d.handle('me'); d.handle('go');
    d.setLang('hg', 'spoke');
    const t = d.handle('dnc');
    expect(keys(t)).toEqual(['dnc']);
    expect(t.say[0].text).toBe('Ji, bilkul. Maine aapki request note kar li hai. Pareshani ke liye sorry. Namaste.');
    expect(t.end?.outcome).toBe('do_not_call_requested');
    const h = dlg(); h.start(); h.handle('me');
    h.setLang('hi', 'spoke');
    expect(keys(h.handle('human'))).toEqual(['human1']);
  });

  it('comes before "say that again" and "are you there?" too', () => {
    const d = dlg(); d.start(); d.handle('me');
    d.setLang('hg', 'spoke');
    expect(keys(d.unclear('kya bola aapne'))).toEqual(['switched', 'rephraseYesNo']);
    const s = dlg(); s.start(); s.handle('me');
    s.setLang('hi', 'spoke');
    expect(keys(s.silence())).toEqual(['switched', 'silence1']);
  });

  it('two switches before Ria speaks give one bridge, in the last language', () => {
    const d = dlg(); d.start(); d.handle('me');
    d.setLang('hi', 'spoke'); d.setLang('hg', 'spoke');
    const t = d.handle('go');
    expect(keys(t).filter(k => k === 'switched')).toHaveLength(1);
    expect(t.say[0].lang).toBe('hg');
    expect(d.result).toThrow();
  });

  it('is not used up by peek() or likely(), which show it as it will be said', () => {
    const d = dlg(); d.start(); d.handle('me');
    (d as SwitchingDialogue).setLang('hg', 'spoke');
    const log = JSON.stringify(d.transcript());
    expect(d.peek('go').map(l => l.key)).toEqual(['switched', 'offer1', 'offer2']);
    expect(d.peek('busy').map(l => l.key)).toEqual(['switched', 'later1']);
    expect(d.likely()).toEqual(['go', 'busy']);
    expect(JSON.stringify(d.transcript())).toBe(log);
    const t = d.handle('go');
    expect(keys(t)).toEqual(['switched', 'offer1', 'offer2']);
    // the replica a later peek builds replays the switch with its reason and says no second bridge
    expect(d.peek('renew').map(l => l.key)).toEqual(['renew1', 'renew2']);
  });

  it('is left out of the English rendering the understanding layer reads', () => {
    const d = dlg(); d.start(); d.handle('me');
    d.setLang('hi', 'spoke');
    d.handle('go');
    expect(d.englishLines().map(l => l.key)).toEqual(['offer1', 'offer2']);
  });

  it('is written to the transcript in the new language', () => {
    const d = dlg(); d.start(); d.handle('me');
    d.setLang('hg', 'spoke');
    d.handle('go');
    const agent = d.transcript().filter(x => x.who === 'agent');
    expect(agent.map(x => x.key)).toEqual(['open1', 'open2', 'confirmed', 'switched', 'offer1', 'offer2']);
    expect(agent[3]).toMatchObject({ lang: 'hg', text: 'Haan ji, bilkul, Hindi mein baat karte hain.' });
    expect(d.transcript().some(x => x.text === 'Language changed to Hinglish')).toBe(true);
  });
});

describe('whole calls in Hindi and Hinglish', () => {
  it('renews in Hinglish from the first word to goodbye', () => {
    const d = dlg({ lang: 'hg', policy: P('HD-MOT-2026-00102') });
    const said: string[] = [];
    let t = d.start(); said.push(...t.say.map(l => l.text));
    expect(d.says('me')).toBe('Haan ji, main hi hoon.');
    for (const id of ['me', 'go', 'renew', 'wa']) { t = d.handle(id); said.push(...t.say.map(l => l.text)); }
    expect(t.end?.outcome).toBe('renewal_agreed');
    expect(said).toEqual([
      'Namaste, main Ria, ek AI assistant, SSG Insurance Brokers ki taraf se bol rahi hoon.',
      'Yeh call record ho sakti hai. Kya meri baat Priya Devi ji se ho rahi hai?',
      'Thank you ji. Main aapki gaadi ke insurance renewal ke baare mein call kar rahi hoon. Abhi ek minute baat ho sakti hai?',
      'Aapka sedan insurance Insurer B ke saath hai, aur yeh 3 din mein khatam ho raha hai. Gaadi ka number 2291 pe end hota hai.',
      expect.stringMatching(/^Renewal premium ₹16,600 hai\. (Aur aapka \d+ percent no-claim bonus is premium mein bana rahega\. )?Toh kya renew kar dein\?$/),
      'Badhiya. Main isi number ke WhatsApp pe ek secure payment link bhej deti hoon.',
      'Ek zaroori baat, please is call pe card details, OTP ya password mat batayiye. WhatsApp pe bhej doon, ya SMS pe?',
      'Ho gaya. Bas ek minute mein link aa jayega. Thank you, aapka din achha rahe.',
    ]);
    expect(d.result()).toMatchObject({ lang: 'hg', langsUsed: ['hg'], channel: expect.any(String) });
    expect(d.flags()).toMatchObject({ ai: true, rec: true, id: true, breaches: [] });
  });

  it('says callback times the Hinglish way', () => {
    const d = dlg({ lang: 'hg' });
    d.start(); d.handle('me'); d.handle('busy');
    expect(d.handle('time', { time: '16:30' }).say[0].text).toBe('Toh main aapko aaj shaam saadhe 4 baje call karungi. Theek hai?');
    expect(d.says('right')).toBe('Haan, sahi hai.');
    expect(d.handle('right').say[0].text).toBe('Thank you ji. Toh jaisa tay hua, main tab call karungi. Aapka din achha rahe.');
  });

  for (const lang of ['hi', 'hg']) {
    it('in ' + lang + ', every branch completes, every line is filled and no guardrail is broken', () => {
      let ended = 0;
      const paths = walkDialogue(inp({ lang, policy: P('HD-MOT-2026-00102') }), (t, d) => {
        for (const l of t.say) {
          expect(l.text, l.key).not.toMatch(LEFTOVER);
          expect(l.speak.length).toBeGreaterThan(0);
          expect(l.lang).toBe(lang);
        }
        for (const o of t.expect) if (!o.id.startsWith('lang:')) expect(d.says(o.id), o.id).not.toMatch(LEFTOVER);
        expect(d.flags().breaches).toEqual([]);
        if (t.end) { ended++; expect(d.result().lang).toBe(lang); }
      }, { maxDepth: 10 });
      expect(paths).toBeGreaterThan(40);
      expect(ended).toBeGreaterThan(20);
      const v = dlg({ lang });
      const vm = v.voicemail();
      expect(vm.say[0].text).not.toMatch(LEFTOVER);
      expect(vm.say[0].text).toContain('AI');
    });
  }

  it('switches from English to Hinglish mid-call and finishes the renewal there', () => {
    const d = dlg();
    d.start(); d.handle('me');
    d.setLang('hg', 'spoke');
    const offer = d.handle('go');
    expect(keys(offer)).toEqual(['switched', 'offer1', 'offer2']);
    expect(d.says('renew')).toBe('Haan ji, renew kar do.');
    d.handle('renew');
    const end = d.handle('wa');
    expect(end.say[0].text).toBe(getPack('hg').lines.linkDone);
    expect(d.result()).toMatchObject({ outcome: 'renewal_agreed', lang: 'hg', langsUsed: ['en', 'hg'] });
  });
});
