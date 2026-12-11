/* Marathi. A draft written from the English pack; every line, reply and message waits for a native reviewer
   (docs/langs/mr-review.md). Ria speaks as a woman and addresses the customer with तुम्ही. In speech the
   customer is named with the respectful यांच्याशी after the name (written in the lines, not in customerName);
   messages add जी after the name. Customer replies avoid the speaker's gender, because the simulator plays
   them for any customer. Insurer, broker and brand names stay in Latin letters, as in the Tamil pack. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['जानेवारी', 'फेब्रुवारी', 'मार्च', 'एप्रिल', 'मे', 'जून', 'जुलै', 'ऑगस्ट', 'सप्टेंबर', 'ऑक्टोबर', 'नोव्हेंबर', 'डिसेंबर'];
const WEEKDAYS = ['रविवार', 'सोमवार', 'मंगळवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
const dayOf = (date: string): number => new Date(date + 'T00:00:00Z').getUTCDay();
/* part of the day said before the hour, with the same limits as the Tamil pack */
const period = (h: number): string => h < 12 ? 'सकाळी' : h < 16 ? 'दुपारी' : h < 19 ? 'संध्याकाळी' : 'रात्री';
/* the clock as people say it: 4 वाजता, सव्वा 4, साडे 4 (दीड and अडीच for 1:30 and 2:30), पावणे 5 */
const spokenClock = (h: number, m: number): string => {
  const hh = ((h + 11) % 12) + 1, next = (hh % 12) + 1;
  if (m === 0) return hh + ' वाजता';
  if (m === 30) return hh === 1 ? 'दीड वाजता' : hh === 2 ? 'अडीच वाजता' : 'साडे ' + hh + ' वाजता';
  if (m === 15) return 'सव्वा ' + hh + ' वाजता';
  if (m === 45) return 'पावणे ' + next + ' वाजता';
  return hh + ' वाजून ' + m + ' मिनिटांनी';
};
const writtenClock = (h: number, m: number): string => ((h + 11) % 12) + 1 + ':' + String(m).padStart(2, '0') + ' वाजता';
const dayWord = (date: string, now: Date, written: boolean): string => {
  const d = diffDays(istDate(now), date);
  if (d === 0) return 'आज';
  if (d === 1) return 'उद्या';
  if (d === 2 && !written) return 'परवा';
  return (written ? WEEKDAYS[dayOf(date)] + ', ' : '') + spokenDate(date) + 'ला';
};
const nameOf = (p: { name: string; nameByLang?: Record<string, string> }): string => p.nameByLang?.mr ?? p.name;

export const mr: LangPack = {
  meta: {
    code: 'mr', name: 'Marathi', nativeName: 'मराठी', providerCode: 'mr-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'नमस्कार', afternoon: 'नमस्कार', evening: 'नमस्कार' },
    due: { today: 'आज संपत आहे', tomorrow: 'उद्या संपत आहे', days: '{{n}} दिवसांत संपत आहे' },
    honorific: { M: '', F: '' },
    ordinals: ['पहिला', 'दुसरा'],
    months: MONTHS,
    vehicles: { Sedan: 'सेडान', Hatchback: 'हॅचबॅक', Motorcycle: 'मोटरसायकल', Scooter: 'स्कूटर', 'Compact SUV': 'कॉम्पॅक्ट SUV', MPV: 'MPV' },
    languageNames: { en: 'इंग्रजी', ta: 'तमिळ', hi: 'हिंदी', mr: 'मराठी', gu: 'गुजराती', pa: 'पंजाबी', as: 'आसामी', bn: 'बंगाली', kn: 'कन्नड', ml: 'मल्याळम', or: 'ओडिया', te: 'तेलुगू' },
  },
  lines: {
    open1: '{{greeting}}, मी {{agent}} बोलतेय. मी {{broker}} यांच्या वतीने कॉल करणारी AI असिस्टंट आहे.',
    open2: 'हा कॉल रेकॉर्ड केला जाऊ शकतो. मी {{customer}} यांच्याशी बोलतेय का?',
    robot: 'हो, मी {{agent}}, {{broker}} यांची AI असिस्टंट. तुम्हाला हवं असल्यास मी तुम्हाला एखाद्या व्यक्तीशी जोडून देऊ शकते. मी {{customer}} यांच्याशी बोलतेय का?',
    confirmed: 'धन्यवाद. मी तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलबद्दल कॉल करतेय. तुमच्याकडे एक मिनिट आहे का?',
    confirmedCallback: 'धन्यवाद. सांगितल्याप्रमाणे, तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलबद्दल मी पुन्हा कॉल करतेय. तुमच्याकडे एक मिनिट आहे का?',
    offer1: 'तुमच्या {{vehicle}} गाडीचा {{insurer}} इन्शुरन्स {{due}}. गाडी नंबरचे शेवटचे चार अंक {{reg_last4}} आहेत.',
    offer2Premium: 'रिन्यूअलचा प्रीमियम {{premium}} आहे.',
    offer2Ncb: 'तुमचा {{ncb}} टक्के नो-क्लेम बोनस या प्रीमियममध्ये कायम आहे.',
    offer2Ask: 'तुम्हाला रिन्यू करायचं आहे का?',
    renew1: 'छान. मी या नंबरच्या WhatsApp वर एक सुरक्षित पेमेंट लिंक पाठवते.',
    renew2: 'कृपया या कॉलवर कार्डची माहिती, OTP किंवा पासवर्ड सांगू नका. WhatsApp चालेल, की SMS पाठवू?',
    cardStop: 'कृपया ते या कॉलवर सांगू नका. ते सुरक्षित नाही. त्याऐवजी मी एक सुरक्षित पेमेंट लिंक पाठवते. WhatsApp चालेल, की SMS पाठवू?',
    linkDone: 'झालं. एका मिनिटात तुम्हाला लिंक मिळेल. धन्यवाद, तुमचा दिवस छान जावो.',
    price1: 'मी समजू शकते. माझ्याकडे तुमच्यासाठी आणखी काही पर्याय आहेत.',
    quote: '{{ordinal}} पर्याय: {{insurer}}, प्रीमियम {{premium}}, {{highlight}}.',
    quoteNote: '{{ordinal}} पर्याय: {{insurer}}, प्रीमियम {{premium}}. {{highlight}}.',
    quotePlain: '{{ordinal}} पर्याय: {{insurer}}, प्रीमियम {{premium}}.',
    priceAsk: 'यापैकी एखादा पर्याय चालेल का? नाहीतर मी माहिती WhatsApp वर पाठवू शकते.',
    quoteChosen: 'नक्की. {{insurer}}, {{premium}} या पर्यायाची पेमेंट लिंक मी WhatsApp वर पाठवते. कृपया या कॉलवर कार्डची माहिती किंवा OTP सांगू नका.',
    discount: 'मी या कॉलवर कोणतीही सूट देऊ शकत नाही. जे नक्की नाही, त्याचं आश्वासन मला द्यायचं नाही. मी आमच्या सल्लागारांना तुम्हाला कॉल करायला सांगू शकते. चालेल का?',
    askTime: 'तुम्हाला कोणती वेळ सोयीची आहे?',
    advisorBooked: 'तर आमचे सल्लागार तुम्हाला {{slot}} कॉल करतील. धन्यवाद, तुमचा दिवस छान जावो.',
    sendDetails: 'नक्की. मी रिन्यूअलची माहिती आणि सगळे पर्याय WhatsApp वर पाठवते. मी तुम्हाला परत कधी कॉल करू?',
    later1: 'काही हरकत नाही. तुम्हाला कोणती वेळ सोयीची आहे?',
    laterConfirm: 'तर मी तुम्हाला {{slot}} कॉल करेन. बरोबर आहे ना?',
    laterClose: 'धन्यवाद. तेव्हा बोलूया.',
    else1: 'बरं, सांगितल्याबद्दल धन्यवाद. मी आमच्या रेकॉर्डमध्ये अपडेट करते. तुम्ही कोणत्या इन्शुरन्स कंपनीकडून रिन्यू केलं, ते सांगाल का? सांगायचं नसेल तर हरकत नाही.',
    else2: 'धन्यवाद. आणि नवीन पॉलिसी कधी संपते, ते माहीत आहे का? हेही सांगायचं नसेल तर हरकत नाही.',
    elseClose: 'धन्यवाद. गाडी सांभाळून चालवा.',
    sold1: 'कळवल्याबद्दल धन्यवाद. मी आमच्या रेकॉर्डमध्ये अपडेट करते. तुम्ही दुसरी गाडी घेतली असेल, तर {{broker}} यांनी तिच्या इन्शुरन्सबद्दल तुम्हाला कॉल करावा का?',
    soldYes: 'धन्यवाद. आमची टीम एका कामाच्या दिवसात तुम्हाला कॉल करेल. नमस्कार.',
    soldNo: 'काही हरकत नाही. धन्यवाद, गाडी सांभाळून चालवा.',
    human1: 'नक्की. मी तुम्हाला आत्ता {{broker}} यांच्या टीमशी जोडते. कृपया लाइनवर थांबा.',
    notInt: 'समजलं. तुमच्या वेळेबद्दल धन्यवाद. नमस्कार.',
    dnc: 'नक्कीच. मी तुमची विनंती नोंदवली आहे. त्रासाबद्दल माफ करा. नमस्कार.',
    wrong1: 'धन्यवाद. त्यांच्याशी बोलण्यासाठी कोणती वेळ योग्य राहील? मी कोणतीही माहिती शेअर करणार नाही.',
    unavailClose: 'धन्यवाद. आम्ही {{slot}} पुन्हा प्रयत्न करू. नमस्कार.',
    wrongNum: 'त्रासाबद्दल माफ करा. धन्यवाद.',
    voicemail: 'नमस्कार, मी {{agent}}, {{broker}} यांची AI असिस्टंट. गाडीच्या इन्शुरन्स रिन्यूअलबद्दल कॉल करतेय. कृपया आम्हाला याच नंबरवर परत कॉल करा. धन्यवाद.',
    unclear1: 'माफ करा, पुन्हा एकदा सांगाल का?',
    unclear2: 'माफ करा, मला नीट समजत नाहीये. मी तुम्हाला एखाद्या व्यक्तीशी जोडते.',
    silence1: 'माफ करा, मला तुमचा आवाज येत नाहीये. तुम्ही लाइनवर आहात का?',
    silenceEnd: 'मला अजूनही तुमचा आवाज येत नाहीये, म्हणून मी नंतर पुन्हा कॉल करेन. धन्यवाद. नमस्कार.',
    endEarly: 'माफ करा, मला हा कॉल आता संपवावा लागत आहे. आम्ही तुम्हाला पुन्हा कॉल करू. धन्यवाद.',
    aiAgain: 'हो, मी {{agent}}, {{broker}} ची AI असिस्टंट आहे, माणूस नाही. तुम्हाला हवं असल्यास मी तुम्हाला एखाद्या व्यक्तीशी जोडू शकते.',
    holdOn: 'नक्की, सावकाश. मी लाइनवर आहे.',
    sorry: 'याबद्दल माफ करा. तुम्हाला हवं असल्यास मी आत्ताच तुम्हाला एखाद्या व्यक्तीशी जोडू शकते.',
    offTopic: 'माफ करा, या कॉलवर मी फक्त तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलमध्ये मदत करू शकते.',
    defer: 'याचं नेमकं उत्तर मी आमच्या ॲडव्हायझरकडून कन्फर्म करून देईन.',
    clarify: 'खात्री करण्यासाठी विचारते, तुमचं उत्तर हो आहे की नाही?',
    trust: 'हा योग्य प्रश्न आहे. या कॉलवर मी कधीही कार्डची माहिती, OTP किंवा पासवर्ड मागणार नाही, आणि तुम्ही {{broker}} च्या नेहमीच्या नंबरवर कॉल करूनही खात्री करू शकता.',
    switched: 'हो, नक्की, मराठीत बोलूया.',
    rephraseIdentity: 'माफ करा, पुन्हा एकदा सांगाल का? मी {{customer}} यांच्याशी बोलतेय का?',
    rephraseYesNo: 'माफ करा, पुन्हा एकदा सांगाल का?',
    rephraseRenew: 'माफ करा, पुन्हा एकदा सांगाल का?',
    rephraseChannel: 'माफ करा, पुन्हा एकदा सांगाल का?',
    rephraseTime: 'माफ करा, पुन्हा एकदा सांगाल का?',
    rephraseQuote: 'माफ करा, पुन्हा एकदा सांगाल का?',
    choicesYesNo: 'माफ करा, पुन्हा एकदा सांगाल का?',
    choicesChannel: 'माफ करा, पुन्हा एकदा सांगाल का?',
    choicesTime: 'माफ करा, पुन्हा एकदा सांगाल का?',
    choicesQuote: 'माफ करा, पुन्हा एकदा सांगाल का?',
    choicesSkip: 'माफ करा, पुन्हा एकदा सांगाल का?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'हो, मीच आहे.' },
    family: { says: '{{first}} आत्ता घरी नाहीत. मी त्यांच्या घरच्यांपैकी आहे.' },
    wrongnum: { says: 'सॉरी, तुम्ही चुकीचा नंबर लावलाय.' },
    robot: { says: 'थांबा, तुम्ही रोबोट आहात का?' },
    go: { says: 'हो, बोला.' },
    busy: { says: 'आत्ता जरा बिझी आहे. नंतर कॉल करा.' },
    renew: { says: 'हो, रिन्यू करून टाका.' },
    price: { says: 'हे फार जास्त आहे. यापेक्षा स्वस्त काही आहे का?' },
    later: { says: 'नंतर कॉल करू शकाल का?' },
    elsewhere: { says: 'मी मागच्या आठवड्यातच रिन्यू करून घेतलंय.' },
    sold: { says: 'ती गाडी मी विकली.' },
    human: { says: 'मला कुणा माणसाशी बोलायचंय, प्लीज.' },
    notint: { says: 'इंटरेस्ट नाही, थँक यू.' },
    dnc: { says: 'प्लीज मला परत कॉल करू नका.' },
    wa: { says: 'WhatsApp चालेल.' },
    sms: { says: 'SMS पाठवा, प्लीज.' },
    card: { says: 'मी माझा कार्ड नंबर आत्ताच सांगू का?' },
    q1: { says: 'पहिला ऑप्शन, लिंक पाठवा.' },
    q2: { says: 'दुसरा ऑप्शन, लिंक पाठवा.' },
    details: { says: 'फक्त डिटेल्स WhatsApp वर पाठवा.' },
    discount: { says: 'तरीही जास्त आहे. काही डिस्काउंट मिळेल का?' },
    yesAdvisor: { says: 'हो, चालेल.' },
    noThanks: { says: 'नको, थँक यू.' },
    yesNewVehicle: { says: 'हो, चालेल.' },
    right: { says: 'हो, बरोबर.' },
    notRight: { says: 'नाही, दुसऱ्या वेळी करा.' },
    skip: { says: 'ते नाही सांगायचं मला.' },
    ok: { says: 'ठीक आहे, थँक यू.' },
    eve: { says: 'संध्याकाळी 6 नंतर कॉल करा.' },
    mor: { says: 'उद्या सकाळी कॉल करा.' },
    slot: { says: '{{slot}} चालेल.' },
    otherTime: { says: 'दुसऱ्या कुठल्या वेळी करा, प्लीज.' },
    ins: { says: '{{insurer}} कडून केलंय.' },
    insOther: { says: 'दुसऱ्या कंपनीकडून.' },
    expsame: { says: 'पुढच्या वर्षी {{date}}च्या आसपास संपेल.' },
    expskip: { says: 'नक्की माहीत नाही.' },
    lang: { says: 'आपण {{language}}मध्ये बोलू शकतो का?' },
    hold: { says: 'एक मिनिट थांबा.' },
    angry: { says: 'तुम्ही लोक सारखं त्रास देता, खूप राग येतोय.' },
    offtopic: { says: 'ते सोडा, एखादा विनोद सांगा.' },
    question: { says: 'या पॉलिसीमध्ये पुराचं नुकसान कव्हर होतं का?' },
    trust: { says: 'हा फसवणुकीचा कॉल नाही हे मला कसं कळणार?' },
    unsure: { says: 'बघू.' },
    priceq: { says: 'किती होतील?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'नमस्कार {{customer_name}}, हा मेसेज {{broker_name}} यांच्याकडून आहे. तुमच्या {{vehicle}} गाडीचा (नंबरचे शेवटचे अंक {{registration_last4}}) इन्शुरन्स रिन्यू करण्यासाठी: {{insurer}}, प्रीमियम ₹{{premium}}. आम्ही कॉल किंवा चॅटवर कधीही कार्डची माहिती, OTP किंवा पासवर्ड विचारत नाही. तुमची सुरक्षित लिंक: {{payment_link}}',
    missed: 'नमस्कार {{customer_name}}, हा मेसेज {{broker_name}} यांच्याकडून आहे. तुमच्या गाडीचा इन्शुरन्स {{expiry_date}}ला रिन्यू करायचा आहे, त्याबद्दल आम्ही तुम्हाला कॉल केला होता. तुम्ही याच नंबरवर आम्हाला कॉल करू शकता, किंवा तुमच्या सोयीची वेळ लिहून उत्तर द्या.',
    callback: 'नमस्कार {{customer_name}}, आपल्या बोलण्याप्रमाणे, तुमच्या गाडीच्या इन्शुरन्स रिन्यूअलबद्दल आम्ही तुम्हाला {{callback_time}} कॉल करू. ही वेळ सोयीची नसेल, तर नवीन वेळ लिहून उत्तर द्या. - {{broker_name}}',
    renewed: 'नमस्कार {{customer_name}}, धन्यवाद. तुमच्या {{vehicle}} गाडीचं (नंबरचे शेवटचे अंक {{registration_last4}}) रिन्यूअल आम्हाला मिळालं आहे. तुमचा पॉलिसी डॉक्युमेंट लवकरच पाठवला जाईल. मदतीसाठी या मेसेजला उत्तर द्या. - {{broker_name}}',
    quotes: 'नमस्कार {{customer_name}}, आपल्या बोलण्याप्रमाणे, तुमच्या {{vehicle}} गाडीच्या (नंबरचे शेवटचे अंक {{registration_last4}}) रिन्यूअलचे पर्याय: सध्याचा {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. पर्यायाचा नंबर लिहून उत्तर द्या, किंवा ठरल्याप्रमाणे आम्ही तुम्हाला कॉल करू. - {{broker_name}}',
    reminder: 'नमस्कार {{customer_name}}, हा मेसेज {{broker_name}} यांच्याकडून आहे. आठवण: तुमच्या {{vehicle}} गाडीच्या (नंबरचे शेवटचे अंक {{registration_last4}}) इन्शुरन्स रिन्यूअलचे पेमेंट अजून बाकी आहे. सुरक्षित लिंक: {{payment_link}}. {{insurer}}, प्रीमियम ₹{{premium}}. पेमेंट झाले असल्यास या मेसेजकडे दुर्लक्ष करा. आम्ही कॉल किंवा चॅटवर कधीही कार्डची माहिती, OTP किंवा पासवर्ड विचारत नाही.',
  },
  grammar: {
    customerName: nameOf,
    messageCustomer: p => nameOf(p) + ' जी',
    vehicle: vt => mr.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' रुपये',
    date: spokenDate,
    slot: (sl, now) => dayWord(sl.date, now, false) + ' ' + period(sl.h) + ' ' + spokenClock(sl.h, sl.m),
    slotLabel: (sl, now) => dayWord(sl.date, now, true) + ' ' + period(sl.h) + ' ' + writtenClock(sl.h, sl.m),
    quote: q => {
      const hl = q.hlByLang?.mr;
      return hl ? { line: 'quoteNote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
