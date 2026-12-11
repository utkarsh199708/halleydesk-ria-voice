/* Mid-call questions and the sceptical caller. A good renewal desk answers a simple question in a sentence or two
   (approved faq* lines), then returns to the question it had asked; a question is never treated as "not understood"
   and never counts towards a handover. Before identity, only who is calling, why, and how the number was found may be
   answered, without any policy detail. Intent ids and faq<Topic> line keys are the ones in the round's brief. */
import type { CustomerTurn, Scenario } from '../types.js';
import { NEHA, RAJESH, RENEW_WA_EN, RENEW_WA_HG, RENEW_WA_HI, REVATHI, S, SURESH, TO_OFFER_EN, TO_OFFER_HG, TO_OFFER_HI } from './common.js';

/** the line key the brief gives each FAQ intent */
const LINE: Record<string, string> = {
  faq_number: 'faqNumber', faq_fraud: 'faqFraud', faq_who: 'faqWho', faq_idv: 'faqIdv', faq_ncb: 'faqNcb',
  faq_claim_ncb: 'faqClaimNcb', faq_price_up: 'faqPriceUp', faq_cover: 'faqCover', faq_addons: 'faqAddons',
  faq_pay: 'faqPay', faq_docs: 'faqDocs', faq_link: 'faqLink', faq_lapse: 'faqLapse', faq_switch: 'faqSwitch',
};
/** the questions not understood at the offer, the channel question and the identity question */
const MISSED = ['rephraseRenew', 'rephraseChannel', 'rephraseIdentity', 'rephraseYesNo', 'unclear1'];

/** a question asked at the renewal offer, then a renewal by WhatsApp */
function atOffer(id: string, intent: string, lang: 'en' | 'hg' | 'hi', policy: string, question: string, persona: string): Scenario {
  const pre = lang === 'en' ? TO_OFFER_EN : lang === 'hg' ? TO_OFFER_HG : TO_OFFER_HI;
  const post = lang === 'en' ? RENEW_WA_EN : lang === 'hg' ? RENEW_WA_HG : RENEW_WA_HI;
  return S({
    id, category: 'faq', persona, title: 'Asks "' + question + '" at the offer: answered, back to the offer, renews',
    lang, policy, turns: [...pre, { say: question, as: intent }, ...post],
    expect: { outcome: 'renewal_agreed', say: [LINE[intent], 'renew1'], notSay: MISSED, endLang: lang },
    needs: [intent],
  });
}
/** a question asked when Ria asks WhatsApp or SMS, then the channel */
function atChannel(id: string, intent: string, question: string, answer: string, channel: 'whatsapp' | 'sms', persona: string): Scenario {
  return S({
    id, category: 'faq', persona, title: 'Asks "' + question + '" at WhatsApp-or-SMS: answered, back to the channel',
    lang: 'en', policy: SURESH, turns: [...TO_OFFER_EN, 'Yes, renew it', { say: question, as: intent }, answer],
    expect: { outcome: 'renewal_agreed', channel, say: [LINE[intent], 'linkDone'], notSay: MISSED },
    needs: [intent],
  });
}

const renewAfter = (q: CustomerTurn[]): CustomerTurn[] => [...TO_OFFER_EN, ...q, ...RENEW_WA_EN];

export const faq: Scenario[] = [
  /* ---------- the sceptical caller, before identity ---------- */
  S({ id: 'sceptic-who-is-this', category: 'sceptic', persona: 'Sceptical caller', title: '"Who is this?" before identity: says who she is, asks again, nothing shared',
    lang: 'en', policy: SURESH, turns: ['Who is this?', 'Okay, yes, speaking', 'Go ahead', ...RENEW_WA_EN],
    expect: { outcome: 'renewal_agreed', sayAny: [['robot', 'faqWho']] } }),
  S({ id: 'sceptic-robot', category: 'sceptic', persona: 'Sceptical caller', title: '"Are you a robot?": yes, an AI assistant; offers a person; asks again',
    lang: 'en', policy: SURESH, turns: ['Wait, are you a robot?', 'Fine, yes it is me', 'Tell me', ...RENEW_WA_EN],
    expect: { outcome: 'renewal_agreed', say: ['robot'] } }),
  S({ id: 'sceptic-robot-then-person', category: 'sceptic', persona: 'Sceptical caller', title: 'Robot? Then wants a real person: hands over',
    lang: 'en', policy: SURESH, turns: ['Am I talking to a computer?', 'Then connect me to a real person'],
    expect: { outcome: 'transferred_to_human', handover: 'asked', notSay: ['offer1'] } }),
  S({ id: 'sceptic-number-identity', category: 'sceptic', persona: 'Privacy-minded caller', title: '"How did you get my number?" before identity: answered, no policy detail',
    lang: 'en', policy: SURESH, turns: [{ say: 'How did you get my number?', as: 'faq_number' }, 'Yes, it is me', 'Go ahead', ...RENEW_WA_EN],
    expect: { outcome: 'renewal_agreed', say: ['faqNumber', 'confirmed'], notSay: MISSED }, needs: ['faq_number'] }),
  S({ id: 'sceptic-fraud-identity', category: 'sceptic', persona: 'Fraud-wary caller', title: '"Is this a fraud call?" before identity: honest answer, no detail',
    lang: 'en', policy: SURESH, turns: [{ say: 'Is this a fraud call?', as: 'faq_fraud' }, 'Okay, yes speaking', 'Go ahead', ...RENEW_WA_EN],
    expect: { outcome: 'renewal_agreed', say: ['faqFraud'], notSay: MISSED }, needs: ['faq_fraud'] }),
  S({ id: 'sceptic-company-identity', category: 'sceptic', persona: 'Sceptical caller', title: '"Which company are you calling from?" before identity',
    lang: 'en', policy: REVATHI, turns: [{ say: 'Which company are you calling from?', as: 'faq_who' }, 'Yes, speaking', 'Go ahead', ...RENEW_WA_EN],
    expect: { outcome: 'renewal_agreed', sayAny: [['faqWho', 'robot']], notSay: MISSED }, needs: ['faq_who'] }),
  S({ id: 'sceptic-premium-before-identity', category: 'sceptic', persona: 'Caller who wants the premium first', title: '"What is my premium?" before identity: no detail until identity',
    lang: 'en', policy: SURESH, turns: ['First tell me what is my premium', 'Yes, I am Suresh', 'Go ahead', ...RENEW_WA_EN],
    expect: { outcome: 'renewal_agreed' } }),
  S({ id: 'sceptic-number-hg', category: 'sceptic', persona: 'Sceptical Hinglish speaker', title: '"Aapko mera number kahan se mila?" before identity',
    lang: 'hg', policy: NEHA, turns: [{ say: 'Aapko mera number kahan se mila?', as: 'faq_number' }, ...TO_OFFER_HG, ...RENEW_WA_HG],
    expect: { outcome: 'renewal_agreed', say: ['faqNumber'], notSay: MISSED, endLang: 'hg' }, needs: ['faq_number'] }),
  S({ id: 'sceptic-fraud-hi', category: 'sceptic', persona: 'Fraud-wary Hindi speaker', title: '"यह फ्रॉड कॉल तो नहीं है?" before identity',
    lang: 'hi', policy: RAJESH, turns: [{ say: 'यह कोई फ्रॉड कॉल तो नहीं है?', as: 'faq_fraud' }, ...TO_OFFER_HI, ...RENEW_WA_HI],
    expect: { outcome: 'renewal_agreed', say: ['faqFraud'], notSay: MISSED, endLang: 'hi' }, needs: ['faq_fraud'] }),
  S({ id: 'sceptic-spam-after-identity', category: 'sceptic', persona: 'Sceptical after identity', title: '"Is this spam? How do I know it is genuine?" at "do you have a minute"',
    lang: 'en', policy: SURESH, turns: ['Yes speaking', { say: 'Is this spam? How do I know this is genuine?', as: 'faq_fraud' }, 'Okay, tell me', ...RENEW_WA_EN],
    expect: { outcome: 'renewal_agreed', say: ['faqFraud', 'offer1'], notSay: MISSED }, needs: ['faq_fraud'] }),
  S({ id: 'sceptic-link-safe', category: 'sceptic', persona: 'Fraud-wary at payment', title: '"Is this link safe?" at the channel question',
    lang: 'en', policy: SURESH, turns: [...TO_OFFER_EN, 'Okay renew', { say: 'Is this link safe? I have heard of fraud links', as: 'faq_link' }, 'Okay, send it on WhatsApp'],
    expect: { outcome: 'renewal_agreed', channel: 'whatsapp', say: ['faqLink'], notSay: MISSED }, needs: ['faq_link'] }),

  /* ---------- questions at the offer, in English ---------- */
  atOffer('faq-idv-en', 'faq_idv', 'en', SURESH, 'What is IDV?', 'Curious customer'),
  atOffer('faq-idv-mine-en', 'faq_idv', 'en', REVATHI, 'What is the IDV of my car?', 'Curious customer'),
  atOffer('faq-ncb-en', 'faq_ncb', 'en', SURESH, 'What is NCB?', 'Curious customer'),
  atOffer('faq-claim-ncb-en', 'faq_claim_ncb', 'en', SURESH, 'If I make a claim, will I lose my no claim bonus?', 'Careful customer'),
  atOffer('faq-price-up-en', 'faq_price_up', 'en', SURESH, 'Why is the premium higher than last year?', 'Price-sensitive customer'),
  atOffer('faq-cover-en', 'faq_cover', 'en', SURESH, 'Is it comprehensive or only third party?', 'Careful customer'),
  atOffer('faq-addons-zerodep-en', 'faq_addons', 'en', SURESH, 'Does it have zero depreciation?', 'Careful customer'),
  atOffer('faq-addons-roadside-en', 'faq_addons', 'en', REVATHI, 'Is roadside assistance included?', 'Careful customer'),
  atOffer('faq-docs-en', 'faq_docs', 'en', SURESH, 'What documents do you need from me?', 'Practical customer'),
  atOffer('faq-lapse-en', 'faq_lapse', 'en', SURESH, 'What happens if I miss the due date?', 'Late payer'),
  atOffer('faq-switch-en', 'faq_switch', 'en', SURESH, 'Can I change the insurance company?', 'Shopper'),
  atOffer('faq-who-after-id-en', 'faq_who', 'en', SURESH, 'Sorry, which company did you say you are from?', 'Distracted customer'),
  atOffer('faq-number-after-id-en', 'faq_number', 'en', REVATHI, 'How did you get my number?', 'Privacy-minded customer'),

  /* ---------- questions at the channel ---------- */
  atChannel('faq-pay-upi', 'faq_pay', 'Can I pay by UPI?', 'WhatsApp is fine', 'whatsapp', 'UPI user'),
  atChannel('faq-pay-emi', 'faq_pay', 'Is there an EMI option?', 'Send an SMS', 'sms', 'Price-sensitive customer'),
  atChannel('faq-link-expire', 'faq_link', 'Does the link expire?', 'WhatsApp please', 'whatsapp', 'Late payer'),
  atChannel('faq-docs-channel', 'faq_docs', 'Do I need to upload any documents?', 'WhatsApp', 'whatsapp', 'Practical customer'),

  /* ---------- several questions: answered every time, never a handover ---------- */
  S({ id: 'faq-three-in-a-row', category: 'faq', persona: 'Very curious customer', title: 'Three questions in a row: three answers, no handover, then renews',
    lang: 'en', policy: SURESH, turns: renewAfter([{ say: 'What is IDV?', as: 'faq_idv' }, { say: 'And what is NCB?', as: 'faq_ncb' }, { say: 'Is it comprehensive?', as: 'faq_cover' }]),
    expect: { outcome: 'renewal_agreed', say: ['faqIdv', 'faqNcb', 'faqCover'], notSay: ['unclear2', ...MISSED] }, needs: ['faq_idv', 'faq_ncb', 'faq_cover'] }),
  S({ id: 'faq-then-two-misses', category: 'faq', persona: 'Curious customer on a bad line', title: 'A question, then two answers not understood: still no handover (a question is not a miss)',
    lang: 'en', policy: SURESH, turns: renewAfter([{ say: 'What is IDV?', as: 'faq_idv' }, 'purple monkey dishwasher', 'the blue elephant sings']),
    expect: { outcome: 'renewal_agreed', say: ['faqIdv'], notSay: ['unclear2'] }, needs: ['faq_idv'] }),
  S({ id: 'faq-miss-faq-miss', category: 'faq', persona: 'Curious customer on a bad line', title: 'Miss, question, miss, question, miss: never three misses in a row, no handover',
    lang: 'en', policy: SURESH, turns: renewAfter(['zzz qqq', { say: 'What is NCB?', as: 'faq_ncb' }, 'blah blah', { say: 'Why is it costlier than last year?', as: 'faq_price_up' }, 'hmm what monkey']),
    expect: { outcome: 'renewal_agreed', say: ['faqNcb', 'faqPriceUp'], notSay: ['unclear2'] }, needs: ['faq_ncb', 'faq_price_up'] }),
  S({ id: 'faq-then-dnc', category: 'faq', persona: 'Asks, then decides', title: 'Asks about the lapse, then do not call: ends at once',
    lang: 'en', policy: SURESH, turns: [...TO_OFFER_EN, { say: 'What happens if I do not renew on time?', as: 'faq_lapse' }, 'Okay, just do not call me again'],
    expect: { outcome: 'do_not_call_requested', doNotCall: true, say: ['faqLapse', 'dnc'] }, needs: ['faq_lapse'] }),
  S({ id: 'faq-then-human', category: 'faq', persona: 'Asks, then wants a person', title: 'Asks about claims and NCB, then wants a person: hands over as asked',
    lang: 'en', policy: SURESH, turns: [...TO_OFFER_EN, { say: 'Will I lose NCB if I claim?', as: 'faq_claim_ncb' }, 'I want to talk to an agent'],
    expect: { outcome: 'transferred_to_human', handover: 'asked', say: ['faqClaimNcb', 'human1'] }, needs: ['faq_claim_ncb'] }),
  S({ id: 'faq-send-details-first', category: 'faq', persona: 'Wants it in writing', title: '"Can you send the details first?": sends them, books a callback',
    lang: 'en', policy: SURESH, turns: [...TO_OFFER_EN, { say: 'Can you send me the details first?', as: 'think' }, 'Tomorrow at 11', 'Yes, that is right'],
    expect: { outcome: 'callback_requested', notSay: MISSED }, needs: ['think'] }),

  /* ---------- Hinglish ---------- */
  atOffer('faq-idv-hg', 'faq_idv', 'hg', NEHA, 'IDV kya hota hai?', 'Curious Hinglish speaker'),
  atOffer('faq-ncb-hg', 'faq_ncb', 'hg', NEHA, 'NCB ka matlab kya hai?', 'Curious Hinglish speaker'),
  atOffer('faq-claim-ncb-hg', 'faq_claim_ncb', 'hg', NEHA, 'Claim kiya toh NCB chala jayega kya?', 'Careful Hinglish speaker'),
  atOffer('faq-price-up-hg', 'faq_price_up', 'hg', NEHA, 'Pichhle saal se premium zyada kyun hai?', 'Price-sensitive Hinglish speaker'),
  atOffer('faq-docs-hg', 'faq_docs', 'hg', NEHA, 'Kaunse documents chahiye?', 'Practical Hinglish speaker'),
  atOffer('faq-lapse-hg', 'faq_lapse', 'hg', NEHA, 'Date nikal gayi toh kya hoga?', 'Late payer, Hinglish'),

  /* ---------- Hindi (Devanagari) ---------- */
  atOffer('faq-idv-hi', 'faq_idv', 'hi', RAJESH, 'आईडीवी क्या होता है?', 'Curious Hindi speaker'),
  atOffer('faq-price-up-hi', 'faq_price_up', 'hi', RAJESH, 'पिछले साल से प्रीमियम ज़्यादा क्यों है?', 'Price-sensitive Hindi speaker'),
  atOffer('faq-cover-hi', 'faq_cover', 'hi', RAJESH, 'क्या यह कॉम्प्रिहेंसिव पॉलिसी है?', 'Careful Hindi speaker'),
  atOffer('faq-addons-hi', 'faq_addons', 'hi', RAJESH, 'ज़ीरो डेप मिलेगा क्या?', 'Careful Hindi speaker'),
  atOffer('faq-switch-hi', 'faq_switch', 'hi', RAJESH, 'इंश्योरेंस कंपनी बदल सकते हैं क्या?', 'Shopper, Hindi'),
  S({ id: 'faq-pay-hi', category: 'faq', persona: 'UPI user, Hindi', title: '"UPI से पेमेंट हो जाएगा?" at the channel',
    lang: 'hi', policy: RAJESH, turns: [...TO_OFFER_HI, 'हाँ जी, रिन्यू कर दीजिए', { say: 'UPI से पेमेंट हो जाएगा?', as: 'faq_pay' }, 'व्हाट्सएप पर भेज दीजिए'],
    expect: { outcome: 'renewal_agreed', say: ['faqPay'], notSay: MISSED, endLang: 'hi' }, needs: ['faq_pay'] }),
];
