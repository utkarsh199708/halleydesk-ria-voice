/* Hinglish: Hindi sentences with the English words people use for them on the phone (policy, renewal,
   premium, link, details ...), written in Roman letters. A draft written from the English and Hindi packs;
   every line, reply and message waits for a native reviewer (docs/langs/hg-review.md).

   As in the Hindi pack, Ria speaks as a woman (main bol rahi hoon, bhej deti hoon) and says aap; sentences
   addressed to the customer avoid verb forms that change with the customer's gender, because the lines do
   not know it, and customer replies avoid the speaker's gender for the same reason. The customer's name is
   followed by "ji". Amounts are written with ₹ and Indian grouping, dates with English month names ("5
   December"), times the spoken way ("kal subah 11 baje", "saadhe 4 baje").

   The speech provider speaks and transcribes it as Hindi (providerCode hi-IN, speech-to-text in code-mixed
   mode).

   Spoken form (`speech`): the transcript and captions show the Roman lines, but the voice is given the same
   lines in Devanagari, because every Hindi voice (Sarvam Bulbul hi-IN, Edge's Microsoft Swara, Chrome's Google
   हिन्दी, Windows' Kalpana) is made for Devanagari and reads Roman Hindi with English spelling rules ("main" as
   the English word, "hai" as "high"). How the English words are written there:
   - English words Hindi speakers use every day (policy, premium, renew, link, details, thank you, sorry, please)
     are written in Devanagari, as the Hindi pack writes them (पॉलिसी, प्रीमियम, रिन्यू, लिंक, थैंक यू): every
     Hindi voice, the old local ones too, reads them correctly with the Indian pronunciation the customer uses.
     Sarvam's guidance (Bulbul v3/v4 best practices: "Write Indic words in native script and English words in
     Latin script"; "Romanised Indic input degrades quality") is about not sending Roman Hindi; loanwords in
     Devanagari are ordinary written Hindi and avoid the switch into an English reading mid-sentence that the
     browser voices make on Latin words.
   - Letters said as letters and names stay in Latin letters: AI, OTP, SMS, SUV, MPV, WhatsApp, and the broker's
     and insurers' names, which come from the broker's settings. Hindi voices spell Latin capitals out letter by
     letter, which is how these are said.
   - Amounts are spoken "16,600 रुपये" (the transcript keeps ₹16,600), times "कल सुबह 11 बजे", dates "5 दिसंबर",
     and the customer's name in Devanagari when the policy has it (nameByLang.hi). */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { grp, inr } from '../format.js';
import { hi } from './hi.js';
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
  speech: {
    voiceLang: 'hi',
    words: {
      greeting: { morning: 'नमस्ते', afternoon: 'नमस्ते', evening: 'नमस्ते' },
      due: { today: 'आज खत्म हो रहा है', tomorrow: 'कल खत्म हो रहा है', days: '{{n}} दिन में खत्म हो रहा है' },
      ordinals: ['पहला', 'दूसरा'],
      vehicles: { Sedan: 'सेडान', Hatchback: 'हैचबैक', Motorcycle: 'बाइक', Scooter: 'स्कूटर', 'Compact SUV': 'कॉम्पैक्ट SUV', MPV: 'MPV' },
    },
    grammar: {
      customerName: p => (p.nameByLang?.hi ?? p.nameByLang?.hg ?? p.name) + ' जी',
      money: n => grp(n) + ' रुपये',
      date: d => hi.grammar.date(d),
      slot: (sl, now) => hi.grammar.slot(sl, now),
      highlight: (q, written) => q.hlByLang?.hi ?? written,
    },
    speakLines: {
      open1: '{{greeting}}, मैं {{agent}} बोल रही हूँ, {{broker}} की तरफ़ से एक AI असिस्टेंट।',
      open2: 'यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात {{customer}} से हो रही है?',
      robot: 'जी हाँ, मैं {{agent}} हूँ, {{broker}} की AI असिस्टेंट। आप चाहें तो मैं हमारी टीम में किसी से आपकी बात करवा सकती हूँ। क्या मेरी बात {{customer}} से हो रही है?',
      confirmed: 'थैंक यू जी। मैं आपकी गाड़ी के इंश्योरेंस रिन्यूअल के लिए कॉल कर रही हूँ। एक मिनट बात कर सकते हैं?',
      confirmedCallback: 'थैंक यू जी। जैसा तय हुआ था, मैं आपकी गाड़ी के इंश्योरेंस रिन्यूअल के लिए दोबारा कॉल कर रही हूँ। एक मिनट बात कर सकते हैं?',
      offer1: 'आपका {{vehicle}} इंश्योरेंस {{insurer}} के साथ है, और यह {{due}}। गाड़ी का नंबर {{reg_last4}} पे एंड होता है।',
      offer2Premium: 'रिन्यूअल प्रीमियम {{premium}} है।',
      offer2Ncb: 'और आपका {{ncb}} परसेंट नो-क्लेम बोनस इस प्रीमियम में बना रहेगा।',
      offer2Ask: 'तो क्या रिन्यू कर दें?',
      renew1: 'बढ़िया। मैं इसी नंबर पे WhatsApp पर एक सिक्योर पेमेंट लिंक भेज देती हूँ।',
      renew2: 'एक ज़रूरी बात: इस कॉल पे कार्ड डिटेल्स, OTP या पासवर्ड प्लीज़ मत बताइए। WhatsApp ठीक रहेगा, या SMS पे भेज दूँ?',
      cardStop: 'एक सेकंड, प्लीज़ यह इस कॉल पे मत बताइए। यह सेफ नहीं है। मैं आपको एक सिक्योर पेमेंट लिंक भेज देती हूँ। WhatsApp ठीक रहेगा, या SMS पे भेज दूँ?',
      linkDone: 'हो गया। एक मिनट में लिंक आ जाएगा। थैंक यू, आपका दिन अच्छा रहे।',
      price1: 'जी, समझ सकती हूँ। आपके लिए कुछ और ऑप्शंस भी हैं।',
      quote: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में, {{highlight}}।',
      quoteNote: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में। {{highlight}}।',
      quotePlain: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में।',
      priceAsk: 'इनमें से कोई ठीक लगा? या मैं डिटेल्स WhatsApp पे भेज दूँ?',
      quoteChosen: 'ठीक है। मैं {{insurer}} के {{premium}} वाले ऑप्शन का पेमेंट लिंक WhatsApp पे भेज देती हूँ। बस इस कॉल पे कार्ड डिटेल्स या OTP मत बताइए।',
      discount: 'इस कॉल पे मैं कोई डिस्काउंट नहीं दे सकती, और जो पक्का नहीं है उसका प्रॉमिस नहीं करना चाहती। मैं हमारे एडवाइज़र से आपको कॉल करवा सकती हूँ। करवा दूँ?',
      askTime: 'आपके लिए कौन-सा टाइम ठीक रहेगा?',
      advisorBooked: 'ठीक है, तो हमारे एडवाइज़र आपको {{slot}} कॉल करेंगे। थैंक यू, आपका दिन अच्छा रहे।',
      sendDetails: 'ज़रूर। मैं रिन्यूअल डिटेल्स और सारे कोट्स WhatsApp पे भेज देती हूँ। आपको दोबारा कब कॉल करूँ?',
      later1: 'कोई बात नहीं। आपके लिए कौन-सा टाइम ठीक रहेगा?',
      laterConfirm: 'तो मैं आपको {{slot}} कॉल करूँगी। ठीक है?',
      laterClose: 'थैंक यू जी। तब बात करते हैं।',
      else1: 'अच्छा, बताने के लिए थैंक यू। मैं रिकॉर्ड्स में अपडेट कर देती हूँ। किस इंश्योरेंस कंपनी से रिन्यू करवाया, बता सकते हैं? न बताना चाहें तो कोई बात नहीं।',
      else2: 'थैंक यू। और नई पॉलिसी कब खत्म होगी, पता है? यह भी न बताना चाहें तो कोई बात नहीं।',
      elseClose: 'थैंक यू। गाड़ी ध्यान से चलाइएगा।',
      sold1: 'बताने के लिए थैंक यू, मैं रिकॉर्ड्स में अपडेट कर देती हूँ। अगर आपने कोई नई गाड़ी ली है, तो क्या {{broker}} उसके इंश्योरेंस के लिए आपको कॉल करे?',
      soldYes: 'थैंक यू। हमारी टीम एक वर्किंग डे के अंदर आपको कॉल करेगी। नमस्ते।',
      soldNo: 'कोई बात नहीं। थैंक यू, गाड़ी ध्यान से चलाइएगा।',
      human1: 'ज़रूर। मैं अभी आपको {{broker}} की टीम से कनेक्ट कर रही हूँ। बस लाइन पे बने रहिए।',
      notInt: 'जी, समझ गई। आपके टाइम के लिए थैंक यू। नमस्ते।',
      dnc: 'जी, बिल्कुल। मैंने आपकी रिक्वेस्ट नोट कर ली है। परेशानी के लिए सॉरी। नमस्ते।',
      wrong1: 'थैंक यू। उनसे बात करने के लिए कौन-सा टाइम ठीक रहेगा? मैं कोई डिटेल्स शेयर नहीं करूँगी।',
      unavailClose: 'थैंक यू। हम {{slot}} फिर से कॉल करेंगे। नमस्ते।',
      wrongNum: 'सॉरी, आपको डिस्टर्ब किया। थैंक यू।',
      voicemail: 'नमस्ते, मैं {{agent}} बोल रही हूँ, {{broker}} की AI असिस्टेंट। गाड़ी के इंश्योरेंस रिन्यूअल के बारे में कॉल किया था। प्लीज़ इसी नंबर पे हमें कॉल बैक कीजिए। थैंक यू।',
      unclear1: 'सॉरी, एक बार फिर से बोलेंगे?',
      unclear2: 'सॉरी, मुझे ठीक से समझ नहीं आ रहा। मैं आपको हमारी टीम में किसी से कनेक्ट कर देती हूँ।',
      silence1: 'हेलो? मुझे आपकी आवाज़ नहीं आ रही। क्या आप लाइन पे हैं?',
      silenceEnd: 'मुझे अभी भी आपकी आवाज़ नहीं आ रही, तो मैं बाद में फिर कॉल करूँगी। थैंक यू। नमस्ते।',
      endEarly: 'सॉरी, मुझे यह कॉल अभी एंड करनी पड़ेगी। हम आपको फिर से कॉल करेंगे। थैंक यू।',
      switched: 'हाँ जी, बिल्कुल, हिंदी में बात करते हैं।',
      rephraseIdentity: 'सॉरी, मैं ठीक से समझ नहीं पाई। क्या मेरी बात {{customer}} से हो रही है? बस हाँ या नहीं बोलिए।',
      rephraseYesNo: 'सॉरी, मैं ठीक से समझ नहीं पाई। बस हाँ या नहीं बोलिए।',
      rephraseRenew: 'सॉरी, मैं ठीक से समझ नहीं पाई। क्या मैं आपकी पॉलिसी रिन्यू कर दूँ? बस हाँ या नहीं बोलिए।',
      rephraseChannel: 'सॉरी, मैं ठीक से समझ नहीं पाई। पेमेंट लिंक WhatsApp पे भेजूँ, या SMS पे?',
      rephraseTime: 'सॉरी, मैं ठीक से समझ नहीं पाई। कब कॉल करना ठीक रहेगा? जैसे आज शाम, या कल सुबह।',
      rephraseQuote: 'सॉरी, मैं ठीक से समझ नहीं पाई। पहला ऑप्शन लेंगे, या दूसरा? या मैं डिटेल्स WhatsApp पे भेज दूँ?',
      choicesYesNo: 'हाँ, या नहीं?',
      choicesChannel: 'WhatsApp, या SMS?',
      choicesTime: 'शाम को, या सुबह? या कोई भी टाइम बता दीजिए।',
      choicesQuote: 'पहला, या दूसरा?',
      choicesSkip: 'कोई बात नहीं, आप बस स्किप भी बोल सकते हैं।',
    },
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
