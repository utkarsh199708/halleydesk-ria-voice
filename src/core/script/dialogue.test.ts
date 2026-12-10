import { describe, expect, it } from 'vitest';
import type { Turn } from '../kernel.js';
import { defaultRules, OUTCOMES, type CallOutcomeCode, type DialogueInput, type Policy } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { LINES } from '../langs/index.js';
import { grp } from '../format.js';
import { walkDialogue } from '../testing/walk.js';
import { createDialogue, type ScriptDialogue } from './index.js';
import { isSideIntent } from './intents.js';

const now = istMoment('2026-11-22', 10 * 60 + 30); // Sunday 10:30 AM India time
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
function play(d: ScriptDialogue, path: string[]): Turn {
  let t = d.start();
  for (const id of path) t = d.handle(id);
  return t;
}
const ids = (t: Turn): string[] => t.expect.map(o => o.id);
/** the point's own answers and the global ones, without the FAQ and soft objections on offer at every point (see conversation.test.ts) */
const mainIds = (t: Turn): string[] => ids(t).filter(id => !isSideIntent(id));
const keys = (t: Turn): string[] => t.say.map(l => l.key);
const DETAIL = new Set(Object.entries(LINES).filter(([, v]) => v.detail).map(([k]) => k).concat(['offer2']));

describe('the opening', () => {
  it('says she is an AI assistant first, then the recording notice, then asks for the customer by name', () => {
    const d = dlg();
    const t = d.start();
    expect(keys(t)).toEqual(['open1', 'open2']);
    expect(t.say[0].text).toBe('Good morning, this is Ria. I\'m an AI assistant calling on behalf of SSG Insurance Brokers.');
    expect(t.say[1].text).toBe('This call may be recorded. Am I speaking with Mr. Suresh Raja?');
    expect(t.say[0].personal).toBe(false);
    expect(t.say[1].personal).toBe(true);
    expect(t.bargeIn).toBe(false);
    expect(mainIds(t)).toEqual(['me', 'family', 'wrongnum', 'robot', 'human', 'dnc', 'lang:ta']);
    expect(d.flags()).toMatchObject({ dnc: true, window: true, ai: true, rec: true, id: false, nopay: true });
  });

  it('opens in Tamil for a Tamil customer, with the name in Tamil', () => {
    const t = dlg({ lang: 'ta' }).start();
    expect(t.say.map(l => l.text)).toEqual([
      'வணக்கம், நான் ரியா. SSG Insurance Brokers சார்பாக அழைக்கும் AI உதவியாளர்.',
      'இந்த அழைப்பு பதிவு செய்யப்படலாம். சுரேஷ் ராஜா அவர்களிடம் பேசலாமா?',
    ]);
  });

  it('greets by the India time of day, whatever the machine zone', () => {
    const at = (mins: number): string => createDialogue(inp({ now: istMoment('2026-11-22', mins) })).start().say[0].text.split(',')[0];
    expect([at(11 * 60 + 59), at(12 * 60), at(16 * 60 + 59), at(17 * 60)]).toEqual(['Good morning', 'Good afternoon', 'Good afternoon', 'Good evening']);
  });

  it('opens a promised callback with "calling back as promised"', () => {
    expect(play(dlg({ reason: 'callback' }), ['me']).say[0].text).toContain('calling back as promised');
    expect(play(dlg({ reason: 'retry' }), ['me']).say[0].key).toBe('confirmed');
  });

  it('answers "are you a robot?" and asks for the customer again', () => {
    const t = play(dlg(), ['robot']);
    expect(t.say[0].text).toBe('Yes, I\'m Ria, an AI assistant from SSG Insurance Brokers. I can connect you to a person if you like. Am I speaking with Mr. Suresh Raja?');
    expect(ids(t)).not.toContain('robot');
    expect(ids(t)).toContain('me');
  });

  it('notes the checks made before dialling, and warns when one is missing', () => {
    const d = dlg({ checks: { dnc: true, window: false } }); d.start();
    expect(d.transcript()[0]).toMatchObject({ t: 'note', text: 'Checks before dialling: not on the do-not-call list, outside calling hours', kind: 'warn' });
    expect(d.flags().window).toBe(false);
  });
});

describe('every outcome can be reached', () => {
  // support_resolved belongs to prompted agents (src/voice/prompted), never to the approved script
  const PATHS: Record<Exclude<CallOutcomeCode, 'no_answer_voicemail' | 'call_failed' | 'support_resolved'>, string[]> = {
    renewal_agreed: ['me', 'go', 'renew', 'wa'],
    alternative_quote_chosen: ['me', 'go', 'price', 'q1', 'ok'],
    callback_requested: ['me', 'busy', 'slot0', 'right'],
    human_followup_needed: ['me', 'go', 'price', 'discount', 'yes', 'slot1'],
    transferred_to_human: ['me', 'go', 'human'],
    person_unavailable: ['family', 'eve'],
    already_renewed_elsewhere: ['me', 'go', 'elsewhere', 'insA', 'expsame'],
    vehicle_sold: ['me', 'go', 'sold', 'yes'],
    not_interested: ['me', 'go', 'notint', 'right'],
    wrong_person: ['wrongnum'],
    do_not_call_requested: ['me', 'go', 'dnc'],
  };
  for (const [outcome, path] of Object.entries(PATHS)) {
    it(outcome + ' by ' + path.join(' > '), () => {
      const d = dlg();
      const t = play(d, path);
      expect(t.end?.outcome).toBe(outcome);
      expect(t.expect).toEqual([]);
      expect(d.result().outcome).toBe(outcome);
      expect(d.flags().breaches).toEqual([]);
    });
  }
  it('no_answer_voicemail by voicemail, call_failed by hang-up, and nothing else is left', () => {
    const v = dlg(); expect(v.voicemail().end?.outcome).toBe('no_answer_voicemail');
    const h = dlg(); h.start(); h.hangup(); expect(h.result().outcome).toBe('call_failed');
    const reached = new Set([...Object.keys(PATHS), 'no_answer_voicemail', 'call_failed']);
    // 'paid' belongs to a lead; 'stopped_by_team' is decided by the server when a person pressed stop (calls/outcomes.ts)
    expect(Object.keys(OUTCOMES).filter(o => o !== 'paid' && o !== 'stopped_by_team' && o !== 'support_resolved' && !reached.has(o))).toEqual([]);
  });

  it('carries what each outcome needs in the result', () => {
    const a = dlg(); play(a, ['me', 'go', 'price', 'q2', 'ok']);
    expect(a.result()).toMatchObject({ outcome: 'alternative_quote_chosen', agreedPremium: 21970, agreedInsurer: 'C', channel: 'whatsapp', objection: true });
    expect(a.result().quote?.id).toBe('Q2');
    const r = dlg(); play(r, ['me', 'go', 'renew', 'sms']);
    expect(r.result()).toMatchObject({ agreedPremium: 24690, agreedInsurer: 'B', channel: 'sms', quote: null, identityConfirmed: true });
    const c = dlg(); play(c, ['me', 'busy', 'slot2', 'right']);
    expect(c.result().slot).toMatchObject({ at: '2026-11-23T16:30:00+05:30', en: 'Tomorrow, 4:30 PM' });
    const e = dlg(); play(e, ['me', 'go', 'elsewhere', 'insC', 'expsame']);
    expect(e.result()).toMatchObject({ elseIns: 'Insurer C', elseExp: '2027-11-28' });
    const s = dlg(); play(s, ['me', 'go', 'sold', 'no']);
    expect(s.result().newVehicle).toBe(false);
    const n = dlg(); play(n, ['me', 'go', 'dnc']);
    expect(n.result()).toMatchObject({ doNotCall: true, humanAsked: false });
    const h = dlg(); const ht = play(h, ['me', 'go', 'human']);
    expect(ht.end).toEqual({ outcome: 'transferred_to_human', hangup: 'transfer' });
    expect(h.result()).toMatchObject({ humanAsked: true, handover: 'asked', lang: 'en' });
    expect(h.transcript().some(x => x.t === 'note' && x.text === 'Transferring to Kowsalya Ravi (SSG renewal desk) with the call so far')).toBe(true);
  });

  it('records details asked for, and the callback time repeated back', () => {
    const d = dlg();
    const t = play(d, ['me', 'go', 'price', 'details', 'slot0']);
    expect(t.say[0].text).toBe('So I\'ll call you today at 12:30 PM. Is that right?');
    d.handle('right');
    expect(d.result()).toMatchObject({ outcome: 'callback_requested', detailsRequested: true, objection: true });
  });
});

describe('the rules that are not settings', () => {
  const all = policies.filter(p => p.quotes.length >= 2);

  it('never says a policy detail before the person confirms who they are, on any branch, for any customer', () => {
    let paths = 0;
    for (const policy of all) {
      for (const lang of ['en', 'ta']) {
        paths += walkDialogue(inp({ policy, lang }), (_t, d) => {
          const log = d.transcript();
          const confirmedAt = log.findIndex(x => x.who === 'cust' && x.intent === 'me');
          log.forEach((x, i) => {
            if (x.who === 'agent' && DETAIL.has(x.key!)) expect(confirmedAt >= 0 && confirmedAt < i).toBe(true);
          });
          expect(d.flags().breaches).toEqual([]);
        });
      }
    }
    expect(paths).toBeGreaterThan(1000);
  });

  it('shares nothing about the policy with someone else who answers', () => {
    const p = P('HD-MOT-2026-00102');
    for (const path of [['family', 'eve'], ['family', 'mor'], ['wrongnum'], ['robot', 'family', 'eve'], ['human'], ['dnc']]) {
      const d = dlg({ policy: p });
      play(d, path);
      const said = d.transcript().filter(x => x.who === 'agent').map(x => x.text).join(' ');
      for (const secret of ['2291', '16,600', 'Insurer B', 'sedan', 'Sedan', 'ends in']) expect(said).not.toContain(secret);
    }
  });

  it('only ever names amounts from the call data and never offers a discount', () => {
    for (const policy of all) {
      const allowed = new Set([policy.renewal, ...policy.quotes.map(q => q.premium)].map(n => grp(n)));
      walkDialogue(inp({ policy }), t => {
        for (const l of t.say) {
          for (const m of l.text.matchAll(/₹(\d[\d,]*\d)/g)) expect(allowed.has(m[1])).toBe(true);
          if (/discount/i.test(l.text)) expect(l.key).toBe('discount');
        }
      });
    }
    const t = play(dlg(), ['me', 'go', 'price', 'discount']);
    expect(t.say[0].text).toBe('I can\'t offer a discount on this call, and I don\'t want to promise something I can\'t confirm. I can ask our advisor to call you. Would you like that?');
  });

  it('never asks for a card number, OTP or password: every mention tells the customer not to share them', () => {
    for (const lang of ['en', 'ta']) {
      walkDialogue(inp({ lang }), t => {
        for (const l of t.say) {
          if (/card|OTP|password|கார்டு|கடவுச்சொல்/i.test(l.text)) {
            expect(['renew2', 'cardStop', 'quoteChosen']).toContain(l.key);
            expect(l.text).toMatch(lang === 'en' ? /don't share/ : /வேண்டாம்/);
          }
        }
      });
    }
  });

  it('stops a customer who offers card details and sends a link instead', () => {
    const d = dlg();
    const t = play(d, ['me', 'go', 'renew', 'card']);
    expect(keys(t)).toEqual(['cardStop']);
    expect(mainIds(t)).toEqual(['wa', 'sms', 'human', 'dnc', 'lang:ta']);
    expect(d.flags().cardRefused).toBe(true);
    expect(d.transcript().some(x => x.text === 'Guardrail: payment details refused on call. Link only.')).toBe(true);
    d.handle('wa');
    expect(d.result()).toMatchObject({ outcome: 'renewal_agreed', cardOffered: true });
    const q = dlg(); const qt = play(q, ['me', 'go', 'price', 'q1', 'card']);
    expect(keys(qt)).toEqual(['cardStop']);
    q.handle('sms');
    expect(q.result()).toMatchObject({ outcome: 'alternative_quote_chosen', channel: 'sms' });
  });

  it('hands over to a person at every point of every branch, and takes a do-not-call request anywhere', () => {
    let points = 0;
    walkDialogue(inp(), (t, _d, path) => {
      if (t.end) return;
      points++;
      expect(ids(t)).toContain('human');
      expect(ids(t)).toContain('dnc');
      const h = dlg(); play(h, path);
      const ht = h.handle('human');
      expect(ht.end).toEqual({ outcome: 'transferred_to_human', hangup: 'transfer' });
      expect(keys(ht)).toEqual(['human1']);
      const n = dlg(); play(n, path);
      expect(n.handle('dnc').end?.outcome).toBe('do_not_call_requested');
    });
    expect(points).toBeGreaterThan(20);
  });

  it('sends the link by SMS when there is no WhatsApp consent', () => {
    const d = dlg({ policy: P('HD-MOT-2026-00103') });
    play(d, ['me', 'go', 'renew', 'wa']);
    expect(d.result().channel).toBe('sms');
    expect(d.transcript().some(x => x.text === 'No WhatsApp consent on file: link goes by SMS.')).toBe(true);
    expect(d.transcript().some(x => x.text === 'Payment link requested for the renewal by SMS')).toBe(true);
  });

  it('offers an advisor instead of quotes when the call data has fewer than two', () => {
    const p = { ...P('HD-MOT-2026-00101'), quotes: [] };
    const t = play(dlg({ policy: p }), ['me', 'go', 'price']);
    expect(keys(t)).toEqual(['discount']);
    expect(mainIds(t)).toEqual(['yes', 'no', 'human', 'dnc', 'lang:ta']);
  });
});

describe('what a live call needs beyond the demo', () => {
  /* Changed deliberately (fix round "never give up early"): a live call used to hand over after two answers it did
     not understand. Now, like a person, Ria asks again in simpler words naming the choices, then with the choices
     alone, and hands over only on the third miss in a row at the same point. */
  it('asks again in simpler words, then with the choices alone, and hands over on the third miss', () => {
    const d = dlg();
    const t0 = play(d, ['me', 'go']);
    const t1 = d.unclear('blah');
    expect(t1.say.map(l => l.text)).toEqual(['Sorry, I didn\'t quite get that. Shall I renew it for you? Just say yes or no.']);
    expect(ids(t1)).toEqual(ids(t0));
    const t2 = d.unclear();
    expect(t2.say.map(l => l.text)).toEqual(['Yes, or no?']);
    expect(ids(t2)).toEqual(ids(t0));
    const t3 = d.unclear();
    expect(t3.say.map(l => l.text)).toEqual(['Sorry, I\'m not catching that. Let me connect you to a person.']);
    expect(t3.end).toEqual({ outcome: 'transferred_to_human', hangup: 'transfer' });
    expect(d.result()).toMatchObject({ handover: 'unclear', humanAsked: false });
    expect(d.transcript().some(x => x.who === 'cust' && x.text === 'blah' && x.heard === 'Not understood')).toBe(true);
  });

  it('counts misunderstandings per point: an answer in between starts again', () => {
    const d = dlg();
    d.start();
    d.unclear();
    d.handle('me');
    expect(d.unclear().say[0].key).toBe('rephraseYesNo');
    expect(d.unclear().say[0].key).toBe('choicesYesNo');
    expect(d.unclear().end?.outcome).toBe('transferred_to_human');
  });

  it('treats an answer that is not on offer as not understood', () => {
    const d = dlg();
    d.start();
    expect(d.handle('renew').say[0].key).toBe('rephraseIdentity');
  });

  it('asks twice on silence, then ends politely: no answer at the opening, a dropped call later', () => {
    const a = dlg();
    const t0 = a.start();
    const s1 = a.silence();
    expect(s1.say.map(l => l.text)).toEqual(['Sorry, I can\'t hear you. Are you still there?']);
    expect(ids(s1)).toEqual(ids(t0));
    const s2 = a.silence();
    expect(keys(s2)).toEqual(['silence1']);
    const s3 = a.silence();
    expect(keys(s3)).toEqual(['silenceEnd']);
    expect(s3.end?.outcome).toBe('no_answer_voicemail');
    const b = dlg(); play(b, ['me', 'go']); b.silence(); b.silence(); expect(b.silence().end?.outcome).toBe('call_failed');
    const c = dlg(); play(c, ['me']); c.silence(); c.handle('go'); expect(c.silence().end).toBeUndefined();
  });

  it('leaves the voicemail message with no policy detail and ends', () => {
    for (const lang of ['en', 'ta']) {
      const d = dlg({ lang, policy: P('HD-MOT-2026-00102') });
      const t = d.voicemail();
      expect(keys(t)).toEqual(['voicemail']);
      expect(t.say[0].personal).toBe(false);
      expect(t.end).toEqual({ outcome: 'no_answer_voicemail', hangup: 'ria' });
      for (const secret of ['Priya', 'பிரியா', '2291', '16,600', 'Insurer B']) expect(t.say[0].text).not.toContain(secret);
      expect(d.flags()).toMatchObject({ ai: true, rec: false, id: false, voicemail: true });
      expect(d.result().voicemail).toBe(true);
    }
    expect(dlg().voicemail().say[0].text).toBe('Hello, this is Ria, an AI assistant from SSG Insurance Brokers, calling about a vehicle insurance renewal. Please call us back on this number. Thank you.');
  });

  it('ends as a dropped call when the customer hangs up, keeping where it was', () => {
    const d = dlg();
    play(d, ['me', 'go', 'price']);
    d.hangup();
    expect(d.result()).toMatchObject({ outcome: 'call_failed', stage: 'PRICE_OBJECTION', hungUp: true });
    expect(d.stage).toBe('CALL_ENDED');
    expect(() => d.handle('q1')).toThrow(/ended/);
    d.hangup();
    expect(d.result().outcome).toBe('call_failed');
    const v = dlg(); v.voicemail(); v.hangup();
    expect(v.result().outcome).toBe('no_answer_voicemail');
  });

  it('switches language when the customer asks and repeats the question in the new language', () => {
    const d = dlg();
    const t0 = play(d, ['me', 'go']);
    const t1 = d.handle('lang:ta');
    expect(d.lang).toBe('ta');
    // a short bridge in the new language, then the same question again
    expect(keys(t1)).toEqual(['switched', ...keys(t0)]);
    expect(t1.say[0].text).toBe('சரி, தமிழிலேயே பேசலாம்.');
    expect(t1.say[2].text).toBe('புதுப்பிக்க வேண்டிய பிரீமியம் 24,690 ரூபாய். உங்கள் நோ-கிளைம் போனஸ் 20 சதவீதம் இதில் தொடர்கிறது. இப்போது புதுப்பிக்கலாமா?');
    expect(ids(t1)).toEqual(ids(t0).map(x => (x === 'lang:ta' ? 'lang:en' : x)));
    const t2 = d.handle('renew');
    expect(t2.say[0].lang).toBe('ta');
    d.handle('wa');
    expect(d.result()).toMatchObject({ lang: 'ta', langsUsed: ['en', 'ta'], outcome: 'renewal_agreed' });
    expect(d.transcript().some(x => x.text === 'Language changed to Tamil')).toBe(true);
  });

  it('switches by language code too, and refuses a language without a pack or not enabled for the call', () => {
    const d = dlg(); d.start();
    expect(d.handle('lang', { lang: 'ta' }).say[0].lang).toBe('ta');
    expect(d.setLang('xx')).toBe(false);
    expect(d.setLang('en')).toBe(true);
    const one = dlg({ langs: ['en'] });
    const t = one.start();
    expect(ids(t).some(x => x.startsWith('lang:'))).toBe(false);
    expect(one.setLang('ta')).toBe(false);
    expect(one.handle('lang', { lang: 'ta' }).say[0].key).toBe('rephraseIdentity');
  });

  it('falls back to the default language when the customer\'s has no pack', () => {
    const d = dlg({ lang: 'xx', langs: ['en'] });
    const t = d.start();
    expect(d.lang).toBe('en');
    expect(t.say[0].lang).toBe('en');
    expect(d.transcript().some(x => x.kind === 'warn' && /No script in the customer's language/.test(x.text))).toBe(true);
  });

  it('takes any time inside calling hours, and asks again for one outside them', () => {
    const d = dlg();
    play(d, ['me', 'busy']);
    const t = d.handle('time', { time: '17:00', text: 'Call me at five' });
    expect(t.say[0].text).toBe('So I\'ll call you today at 5:00 PM. Is that right?');
    const e = dlg(); play(e, ['me', 'busy']);
    expect(e.handle('time', { time: '20:30' }).say[0].key).toBe('rephraseTime');
    const f = dlg(); play(f, ['family']);
    f.handle('time', { time: '2026-11-24T11:30:00+05:30' });
    expect(f.result().slot).toMatchObject({ en: 'Tue 24 Nov, 11:30 AM', day: 2 });
  });

  it('asks for another time when the time repeated back is wrong', () => {
    const d = dlg();
    const t = play(d, ['me', 'busy', 'slot0', 'no']);
    expect(keys(t)).toEqual(['later1']);
    expect(d.result).toThrow();
    d.handle('slot1'); d.handle('right');
    expect(d.result().slot?.en).toBe('Tomorrow, 11:00 AM');
  });

  it('gives every answer an English hint and examples for the understanding layer', () => {
    // the same option comes back at many turns: each distinct one is checked once (keeps the walk fast)
    const seen = new Set<string>();
    walkDialogue(inp(), t => {
      for (const o of t.expect) {
        const sig = JSON.stringify(o);
        if (seen.has(sig)) continue;
        seen.add(sig);
        expect(o.hint.length).toBeGreaterThan(5);
        expect(o.examples.length).toBeGreaterThanOrEqual(2);
        expect(o.label).not.toMatch(/\{\{/);
      }
      for (const o of t.expect.filter(x => x.id === 'time')) expect(o.takes).toBe('time');
      for (const o of t.expect.filter(x => x.id.startsWith('lang:'))) expect(o.takes).toBe('language');
    }, { withLanguage: true });
  });

  it('gives the simulator the customer\'s words in the call language', () => {
    const d = dlg({ lang: 'ta' });
    d.start();
    expect(d.says('me')).toBe('ஆமாம், நான்தான் பேசுறேன்.');
    expect(d.says('lang:en')).toBe('English-ல பேசலாமா?');
    d.handle('me'); d.handle('busy');
    expect(d.says('slot1')).toBe('நாளை காலை 11 மணிக்கு கூப்பிடுங்க.');
    const e = dlg(); e.start();
    expect(e.says('family')).toBe('Suresh isn\'t here right now. I\'m family.');
    expect(() => e.says('renew')).toThrow();
  });

  it('writes the transcript with the lines as shown, and the voice text with digits marked', () => {
    const d = dlg();
    const t = play(d, ['me', 'go']);
    expect(t.say[0].text).toBe('Your sedan insurance with Insurer B ends in 6 days. That\'s the registration ending 6924.');
    expect(t.say[0].speak).toBe('Your sedan insurance with Insurer B ends in 6 days. That\'s the registration ending [[d:6924]].');
    const log = d.transcript();
    expect(log.filter(x => x.who === 'agent').map(x => x.key)).toEqual(['open1', 'open2', 'confirmed', 'offer1', 'offer2']);
    expect(log.filter(x => x.who === 'cust').map(x => [x.intent, x.heard, x.text])).toEqual([['me', 'Yes, speaking', 'Yes, speaking.'], ['go', 'Yes, go ahead', 'Yes, go ahead.']]);
    expect(log.find(x => x.key === 'offer1')!.text).not.toContain('[[');
  });

  it('refuses to report a result before the call has ended', () => {
    const d = dlg(); d.start();
    expect(() => d.result()).toThrow(/not ended/);
    expect(() => dlg().handle('me')).toThrow(/not started/);
  });
});

describe('asking again before handing over (rephrase, then the choices alone, then a person)', () => {
  const asks = (d: ScriptDialogue): string[] => [d.unclear('?'), d.unclear('?'), d.unclear('?')].map(t => t.say.map(l => l.key).join('+') + (t.end ? ':end' : ''));
  it('names the choices of each kind of question', () => {
    const cases: Array<[string[], string[]]> = [
      [[], ['rephraseIdentity', 'choicesYesNo', 'unclear2:end']],
      [['me'], ['rephraseYesNo', 'choicesYesNo', 'unclear2:end']],
      [['me', 'go'], ['rephraseRenew', 'choicesYesNo', 'unclear2:end']],
      [['me', 'go', 'renew'], ['rephraseChannel', 'choicesChannel', 'unclear2:end']],
      [['me', 'go', 'price'], ['rephraseQuote', 'choicesQuote', 'unclear2:end']],
      [['me', 'busy'], ['rephraseTime', 'choicesTime', 'unclear2:end']],
      [['family'], ['rephraseTime', 'choicesTime', 'unclear2:end']],
      [['me', 'go', 'elsewhere'], ['unclear1', 'choicesSkip', 'unclear2:end']],
    ];
    for (const [path, want] of cases) {
      const d = dlg(); d.start(); for (const id of path) d.handle(id);
      expect(asks(d), path.join(',')).toEqual(want);
    }
  });

  it('says them in the call\'s language: Hinglish, Hindi and English wording', () => {
    const say = (lang: string): string[] => {
      const d = dlg({ lang, langs: ['en', 'hi', 'hg'] }); d.start(); d.handle('me'); d.handle('go');
      return [d.unclear('?'), d.unclear('?')].map(t => t.say[0].text);
    };
    expect(say('en')).toEqual(['Sorry, I didn\'t quite get that. Shall I renew it for you? Just say yes or no.', 'Yes, or no?']);
    expect(say('hg')).toEqual(['Sorry, baat theek se samajh nahi aayi. Policy renew kar doon? Bas haan ya nahi bol dijiye.', 'Haan, ya nahi?']);
    expect(say('hi')).toEqual(['माफ़ कीजिए, बात ठीक से समझ नहीं आई। पॉलिसी रिन्यू कर दूँ? बस हाँ या ना बोल दीजिए।', 'हाँ, या ना?']);
  });

  it('an answer on which the customer changed language is not a miss: the rephrase in the new language, after the bridge', () => {
    const d = dlg({ langs: ['en', 'hg'] }); d.start(); d.handle('me');
    d.setLang('hg', 'spoke');
    expect(d.unclear('kya bola').say.map(l => l.key)).toEqual(['switched', 'rephraseYesNo']);
    // three real misses still to come before the handover; the line is not said twice in a row
    expect(d.unclear('?').say.map(l => l.key)).toEqual(['choicesYesNo']);
    expect(d.unclear('?').say.map(l => l.key)).toEqual(['unclear1']);
    const t = d.unclear('?');
    expect(t.say.map(l => l.key)).toEqual(['unclear2']);
    expect(t.end?.outcome).toBe('transferred_to_human');
  });

  it('a request for a person is honoured at once, even after misses', () => {
    const d = dlg(); d.start(); d.handle('me');
    d.unclear('?'); d.unclear('?');
    const t = d.handle('human');
    expect(t.say.map(l => l.key)).toEqual(['human1']);
    expect(d.result()).toMatchObject({ handover: 'asked', humanAsked: true });
  });
});
