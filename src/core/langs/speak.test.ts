/* Hinglish is shown in Roman letters and spoken from Devanagari (pack.speech): every line has a spoken form with
   the same placeholders, no Roman Hindi is left in it, and rendering keeps the transcript text while the voice
   gets the spoken form, amounts and times included. */
import { describe, expect, it } from 'vitest';
import { defaultRules, type Policy } from '../types.js';
import { istMoment, slotAt } from '../time.js';
import { hindiSamplePolicies, samplePolicies } from '../sample/index.js';
import { checkPack, closingLine, getPack, LINE_KEYS, listPacks, placeholders, renderLine, renderOffer2, renderQuote, scriptListing, type LangPack } from './index.js';

const now = istMoment('2026-11-22', 14 * 60);
const rules = defaultRules();
const hg = getPack('hg');
const neha = hindiSamplePolicies(now).find(p => p.name === 'Neha Gupta')!;
const ctx = (policy: Policy) => ({ policy, rules, now });

/* Hindi words as they would be written in Roman letters; none may reach a Hindi voice */
const ROMAN_HINDI = /\b(main|mein|hai|hain|hoon|kya|aap|aapka|aapki|aapko|ji|haan|nahi|theek|baje|subah|shaam|kal|aaj|din|bhej|deti|rahi|karna|kar|ke|ki|ka|se|pe|toh|baat|gaadi|naya|nayi|rupaye|rupees|thank|sorry|please|policy|premium|renew|renewal|link|details|option|options|insurance|call|time|record|team|minute)\b/i;
/* what may stay in Latin letters: letters said as letters, the brand WhatsApp, and placeholders */
const LATIN_ALLOWED = /\b(AI|OTP|SMS|SUV|MPV|WhatsApp)\b|\{\{\w+\}\}/g;

describe('the Hinglish spoken form', () => {
  it('has a Devanagari form of every line, with the same placeholders as the Roman line', () => {
    const sp = hg.speech!;
    expect(sp.voiceLang).toBe('hi');
    for (const k of LINE_KEYS) {
      const t = sp.speakLines[k];
      expect(t, k).toBeTypeOf('string');
      expect(placeholders(t!), k).toEqual(placeholders(hg.lines[k]));
      expect(t!, k).toMatch(/[ऀ-ॿ]/);
      const latin = t!.replace(LATIN_ALLOWED, ' ');
      expect(latin, k).not.toMatch(ROMAN_HINDI);
      expect(latin.match(/[A-Za-z]+/g) ?? [], k).toEqual([]);
    }
    expect(checkPack(hg).ok).toBe(true);
  });

  it('is checked: a missing spoken line or a changed placeholder is reported', () => {
    const bad: LangPack = { ...hg, speech: { ...hg.speech!, speakLines: { ...hg.speech!.speakLines, open2: undefined, offer1: 'आपका {{vehicle}} {{insurer}}' } } };
    const r = checkPack(bad);
    expect(r.ok).toBe(false);
    expect(r.missing).toContain('speech.speakLines.open2');
    expect(r.placeholders.map(x => x.key)).toEqual(['speech.speakLines.offer1']);
  });

  it('only Hinglish has one; other packs speak what they show', () => {
    expect(listPacks().filter(p => p.speech).map(p => p.meta.code)).toEqual(['hg']);
    const en = renderLine(getPack('en'), 'open1', ctx(samplePolicies(now)[0]!));
    expect(en.speak).toBe(en.text);
  });
});

describe('rendering a Hinglish line', () => {
  it('keeps the Roman text for the transcript and gives the voice Devanagari, the name in Devanagari', () => {
    const l = renderLine(hg, 'open2', ctx(neha));
    expect(l.text).toBe('Yeh call record ho sakti hai. Kya meri baat Neha Gupta ji se ho rahi hai?');
    expect(l.speak).toBe('यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात नेहा गुप्ता जी से हो रही है?');
    expect(l.lang).toBe('hg');
    const open1 = renderLine(hg, 'open1', ctx(neha));
    expect(open1.text).toBe('Namaste, main Ria, ek AI assistant, ' + rules.brokerName + ' ki taraf se bol rahi hoon.');
    expect(open1.speak).toBe('नमस्ते, मैं रिया, एक AI असिस्टेंट, ' + rules.brokerName + ' की तरफ़ से बोल रही हूँ।');
  });

  it('says amounts as "रुपये", the days left in Hindi, and the registration digits one by one', () => {
    const offer1 = renderLine(hg, 'offer1', ctx(neha));
    expect(offer1.text).toMatch(/^Aapka hatchback insurance .+ ke saath hai, aur yeh \d+ din mein khatam ho raha hai\. Gaadi ka number 3358 pe end hota hai\.$/);
    expect(offer1.speak).toMatch(/^आपका हैचबैक इंश्योरेंस .+ के साथ है, और यह \d+ दिन में खत्म हो रहा है। गाड़ी का नंबर \[\[d:3358\]\] पे एंड होता है।$/);
    const offer2 = renderOffer2(hg, ctx(neha));
    expect(offer2.text).toBe('Renewal premium ₹9,870 hai. Aur aapka 25 percent no-claim bonus is premium mein bana rahega. Toh kya renew kar dein?');
    expect(offer2.speak).toBe('रिन्यूअल प्रीमियम 9,870 रुपये है। और आपका 25 परसेंट नो-क्लेम बोनस इस प्रीमियम में बना रहेगा। तो क्या रिन्यू कर दें?');
    expect(offer2.speak).not.toMatch(/₹/);
  });

  it('says a callback time in Devanagari ("कल सुबह 11 बजे") while the transcript keeps "kal subah 11 baje"', () => {
    const slot = slotAt(now, 1, 11 * 60);
    const l = renderLine(hg, 'laterConfirm', ctx(neha), { slot });
    expect(l.text).toBe('Toh main aapko kal subah 11 baje call karungi. Theek hai?');
    expect(l.speak).toBe('तो मैं आपको कल सुबह 11 बजे कॉल करूँगी। ठीक है?');
    const half = renderLine(hg, 'advisorBooked', ctx(neha), { slot: slotAt(now, 0, 16 * 60 + 30) });
    expect(half.text).toContain('aaj shaam saadhe 4 baje');
    expect(half.speak).toContain('आज शाम साढ़े 4 बजे');
  });

  it('reads a quote with the ordinal and amount in Hindi', () => {
    const q = neha.quotes[0]!;
    const l = renderQuote(hg, ctx(neha), q, 0);
    expect(l.key).toBe('quote');
    expect(l.text).toMatch(/^Pehla option hai .+, ₹[\d,]+ mein/);
    expect(l.speak).toMatch(/^पहला ऑप्शन है .+, [\d,]+ रुपये में/);
  });

  it('gives the closing line used when a call must end at once its spoken form too', () => {
    const l = closingLine('hg')!;
    expect(l.text).toBe(hg.lines.endEarly);
    expect(l.speak).toBe(hg.speech!.speakLines.endEarly);
  });

  it('lists the spoken form on the Script screen', () => {
    const listed = scriptListing(hg, { policy: neha, rules, now, slots: [] });
    const open2 = listed.find(x => x.key === 'open2')!;
    expect(open2.text).toMatch(/^Yeh call record/);
    expect(open2.speak).toMatch(/^यह कॉल रिकॉर्ड/);
  });
});
