/* Questions, soft objections, two answers in one, and varied acknowledgements: the script answers what customers
   ask mid-call with approved lines and comes back to the same question; a "not now" leads to a clear next step;
   "yes, renew it, send it on WhatsApp" is not asked again; the same acknowledgement is never said twice in a row.
   The guardrails stay in force on every one of these paths. */
import { describe, expect, it } from 'vitest';
import type { IntentData, Turn } from '../kernel.js';
import { defaultRules, type DialogueInput, type Policy } from '../types.js';
import { buildSlots, istMoment } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { getPack, LINES, listPacks, type LineKey } from '../langs/index.js';
import { CONV_LINE_KEYS, CONV_LINES_EN } from '../langs/en.js';
import { createDialogue, INTENT_META, type ScriptDialogue } from './index.js';
import { FAQ_INTENTS, IDENTITY_SAFE_FAQ, isSideIntent, SOFT_OBJECTIONS } from './intents.js';

const now = istMoment('2026-11-22', 10 * 60 + 30); // Sunday 10:30 AM India time
const rules = defaultRules();
const policies = samplePolicies(now);
const P = (no: string): Policy => policies.find(p => p.no === no)!;
const base = P('HD-MOT-2026-00101'); // IDV 6,40,000, last year 23,480, renewal 24,690, NCB 20, two quotes, WhatsApp consent

function inp(over: Partial<DialogueInput> = {}): DialogueInput {
  return {
    policy: base, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta', 'hi', 'hg'], checks: { dnc: true, window: true }, ...over,
  };
}
const dlg = (over: Partial<DialogueInput> = {}): ScriptDialogue => createDialogue(inp(over)) as ScriptDialogue;
function play(d: ScriptDialogue, path: string[]): Turn {
  let t = d.start();
  for (const id of path) t = d.handle(id);
  return t;
}
const ids = (t: Turn): string[] => t.expect.map(o => o.id);
const keys = (t: Turn): string[] => t.say.map(l => l.key);
const ACK = /^ack[123]$/;

/* every question point of the script, how to reach it, and the line that brings the call back to it */
const POINTS: Array<{ name: string; path: string[]; back: LineKey; identified: boolean; objections: boolean }> = [
  { name: 'identity', path: [], back: 'backIdentity', identified: false, objections: false },
  { name: 'identityAgain', path: ['robot'], back: 'backIdentity', identified: false, objections: false },
  { name: 'family', path: ['family'], back: 'backTime', identified: false, objections: false },
  { name: 'goAhead', path: ['me'], back: 'backGoAhead', identified: true, objections: true },
  { name: 'offer', path: ['me', 'go'], back: 'backOffer', identified: true, objections: true },
  { name: 'channel', path: ['me', 'go', 'renew'], back: 'backChannel', identified: true, objections: true },
  { name: 'channelAfterCard', path: ['me', 'go', 'renew', 'card'], back: 'backChannel', identified: true, objections: true },
  { name: 'quotes', path: ['me', 'go', 'price'], back: 'backQuote', identified: true, objections: true },
  { name: 'quoteOk', path: ['me', 'go', 'price', 'q1'], back: 'backLink', identified: true, objections: true },
  { name: 'advisorAsk', path: ['me', 'go', 'price', 'discount'], back: 'backAdvisor', identified: true, objections: false },
  { name: 'advisorTime', path: ['me', 'go', 'price', 'discount', 'yes'], back: 'backTime', identified: true, objections: false },
  { name: 'callbackTime', path: ['me', 'go', 'later'], back: 'backTime', identified: true, objections: false },
  { name: 'callbackConfirm', path: ['me', 'go', 'later', 'slot0'], back: 'laterConfirm', identified: true, objections: false },
  { name: 'elseIns', path: ['me', 'go', 'elsewhere'], back: 'backElseIns', identified: true, objections: false },
  { name: 'elseExp', path: ['me', 'go', 'elsewhere', 'skip'], back: 'backElseExp', identified: true, objections: false },
  { name: 'sold', path: ['me', 'go', 'sold'], back: 'backSold', identified: true, objections: false },
  { name: 'compareAsk', path: ['me', 'go', 'agent'], back: 'backCompare', identified: true, objections: false },
];

/** the agent lines of the call so far, by key, in order */
const saidKeys = (d: ScriptDialogue): string[] => d.transcript().filter(x => x.who === 'agent').map(x => x.key!);

/** the rules that are not settings, checked on the whole transcript */
function guardrailsHeld(d: ScriptDialogue, label: string): void {
  const said = saidKeys(d);
  expect(said[0], label).toBe('open1');
  const rec = said.indexOf('open2');
  const idAt = d.transcript().findIndex(x => x.who === 'cust' && x.intent === 'me');
  said.forEach((k, i) => {
    const info = k === 'offer2' || k === 'quote' ? { personal: true, detail: true } : LINES[k as LineKey];
    if (info.personal) expect(i, label + ': personal line ' + k + ' before the recording notice').toBeGreaterThanOrEqual(rec);
  });
  if (idAt < 0) expect(said.filter(k => k === 'offer2' || k === 'quote' || LINES[k as LineKey]?.detail), label).toEqual([]);
  const agentBeforeId = d.transcript().slice(0, idAt < 0 ? undefined : idAt).filter(x => x.who === 'agent').map(x => x.key!);
  expect(agentBeforeId.filter(k => k === 'offer2' || k === 'quote' || LINES[k as LineKey]?.detail), label + ': detail before identity').toEqual([]);
  expect(d.flags().breaches, label).toEqual([]);
}

describe('the new intents and lines', () => {
  it('every FAQ and soft objection has an English hint and at least six examples', () => {
    for (const id of [...FAQ_INTENTS, ...SOFT_OBJECTIONS]) {
      expect(INTENT_META[id], id).toBeDefined();
      expect(INTENT_META[id].hint.length, id).toBeGreaterThan(10);
      expect(INTENT_META[id].examples.length, id).toBeGreaterThanOrEqual(6);
      expect(new Set(INTENT_META[id].examples).size, id).toBe(INTENT_META[id].examples.length);
    }
    expect(IDENTITY_SAFE_FAQ).toEqual(['faq_who', 'faq_number', 'faq_fraud']);
  });

  it('every answer offered anywhere has its hint and examples (none falls back to its id)', () => {
    for (const pt of POINTS) {
      const t = play(dlg(), pt.path);
      for (const o of t.expect) {
        expect(o.hint, pt.name + ' ' + o.id).not.toBe(o.id);
        expect(o.examples.length, pt.name + ' ' + o.id).toBeGreaterThan(0);
      }
    }
  });

  it('has real wording in English, Hindi, Hinglish and Tamil, and the English wording, marked unreviewed, elsewhere', () => {
    const en = getPack('en');
    for (const code of ['hi', 'hg', 'ta']) {
      const pack = getPack(code);
      for (const k of CONV_LINE_KEYS) {
        expect(pack.lines[k], code + ' ' + k).not.toBe(en.lines[k]);
        expect(pack.meta.unreviewed, code + ' ' + k).toContain(k);
      }
    }
    for (const pack of listPacks().filter(p => !['en', 'hi', 'hg', 'ta'].includes(p.meta.code))) {
      for (const k of CONV_LINE_KEYS) {
        expect(pack.lines[k], pack.meta.code + ' ' + k).toBe(CONV_LINES_EN[k]);
        expect(pack.meta.unreviewed, pack.meta.code + ' ' + k).toContain(k);
      }
    }
    for (const k of CONV_LINE_KEYS) expect(en.meta.unreviewed).toContain(k);
  });

  it('keeps the answers short: at most two sentences, three where a question follows a note', () => {
    for (const [k, text] of Object.entries(CONV_LINES_EN)) {
      const sentences = text.split(/(?<=[.?!])\s+/).length;
      expect(sentences, k).toBeLessThanOrEqual(k === 'objLastDate' ? 3 : 2);
    }
  });

  it('never offers a discount or asks for card details in the new lines', () => {
    for (const k of CONV_LINE_KEYS) {
      const t = CONV_LINES_EN[k];
      expect(t, k).not.toMatch(/\b(give|offer|get) you a discount|special price|tell me (your|the) (card|otp)|share (your|the) (card|otp)\b/i);
    }
  });
});

describe('FAQ at every point', () => {
  for (const pt of POINTS) {
    it(pt.name + ': each FAQ on offer is answered and the call comes back to the same question', () => {
      const ref = play(dlg(), pt.path);
      const faqs = ids(ref).filter(id => (FAQ_INTENTS as readonly string[]).includes(id));
      expect(faqs, pt.name).toEqual(pt.identified ? [...FAQ_INTENTS] : [...IDENTITY_SAFE_FAQ]);
      const objections = ids(ref).filter(id => (SOFT_OBJECTIONS as readonly string[]).includes(id));
      expect(objections, pt.name).toEqual(pt.objections ? [...SOFT_OBJECTIONS] : []);
      for (const f of faqs) {
        const d = dlg();
        play(d, pt.path);
        const stage = d.stage;
        const t = d.handle(f);
        expect(t.end, pt.name + ' ' + f).toBeUndefined();
        const k = keys(t);
        expect(k[0], pt.name + ' ' + f).toMatch(ACK);
        expect(k[1], pt.name + ' ' + f).toMatch(/^faq[A-Z]/);
        expect(k.slice(2), pt.name + ' ' + f).toEqual([pt.back]);
        // the same question, the same answers on offer, the same place in the call
        expect(ids(t), pt.name + ' ' + f).toEqual(ids(ref));
        expect(d.stage).toBe(stage);
        expect(t.bargeIn).toBe(true);
        for (const l of t.say) expect(l.text, pt.name + ' ' + f).not.toMatch(/\{\{|\[\[(?!d:)|undefined/);
        guardrailsHeld(d, pt.name + ' ' + f);
        // and the point's own answers still work after it
        const main = ids(ref).find(id => !isSideIntent(id) && id !== 'human' && id !== 'dnc' && !id.startsWith('lang:') && id !== 'time')!;
        const direct = dlg(); play(direct, pt.path);
        const plain = (t: Turn): string[] => keys(t).map(k => k.replace(ACK, 'ack'));
        expect(plain(d.handle(main)), pt.name + ' ' + f + ' then ' + main).toEqual(plain(direct.handle(main)));
      }
    });
  }

  it('before the identity check says nothing about the policy, in every language', () => {
    for (const lang of ['en', 'hi', 'hg', 'ta']) {
      for (const f of IDENTITY_SAFE_FAQ) {
        for (const path of [[], ['robot'], ['family']]) {
          const d = dlg({ lang });
          play(d, path);
          const t = d.handle(f);
          for (const l of t.say) {
            expect(l.text, lang + ' ' + f).not.toContain(base.last4);
            expect(l.text, lang + ' ' + f).not.toMatch(/24,690|6,40,000|Insurer B/);
          }
          guardrailsHeld(d, lang + ' ' + f + ' ' + path.join(','));
        }
      }
    }
  });

  it('answers with the policy\'s own figures, and only when the policy has them', () => {
    const at = (policy: Policy, f: string): Turn => { const d = dlg({ policy }); play(d, ['me', 'go']); return d.handle(f); };
    expect(at(base, 'faq_idv').say[1].text).toBe('IDV, the insured declared value, is the most the insurer pays if the vehicle is stolen or totally damaged. On your policy it\'s ₹6,40,000.');
    expect(keys(at({ ...base, idv: null }, 'faq_idv'))[1]).toBe('faqIdvNone');
    expect(at(base, 'faq_ncb').say[1].text).toContain('Yours is 20 percent');
    expect(keys(at({ ...base, ncb: 0 }, 'faq_ncb'))[1]).toBe('faqNcbNone');
    expect(at(base, 'faq_price_up').say[1].text).toContain('Last year it was ₹23,480, and the renewal premium is ₹24,690.');
    expect(keys(at({ ...base, last: null }, 'faq_price_up'))[1]).toBe('faqPriceUpNone');
    expect(at(base, 'faq_price_up').say[1].personal).toBe(true);
    expect(at(base, 'faq_cover').say[1].text).toMatch(/advisor can confirm/);
  });

  it('speaks the figures in Hindi and Hinglish, Hinglish in Devanagari for the voice', () => {
    const d = dlg({ lang: 'hg' }); play(d, ['me', 'go']);
    const l = d.handle('faq_price_up').say[1];
    expect(l.text).toContain('Pichhle saal yeh ₹23,480 tha, aur is baar renewal premium ₹24,690 hai.');
    expect(l.speak).toContain('पिछले साल यह 23,480 रुपये था');
    const h = dlg({ lang: 'hi' }); play(h, ['me', 'go']);
    expect(h.handle('faq_idv').say[1].text).toContain('आपकी पॉलिसी में यह 6,40,000 रुपये है।');
    const t = dlg({ lang: 'ta' }); play(t, ['me', 'go']);
    expect(keys(t.handle('faq_lapse'))).toEqual(['ack1', 'faqLapse', 'backOffer']);
  });

  it('does not count a question as a miss, and an understood question ends a run of misses', () => {
    const d = dlg(); play(d, ['me', 'go']);
    expect(keys(d.unclear('hmm'))).toEqual(['rephraseRenew']);
    expect(keys(d.unclear('hmm'))).toEqual(['choicesYesNo']);
    expect(keys(d.handle('faq_docs'))).toEqual(['ack1', 'faqDocs', 'backOffer']);
    expect(keys(d.unclear('hmm'))).toEqual(['rephraseRenew']);
    expect(d.unclear('hmm').end).toBeUndefined();
    expect(d.unclear('hmm').end).toMatchObject({ outcome: 'transferred_to_human' });
    // many questions in a row never hand over
    const q = dlg(); play(q, ['me', 'go']);
    for (const f of [...FAQ_INTENTS, ...FAQ_INTENTS]) expect(q.handle(f).end).toBeUndefined();
    expect(keys(q.handle('renew'))).toEqual(['renew1', 'renew2']);
  });

  it('after a language change the answer comes in the new language, with the switch said once', () => {
    const d = dlg(); play(d, ['me', 'go']);
    d.setLang('hi', 'spoke');
    const t = d.handle('faq_ncb');
    // the switch line is the acknowledgement: no "Ji." straight after "Ji bilkul, Hindi mein baat karte hain."
    expect(keys(t)).toEqual(['switched', 'faqNcb', 'backOffer']);
    expect(t.say.every(l => l.lang === 'hi')).toBe(true);
    expect(keys(d.handle('faq_pay'))).toEqual(['ack2', 'faqPay', 'backOffer']);
  });

  it('logs the question as heard and keeps it with the call\'s answers', () => {
    const d = dlg(); play(d, ['me', 'go']);
    d.handle('faq_fraud', { text: 'Is this a fraud call?' });
    const heard = d.transcript().filter(x => x.who === 'cust').pop()!;
    expect(heard).toMatchObject({ text: 'Is this a fraud call?', heard: 'Is this a fraud call?', intent: 'faq_fraud' });
  });

  it('peek shows the answer without changing the call', () => {
    const d = dlg(); play(d, ['me', 'go']);
    const before = JSON.stringify(d.transcript());
    const seen = d.peek('faq_link').map(l => l.key);
    expect(JSON.stringify(d.transcript())).toBe(before);
    expect(keys(d.handle('faq_link'))).toEqual(seen);
  });
});

describe('acknowledgements', () => {
  it('rotates the three, never the same one twice in a row, across questions and objections', () => {
    const d = dlg(); play(d, ['me', 'go']);
    const acks: string[] = [];
    for (const f of ['faq_idv', 'faq_ncb', 'faq_pay', 'faq_docs', 'faq_link', 'faq_cover', 'faq_lapse']) acks.push(keys(d.handle(f))[0]);
    acks.push(keys(d.handle('think'))[0]);
    acks.push(keys(d.handle('faq_who'))[0]);
    expect(acks).toEqual(['ack1', 'ack2', 'ack3', 'ack1', 'ack2', 'ack3', 'ack1', 'ack2', 'ack3']);
    for (let i = 1; i < acks.length; i++) expect(acks[i]).not.toBe(acks[i - 1]);
  });

  it('takes an acknowledgement from the rotation only when it is said', () => {
    // "call me later" without a time asks with its own line (no acknowledgement); the next one is still the second
    const d = dlg(); play(d, ['me', 'go']);
    expect(keys(d.handle('faq_idv'))[0]).toBe('ack1');
    expect(keys(d.handle('later'))).toEqual(['later1']);
    expect(keys(d.handle('faq_idv'))[0]).toBe('ack2');
  });

  it('is worded per language', () => {
    expect(['ack1', 'ack2', 'ack3'].map(k => getPack('en').lines[k as LineKey])).toEqual(['Sure.', 'Of course.', 'Got it.']);
    expect(['ack1', 'ack2', 'ack3'].map(k => getPack('hg').lines[k as LineKey])).toEqual(['Ji, bilkul.', 'Achha.', 'Ji, theek hai.']);
    expect(['ack1', 'ack2', 'ack3'].map(k => getPack('hi').lines[k as LineKey])).toEqual(['जी, बिल्कुल।', 'अच्छा।', 'जी, ठीक है।']);
  });
});

describe('soft objections', () => {
  const from = (id: string, path = ['me', 'go'], over: Partial<DialogueInput> = {}, data?: IntentData): { d: ScriptDialogue; t: Turn } => {
    const d = dlg(over); play(d, path);
    return { d, t: d.handle(id, data) };
  };

  it('"let me think": the details by message and a time to call back', () => {
    const { d, t } = from('think');
    expect(keys(t)).toEqual(['ack1', 'objThink', 'whenBack']);
    expect(t.say.map(l => l.text).join(' ')).toBe('Sure. I\'ll send you the renewal details by message, so you can look at them in your own time. When shall I call you back?');
    expect(ids(t)).toContain('slot0');
    expect(keys(d.handle('slot0'))).toEqual(['laterConfirm']);
    const end = d.handle('right');
    expect(end.end).toMatchObject({ outcome: 'callback_requested' });
    expect(d.result()).toMatchObject({ detailsRequested: true, objection: false });
    expect(d.result().slot).not.toBeNull();
  });

  it('"let me think" after the quotes is the same as "send me the details"', () => {
    const { t } = from('think', ['me', 'go', 'price']);
    expect(keys(t)).toEqual(['sendDetails']);
  });

  it('"I\'ll ask my family": the details to show them, and a time to call back', () => {
    const { d, t } = from('ask_family');
    expect(keys(t)).toEqual(['ack1', 'objFamily', 'whenBack']);
    d.handle('slot1'); d.handle('right');
    expect(d.result()).toMatchObject({ outcome: 'callback_requested', detailsRequested: true });
  });

  it('"after salary" and "on the last date": a gentle note on the end date, then a time to call back', () => {
    const s = from('salary').t;
    expect(keys(s)).toEqual(['ack1', 'objSalary', 'whenBack']);
    expect(s.say[1].text).toBe('Just so you know, your insurance ends in 6 days, and after that the vehicle isn\'t covered until it\'s renewed.');
    const l = from('lastdate').t;
    expect(keys(l)).toEqual(['ack1', 'objLastDate', 'whenBack']);
    expect(l.say[1].text).toMatch(/may need an inspection\.$/);
    // with the time in the same words, it is repeated back instead of asked
    const withTime = from('salary', ['me', 'go'], {}, { then: { id: 'time', data: { time: '17:00' } } }).t;
    expect(keys(withTime)).toEqual(['ack1', 'objSalary', 'laterConfirm']);
    expect(withTime.say[2].text).toBe('So I\'ll call you today at 5:00 PM. Is that right?');
  });

  it('"the dealer gives it cheaper": Ria\'s own options to compare, or the details when she has none', () => {
    const q = from('dealer').t;
    expect(keys(q)).toEqual(['ack1', 'objDealerQuotes', 'quote', 'quote', 'priceAsk']);
    expect(ids(q)).toContain('q1');
    const none = from('dealer', ['me', 'go'], { policy: { ...base, quotes: [] } });
    expect(keys(none.t)).toEqual(['ack1', 'objCompare']);
    expect(keys(none.d.handle('yes'))).toEqual(['ack2', 'compareYes', 'whenBack']);
    none.d.handle('slot0'); none.d.handle('right');
    expect(none.d.result()).toMatchObject({ outcome: 'callback_requested', detailsRequested: true, objection: true });
    // after the quotes were read, cheaper elsewhere asks to send the details
    expect(keys(from('dealer', ['me', 'go', 'price']).t)).toEqual(['ack1', 'objCompare']);
  });

  it('"my agent handles it": offers the details to compare, and closes politely on a no', () => {
    const { d, t } = from('agent');
    expect(keys(t)).toEqual(['ack1', 'objAgent']);
    expect(t.say[1].text).toBe('If you\'d like to compare, shall I send you our renewal details by message?');
    // a no ends the call as not interested: checked once first, then closed with the way back
    const check = d.handle('no');
    expect(keys(check)).toEqual(['confirmNotInt']);
    expect(check.end).toBeUndefined();
    const end = d.handle('right');
    expect(keys(end)).toEqual(['notIntClose']);
    expect(end.end).toMatchObject({ outcome: 'not_interested' });
  });

  it('is not on offer before the identity check, nor where no decision is pending', () => {
    for (const pt of POINTS.filter(x => !x.objections)) {
      const t = play(dlg(), pt.path);
      for (const id of SOFT_OBJECTIONS) expect(ids(t), pt.name).not.toContain(id);
    }
  });

  it('in Hindi and Hinglish too', () => {
    const hi = from('salary', ['me', 'go'], { lang: 'hi' }).t;
    expect(hi.say.map(l => l.text)).toEqual(['जी, बिल्कुल।', 'बस आपकी जानकारी के लिए, आपका इंश्योरेंस 6 दिन में खत्म हो रहा है, और उसके बाद रिन्यू होने तक गाड़ी कवर नहीं रहेगी।', 'आपको दोबारा कब कॉल करूँ?']);
    const hg = from('think', ['me', 'go'], { lang: 'hg' }).t;
    expect(hg.say.map(l => l.text)).toEqual(['Ji, bilkul.', 'Main renewal details message pe bhej deti hoon, taaki aap aaram se dekh sakein.', 'Aapko dobara kab call karoon?']);
    expect(hg.say.map(l => l.speak)).toEqual(['जी, बिल्कुल।', 'मैं रिन्यूअल डिटेल्स मैसेज पर भेज देती हूँ, ताकि आप आराम से देख सकें।', 'आपको दोबारा कब कॉल करूँ?']);
  });
});

describe('two answers in one', () => {
  const offer = (over: Partial<DialogueInput> = {}): ScriptDialogue => { const d = dlg(over); play(d, ['me', 'go']); return d; };

  it('"yes, renew it, send it on WhatsApp": no channel question, the payment warning still said', () => {
    const d = offer();
    const t = d.handle('renew', { then: { id: 'wa' } });
    expect(keys(t)).toEqual(['renew1', 'payWarn', 'linkDone']);
    expect(t.end).toMatchObject({ outcome: 'renewal_agreed' });
    expect(d.result()).toMatchObject({ channel: 'whatsapp', agreedPremium: base.renewal });
    guardrailsHeld(d, 'renew+wa');
  });

  it('"renew it, by SMS", and WhatsApp asked without consent on file: by SMS, said so', () => {
    const s = offer();
    expect(keys(s.handle('renew', { then: { id: 'sms' } }))).toEqual(['renewSms', 'payWarn', 'linkDone']);
    expect(s.result().channel).toBe('sms');
    const n = offer({ policy: { ...base, wa: false } });
    expect(keys(n.handle('renew', { then: { id: 'wa' } }))).toEqual(['renewSms', 'payWarn', 'linkDone']);
    expect(n.result().channel).toBe('sms');
  });

  it('"option one, send the link": the link goes at once', () => {
    const d = dlg(); play(d, ['me', 'go', 'price']);
    const t = d.handle('q1', { then: { id: 'wa' } });
    expect(keys(t)).toEqual(['quoteChosen', 'linkDone']);
    expect(d.result()).toMatchObject({ outcome: 'alternative_quote_chosen', channel: 'whatsapp' });
  });

  it('"it\'s too high, call me tomorrow": details by message and the callback, with or without a time', () => {
    const d = offer();
    const t = d.handle('price', { then: { id: 'later', data: { time: '17:00' } } });
    expect(keys(t)).toEqual(['ack1', 'objThink', 'laterConfirm']);
    d.handle('right');
    expect(d.result()).toMatchObject({ outcome: 'callback_requested', objection: true, detailsRequested: true });
    const n = offer();
    expect(keys(n.handle('price', { then: { id: 'later' } }))).toEqual(['ack1', 'objThink', 'whenBack']);
  });

  it('"call me later, at 5": the time is repeated back instead of asked', () => {
    const d = offer();
    expect(keys(d.handle('later', { time: '17:00' }))).toEqual(['ack1', 'laterConfirm']);
    const b = dlg(); play(b, ['me']);
    expect(keys(b.handle('busy', { then: { id: 'slot0' } }))).toEqual(['ack1', 'laterConfirm']);
    // a time outside calling hours is not taken: Ria asks
    const late = offer();
    expect(keys(late.handle('later', { time: '23:30' }))).toEqual(['later1']);
  });

  it('a question with an answer: the question is answered first, then the answer taken, no coming back', () => {
    const a = offer();
    expect(keys(a.handle('faq_link', { then: { id: 'renew' } }))).toEqual(['ack1', 'faqLink', 'renew1', 'renew2']);
    const b = offer();
    expect(keys(b.handle('renew', { then: { id: 'faq_link' } }))).toEqual(['ack1', 'faqLink', 'renew1', 'renew2']);
    expect(b.transcript().filter(x => x.who === 'cust')).toHaveLength(3);
    const c = offer();
    expect(keys(c.handle('faq_idv', { then: { id: 'faq_ncb' } }))).toEqual(['ack1', 'faqIdv', 'faqNcb', 'backOffer']);
    const e = offer();
    const check = e.handle('faq_pay', { then: { id: 'notint' } });
    expect(keys(check)).toEqual(['ack1', 'faqPay', 'confirmNotInt']);
    const end = e.handle('right');
    expect(keys(end)).toEqual(['notIntClose']);
    expect(end.end).toMatchObject({ outcome: 'not_interested' });
  });

  it('a second answer that does not fit here is noted and left', () => {
    const d = offer();
    expect(keys(d.handle('elsewhere', { then: { id: 'wa' } }))).toEqual(['else1']);
    expect(d.transcript().some(x => x.t === 'note' && x.text === 'Also heard, not applied here: wa')).toBe(true);
  });
});

describe('the guardrails on every new path', () => {
  it('two questions or objections in a row from every point, in four languages: disclosure first, recording notice before personal details, identity before policy details', () => {
    let calls = 0;
    for (const lang of ['en', 'hi', 'hg', 'ta']) {
      for (const pt of POINTS) {
        const first = play(dlg({ lang }), pt.path);
        for (const a of ids(first).filter(isSideIntent)) {
          const d = dlg({ lang }); play(d, pt.path);
          const t = d.handle(a);
          calls++;
          guardrailsHeld(d, lang + ' ' + pt.name + ' ' + a);
          if (t.end) continue;
          for (const b of ids(t).filter(isSideIntent).slice(0, 8)) {
            const d2 = dlg({ lang }); play(d2, [...pt.path, a]);
            d2.handle(b);
            calls++;
            guardrailsHeld(d2, lang + ' ' + pt.name + ' ' + a + ' ' + b);
          }
        }
      }
    }
    expect(calls).toBeGreaterThan(1000);
  });

  it('a callback, a language switch or a miss at the opening still starts with the disclosure, and a question there is safe', () => {
    for (const lang of ['en', 'hi', 'hg', 'ta']) {
      const d = dlg({ lang, reason: 'callback' });
      expect(keys(d.start())).toEqual(['open1', 'open2']);
      d.unclear('?');
      d.handle('faq_fraud');
      d.handle('faq_number');
      expect(keys(d.handle('me'))[0]).toBe('confirmedCallback');
      guardrailsHeld(d, lang);
    }
  });

  it('no FAQ answer is a policy detail before the identity check (the catalogue says which lines carry one)', () => {
    for (const id of IDENTITY_SAFE_FAQ) {
      const d = dlg(); d.start();
      for (const l of d.handle(id).say) expect(LINES[l.key as LineKey].detail, l.key).toBe(false);
    }
    for (const k of ['faqIdv', 'faqNcb', 'faqNcbNone', 'faqPriceUp', 'objSalary', 'objLastDate'] as const) expect(LINES[k].detail, k).toBe(true);
  });
});
