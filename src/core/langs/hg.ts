/* Hinglish: Hindi sentences with the English words people use for them on the phone (policy, renewal,
   premium, link, details ...), written in Roman letters. A draft written from the English and Hindi packs;
   every line, reply and message waits for a native reviewer (docs/langs/hg-review.md).

   As in the Hindi pack, Ria speaks as a woman (main bol rahi hoon, bhej deti hoon) and says aap; sentences
   addressed to the customer avoid verb forms that change with the customer's gender, because the lines do
   not know it, and customer replies avoid the speaker's gender for the same reason. The customer's name is
   followed by "ji". Amounts are written with ₹ and Indian grouping, dates with English month names ("5
   December"), times the spoken way ("kal subah 11 baje", "saadhe 4 baje").

   The speech provider speaks and transcribes it as Hindi (providerCode hi-IN, speech-to-text in code-mixed
   mode). */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { inr } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
const dayOf = (date: string): number => new Date(date + 'T00:00:00Z').getUTCDay();
/* part of the day said before the hour, with the same limits as the Hindi pack */
const period = (h: number): string => h < 12 ? 'subah' : h < 16 ? 'dopahar' : h < 19 ? 'shaam' : 'raat';
/* the clock as people say it: 4 baje, sava 4, saadhe 4 (dedh and dhaai for 1:30 and 2:30), paune 5 */
const spokenClock = (h: number, m: number): string => {
  const hh = ((h + 11) % 12) + 1, next = (hh % 12) + 1;
  if (m === 0) return hh + ' baje';
  if (m === 30) return hh === 1 ? 'dedh baje' : hh === 2 ? 'dhaai baje' : 'saadhe ' + hh + ' baje';
  if (m === 15) return 'sava ' + hh + ' baje';
  if (m === 45) return 'paune ' + next + ' baje';
  return hh + ' bajkar ' + m + ' minute pe';
};
const writtenClock = (h: number, m: number): string => ((h + 11) % 12) + 1 + ':' + String(m).padStart(2, '0') + ' baje';
const dayWord = (date: string, now: Date, written: boolean): string => {
  const d = diffDays(istDate(now), date);
  if (d === 0) return 'aaj';
  if (d === 1) return 'kal';
  if (d === 2 && !written) return 'parson';
  return (written ? WEEKDAYS[dayOf(date)] + ', ' : '') + spokenDate(date) + ' ko';
};
const named = (p: { name: string; nameByLang?: Record<string, string> }): string => (p.nameByLang?.hg ?? p.name) + ' ji';

export const hg: LangPack = {
  meta: {
    code: 'hg', name: 'Hinglish', nativeName: 'Hinglish', providerCode: 'hi-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'Namaste', afternoon: 'Namaste', evening: 'Namaste' },
    due: { today: 'aaj khatam ho raha hai', tomorrow: 'kal khatam ho raha hai', days: '{{n}} din mein khatam ho raha hai' },
    honorific: { M: '', F: '' },
    ordinals: ['Pehla', 'Doosra'],
    months: MONTHS,
    vehicles: { Sedan: 'sedan', Hatchback: 'hatchback', Motorcycle: 'bike', Scooter: 'scooter', 'Compact SUV': 'compact SUV', MPV: 'MPV' },
    languageNames: { en: 'English', ta: 'Tamil', hi: 'Hindi', hg: 'Hinglish', bn: 'Bengali', te: 'Telugu', kn: 'Kannada', ml: 'Malayalam', mr: 'Marathi', gu: 'Gujarati', pa: 'Punjabi', or: 'Odia', as: 'Assamese' },
  },
  lines: {
    open1: '{{greeting}}, main {{agent}} bol rahi hoon, {{broker}} ki taraf se ek AI assistant.',
    open2: 'Yeh call record ho sakti hai. Kya meri baat {{customer}} se ho rahi hai?',
    robot: 'Ji haan, main {{agent}} hoon, {{broker}} ki AI assistant. Aap chahein toh main hamari team mein kisi se aapki baat karwa sakti hoon. Kya meri baat {{customer}} se ho rahi hai?',
    confirmed: 'Thank you ji. Main aapki gaadi ke insurance renewal ke liye call kar rahi hoon. Ek minute baat kar sakte hain?',
    confirmedCallback: 'Thank you ji. Jaisa tay hua tha, main aapki gaadi ke insurance renewal ke liye dobara call kar rahi hoon. Ek minute baat kar sakte hain?',
    offer1: 'Aapka {{vehicle}} insurance {{insurer}} ke saath hai, aur yeh {{due}}. Gaadi ka number {{reg_last4}} pe end hota hai.',
    offer2Premium: 'Renewal premium {{premium}} hai.',
    offer2Ncb: 'Aur aapka {{ncb}} percent no-claim bonus is premium mein bana rahega.',
    offer2Ask: 'Toh kya renew kar dein?',
    renew1: 'Badhiya. Main isi number pe WhatsApp par ek secure payment link bhej deti hoon.',
    renew2: 'Ek zaroori baat: is call pe card details, OTP ya password please mat batayiye. WhatsApp theek rahega, ya SMS pe bhej doon?',
    cardStop: 'Ek second, please yeh is call pe mat batayiye. Yeh safe nahi hai. Main aapko ek secure payment link bhej deti hoon. WhatsApp theek rahega, ya SMS pe bhej doon?',
    linkDone: 'Ho gaya. Ek minute mein link aa jayega. Thank you, aapka din achha rahe.',
    price1: 'Ji, samajh sakti hoon. Aapke liye kuch aur options bhi hain.',
    quote: '{{ordinal}} option hai {{insurer}}, {{premium}} mein, {{highlight}}.',
    quoteNote: '{{ordinal}} option hai {{insurer}}, {{premium}} mein. {{highlight}}.',
    quotePlain: '{{ordinal}} option hai {{insurer}}, {{premium}} mein.',
    priceAsk: 'Inmein se koi theek laga? Ya main details WhatsApp pe bhej doon?',
    quoteChosen: 'Theek hai. Main {{insurer}} ke {{premium}} wale option ka payment link WhatsApp pe bhej deti hoon. Bas is call pe card details ya OTP mat batayiye.',
    discount: 'Is call pe main koi discount nahi de sakti, aur jo pakka nahi hai uska promise nahi karna chahti. Main hamare advisor se aapko call karwa sakti hoon. Karwa doon?',
    askTime: 'Aapke liye kaunsa time theek rahega?',
    advisorBooked: 'Theek hai, toh hamare advisor aapko {{slot}} call karenge. Thank you, aapka din achha rahe.',
    sendDetails: 'Zaroor. Main renewal details aur saare quotes WhatsApp pe bhej deti hoon. Aapko dobara kab call karoon?',
    later1: 'Koi baat nahi. Aapke liye kaunsa time theek rahega?',
    laterConfirm: 'Toh main aapko {{slot}} call karungi. Theek hai?',
    laterClose: 'Thank you ji. Tab baat karte hain.',
    else1: 'Achha, batane ke liye thank you. Main records mein update kar deti hoon. Kis insurance company se renew karwaya, bata sakte hain? Na batana chahein toh koi baat nahi.',
    else2: 'Thank you. Aur nayi policy kab khatam hogi, pata hai? Yeh bhi na batana chahein toh koi baat nahi.',
    elseClose: 'Thank you. Gaadi dhyan se chalaiyega.',
    sold1: 'Batane ke liye thank you, main records mein update kar deti hoon. Agar aapne koi nayi gaadi li hai, toh kya {{broker}} uske insurance ke liye aapko call kare?',
    soldYes: 'Thank you. Hamari team ek working day ke andar aapko call karegi. Namaste.',
    soldNo: 'Koi baat nahi. Thank you, gaadi dhyan se chalaiyega.',
    human1: 'Zaroor. Main abhi aapko {{broker}} ki team se connect kar rahi hoon. Bas line pe bane rahiye.',
    notInt: 'Ji, samajh gayi. Aapke time ke liye thank you. Namaste.',
    dnc: 'Ji, bilkul. Maine aapki request note kar li hai. Pareshani ke liye sorry. Namaste.',
    wrong1: 'Thank you. Unse baat karne ke liye kaunsa time theek rahega? Main koi details share nahi karungi.',
    unavailClose: 'Thank you. Hum {{slot}} phir se call karenge. Namaste.',
    wrongNum: 'Sorry, aapko disturb kiya. Thank you.',
    voicemail: 'Namaste, main {{agent}} bol rahi hoon, {{broker}} ki AI assistant. Gaadi ke insurance renewal ke baare mein call kiya tha. Please isi number pe humein call back kijiye. Thank you.',
    unclear1: 'Sorry, ek baar phir se bolenge?',
    unclear2: 'Sorry, mujhe theek se samajh nahi aa raha. Main aapko hamari team mein kisi se connect kar deti hoon.',
    silence1: 'Hello? Mujhe aapki awaaz nahi aa rahi. Kya aap line pe hain?',
    silenceEnd: 'Mujhe abhi bhi aapki awaaz nahi aa rahi, toh main baad mein phir call karungi. Thank you. Namaste.',
    endEarly: 'Sorry, mujhe yeh call abhi end karni padegi. Hum aapko phir se call karenge. Thank you.',
    switched: 'Haan ji, bilkul, Hindi mein baat karte hain.',
    rephraseIdentity: 'Sorry, main theek se samajh nahi paayi. Kya meri baat {{customer}} se ho rahi hai? Bas haan ya nahi boliye.',
    rephraseYesNo: 'Sorry, main theek se samajh nahi paayi. Bas haan ya nahi boliye.',
    rephraseRenew: 'Sorry, main theek se samajh nahi paayi. Kya main aapki policy renew kar doon? Bas haan ya nahi boliye.',
    rephraseChannel: 'Sorry, main theek se samajh nahi paayi. Payment link WhatsApp pe bhejoon, ya SMS pe?',
    rephraseTime: 'Sorry, main theek se samajh nahi paayi. Kab call karna theek rahega? Jaise aaj shaam, ya kal subah.',
    rephraseQuote: 'Sorry, main theek se samajh nahi paayi. Pehla option lenge, ya doosra? Ya main details WhatsApp pe bhej doon?',
    choicesYesNo: 'Haan, ya nahi?',
    choicesChannel: 'WhatsApp, ya SMS?',
    choicesTime: 'Shaam ko, ya subah? Ya koi bhi time bata dijiye.',
    choicesQuote: 'Pehla, ya doosra?',
    choicesSkip: 'Koi baat nahi, aap bas skip bhi bol sakte hain.',
  },
  replies: {
    me: { says: 'Haan ji, main hi hoon.' },
    family: { says: '{{first}} abhi ghar pe nahi hain. Main unki family se hoon.' },
    wrongnum: { says: 'Sorry, aapne galat number lagaya hai.' },
    robot: { says: 'Ek minute, aap robot ho kya?' },
    go: { says: 'Haan, bolo.' },
    busy: { says: 'Abhi thoda busy hoon. Baad mein call karo.' },
    renew: { says: 'Haan ji, renew kar do.' },
    price: { says: 'Yeh toh bahut zyada hai. Kuch sasta nahi hai kya?' },
    later: { says: 'Baad mein call karo, please.' },
    elsewhere: { says: 'Maine toh pichhle hafte hi renew karwa liya.' },
    sold: { says: 'Woh gaadi toh maine bech di.' },
    human: { says: 'Mujhe kisi insaan se baat karni hai, please.' },
    notint: { says: 'Interest nahi hai, thank you.' },
    dnc: { says: 'Please mujhe dobara call mat karna.' },
    wa: { says: 'WhatsApp pe bhej do.' },
    sms: { says: 'SMS pe bhej do.' },
    card: { says: 'Main apna card number abhi bata doon?' },
    q1: { says: 'Pehla wala option, link bhej do.' },
    q2: { says: 'Doosra wala option, link bhej do.' },
    details: { says: 'Bas details WhatsApp pe bhej do.' },
    discount: { says: 'Abhi bhi zyada hai. Kuch discount mil sakta hai?' },
    yesAdvisor: { says: 'Haan ji, karwa do.' },
    noThanks: { says: 'Nahi, thank you.' },
    yesNewVehicle: { says: 'Haan ji, call karwa do.' },
    right: { says: 'Haan, sahi hai.' },
    notRight: { says: 'Nahi, kisi aur time pe karo.' },
    skip: { says: 'Woh rehne do, nahi batana.' },
    ok: { says: 'Theek hai, thank you.' },
    eve: { says: 'Shaam 6 baje ke baad call karo.' },
    mor: { says: 'Kal subah call kar lena.' },
    slot: { says: 'Haan, {{slot}} theek rahega.' },
    otherTime: { says: 'Kisi aur time pe call karo, please.' },
    ins: { says: '{{insurer}} se karwaya hai.' },
    insOther: { says: 'Kisi doosri company se.' },
    expsame: { says: 'Agle saal {{date}} ke aaspaas khatam hogi.' },
    expskip: { says: 'Pakka pata nahi.' },
    lang: { says: '{{language}} mein baat kar sakte hain?' },
  },
  messages: {
    payment: 'Namaste {{customer_name}}, yeh message {{broker_name}} ki taraf se hai. Aapki gaadi ({{vehicle}}, number ending {{registration_last4}}) ka insurance renew karne ke liye: {{insurer}}, premium ₹{{premium}}. Hum call ya chat pe kabhi bhi card details, OTP ya password nahi maangte. Aapka secure link: {{payment_link}}',
    missed: 'Namaste {{customer_name}}, yeh message {{broker_name}} ki taraf se hai. Aapki gaadi ka insurance {{expiry_date}} ko renew hona hai, isi ke liye humne aapko call kiya tha. Aap isi number pe humein call back kar sakte hain, ya reply mein apna convenient time bhej dijiye.',
    callback: 'Namaste {{customer_name}}, baat ke mutabik hum aapko {{callback_time}} aapki gaadi ke insurance renewal ke liye call karenge. Agar yeh time theek nahi hai, toh reply mein naya time bhej dijiye. - {{broker_name}}',
    renewed: 'Namaste {{customer_name}}, thank you. Aapki gaadi ({{vehicle}}, number ending {{registration_last4}}) ka renewal humein mil gaya hai. Aapka policy document jald hi bheja jayega. Kisi bhi help ke liye is message ka reply kijiye. - {{broker_name}}',
    quotes: 'Namaste {{customer_name}}, baat ke mutabik, aapki gaadi ({{vehicle}}, number ending {{registration_last4}}) ke renewal options: abhi wala {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. Option number reply kijiye, ya tay time pe hum aapko call karenge. - {{broker_name}}',
    reminder: 'Namaste {{customer_name}}, yeh message {{broker_name}} ki taraf se hai. Ek reminder: aapki gaadi ({{vehicle}}, number ending {{registration_last4}}) ke insurance renewal ka payment abhi baaki hai, {{insurer}}, premium ₹{{premium}}. Aapka secure link: {{payment_link}}. Agar payment ho chuka hai, toh is message ko ignore kar dijiye. Hum call ya chat pe kabhi bhi card details, OTP ya password nahi maangte.',
  },
  grammar: {
    customerName: named,
    vehicle: vt => hg.words.vehicles[vt] ?? vt,
    money: n => inr(n),
    date: spokenDate,
    slot: (sl, now) => dayWord(sl.date, now, false) + ' ' + period(sl.h) + ' ' + spokenClock(sl.h, sl.m),
    slotLabel: (sl, now) => dayWord(sl.date, now, true) + ' ' + period(sl.h) + ' ' + writtenClock(sl.h, sl.m),
    // messages keep the vehicle type as the policy names it ('Sedan'), as the English ones do
    messageVehicle: vt => vt,
    quote: q => {
      const hl = q.hlByLang?.hg;
      return hl ? { line: 'quoteNote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
