/* Hindi. A draft written from the English pack; every line, reply and message waits for a native reviewer
   (docs/langs/hi-review.md). Ria speaks as a woman and addresses the customer with आप; sentences addressed to
   the customer avoid verb forms that change with the customer's gender, because the lines do not know it.
   Customer replies avoid the speaker's gender for the same reason. The customer's name is followed by जी.
   Insurer, broker and brand names stay in Latin letters, as in the Tamil pack. */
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
    languageNames: { en: 'इंग्लिश', ta: 'तमिल', hi: 'हिंदी', mr: 'मराठी', gu: 'गुजराती', pa: 'पंजाबी', as: 'असमिया', bn: 'बांग्ला', kn: 'कन्नड़', ml: 'मलयालम', or: 'ओड़िया', te: 'तेलुगु' },
  },
  lines: {
    open1: '{{greeting}}, मैं {{agent}} हूँ। मैं {{broker}} की तरफ़ से कॉल कर रही एक AI असिस्टेंट हूँ।',
    open2: 'यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात {{customer}} से हो रही है?',
    robot: 'जी हाँ, मैं {{agent}} हूँ, {{broker}} की AI असिस्टेंट। आप चाहें तो मैं आपको किसी व्यक्ति से जोड़ सकती हूँ। क्या मेरी बात {{customer}} से हो रही है?',
    confirmed: 'धन्यवाद। मैं आपकी गाड़ी के इंश्योरेंस रिन्यूअल के बारे में कॉल कर रही हूँ। क्या आपके पास एक मिनट है?',
    confirmedCallback: 'धन्यवाद। जैसा कहा था, मैं आपकी गाड़ी के इंश्योरेंस रिन्यूअल के बारे में दोबारा कॉल कर रही हूँ। क्या आपके पास एक मिनट है?',
    offer1: 'आपकी {{vehicle}} गाड़ी का {{insurer}} वाला इंश्योरेंस {{due}}। गाड़ी नंबर के आखिरी चार अंक {{reg_last4}} हैं।',
    offer2Premium: 'रिन्यूअल प्रीमियम {{premium}} है।',
    offer2Ncb: 'आपका {{ncb}} प्रतिशत नो-क्लेम बोनस इस प्रीमियम में बरकरार है।',
    offer2Ask: 'तो क्या इसे रिन्यू कर दें?',
    renew1: 'बढ़िया। मैं इसी नंबर के WhatsApp पर एक सुरक्षित पेमेंट लिंक भेज दूँगी।',
    renew2: 'कृपया इस कॉल पर कार्ड की डिटेल्स, OTP या पासवर्ड न बताएँ। WhatsApp ठीक रहेगा, या SMS पर भेजूँ?',
    cardStop: 'कृपया यह इस कॉल पर न बताएँ। यह सुरक्षित नहीं है। मैं इसकी जगह एक सुरक्षित पेमेंट लिंक भेज दूँगी। WhatsApp ठीक रहेगा, या SMS पर भेजूँ?',
    linkDone: 'हो गया। एक मिनट में आपको लिंक मिल जाएगा। धन्यवाद, आपका दिन अच्छा रहे।',
    price1: 'मैं समझ सकती हूँ। मेरे पास आपके लिए कुछ और ऑप्शन भी हैं।',
    quote: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में, {{highlight}}।',
    quoteNote: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में। {{highlight}}।',
    quotePlain: '{{ordinal}} ऑप्शन है {{insurer}}, {{premium}} में।',
    priceAsk: 'क्या इनमें से कोई ऑप्शन ठीक रहेगा? या मैं डिटेल्स WhatsApp पर भेज दूँ?',
    quoteChosen: 'ज़रूर। मैं {{insurer}} के {{premium}} वाले ऑप्शन का पेमेंट लिंक WhatsApp पर भेज दूँगी। कृपया इस कॉल पर कार्ड की डिटेल्स या OTP न बताएँ।',
    discount: 'मैं इस कॉल पर कोई डिस्काउंट नहीं दे सकती। और जो बात मैं पक्की नहीं कर सकती, उसका वादा नहीं करना चाहती। मैं हमारे एडवाइज़र से आपको कॉल करवा सकती हूँ। क्या ऐसा कर दूँ?',
    askTime: 'आपके लिए कौन-सा समय ठीक रहेगा?',
    advisorBooked: 'तो हमारे एडवाइज़र आपको {{slot}} कॉल करेंगे। धन्यवाद, आपका दिन अच्छा रहे।',
    sendDetails: 'ज़रूर। मैं रिन्यूअल की डिटेल्स और सारे ऑप्शन WhatsApp पर भेज दूँगी। मैं आपको दोबारा कब कॉल करूँ?',
    later1: 'कोई बात नहीं। आपके लिए कौन-सा समय ठीक रहेगा?',
    laterConfirm: 'तो मैं आपको {{slot}} कॉल करूँगी। सही है?',
    laterClose: 'धन्यवाद। तब बात करते हैं।',
    else1: 'अच्छा, बताने के लिए धन्यवाद। मैं हमारे रिकॉर्ड में अपडेट कर दूँगी। आपने किस इंश्योरेंस कंपनी से रिन्यू करवाया, क्या मैं यह पूछ सकती हूँ? न बताना चाहें तो कोई बात नहीं।',
    else2: 'धन्यवाद। और क्या आपको पता है कि नई पॉलिसी कब खत्म होगी? यह भी न बताना चाहें तो कोई बात नहीं।',
    elseClose: 'धन्यवाद। गाड़ी ध्यान से चलाइएगा।',
    sold1: 'बताने के लिए धन्यवाद। मैं हमारे रिकॉर्ड में अपडेट कर दूँगी। अगर आपने कोई और गाड़ी ली है, तो क्या {{broker}} उसके इंश्योरेंस के बारे में आपको कॉल करे?',
    soldYes: 'धन्यवाद। हमारी टीम एक वर्किंग डे के अंदर आपको कॉल करेगी। नमस्ते।',
    soldNo: 'कोई बात नहीं। धन्यवाद, गाड़ी ध्यान से चलाइएगा।',
    human1: 'ज़रूर। मैं अभी आपको {{broker}} की टीम से जोड़ रही हूँ। कृपया लाइन पर बने रहें।',
    notInt: 'समझ गई। आपके समय के लिए धन्यवाद। नमस्ते।',
    dnc: 'बिल्कुल। मैंने आपकी रिक्वेस्ट नोट कर ली है। परेशानी के लिए माफ़ी चाहती हूँ। नमस्ते।',
    wrong1: 'धन्यवाद। उनसे बात करने के लिए कौन-सा समय सही रहेगा? मैं कोई भी डिटेल शेयर नहीं करूँगी।',
    unavailClose: 'धन्यवाद। हम {{slot}} फिर से कोशिश करेंगे। नमस्ते।',
    wrongNum: 'परेशान करने के लिए माफ़ी चाहती हूँ। धन्यवाद।',
    voicemail: 'नमस्ते, मैं {{agent}} हूँ, {{broker}} की AI असिस्टेंट। मैं गाड़ी के इंश्योरेंस रिन्यूअल के बारे में कॉल कर रही हूँ। कृपया हमें इसी नंबर पर वापस कॉल करें। धन्यवाद।',
    unclear1: 'माफ़ कीजिए, ज़रा एक बार फिर से बताइए?',
    unclear2: 'माफ़ कीजिए, मुझे ठीक से समझ नहीं आ रहा। मैं आपको किसी व्यक्ति से जोड़ देती हूँ।',
    silence1: 'माफ़ कीजिए, मुझे आपकी आवाज़ नहीं आ रही। क्या आप लाइन पर हैं?',
    silenceEnd: 'मुझे अब भी आपकी आवाज़ नहीं आ रही, इसलिए मैं बाद में फिर कॉल करूँगी। धन्यवाद। नमस्ते।',
    endEarly: 'माफ़ कीजिए, मुझे यह कॉल अभी खत्म करनी होगी। हम आपको फिर से कॉल करेंगे। धन्यवाद।',
    aiAgain: 'जी हाँ, मैं {{agent}} हूँ, {{broker}} की AI असिस्टेंट, कोई इंसान नहीं। आप चाहें तो मैं आपको किसी व्यक्ति से जोड़ सकती हूँ।',
    holdOn: 'ज़रूर, आराम से। मैं लाइन पर हूँ।',
    sorry: 'इसके लिए माफ़ी चाहती हूँ। आप चाहें तो मैं आपको अभी किसी व्यक्ति से जोड़ सकती हूँ।',
    offTopic: 'माफ़ कीजिए, इस कॉल पर मैं सिर्फ़ आपकी गाड़ी के इंश्योरेंस रिन्यूअल में मदद कर सकती हूँ।',
    defer: 'इसका सही जवाब मैं हमारे एडवाइज़र से कन्फ़र्म करवा दूँगी।',
    clarify: 'बस पक्का करने के लिए, क्या आपका जवाब हाँ है या नहीं?',
    trust: 'यह सही सवाल है। मैं इस कॉल पर कभी कार्ड की डिटेल्स, OTP या पासवर्ड नहीं माँगूँगी, और आप {{broker}} के अपने नंबर पर भी पूछ सकते हैं।',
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
    hold: { says: 'एक मिनट रुकिए।' },
    angry: { says: 'आप लोग बार-बार परेशान करते हो, बहुत गुस्सा आ रहा है।' },
    offtopic: { says: 'वो छोड़िए, कोई जोक सुनाइए।' },
    question: { says: 'क्या इस पॉलिसी में बाढ़ का नुकसान कवर होता है?' },
    trust: { says: 'मुझे कैसे पता कि यह फ्रॉड कॉल नहीं है?' },
    unsure: { says: 'देखते हैं।' },
    priceq: { says: 'कितना है?' },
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
