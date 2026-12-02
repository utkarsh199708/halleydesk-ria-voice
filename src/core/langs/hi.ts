/* Hindi. A draft written from the English pack; every line, reply and message waits for a native reviewer
   (docs/langs/hi-review.md). Ria speaks as a woman and addresses the customer with आप; sentences addressed to
   the customer avoid verb forms that change with the customer's gender, because the lines do not know it.
   Customer replies avoid the speaker's gender for the same reason. The customer's name is followed by जी.
   Insurer, broker and brand names stay in Latin letters, as in the Tamil pack. The lines are spoken Hindi as
   heard on a phone call, not written Hindi: short sentences, जी as an acknowledgement, the English words people
   use (रिन्यू, पॉलिसी, प्रीमियम, टाइम), with the same meaning and guardrails as the English pack. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'];
const WEEKDAYS = ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
const dayOf = (date: string): number => new Date(date + 'T00:00:00Z').getUTCDay();
/* part of the day said before the hour, with the same limits as the Tamil pack */
const period = (h: number): string => h < 12 ? 'सुबह' : h < 16 ? 'दोपहर' : h < 19 ? 'शाम' : 'रात';
/* the clock as people say it: 4 बजे, सवा 4, साढ़े 4 (डेढ़ and ढाई for 1:30 and 2:30), पौने 5 */
const spokenClock = (h: number, m: number): string => {
  const hh = ((h + 11) % 12) + 1, next = (hh % 12) + 1;
  if (m === 0) return hh + ' बजे';
  if (m === 30) return hh === 1 ? 'डेढ़ बजे' : hh === 2 ? 'ढाई बजे' : 'साढ़े ' + hh + ' बजे';
  if (m === 15) return 'सवा ' + hh + ' बजे';
  if (m === 45) return 'पौने ' + next + ' बजे';
  return hh + ' बजकर ' + m + ' मिनट पर';
};
const writtenClock = (h: number, m: number): string => ((h + 11) % 12) + 1 + ':' + String(m).padStart(2, '0') + ' बजे';
const dayWord = (date: string, now: Date, written: boolean): string => {
  const d = diffDays(istDate(now), date);
  if (d === 0) return 'आज';
  if (d === 1) return 'कल';
  if (d === 2 && !written) return 'परसों';
  return (written ? WEEKDAYS[dayOf(date)] + ', ' : '') + spokenDate(date) + ' को';
};
const named = (p: { name: string; nameByLang?: Record<string, string> }): string => (p.nameByLang?.hi ?? p.name) + ' जी';

export const hi: LangPack = {
  meta: {
    code: 'hi', name: 'Hindi', nativeName: 'हिन्दी', providerCode: 'hi-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'नमस्ते', afternoon: 'नमस्ते', evening: 'नमस्ते' },
    due: { today: 'आज खत्म हो रहा है', tomorrow: 'कल खत्म हो रहा है', days: '{{n}} दिन में खत्म हो रहा है' },
    honorific: { M: '', F: '' },
    ordinals: ['पहला', 'दूसरा'],
    months: MONTHS,
    vehicles: { Sedan: 'सेडान', Hatchback: 'हैचबैक', Motorcycle: 'मोटरसाइकिल', Scooter: 'स्कूटर', 'Compact SUV': 'कॉम्पैक्ट SUV', MPV: 'MPV' },
    languageNames: { en: 'इंग्लिश', ta: 'तमिल', hi: 'हिंदी', mr: 'मराठी', gu: 'गुजराती', pa: 'पंजाबी', as: 'असमिया', bn: 'बांग्ला', kn: 'कन्नड़', ml: 'मलयालम', or: 'ओड़िया', te: 'तेलुगु', hg: 'हिंग्लिश' },
  },
  lines: {
    open1: '{{greeting}}, मैं {{agent}} बोल रही हूँ, {{broker}} की तरफ़ से एक AI असिस्टेंट।',
    open2: 'यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात {{customer}} से हो रही है?',
    robot: 'जी हाँ, मैं {{agent}} हूँ, {{broker}} की AI असिस्टेंट। आप चाहें तो मैं हमारी टीम में किसी से आपकी बात करवा सकती हूँ। क्या मेरी बात {{customer}} से हो रही है?',
    confirmed: 'धन्यवाद जी। मैं आपकी गाड़ी के इंश्योरेंस रिन्यूअल के लिए कॉल कर रही हूँ। एक मिनट बात कर सकते हैं?',
    confirmedCallback: 'धन्यवाद जी। जैसा तय हुआ था, मैं आपकी गाड़ी के इंश्योरेंस रिन्यूअल के लिए दोबारा कॉल कर रही हूँ। एक मिनट बात कर सकते हैं?',
    offer1: 'आपकी {{vehicle}} गाड़ी का {{insurer}} वाला इंश्योरेंस {{due}}। गाड़ी का नंबर {{reg_last4}} पर खत्म होता है।',
    offer2Premium: 'रिन्यूअल का प्रीमियम {{premium}} है।',
    offer2Ncb: 'और आपका {{ncb}} प्रतिशत नो-क्लेम बोनस इसमें बना रहेगा।',
    offer2Ask: 'तो क्या इसे रिन्यू कर दें?',
    renew1: 'बढ़िया। मैं इसी नंबर पर WhatsApp पर एक सुरक्षित पेमेंट लिंक भेज देती हूँ।',
    renew2: 'एक ज़रूरी बात: इस कॉल पर कार्ड की डिटेल्स, OTP या पासवर्ड प्लीज़ मत बताइए। WhatsApp ठीक रहेगा, या SMS पर भेज दूँ?',
    cardStop: 'एक सेकंड, प्लीज़ ये इस कॉल पर मत बताइए। ये सुरक्षित नहीं है। मैं आपको एक सुरक्षित पेमेंट लिंक भेज देती हूँ। WhatsApp ठीक रहेगा, या SMS पर भेज दूँ?',
    linkDone: 'हो गया। एक मिनट में लिंक आ जाएगा। धन्यवाद, आपका दिन अच्छा रहे।',
    price1: 'जी, समझ सकती हूँ। आपके लिए कुछ और ऑप्शन भी हैं।',
    quote: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में, {{highlight}}।',
    quoteNote: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में। {{highlight}}।',
    quotePlain: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में।',
    priceAsk: 'इनमें से कोई ठीक लगा? या मैं डिटेल्स WhatsApp पर भेज दूँ?',
    quoteChosen: 'ठीक है। मैं {{insurer}} के {{premium}} वाले ऑप्शन का पेमेंट लिंक WhatsApp पर भेज देती हूँ। बस इस कॉल पर कार्ड की डिटेल्स या OTP मत बताइए।',
    discount: 'इस कॉल पर मैं कोई डिस्काउंट नहीं दे सकती, और जो पक्का नहीं है उसका वादा नहीं करना चाहती। मैं हमारे एडवाइज़र से आपको कॉल करवा सकती हूँ। करवा दूँ?',
    askTime: 'आपके लिए कौन-सा टाइम ठीक रहेगा?',
    advisorBooked: 'ठीक है, तो हमारे एडवाइज़र आपको {{slot}} कॉल करेंगे। धन्यवाद, आपका दिन अच्छा रहे।',
    sendDetails: 'ज़रूर। मैं रिन्यूअल की डिटेल्स और सारे ऑप्शन WhatsApp पर भेज देती हूँ। आपको दोबारा कब कॉल करूँ?',
    later1: 'कोई बात नहीं। आपके लिए कौन-सा टाइम ठीक रहेगा?',
    laterConfirm: 'तो मैं आपको {{slot}} कॉल करूँगी। ठीक है?',
    laterClose: 'धन्यवाद जी। तब बात करते हैं।',
    else1: 'अच्छा, बताने के लिए धन्यवाद। मैं रिकॉर्ड में अपडेट कर देती हूँ। किस इंश्योरेंस कंपनी से रिन्यू करवाया, बता सकते हैं? न बताना चाहें तो कोई बात नहीं।',
    else2: 'धन्यवाद। और नई पॉलिसी कब खत्म होगी, पता है? ये भी न बताना चाहें तो कोई बात नहीं।',
    elseClose: 'धन्यवाद। गाड़ी ध्यान से चलाइएगा।',
    sold1: 'बताने के लिए धन्यवाद, मैं रिकॉर्ड में अपडेट कर देती हूँ। अगर आपने कोई नई गाड़ी ली है, तो क्या {{broker}} उसके इंश्योरेंस के लिए आपको कॉल करे?',
    soldYes: 'धन्यवाद। हमारी टीम एक वर्किंग डे के अंदर आपको कॉल करेगी। नमस्ते।',
    soldNo: 'कोई बात नहीं। धन्यवाद, गाड़ी ध्यान से चलाइएगा।',
    human1: 'ज़रूर। मैं अभी आपको {{broker}} की टीम से जोड़ रही हूँ। बस लाइन पर बने रहिए।',
    notInt: 'जी, समझ गई। आपके समय के लिए धन्यवाद। नमस्ते।',
    dnc: 'जी, बिल्कुल। मैंने आपकी रिक्वेस्ट नोट कर ली है। परेशानी के लिए माफ़ी चाहती हूँ। नमस्ते।',
    wrong1: 'धन्यवाद। उनसे बात करने के लिए कौन-सा टाइम ठीक रहेगा? मैं कोई डिटेल शेयर नहीं करूँगी।',
    unavailClose: 'धन्यवाद। हम {{slot}} फिर से कॉल करेंगे। नमस्ते।',
    wrongNum: 'परेशान करने के लिए माफ़ी चाहती हूँ। धन्यवाद।',
    voicemail: 'नमस्ते, मैं {{agent}} बोल रही हूँ, {{broker}} की AI असिस्टेंट। गाड़ी के इंश्योरेंस रिन्यूअल के बारे में कॉल किया था। प्लीज़ इसी नंबर पर हमें वापस कॉल कीजिए। धन्यवाद।',
    unclear1: 'माफ़ कीजिए, एक बार फिर से बताएँगे?',
    unclear2: 'माफ़ कीजिए, मुझे ठीक से समझ नहीं आ रहा। मैं आपको हमारी टीम में किसी से जोड़ देती हूँ।',
    silence1: 'हेलो? मुझे आपकी आवाज़ नहीं आ रही। क्या आप लाइन पर हैं?',
    silenceEnd: 'मुझे अब भी आपकी आवाज़ नहीं आ रही, तो मैं बाद में फिर कॉल करूँगी। धन्यवाद। नमस्ते।',
    endEarly: 'माफ़ कीजिए, मुझे ये कॉल अभी खत्म करनी होगी। हम आपको फिर से कॉल करेंगे। धन्यवाद।',
    switched: 'जी, बिल्कुल, हिन्दी में बात करते हैं।',
    rephraseIdentity: 'माफ़ कीजिए, मैं ठीक से समझ नहीं पाई। क्या मेरी बात {{customer}} से हो रही है? बस हाँ या ना कहिए।',
    rephraseYesNo: 'माफ़ कीजिए, मैं ठीक से समझ नहीं पाई। बस हाँ या ना कहिए।',
    rephraseRenew: 'माफ़ कीजिए, मैं ठीक से समझ नहीं पाई। क्या मैं आपकी पॉलिसी रिन्यू कर दूँ? बस हाँ या ना कहिए।',
    rephraseChannel: 'माफ़ कीजिए, मैं ठीक से समझ नहीं पाई। पेमेंट लिंक WhatsApp पर भेजूँ, या SMS पर?',
    rephraseTime: 'माफ़ कीजिए, मैं ठीक से समझ नहीं पाई। कब कॉल करना ठीक रहेगा? जैसे आज शाम, या कल सुबह।',
    rephraseQuote: 'माफ़ कीजिए, मैं ठीक से समझ नहीं पाई। पहला ऑप्शन लेंगे, या दूसरा? या मैं डिटेल्स WhatsApp पर भेज दूँ?',
    choicesYesNo: 'हाँ, या ना?',
    choicesChannel: 'WhatsApp, या SMS?',
    choicesTime: 'शाम को, या सुबह? या कोई भी टाइम बता दीजिए।',
    choicesQuote: 'पहला, या दूसरा?',
    choicesSkip: 'कोई बात नहीं, आप बस स्किप भी कह सकते हैं।',
  },
  replies: {
    me: { says: 'हाँ जी, मैं ही हूँ।' },
    family: { says: '{{first}} जी अभी घर पर नहीं हैं। मैं उनकी फैमिली से हूँ।' },
    wrongnum: { says: 'सॉरी, आपने गलत नंबर लगाया है।' },
    robot: { says: 'एक मिनट, आप रोबोट हैं क्या?' },
    go: { says: 'हाँ, बोलिए।' },
    busy: { says: 'अभी थोड़ा बिज़ी हूँ। बाद में कॉल कीजिए।' },
    renew: { says: 'हाँ जी, रिन्यू कर दीजिए।' },
    price: { says: 'ये तो बहुत ज़्यादा है। कुछ सस्ता नहीं है क्या?' },
    later: { says: 'बाद में कॉल कर लीजिए, प्लीज़।' },
    elsewhere: { says: 'मैंने तो पिछले हफ़्ते ही रिन्यू करवा लिया।' },
    sold: { says: 'वो गाड़ी तो मैंने बेच दी।' },
    human: { says: 'मुझे किसी इंसान से बात करनी है, प्लीज़।' },
    notint: { says: 'इंटरेस्ट नहीं है, थैंक यू।' },
    dnc: { says: 'प्लीज़ मुझे दोबारा कॉल मत कीजिए।' },
    wa: { says: 'WhatsApp ठीक है।' },
    sms: { says: 'SMS भेज दीजिए।' },
    card: { says: 'मैं अपना कार्ड नंबर अभी बता दूँ?' },
    q1: { says: 'पहला वाला ऑप्शन, लिंक भेज दीजिए।' },
    q2: { says: 'दूसरा वाला ऑप्शन, लिंक भेज दीजिए।' },
    details: { says: 'बस डिटेल्स WhatsApp पर भेज दीजिए।' },
    discount: { says: 'अब भी ज़्यादा है। कुछ डिस्काउंट मिल सकता है?' },
    yesAdvisor: { says: 'हाँ जी, करवा दीजिए।' },
    noThanks: { says: 'नहीं, थैंक यू।' },
    yesNewVehicle: { says: 'हाँ जी, कॉल करवा दीजिए।' },
    right: { says: 'हाँ, सही है।' },
    notRight: { says: 'नहीं, किसी और टाइम पर कीजिए।' },
    skip: { says: 'वो रहने दीजिए, नहीं बताना।' },
    ok: { says: 'ठीक है, थैंक यू।' },
    eve: { says: 'शाम 6 बजे के बाद कॉल कीजिए।' },
    mor: { says: 'कल सुबह कॉल कर लीजिए।' },
    slot: { says: '{{slot}} ठीक रहेगा।' },
    otherTime: { says: 'किसी और टाइम पर कॉल कीजिए, प्लीज़।' },
    ins: { says: '{{insurer}} से करवाया है।' },
    insOther: { says: 'किसी दूसरी कंपनी से।' },
    expsame: { says: 'अगले साल {{date}} के आसपास खत्म होगी।' },
    expskip: { says: 'पक्का पता नहीं।' },
    lang: { says: '{{language}} में बात कर सकते हैं?' },
  },
  messages: {
    payment: 'नमस्ते {{customer_name}}, यह मैसेज {{broker_name}} की तरफ़ से है। आपकी {{vehicle}} गाड़ी (नंबर के आखिरी अंक {{registration_last4}}) का इंश्योरेंस रिन्यू करने के लिए: {{insurer}}, प्रीमियम ₹{{premium}}। हम कॉल या चैट पर कभी भी कार्ड की डिटेल्स, OTP या पासवर्ड नहीं माँगते। आपका सुरक्षित लिंक: {{payment_link}}',
    missed: 'नमस्ते {{customer_name}}, यह मैसेज {{broker_name}} की तरफ़ से है। आपकी गाड़ी का इंश्योरेंस {{expiry_date}} को रिन्यू होना है, इसी बारे में हमने आपको कॉल किया था। आप इसी नंबर पर हमें वापस कॉल करें, या जवाब में अपनी सुविधा का समय लिख भेजें।',
    callback: 'नमस्ते {{customer_name}}, बातचीत के मुताबिक, हम आपकी गाड़ी के इंश्योरेंस रिन्यूअल के बारे में आपको {{callback_time}} कॉल करेंगे। अगर यह समय ठीक नहीं है, तो जवाब में नया समय लिख भेजें। - {{broker_name}}',
    renewed: 'नमस्ते {{customer_name}}, धन्यवाद। आपकी {{vehicle}} गाड़ी (नंबर के आखिरी अंक {{registration_last4}}) का रिन्यूअल हमें मिल गया है। आपकी पॉलिसी का डॉक्यूमेंट जल्द ही भेजा जाएगा। मदद के लिए इस मैसेज का जवाब दें। - {{broker_name}}',
    quotes: 'नमस्ते {{customer_name}}, बातचीत के मुताबिक, आपकी {{vehicle}} गाड़ी (नंबर के आखिरी अंक {{registration_last4}}) के रिन्यूअल ऑप्शन: अभी वाला {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। ऑप्शन नंबर लिखकर जवाब दें, या तय समय पर हम आपको कॉल करेंगे। - {{broker_name}}',
    reminder: 'नमस्ते {{customer_name}}, यह मैसेज {{broker_name}} की तरफ़ से है। याद दिला दें: आपकी {{vehicle}} गाड़ी (नंबर के आखिरी अंक {{registration_last4}}) के इंश्योरेंस रिन्यूअल का पेमेंट अभी बाकी है। सुरक्षित लिंक: {{payment_link}}। {{insurer}}, प्रीमियम ₹{{premium}}। अगर पेमेंट हो चुका है, तो इस मैसेज को अनदेखा करें। हम कॉल या चैट पर कभी भी कार्ड की डिटेल्स, OTP या पासवर्ड नहीं माँगते।',
  },
  grammar: {
    customerName: named,
    vehicle: vt => hi.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' रुपये',
    date: spokenDate,
    slot: (sl, now) => dayWord(sl.date, now, false) + ' ' + period(sl.h) + ' ' + spokenClock(sl.h, sl.m),
    slotLabel: (sl, now) => dayWord(sl.date, now, true) + ' ' + period(sl.h) + ' ' + writtenClock(sl.h, sl.m),
    quote: q => {
      const hl = q.hlByLang?.hi;
      return hl ? { line: 'quoteNote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
