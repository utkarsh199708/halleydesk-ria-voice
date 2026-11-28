import { describe, expect, it } from 'vitest';
import { defaultRules } from '../types.js';
import { buildSlots, istMoment, slotAt } from '../time.js';
import { samplePolicies } from '../sample/index.js';
import { checkPack, getPack, hasPack, listPacks, LINE_KEYS, MESSAGE_KEYS, messageVars, placeholders, renderMessage, scriptListing, type LangPack } from './index.js';

const now = istMoment('2026-11-22', 14 * 60);
const rules = defaultRules();
const p102 = samplePolicies(now).find(p => p.no === 'HD-MOT-2026-00102')!;

describe('the pack registry', () => {
  it('has English and Tamil with their provider codes', () => {
    expect(listPacks().map(p => p.meta.code)).toEqual(['en', 'ta', 'hi', 'bn', 'te', 'kn', 'ml', 'mr', 'gu', 'pa', 'or', 'as']);
    expect(hasPack('ta')).toBe(true);
    expect(hasPack('TA')).toBe(true);
    expect(hasPack('hi')).toBe(true);
    expect(hasPack('xx')).toBe(false);
    expect(getPack('ta').meta).toMatchObject({ name: 'Tamil', nativeName: 'தமிழ்', providerCode: 'ta-IN' });
    expect(getPack('en').meta.providerCode).toBe('en-IN');
    expect(() => getPack('xx')).toThrow(/No language pack/);
  });
});

describe('checkPack', () => {
  for (const pack of listPacks()) {
    it(pack.meta.code + ' passes, with placeholders lined up with English', () => {
      const r = checkPack(pack);
      expect(r).toEqual({ ok: true, missing: [], extra: [], placeholders: [], problems: [] });
      for (const k of LINE_KEYS) expect(placeholders(pack.lines[k])).toEqual(placeholders(getPack('en').lines[k]));
      for (const k of MESSAGE_KEYS) expect(placeholders(pack.messages[k])).toEqual(placeholders(getPack('en').messages[k]));
    });
  }

  it('reports a missing line, a changed placeholder, an unknown key and a broken word list', () => {
    const ta = getPack('ta');
    const bad: LangPack = {
      ...ta,
      meta: { ...ta.meta, providerCode: '', unreviewed: ['nope'] },
      lines: { ...ta.lines, offer1: ta.lines.offer1.replace('{{insurer}}', '{{insurer_name}}'), open2: '' , ...({ shout: 'x' } as object) },
      messages: { ...ta.messages, payment: ta.messages.payment.replace('{{payment_link}}', '') },
      words: { ...ta.words, due: { ...ta.words.due, days: 'நாட்களில்' }, months: ta.words.months.slice(0, 11) },
    } as LangPack;
    const r = checkPack(bad);
    expect(r.ok).toBe(false);
    expect(r.missing).toEqual(expect.arrayContaining(['meta.providerCode', 'lines.open2', 'words.months']));
    expect(r.extra).toEqual(['lines.shout']);
    expect(r.placeholders.map(x => x.key)).toEqual(['lines.offer1', 'messages.payment']);
    expect(r.problems.join(' ')).toMatch(/\{\{n\}\}/);
    expect(r.problems.join(' ')).toMatch(/"nope"/);
  });

  it('marks the lines new in the product as not yet reviewed', () => {
    for (const pack of listPacks()) expect(pack.meta.unreviewed).toEqual(expect.arrayContaining(['unclear1', 'unclear2', 'silence1', 'silenceEnd']));
  });
});

describe('scriptListing', () => {
  it('renders every line of the script for one customer, in English and Tamil', () => {
    const slots = buildSlots(now, rules);
    for (const pack of listPacks()) {
      const list = scriptListing(pack, { policy: p102, rules, now, slots });
      expect(list.map(l => l.key)).toEqual(LINE_KEYS);
      for (const l of list) if (!l.note) { expect(l.text).not.toMatch(/\{\{|\[\[|undefined/); expect(l.speak.length).toBeGreaterThan(0); }
    }
    const en = scriptListing(getPack('en'), { policy: p102, rules, now, slots });
    expect(en.find(l => l.key === 'offer1')).toMatchObject({ personal: true, detail: true, text: 'Your sedan insurance with Insurer B ends in 3 days. That\'s the registration ending 2291.', speak: 'Your sedan insurance with Insurer B ends in 3 days. That\'s the registration ending [[d:2291]].' });
    expect(en.find(l => l.key === 'laterConfirm')!.text).toBe('So I\'ll call you today at 4:00 PM. Is that right?');
    expect(en.find(l => l.key === 'quote')!.text).toBe('Option one is Insurer A at ₹15,440, with the same cover and zero depreciation included.');
    expect(en.find(l => l.key === 'quoteNote')!.note).toBeTruthy();
    expect(en.find(l => l.key === 'unclear1')!.unreviewed).toBe(true);
    const none = scriptListing(getPack('en'), { policy: { ...p102, quotes: [] }, rules, now, slots: [] });
    expect(none.find(l => l.key === 'quoteChosen')!.note).toBe('No alternative quotes on this policy');
  });
});

describe('wording rules carried by the packs', () => {
  it('reads a quote with a written note when there is no spoken highlight, and plainly with neither', () => {
    const en = getPack('en');
    expect(en.grammar.quote({ id: 'Q1', ins: 'A', premium: 1, cover: '', hl: 'Roadside help' })).toEqual({ line: 'quoteNote', highlight: 'Roadside help' });
    expect(en.grammar.quote({ id: 'Q1', ins: 'A', premium: 1, cover: '', hl: '' })).toEqual({ line: 'quotePlain', highlight: '' });
    expect(getPack('ta').grammar.quote({ id: 'Q1', ins: 'A', premium: 1, cover: '', hl: 'x' }).line).toBe('quotePlain');
  });
  it('says callback times relative to the day of the call', () => {
    const en = getPack('en'), ta = getPack('ta');
    const at = (d: number, mins: number) => slotAt(now, d, mins);
    expect(en.grammar.slot(at(0, 18 * 60 + 30), now)).toBe('today at 6:30 PM');
    expect(en.grammar.slot(at(2, 630), now)).toBe('the day after tomorrow at 10:30 AM');
    expect(en.grammar.slot(at(4, 630), now)).toBe('on 26 November at 10:30 AM');
    expect(ta.grammar.slot(at(0, 12 * 60 + 30), now)).toBe('இன்று மதியம் 12:30 மணிக்கு');
    expect(ta.grammar.slot(at(1, 16 * 60), now)).toBe('நாளை மாலை 4 மணிக்கு');
    expect(ta.grammar.slot(at(2, 630), now)).toBe('நாளை மறுநாள் காலை 10:30 மணிக்கு');
    expect(en.grammar.slotLabel(at(2, 630), now)).toBe('Tue 24 Nov, 10:30 AM');
  });
});

describe('messages', () => {
  it('fills the WhatsApp and SMS templates as the demo did', () => {
    const en = getPack('en'), ta = getPack('ta');
    const link = 'https://pay.example.in/r/ABC234';
    const v = messageVars(en, p102, rules, now, { link });
    expect(renderMessage(en, 'payment', v)).toBe('Hello Priya Devi, this is SSG Insurance Brokers. Here is your secure link to renew insurance for your Sedan (ending 2291), Insurer B, premium ₹16,600: https://pay.example.in/r/ABC234. We never ask for card details, OTP or passwords on calls or chat.');
    const q = p102.quotes[0];
    expect(renderMessage(ta, 'payment', messageVars(ta, p102, rules, now, { link, quote: q }))).toBe('வணக்கம் பிரியா தேவி, இது SSG Insurance Brokers. உங்கள் செடான் (2291 முடிவு) வாகன காப்பீட்டைப் புதுப்பிக்க பாதுகாப்பான லிங்க்: https://pay.example.in/r/ABC234. Insurer A, பிரீமியம் ரூ 15,440. அழைப்பிலோ சாட்டிலோ கார்டு விவரம், OTP, கடவுச்சொல் நாங்கள் கேட்க மாட்டோம்.');
    const slot = slotAt(now, 1, 11 * 60);
    expect(renderMessage(en, 'callback', messageVars(en, p102, rules, now, { slot }))).toContain('we will call you on Tomorrow, 11:00 AM about');
    expect(renderMessage(ta, 'callback', messageVars(ta, p102, rules, now, { slot }))).toContain('நாளை காலை 11 மணிக்கு அழைக்கிறோம்');
    expect(renderMessage(en, 'missed', v)).toContain('due on 25 November.');
    expect(renderMessage(en, 'quotes', v)).toContain('current Insurer B ₹16,600; Insurer A ₹15,440; Insurer C ₹14,440.');
  });
  it('leaves a value it was not given visible rather than making one up', () => {
    const en = getPack('en');
    expect(renderMessage(en, 'callback', messageVars(en, p102, rules, now))).toContain('{{callback_time}}');
    expect(renderMessage(en, 'payment', messageVars(en, p102, rules, now))).toContain('{{payment_link}}');
  });
});
