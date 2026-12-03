/* Understanding coverage: realistic customer answers, as speech to text gives them (no punctuation, fillers,
   Hinglish in Roman letters, Hindi in Devanagari, English words written in Devanagari), at every point of the real
   renewal script, for every intent the script offers there plus the FAQ and soft-objection intents (offered at every
   point after identity; the ones that reveal nothing about the policy also before it). Rules only, no model.

   The FAQ and objection options come from the script's INTENT_META when it has them; until then they are built here
   from the same ids with a hint and a few examples, so these tests hold with or without the script's own examples
   (and `bare` runs them with no examples at all: the cues alone must carry them). */
import { describe, expect, it } from 'vitest';
import type { IntentOption, Turn } from '../../core/kernel.js';
import { hasPack } from '../../core/langs/index.js';
import { samplePolicies } from '../../core/sample/index.js';
import { createDialogue } from '../../core/script/index.js';
import { INTENT_META } from '../../core/script/intents.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';
import { createNlu } from './index.js';

const now = istMoment('2026-11-23', 11 * 60); // Monday 11:00 AM India time
const rules = defaultRules();
const policy = samplePolicies(now).find(p => p.no === 'HD-MOT-2026-00101')!;
const nlu = createNlu({ clock: () => now });

/** stand-ins for the script's own hints and examples (used only where INTENT_META has none) */
const EXTRA: Record<string, [string, string[]]> = {
  faq_number: ['Asks how Ria got their number', ['How did you get my number?', 'Who gave you my number?', 'Where did you get my number from?']],
  faq_fraud: ['Asks whether this is a fraud or spam call', ['Is this a fraud call?', 'Is this spam?', 'How do I know this is genuine?']],
  faq_who: ['Asks which company Ria is calling from', ['Which company are you calling from?', 'Who are you?', 'Where are you calling from?']],
  faq_idv: ['Asks what IDV is', ['What is IDV?', 'What is the IDV of my car?', 'What is insured declared value?']],
  faq_ncb: ['Asks about the no claim bonus', ['What is NCB?', 'How much NCB do I have?', 'What is no claim bonus?']],
  faq_claim_ncb: ['Asks whether a claim affects the NCB', ['Will I lose NCB after a claim?', 'I made a claim, what happens to my bonus?']],
  faq_price_up: ['Asks why the premium is higher than last year', ['Why is the premium higher than last year?', 'Why has the price gone up?']],
  faq_cover: ['Asks what the policy covers', ['What does the policy cover?', 'Is it comprehensive or third party?']],
  faq_addons: ['Asks about add-ons like zero depreciation or roadside assistance', ['Is zero dep included?', 'Do I get roadside assistance?']],
  faq_pay: ['Asks how to pay', ['How can I pay?', 'Can I pay by UPI?', 'Is EMI available?']],
  faq_docs: ['Asks which documents are needed', ['What documents do I need?', 'Do I need to upload anything?']],
  faq_link: ['Asks whether the link is safe or when it expires', ['Is the link safe?', 'When does the link expire?']],
  faq_lapse: ['Asks what happens if the due date is missed', ['What if I miss the due date?', 'What happens if the policy lapses?']],
  faq_switch: ['Asks whether they can change the insurer', ['Can I change the insurer?', 'Can I switch to another company?']],
  think: ['Wants time to think it over', ['Let me think about it', 'I will think and tell you']],
  ask_family: ['Wants to ask a family member first', ['I will ask my husband', 'Let me check with my son']],
  salary: ['Will renew after salary or next week', ['After my salary comes', 'Next week']],
  lastdate: ['Will renew on the last date', ['I will renew on the last date', 'I will do it near the due date']],
  dealer: ['The dealer gives a cheaper price', ['My dealer gives it cheaper', 'I will do it through the dealer']],
  agent: ['Their own agent handles the insurance', ['My agent handles it', 'I have my own agent']],
};
const BEFORE_ID = ['faq_who', 'faq_number', 'faq_fraud'];
/* the repair intents the script offers at every point (wait, hello and repeat also during the identity check): stand-ins
   until the script has its own, so these cases read the same before and after it does */
const REPAIR: Record<string, [string, string[]]> = {
  rep_notlistening: ['Says Ria is not listening', ['You are not listening', 'Listen to me']], rep_wait: ['Asks Ria to wait', ['Wait', 'One minute']],
  rep_repeat: ['Asks Ria to say it again', ['Can you repeat that?']], rep_slow: ['Asks Ria to speak slowly', ['Speak slowly']],
  rep_hello: ['Checks Ria is still there', ['Hello?', 'Are you there?']], rep_confused: ['Did not understand', ['I do not understand']],
};
const REPAIR_BEFORE_ID = ['rep_wait', 'rep_hello', 'rep_repeat'];
const FAQ = Object.keys(EXTRA).filter(k => k.startsWith('faq_'));
const OBJECTIONS = ['think', 'ask_family', 'salary', 'lastdate', 'dealer', 'agent'];

function extraOption(id: string, bare: boolean): IntentOption {
  const meta = INTENT_META[id];
  const [hint, examples] = EXTRA[id];
  return { id, label: meta?.examples[0] ?? examples[0], hint: meta?.hint ?? hint, examples: bare ? [] : [...(meta?.examples ?? examples)] };
}

const PATHS = {
  identity: [], goAhead: ['me'], offer: ['me', 'go'], channel: ['me', 'go', 'renew'], quotes: ['me', 'go', 'price'],
  quoteOk: ['me', 'go', 'price', 'q1'], advisorAsk: ['me', 'go', 'price', 'discount'], callbackTime: ['me', 'go', 'later'],
  callbackConfirm: ['me', 'go', 'later', 'slot0'], elseIns: ['me', 'go', 'elsewhere'], elseExp: ['me', 'go', 'elsewhere', 'insother'],
  sold: ['me', 'go', 'sold'], family: ['family'],
} as const satisfies Record<string, readonly string[]>;
type Point = keyof typeof PATHS;

function at(point: Point, bare = false): { turn: Turn; options: IntentOption[] } {
  const input: DialogueInput = {
    policy, rules, lang: 'en', now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'hi', 'hg', 'ta'].filter(hasPack), checks: { dnc: true, window: true },
  };
  const d = createDialogue(input);
  let turn = d.start();
  for (const id of PATHS[point]) turn = d.handle(id);
  const options = [...turn.expect];
  const have = new Set(options.map(o => o.id));
  const add = point === 'identity' || point === 'family' ? BEFORE_ID : [...FAQ, ...(point === 'offer' || point === 'quotes' || point === 'goAhead' ? OBJECTIONS : [])];
  for (const id of add) if (!have.has(id)) options.push(extraOption(id, bare));
  for (const id of point === 'identity' || point === 'family' ? REPAIR_BEFORE_ID : Object.keys(REPAIR)) {
    const meta = INTENT_META[id];
    if (!have.has(id)) options.push({ id, label: id, hint: meta?.hint ?? REPAIR[id][0], examples: [...(meta?.examples ?? REPAIR[id][1])] });
  }
  if (bare) for (const o of options) if (EXTRA[o.id]) Object.assign(o, extraOption(o.id, true));
  return { turn, options };
}

async function understand(point: Point, said: string, bare = false) {
  const { turn, options } = at(point, bare);
  const last = turn.say.map(l => l.text).join(' ');
  return nlu.classify({ heard: { text: said, english: said, audioSec: 1, ms: 1 }, options, lang: 'hg', lastLineEnglish: last });
}

type Then = { id: string; data?: Record<string, unknown> };
/** [point, what was heard, expected intent (null: not understood), follow-up, data] */
type Case = [Point, string, string | null, Then?, Record<string, unknown>?];

const T = (h: number, m = 0, day = 0) => {
  const hm = String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
  return day ? '2026-11-' + String(23 + day).padStart(2, '0') + 'T' + hm + ':00+05:30' : hm;
};

export const CASES: Case[] = [
  /* ---------- identity: "Am I speaking with ...?" ---------- */
  ['identity', 'haan ji main hi bol raha hoon', 'me'],
  ['identity', 'yes speaking', 'me'],
  ['identity', 'yeah this is him who is this', 'robot'],
  ['identity', 'हाँ जी मैं ही बोल रहा हूँ', 'me'],
  ['identity', 'जी बोलिए मैं ही हूँ', 'me'],
  ['identity', 'haan main hi hoon boliye kya baat hai', 'me', { id: 'go' }],
  ['identity', 'yes speaking but i am driving right now', 'me', { id: 'busy' }],
  ['identity', 'haan main hi hoon par abhi meeting mein hoon shaam ko call karna', 'me', { id: 'busy', data: { time: T(18, 30) } }],
  ['identity', 'ha bolo', 'me'],
  ['identity', 'यस स्पीकिंग', 'me'],
  ['identity', 'woh ghar pe nahi hai main unki wife bol rahi hoon', 'family'],
  ['identity', 'वो अभी घर पर नहीं हैं', 'family'],
  ['identity', 'papa bahar gaye hain', 'family'],
  ['identity', 'he is not available right now i am his son', 'family'],
  ['identity', 'woh so rahe hain abhi', 'family'],
  ['identity', 'galat number hai', 'wrongnum'],
  ['identity', 'is naam ka koi nahi hai yahan', 'wrongnum'],
  ['identity', 'इस नाम का कोई नहीं है', 'wrongnum'],
  ['identity', 'sorry you have the wrong number', 'wrongnum'],
  ['identity', 'main inhe nahi jaanta', 'wrongnum'],
  ['identity', 'aap kaun bol rahi ho', 'robot'],
  ['offer', 'aap kaun bol rahi ho', 'faq_who'],
  ['offer', 'who is this', 'faq_who'],
  ['identity', 'kis company se bol rahe ho', 'faq_who'],
  ['identity', 'आप कहाँ से बोल रही हैं', 'faq_who'],
  ['identity', 'which company are you calling from', 'faq_who'],
  ['identity', 'are you a robot', 'robot'],
  ['identity', 'kya aap robot ho', 'robot'],
  ['identity', 'mera number aapko kahan se mila', 'faq_number'],
  ['identity', 'how did you get my number', 'faq_number'],
  ['identity', 'आपको मेरा नंबर किसने दिया', 'faq_number'],
  ['identity', 'who gave you my number', 'faq_number'],
  ['identity', 'yeh fraud call toh nahi hai', 'faq_fraud'],
  ['identity', 'is this a spam call', 'faq_fraud'],
  ['identity', 'कहीं ये फ्रॉड कॉल तो नहीं', 'faq_fraud'],
  ['identity', 'how do i know you are genuine', 'faq_fraud'],
  ['identity', 'hindi mein baat karo', 'lang:hi'],
  ['identity', 'mujhe call mat karo dobara', 'dnc'],

  /* ---------- goAhead: "Do you have a minute?" ---------- */
  ['goAhead', 'haan bolo', 'go'],
  ['goAhead', 'ji bataiye kya baat hai', 'go'],
  ['goAhead', 'yes tell me', 'go'],
  ['goAhead', 'हाँ बताइए', 'go'],
  ['goAhead', 'ok go ahead', 'go'],
  ['goAhead', 'haan time hai bolo', 'go'],
  ['goAhead', 'abhi busy hoon', 'busy'],
  ['goAhead', 'main gaadi chala raha hoon', 'busy'],
  ['goAhead', 'I am driving right now', 'busy'],
  ['goAhead', 'मैं अभी मीटिंग में हूँ', 'busy'],
  ['goAhead', 'abhi baat nahi kar sakta baad mein call karo', 'busy'],
  ['goAhead', 'not a good time call me in the evening', 'busy', { id: 'time', data: { time: T(18, 30) } }],
  ['goAhead', 'busy hoon kal shaam 5 baje call karna', 'busy', { id: 'time', data: { time: T(17, 0, 1) } }],
  ['goAhead', 'abhi time nahi hai', 'busy'],
  ['goAhead', 'what is it about', 'go'],

  /* ---------- offer: "The renewal premium is ₹X. Shall I renew it?" ---------- */
  ['offer', 'haan kar do', 'renew'],
  ['offer', 'theek hai renew kar dijiye', 'renew'],
  ['offer', 'ok renew it', 'renew'],
  ['offer', 'yes please go ahead with the renewal', 'renew'],
  ['offer', 'हाँ रिन्यू कर दीजिए', 'renew'],
  ['offer', 'हाँ कर दो', 'renew'],
  ['offer', 'यस प्लीज़ रिन्यू इट', 'renew'],
  ['offer', 'chalo kar do link bhej do', 'renew'],
  ['offer', 'same policy continue kar do', 'renew'],
  ['offer', 'yes renew it send on whatsapp', 'renew', { id: 'wa' }],
  ['offer', 'haan renew karo whatsapp pe bhej dena', 'renew', { id: 'wa' }],
  ['offer', 'ok renew kar do lekin whatsapp nahi hai sms karna', 'renew', { id: 'sms' }],
  ['offer', 'हाँ कर दो व्हाट्सएप पर भेज दो', 'renew', { id: 'wa' }],
  ['offer', 'okay send me the link by sms', 'renew', { id: 'sms' }],
  ['offer', 'bahut mehenga hai', 'price'],
  ['offer', 'its too much yaar', 'price'],
  ['offer', 'that is very expensive', 'price'],
  ['offer', 'बहुत ज़्यादा है', 'price'],
  ['offer', 'pichle saal kam tha', 'price'],
  ['offer', 'kuch sasta option hai kya', 'price'],
  ['offer', 'budget nahi hai itna', 'price'],
  ['offer', 'discount milega kya', 'price'],
  ['offer', 'its too high call me tomorrow evening', 'price', { id: 'time', data: { time: T(18, 30, 1) } }],
  ['offer', 'mehenga hai baad mein baat karte hain', 'price', { id: 'later' }],
  ['offer', 'call me later', 'later'],
  ['offer', 'abhi nahi baad mein', 'later'],
  ['offer', 'kal call karna', 'later'],
  ['offer', 'not now maybe later', 'later'],
  ['offer', 'बाद में कॉल करना', 'later'],
  ['offer', 'call me tomorrow at 11', 'later', { id: 'time', data: { time: T(11, 0, 1) } }],
  ['offer', 'maine already renew kar liya', 'elsewhere'],
  ['offer', 'renew ho gaya hai pehle hi', 'elsewhere'],
  ['offer', 'i already renewed it last week', 'elsewhere'],
  ['offer', 'मैंने पहले ही करवा लिया', 'elsewhere'],
  ['offer', 'dusri company se karwa liya', 'elsewhere', { id: 'insother', data: { text: 'Dusri Company' } }],
  ['offer', 'dealer se karwa liya tha', 'elsewhere', { id: 'insother', data: { text: 'Dealer' } }],
  ['offer', 'I already renewed it with Insurer A', 'elsewhere', { id: 'insother', data: { text: 'Insurer A' } }],
  ['offer', 'insurer b se karwa liya pichle hafte', 'elsewhere', { id: 'insother', data: { text: 'Insurer B' } }],
  ['offer', 'gaadi bech di maine', 'sold'],
  ['offer', 'i sold the car last month', 'sold'],
  ['offer', 'गाड़ी बेच दी', 'sold'],
  ['offer', 'ab mere paas woh bike nahi hai', 'sold'],
  ['offer', 'not interested', 'notint'],
  ['offer', 'nahi chahiye', 'notint'],
  ['offer', 'मुझे नहीं करना', 'notint'],
  ['offer', 'no thanks i will do it myself', 'notint'],
  ['offer', 'main khud kar lunga online', 'notint'],
  ['offer', 'nahi', 'notint'],
  ['offer', 'no', 'notint'],
  ['offer', 'never', 'notint'],
  ['offer', 'abhi nahi chahiye', 'later'],
  ['offer', 'never call me again', 'dnc'],
  ['offer', 'kisi insaan se baat karao', 'human'],
  ['offer', 'connect me to a real person', 'human'],
  // soft objections
  ['offer', 'let me think about it', 'think'],
  ['offer', 'sochke batata hoon', 'think'],
  ['offer', 'सोच के बताता हूँ', 'think'],
  ['offer', 'dekhta hoon', 'think'],
  ['offer', 'i will let you know', 'think'],
  ['offer', 'give me some time to decide', 'think'],
  ['offer', 'husband se puchh ke bataungi', 'ask_family'],
  ['offer', 'i need to ask my son', 'ask_family'],
  ['offer', 'मैं अपने बेटे से पूछ के बताऊंगा', 'ask_family'],
  ['offer', 'ghar pe baat karke bataunga', 'ask_family'],
  ['offer', 'let me check with my wife', 'ask_family'],
  ['offer', 'papa se pooch ke batata hoon kal call karna', 'ask_family', { id: 'later' }],
  ['offer', 'salary aane ke baad karunga', 'salary'],
  ['offer', 'after my salary comes', 'salary'],
  ['offer', 'next week karenge', 'salary'],
  ['offer', 'agle mahine', 'salary'],
  ['offer', 'सैलरी आने के बाद', 'salary'],
  ['offer', 'abhi paise nahi hain', 'salary'],
  ['offer', 'last date pe kar dunga', 'lastdate'],
  ['offer', 'i will renew on the due date', 'lastdate'],
  ['offer', 'abhi to expiry mein time hai', 'lastdate'],
  ['offer', 'expiry se pehle kar dunga', 'lastdate'],
  ['offer', 'dealer sasta de raha hai', 'dealer'],
  ['offer', 'my dealer gives it cheaper', 'dealer'],
  ['offer', 'showroom wale kar denge', 'dealer'],
  ['offer', 'डीलर से करवा लूंगा', 'dealer'],
  ['offer', 'mera agent karta hai', 'agent'],
  ['offer', 'my agent handles it', 'agent'],
  ['offer', 'mera apna agent hai', 'agent'],
  ['offer', 'i have my own insurance advisor', 'agent'],
  // FAQs in the middle of the offer
  ['offer', 'idv kya hai', 'faq_idv'],
  ['offer', 'what is the idv of my car', 'faq_idv'],
  ['offer', 'आईडीवी कितनी है', 'faq_idv'],
  ['offer', 'gaadi ki value kitni rakhi hai', 'faq_idv'],
  ['offer', 'ncb kitna hai mera', 'faq_ncb'],
  ['offer', 'what is no claim bonus', 'faq_ncb'],
  ['offer', 'एनसीबी मिलेगा क्या', 'faq_ncb'],
  ['offer', 'claim kiya tha to ncb chala jayega kya', 'faq_claim_ncb'],
  ['offer', 'will i lose my ncb if i make a claim', 'faq_claim_ncb'],
  ['offer', 'क्लेम करने से बोनस कट जाएगा क्या', 'faq_claim_ncb'],
  ['offer', 'premium itna kyun badh gaya', 'faq_price_up'],
  ['offer', 'why is it higher than last year', 'faq_price_up'],
  ['offer', 'पिछले साल से ज़्यादा क्यों है', 'faq_price_up'],
  ['offer', 'why so expensive this time', 'faq_price_up'],
  ['offer', 'isme kya kya cover hota hai', 'faq_cover'],
  ['offer', 'is it comprehensive or third party', 'faq_cover'],
  ['offer', 'what does the policy cover', 'faq_cover'],
  ['offer', 'कवर क्या क्या है', 'faq_cover'],
  ['offer', 'zero dep hai isme', 'faq_addons'],
  ['offer', 'roadside assistance milega', 'faq_addons'],
  ['offer', 'ज़ीरो डेप है क्या', 'faq_addons'],
  ['offer', 'engine protection add on hai kya', 'faq_addons'],
  ['offer', 'payment kaise karna hai', 'faq_pay'],
  ['offer', 'can i pay by upi', 'faq_pay'],
  ['offer', 'emi ka option hai kya', 'faq_pay'],
  ['offer', 'पेमेंट कैसे करना है', 'faq_pay'],
  ['offer', 'card se pay ho jayega', 'faq_pay'],
  ['offer', 'kya kya documents chahiye', 'faq_docs'],
  ['offer', 'do i need to upload anything', 'faq_docs'],
  ['offer', 'कौन से डॉक्यूमेंट्स चाहिए', 'faq_docs'],
  ['offer', 'link safe hai na', 'faq_link'],
  ['offer', 'how long is the link valid', 'faq_link'],
  ['offer', 'लिंक कब तक चलेगा', 'faq_link'],
  ['offer', 'agar due date nikal gayi to kya hoga', 'faq_lapse'],
  ['offer', 'what happens if i miss the due date', 'faq_lapse'],
  ['offer', 'will there be an inspection', 'faq_lapse'],
  ['offer', 'अगर लेट हो गया तो क्या होगा', 'faq_lapse'],
  ['offer', 'company change kar sakte hain kya', 'faq_switch'],
  ['offer', 'can i switch to a different insurer', 'faq_switch'],
  ['offer', 'dusri company ka quote dikhao', 'faq_switch'],
  ['offer', 'कंपनी बदल सकते हैं क्या', 'faq_switch'],
  ['offer', 'aapko mera number kaise mila', 'faq_number'],
  ['offer', 'ye fraud to nahi hai na', 'faq_fraud'],
  ['offer', 'aap kis company se ho', 'faq_who'],

  /* ---------- channel: "WhatsApp or SMS?" ---------- */
  ['channel', 'whatsapp pe bhej do', 'wa'],
  ['channel', 'whatsapp', 'wa'],
  ['channel', 'व्हाट्सएप पर भेज दीजिए', 'wa'],
  ['channel', 'haan whatsapp theek hai', 'wa'],
  ['channel', 'whats app kar do', 'wa'],
  ['channel', 'sms karo', 'sms'],
  ['channel', 'mere paas whatsapp nahi hai', 'sms'],
  ['channel', 'i do not use whatsapp send a text', 'sms'],
  ['channel', 'एसएमएस कर दो', 'sms'],
  ['channel', 'normal message bhej do', 'sms'],
  ['channel', 'whatsapp nahi sms', 'sms'],
  ['channel', 'card number le lo abhi', 'card'],
  ['channel', 'otp bata deta hoon', 'card'],
  ['channel', 'ओटीपी बता दूं', 'card'],
  ['channel', 'is the link safe', 'faq_link'],
  ['channel', 'upi se pay kar sakte hain kya', 'faq_pay'],

  /* ---------- quotes: "Insurer A at ₹13,050 or Insurer C at ₹11,050" ---------- */
  ['quotes', 'pehla wala', 'q1'],
  ['quotes', 'doosra wala de do', 'q2'],
  ['quotes', 'sasta wala', 'q2'],
  ['quotes', 'the second one please', 'q2'],
  ['quotes', 'पहला वाला', 'q1'],
  ['quotes', 'दूसरा वाला', 'q2'],
  ['quotes', 'details whatsapp pe bhej do', 'details', { id: 'wa' }],
  ['quotes', 'send me the details i will check', 'details'],
  ['quotes', 'still too high any discount', 'discount'],
  ['quotes', 'aur kam karo', 'discount'],
  ['quotes', 'डिस्काउंट दो', 'discount'],
  ['quotes', 'not interested', 'notint'],
  ['quotes', 'let me think', 'think'],
  ['quotes', 'husband se pooch ke batati hoon', 'ask_family'],
  ['quotes', 'what is the difference in cover', 'faq_cover'],

  /* ---------- quoteOk / advisorAsk / callbackConfirm / sold: yes or no ---------- */
  ['quoteOk', 'haan theek hai', 'ok'],
  ['quoteOk', 'ok whatsapp pe bhejo', 'ok', { id: 'wa' }],
  ['advisorAsk', 'haan call karwa do', 'yes'],
  ['advisorAsk', 'haan kal subah 11 baje', 'yes', { id: 'time', data: { time: T(11, 0, 1) } }],
  ['advisorAsk', 'yes tomorrow after lunch', 'yes', { id: 'time', data: { time: T(14, 0, 1) } }],
  ['advisorAsk', 'nahi rehne do', 'no'],
  ['advisorAsk', 'no thanks', 'no'],
  ['advisorAsk', 'नहीं जी', 'no'],
  ['advisorAsk', 'हाँ ठीक है', 'yes'],
  ['callbackConfirm', 'haan sahi hai', 'right'],
  ['callbackConfirm', 'yes correct', 'right'],
  ['callbackConfirm', 'nahi 6 baje ke baad karna', 'no', { id: 'time', data: { time: T(18, 30) } }],
  ['callbackConfirm', 'no make it sunday evening', 'no', { id: 'time', data: { time: '2026-11-29T18:30:00+05:30' } }],
  ['callbackConfirm', 'जी हाँ सही है', 'right'],
  ['sold', 'haan nayi gaadi li hai', 'yes'],
  ['sold', 'nahi abhi nahi', 'no'],

  /* ---------- times ---------- */
  ['callbackTime', 'kal shaam 5 baje', 'time', undefined, { time: T(17, 0, 1) }],
  ['callbackTime', 'parso subah 11 baje', 'time', undefined, { time: T(11, 0, 2) }],
  ['callbackTime', 'after lunch', 'time', undefined, { time: T(14, 0) }],
  ['callbackTime', 'sunday evening', 'time', undefined, { time: '2026-11-29T18:30:00+05:30' }],
  ['callbackTime', 'after 7', 'time', undefined, { time: T(19, 30) }],
  ['callbackTime', 'कल शाम पांच बजे', 'time', undefined, { time: T(17, 0, 1) }],
  ['callbackTime', 'परसों सुबह ग्यारह बजे', 'time', undefined, { time: T(11, 0, 2) }],
  ['callbackTime', 'raat ko 8 baje', 'time', undefined, { time: T(20, 0) }],
  ['callbackTime', 'office ke baad', 'time', undefined, { time: T(18, 30) }],
  ['callbackTime', 'ek ghante baad', 'time', undefined, { time: T(12, 0) }],
  ['callbackTime', 'call me in half an hour', 'time', undefined, { time: T(11, 30) }],
  ['callbackTime', 'saadhe chaar baje', 'slot2'],
  ['callbackTime', 'saadhe paanch baje', 'time', undefined, { time: T(17, 30) }],
  ['callbackTime', 'dhai baje', 'time', undefined, { time: T(14, 30) }],
  ['callbackTime', 'somvar subah', 'time', undefined, { time: '2026-11-30T10:30:00+05:30' }],
  ['callbackTime', 'शनिवार शाम को', 'time', undefined, { time: '2026-11-28T18:30:00+05:30' }],
  ['callbackTime', 'kal dopahar 3 baje ke aas paas', 'time', undefined, { time: T(15, 0, 1) }],
  ['callbackTime', 'tomorrow 4 pm', 'slot2'],
  ['callbackTime', 'kal 11 baje', 'slot1'],
  ['callbackTime', 'tomorrow 6 pm', 'time', undefined, { time: T(18, 0, 1) }],
  ['callbackTime', '7 baje ke baad', 'time', undefined, { time: T(19, 30) }],
  ['callbackTime', 'tomorrow', null],
  ['callbackTime', 'at 11 in the morning', 'slot1'],
  ['callbackTime', 'kal', null],

  /* ---------- family: "When is a good time to reach him?" ---------- */
  ['family', 'shaam ko', 'eve'],
  ['family', 'evening after 6', 'eve'],
  ['family', 'kal subah', 'mor'],
  ['family', 'tomorrow morning', 'mor'],
  ['family', 'kal dopahar 2 baje', 'time', undefined, { time: T(14, 0, 1) }],
  ['family', 'aap kaun', 'faq_who'],

  /* ---------- already renewed elsewhere: "With which insurer?" / "When does it end?" ---------- */
  ['elseIns', 'kisi aur company se', 'insother'],
  ['elseIns', 'online kar liya', 'insother'],
  ['elseIns', 'nahi bataunga', 'skip'],
  ['elseIns', 'chhodo', 'skip'],
  ['elseExp', 'agle saal isi time', 'expsame'],
  ['elseExp', 'pata nahi', 'expskip'],
  ['elseExp', 'पता नहीं', 'expskip'],
  ['elseExp', 'not sure', 'expskip'],

  /* ---------- "no" vs "not now" vs "never" vs "not interested" ---------- */
  ['offer', 'not now', 'later'],
  ['offer', 'no not now call later', 'later'],
  ['offer', 'nahi abhi nahi', 'later'],
  ['offer', 'abhi nahi yaar', 'later'],
  ['offer', 'kabhi nahi karunga renew', 'notint'],
  ['offer', 'mujhe renew nahi karna hai', 'notint'],
  ['offer', 'i dont want to renew', 'notint'],
  ['offer', 'i will never renew with you', 'notint'],
  ['offer', 'dobara call mat karna', 'dnc'],
  ['offer', 'abhi call mat karo shaam ko karna', 'later', { id: 'time', data: { time: T(18, 30) } }],
  ['goAhead', 'do not call me now i am driving', 'busy'],
  ['channel', 'dont want whatsapp', 'sms'],
  ['channel', 'whatsapp mat bhejo sms karo', 'sms'],
  ['advisorAsk', 'nahi nahi koi zarurat nahi', 'no'],

  /* ---------- messy speech to text ---------- */
  ['offer', 'umm haan haan theek hai renew kar do', 'renew'],
  ['offer', 'acha acha thik h kar do', 'renew'],
  ['offer', 'ok fine', 'renew'],
  ['offer', 'the premium is fine renew it', 'renew'],
  ['goAhead', 'hello haan ji bolo', 'go'],
  ['channel', 'ya ya send it on whatsapp', 'wa'],
  ['channel', 'whats up pe bhej do', 'wa'],
  ['offer', 'yaar bahut costly hai ye', 'price'],
  ['offer', 'premium jyada lag raha hai', 'price'],
  ['offer', 'idv kitna h', 'faq_idv'],
  ['offer', 'ncb protect hai kya', 'faq_addons'],
  ['offer', 'kya ye link safe h', 'faq_link'],
  ['offer', 'ye kaun si company h', 'faq_who'],
  ['offer', 'mere ko sochna padega', 'think'],
  ['offer', 'mere husband decide karte hain', 'ask_family'],
  ['offer', 'wife se discuss karke bataunga', 'ask_family'],
  ['offer', 'mera beta dekhta hai ye sab', 'ask_family'],
  ['offer', 'tankhwah aane do phir karte hain', 'salary'],
  ['offer', 'month end tak karunga', 'salary'],
  ['offer', 'due date ke aas paas karunga', 'lastdate'],
  ['offer', 'showroom se sasta mil raha hai', 'dealer'],
  ['offer', 'mere dealer ne bola hai woh kar dega', 'dealer'],
  ['offer', 'lic agent hai mera wahi karta hai', 'agent'],

  /* ---------- Hindi in Devanagari ---------- */
  ['offer', 'मेरा एजेंट करता है', 'agent'],
  ['offer', 'मेरे पति से पूछना पड़ेगा', 'ask_family'],
  ['offer', 'मैं सोचकर बताता हूँ', 'think'],
  ['offer', 'अगले हफ्ते करेंगे', 'salary'],
  ['offer', 'आईडीवी क्या होता है', 'faq_idv'],
  ['offer', 'ये कौन सी कंपनी है', 'faq_who'],
  ['offer', 'क्या मैं ईएमआई में पे कर सकता हूँ', 'faq_pay'],
  ['offer', 'मेरा नंबर आपको कैसे मिला', 'faq_number'],
  ['offer', 'प्रीमियम इतना क्यों बढ़ गया', 'faq_price_up'],
  ['offer', 'नहीं चाहिए', 'notint'],
  ['offer', 'अभी नहीं बाद में', 'later'],
  ['offer', 'डीलर सस्ता दे रहा है', 'dealer'],
  ['offer', 'पॉलिसी में क्या क्या कवर है', 'faq_cover'],
  ['offer', 'लिंक सेफ है ना', 'faq_link'],
  ['offer', 'कौन कौन से कागज़ चाहिए', 'faq_docs'],
  ['offer', 'क्लेम किया था तो एनसीबी मिलेगा', 'faq_claim_ncb'],

  /* ---------- English written in Devanagari (hi-IN recogniser) ---------- */
  ['offer', 'आई विल थिंक', 'think'],
  ['offer', 'नॉट इंटरेस्टेड', 'notint'],
  ['offer', 'कॉल मी लेटर', 'later'],
  ['offer', 'ओके सेंड ऑन व्हाट्सएप', 'renew', { id: 'wa' }],
  ['offer', 'वेरी एक्सपेंसिव', 'price'],
  ['offer', 'आई ऑलरेडी रिन्यूड', 'elsewhere'],
  ['offer', 'नो थैंक्स', 'notint'],
  ['offer', 'व्हाट इज आईडीवी', 'faq_idv'],
  ['channel', 'व्हाट्सएप', 'wa'],

  /* ---------- two things in one answer ---------- */
  ['offer', 'haan kar do aur link sms pe bhejna', 'renew', { id: 'sms' }],
  ['offer', 'theek hai whatsapp kar dena link', 'renew', { id: 'wa' }],
  ['offer', 'abhi busy hoon kal subah call karna', 'later', { id: 'time', data: { time: T(10, 30, 1) } }],
  ['offer', 'bahut mehenga hai discount do', 'price'],
  ['quotes', 'second wala whatsapp pe bhej do', 'q2', { id: 'wa' }],
  ['quotes', 'pehla wala sms karo', 'q1', { id: 'sms' }],
  ['advisorAsk', 'haan theek hai shaam 6 baje ke baad', 'yes', { id: 'time', data: { time: T(18, 30) } }],
  ['callbackConfirm', 'nahi kal karna 4 baje', 'no', { id: 'time', data: { time: T(16, 0, 1) } }],
  ['goAhead', 'haan bolo but jaldi', 'go'],

  /* ---------- words shared between intents ---------- */
  ['quotes', 'which company is cheaper', 'q2'],
  ['channel', 'same number pe whatsapp kar do', 'wa'],
  ['offer', 'already renewed through my agent', 'elsewhere', { id: 'insother', data: { text: 'Agent' } }],
  ['offer', 'agent se karwa liya', 'elsewhere', { id: 'insother', data: { text: 'Agent' } }],
  ['offer', 'i renewed with another company', 'elsewhere', { id: 'insother', data: { text: 'Another Company' } }],
  ['offer', 'speak to my husband he decides', 'ask_family'],
  ['offer', 'ghar pe kisi se baat karke bataunga', 'ask_family'],
  ['offer', 'i want to talk to your agent', 'human'],
  ['identity', 'speaking who is calling', 'robot'],
  ['offer', 'yes but what is the idv', 'faq_idv'],
  ['offer', 'okay renew it can i pay by upi', 'renew', { id: 'faq_pay' }],
  ['offer', 'is the link safe ok renew it', 'renew', { id: 'faq_link' }],
  ['offer', 'idv kya hai aur ncb kitna hai', 'faq_idv', { id: 'faq_ncb' }],
  ['offer', 'i sold the car please remove my number', 'dnc'],
  ['offer', 'not interested and do not call me again', 'dnc'],
  ['goAhead', 'no no i am not busy tell me', 'go'],
  ['goAhead', 'i am not driving go ahead', 'go'],
  ['goAhead', 'busy nahi hoon bolo', 'go'],
  ['offer', 'date nikal gayi toh kya hoga', 'faq_lapse'],
  ['offer', 'last year it was less why so much', 'faq_price_up'],
  ['quotes', 'is option one comprehensive', 'faq_cover'],
  ['quotes', 'the comprehensive one', null],

  /* ---------- noise ---------- */
  ['offer', 'hmm', null],
  // "yes yes, hello hello" is checking the line, not a decision to renew (repair.test.ts has the rest)
  ['offer', 'haan haan hello hello', 'rep_hello'],
  ['offer', 'aaj mausam bahut accha hai', null],
  ['quotes', 'hello', 'rep_hello'],
  ['offer', 'why were you not listening to me', 'rep_notlistening'],
];

describe('understanding coverage across the script', () => {
  it('has at least 200 utterances', () => { expect(CASES.length).toBeGreaterThanOrEqual(200); });
  it.each(CASES.map((c, i) => [i, ...c] as const))('#%i [%s] %s', async (_i, point, said, intent, then, data) => {
    const r = await understand(point, said);
    expect([said, r.intent]).toEqual([said, intent]);
    if (intent) {
      expect(r.source).toBe('rules');
      expect(r.confidence).toBeGreaterThanOrEqual(0.55);
    }
    const got = (r.data as { then?: Then } | undefined)?.then;
    if (then) expect(got).toEqual(then);
    else if (intent) expect([said, got]).toEqual([said, undefined]);
    if (data) expect(r.data).toMatchObject(data);
  });
});

describe('the FAQ and objection intents are understood by their cues alone (no examples)', () => {
  const ids = new Set([...FAQ, ...OBJECTIONS]);
  const sample = CASES.filter(c => c[2] && ids.has(c[2]));
  it.each(sample)('[%s] %s', async (point, said, intent) => {
    const r = await understand(point, said, true);
    expect([said, r.intent]).toEqual([said, intent]);
  });
});

describe('a question is not understood where it is not on offer, and does not become another answer', () => {
  const ids = new Set([...FAQ, ...OBJECTIONS]);
  const cases: Array<[Point, string]> = [
    ['channel', 'idv kya hai'], ['quoteOk', 'mera agent karta hai'], ['advisorAsk', 'zero dep hai kya'],
  ];
  it.each(cases)('[%s] %s', async (point, said) => {
    const { turn } = at(point);
    const last = turn.say.map(l => l.text).join(' ');
    const options = turn.expect.filter(o => !ids.has(o.id));
    const r = await nlu.classify({ heard: { text: said, english: said, audioSec: 1, ms: 1 }, options, lang: 'hg', lastLineEnglish: last });
    expect(r.intent === null || r.intent === 'no' || r.intent === 'notint').toBe(true);
  });
});

/* The script's own English examples (INTENT_META) are understood as their intent at a point that offers it, so the
   two sides stay in step as examples are added. A few examples honestly say two things; their other reading is
   allowed where the script offers a closer intent. */
const POINT_OF: Record<string, Point> = {
  me: 'identity', family: 'identity', wrongnum: 'identity', robot: 'identity', go: 'goAhead', busy: 'goAhead',
  renew: 'offer', price: 'offer', later: 'offer', elsewhere: 'offer', sold: 'offer', notint: 'offer', wa: 'channel', sms: 'channel',
  card: 'channel', q1: 'quotes', q2: 'quotes', details: 'quotes', discount: 'quotes', yes: 'advisorAsk', no: 'advisorAsk',
  right: 'callbackConfirm', ok: 'quoteOk', skip: 'elseIns', insother: 'elseIns', expsame: 'elseExp', expskip: 'elseExp',
  eve: 'family', mor: 'family', time: 'callbackTime',
  rep_notlistening: 'offer', rep_wait: 'offer', rep_repeat: 'offer', rep_slow: 'offer', rep_hello: 'offer', rep_confused: 'offer',
};
const ALSO: Record<string, string[]> = {
  'Who is this?': ['faq_who'], 'Why are you calling?': ['faq_who'], 'I will think and tell you': ['think'],
  'Let me think about it': ['think'], 'I will decide later': ['think'], 'Send it on WhatsApp, I will check': ['think'],
  'I will renew through the dealer': ['dealer'], 'Done through my dealer': ['dealer'], 'Not needed': ['notint'],
  'Tomorrow at 3 pm': ['slot1', 'slot2'], 'After lunch tomorrow': ['slot1', 'slot2'], 'Call me at 5': ['slot2'],
  'Saturday morning at 11': ['slot1'], 'Through my bank': ['agent'], 'Does not matter': ['expskip'],
  'Last year it was less': ['faq_price_up'], 'Okay': ['ok', 'yes', 'right', 'wa'], 'Fine': ['ok', 'yes', 'right', 'wa'],
};

describe("the script's own examples are understood as their intent", () => {
  const cases: Array<[Point, string, string]> = [];
  for (const [id, meta] of Object.entries(INTENT_META)) {
    const point = POINT_OF[id] ?? (FAQ.includes(id) || OBJECTIONS.includes(id) ? 'offer' : undefined);
    if (!point) continue;
    for (const ex of meta.examples) cases.push([point, ex, id]);
  }
  it.each(cases)('[%s] %s', async (point, said, id) => {
    const r = await understand(point, said);
    expect([said, [id, ...(ALSO[said] ?? [])].includes(r.intent ?? '') ? id : r.intent]).toEqual([said, id]);
  });
});
