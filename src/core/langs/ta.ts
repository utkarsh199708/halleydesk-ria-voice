/* Tamil. Wording as recorded and reviewed in the demo (premium/src/js/core.js LINES, outcomes.js TEMPLATES).
   Lines listed in meta.unreviewed are new in the product and are drafts until a native speaker reviews them.
   Insurer and brand names stay in English, as in the demo. */
import type { LangPack } from './pack.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
/* part of the day said before the hour: morning before noon, afternoon before 4, evening before 7, then night */
const period = (h: number): string => h < 12 ? 'காலை' : h < 16 ? 'மதியம்' : h < 19 ? 'மாலை' : 'இரவு';
const spokenSlot = (date: string, h: number, m: number, now: Date): string => {
  const d = diffDays(istDate(now), date);
  const day = d === 0 ? 'இன்று' : d === 1 ? 'நாளை' : d === 2 ? 'நாளை மறுநாள்' : spokenDate(date);
  const hh = ((h + 11) % 12) + 1;
  return day + ' ' + period(h) + ' ' + hh + (m ? ':' + String(m).padStart(2, '0') : '') + ' மணிக்கு';
};

export const ta: LangPack = {
  meta: {
    code: 'ta', name: 'Tamil', nativeName: 'தமிழ்', providerCode: 'ta-IN', status: 'reviewed',
    unreviewed: ['unclear1', 'unclear2', 'silence1', 'silenceEnd', 'reply.notRight', 'reply.otherTime', 'reply.insOther', 'reply.lang', 'endEarly', 'message.reminder', 'switched'],
  },
  words: {
    greeting: { morning: 'வணக்கம்', afternoon: 'வணக்கம்', evening: 'வணக்கம்' },
    due: { today: 'இன்று முடிகிறது', tomorrow: 'நாளை முடிகிறது', days: 'இன்னும் {{n}} நாட்களில் முடிகிறது' },
    honorific: { M: '', F: '' },
    ordinals: ['முதல்', 'இரண்டாவது'],
    months: MONTHS,
    vehicles: { Sedan: 'செடான்', Hatchback: 'ஹேட்ச்பேக்', MPV: 'MPV', Motorcycle: 'மோட்டார் சைக்கிள்', Scooter: 'ஸ்கூட்டர்', 'Compact SUV': 'காம்பாக்ட் SUV' },
    languageNames: { en: 'English', ta: 'தமிழ்', hi: 'இந்தி', bn: 'வங்காளம்', te: 'தெலுங்கு', kn: 'கன்னடம்', ml: 'மலையாளம்', mr: 'மராத்தி', gu: 'குஜராத்தி', pa: 'பஞ்சாபி', or: 'ஒடியா', as: 'அசாமி', hg: 'ஹிங்லிஷ்' },
  },
  lines: {
    open1: '{{greeting}}, நான் {{agent}}. {{broker}} சார்பாக அழைக்கும் AI உதவியாளர்.',
    open2: 'இந்த அழைப்பு பதிவு செய்யப்படலாம். {{customer}} அவர்களிடம் பேசலாமா?',
    robot: 'ஆமாம், நான் {{agent}}, {{broker}} நிறுவனத்தின் AI உதவியாளர். வேண்டுமென்றால் ஒருவரிடம் இணைக்கிறேன். {{customer}} அவர்களிடம் பேசலாமா?',
    confirmed: 'நன்றி. உங்கள் வாகன காப்பீடு புதுப்பிப்பு பற்றி அழைத்தேன். ஒரு நிமிடம் பேசலாமா?',
    confirmedCallback: 'நன்றி. சொன்னபடி, உங்கள் வாகன காப்பீடு புதுப்பிப்பு பற்றி மீண்டும் அழைக்கிறேன். ஒரு நிமிடம் பேசலாமா?',
    offer1: 'பதிவு எண் {{reg_last4}}-ல் முடியும் உங்கள் {{vehicle}} வாகனத்தின் {{insurer}} காப்பீடு {{due}}.',
    offer2Premium: 'புதுப்பிக்க வேண்டிய பிரீமியம் {{premium}}.',
    offer2Ncb: 'உங்கள் நோ-கிளைம் போனஸ் {{ncb}} சதவீதம் இதில் தொடர்கிறது.',
    offer2Ask: 'இப்போது புதுப்பிக்கலாமா?',
    renew1: 'சரி. இந்த எண்ணுக்கு WhatsApp-ல் பாதுகாப்பான பணம் செலுத்தும் லிங்க் அனுப்புகிறேன்.',
    renew2: 'கார்டு விவரம், OTP, கடவுச்சொல் எதையும் இந்த அழைப்பில் சொல்ல வேண்டாம். WhatsApp சரியா, இல்லை SMS வேண்டுமா?',
    cardStop: 'தயவுசெய்து அதை இந்த அழைப்பில் சொல்ல வேண்டாம், அது பாதுகாப்பானது அல்ல. பாதுகாப்பான லிங்க் அனுப்புகிறேன். WhatsApp சரியா, இல்லை SMS வேண்டுமா?',
    linkDone: 'அனுப்பிவிட்டேன். ஒரு நிமிடத்தில் லிங்க் வரும். நன்றி, நல்ல நாளாக அமையட்டும்.',
    price1: 'புரிகிறது. உங்களுக்கு வேறு சில வாய்ப்புகளும் உள்ளன.',
    quote: '{{ordinal}} வாய்ப்பு: {{insurer}}, {{premium}}. {{highlight}}.',
    quoteNote: '{{ordinal}} வாய்ப்பு: {{insurer}}, {{premium}}. {{highlight}}.',
    quotePlain: '{{ordinal}} வாய்ப்பு: {{insurer}}, {{premium}}.',
    priceAsk: 'இவற்றில் ஒன்றைத் தேர்வு செய்யலாமா? அல்லது WhatsApp-ல் விவரங்கள் அனுப்பவா?',
    quoteChosen: 'சரி. {{insurer}}, {{premium}}க்கான லிங்க்கை இந்த எண்ணுக்கு WhatsApp-ல் அனுப்புகிறேன். கார்டு விவரம் அல்லது OTP-ஐ அழைப்பில் சொல்ல வேண்டாம்.',
    discount: 'இந்த அழைப்பில் தள்ளுபடி தர என்னால் முடியாது. உறுதியில்லாத எதையும் சொல்ல விரும்பவில்லை. எங்கள் ஆலோசகர் உங்களை அழைக்கலாமா?',
    askTime: 'எப்போது வசதி?',
    advisorBooked: 'சரி, {{slot}} எங்கள் ஆலோசகர் அழைப்பார். நன்றி.',
    sendDetails: 'சரி. புதுப்பிப்பு விவரங்களையும் வாய்ப்புகளையும் WhatsApp-ல் அனுப்புகிறேன். எப்போது மீண்டும் அழைக்கலாம்?',
    later1: 'பரவாயில்லை. எப்போது அழைக்கலாம்?',
    laterConfirm: '{{slot}} அழைக்கிறேன். சரியா?',
    laterClose: 'நன்றி. அப்போது பேசலாம்.',
    else1: 'நல்லது, தகவலுக்கு நன்றி. எங்கள் பதிவில் மாற்றிவிடுகிறேன். எந்த இன்சூரன்ஸ் நிறுவனத்தில் புதுப்பித்தீர்கள் என்று சொல்ல முடியுமா? விருப்பமில்லை என்றால் வேண்டாம்.',
    else2: 'நன்றி. புதிய பாலிசி எப்போது முடிகிறது என்று தெரியுமா? விருப்பமில்லை என்றால் வேண்டாம்.',
    elseClose: 'நன்றி. பாதுகாப்பாக வாகனம் ஓட்டுங்கள்.',
    sold1: 'தகவலுக்கு நன்றி. பதிவை மாற்றுகிறேன். வேறு வாகனம் வாங்கியிருந்தால், அதன் காப்பீடு பற்றி {{broker}} உங்களை அழைக்கலாமா?',
    soldYes: 'நன்றி. எங்கள் குழு ஒரு வேலை நாளுக்குள் உங்களை அழைக்கும். வணக்கம்.',
    soldNo: 'பரவாயில்லை. நன்றி, பாதுகாப்பாக வாகனம் ஓட்டுங்கள்.',
    human1: 'சரி. {{broker}} குழுவிடம் இப்போது இணைக்கிறேன். சற்று காத்திருங்கள்.',
    notInt: 'புரிகிறது. உங்கள் நேரத்திற்கு நன்றி. வணக்கம்.',
    dnc: 'சரி. உங்கள் கோரிக்கையைப் பதிவு செய்கிறேன். சிரமத்திற்கு மன்னிக்கவும். வணக்கம்.',
    wrong1: 'நன்றி. அவரை எப்போது அழைக்கலாம் என்று சொல்ல முடியுமா? நான் எந்த விவரமும் சொல்லமாட்டேன்.',
    unavailClose: 'நன்றி. {{slot}} மீண்டும் முயற்சிக்கிறோம். வணக்கம்.',
    wrongNum: 'தொந்தரவுக்கு மன்னிக்கவும். நன்றி.',
    voicemail: 'வணக்கம், நான் {{agent}}, {{broker}} நிறுவனத்தின் AI உதவியாளர். வாகன காப்பீடு புதுப்பிப்பு பற்றி அழைத்தேன். இதே எண்ணில் எங்களைத் திரும்ப அழைக்கவும். நன்றி.',
    unclear1: 'மன்னிக்கவும், இன்னொரு முறை சொல்ல முடியுமா?',
    unclear2: 'மன்னிக்கவும், எனக்கு சரியாகப் புரியவில்லை. ஒருவரிடம் இணைக்கிறேன்.',
    silence1: 'மன்னிக்கவும், உங்கள் குரல் கேட்கவில்லை. லைனில் இருக்கிறீர்களா?',
    silenceEnd: 'இன்னும் உங்கள் குரல் கேட்கவில்லை. பிறகு மீண்டும் அழைக்கிறேன். நன்றி. வணக்கம்.',
    endEarly: 'மன்னிக்கவும், இந்த அழைப்பை இப்போது முடிக்க வேண்டியுள்ளது. நாங்கள் மீண்டும் அழைக்கிறோம். நன்றி.',
    switched: 'சரி, தமிழிலேயே பேசலாம்.',
  },
  replies: {
    me: { says: 'ஆமாம், நான்தான் பேசுறேன்.' },
    family: { says: 'அவங்க இப்போ இல்லை. நான் குடும்பத்துல இருந்து பேசுறேன்.' },
    wrongnum: { says: 'இது தப்பான நம்பர்ங்க.' },
    robot: { says: 'நீங்க ரோபோவா?' },
    go: { says: 'சரி, சொல்லுங்க.' },
    busy: { says: 'இப்போ கொஞ்சம் பிஸி. அப்புறம் கூப்பிடுங்க.' },
    renew: { says: 'சரி, renew பண்ணிடலாம்.' },
    price: { says: 'பிரீமியம் ரொம்ப அதிகமா இருக்கு. கம்மியா ஏதாவது இருக்கா?' },
    later: { says: 'அப்புறம் கூப்பிடுங்க.' },
    elsewhere: { says: 'நான் போன வாரமே வேற இடத்துல renew பண்ணிட்டேன்.' },
    sold: { says: 'அந்த வண்டியை வித்துட்டேன்.' },
    human: { says: 'ஒரு ஆள்கிட்ட பேசணும்ங்க.' },
    notint: { says: 'வேண்டாம்ங்க, interest இல்லை.' },
    dnc: { says: 'தயவுசெய்து இனிமே கூப்பிடாதீங்க.' },
    wa: { says: 'WhatsApp-லயே அனுப்புங்க.' },
    sms: { says: 'SMS-ல அனுப்புங்க.' },
    card: { says: 'என் கார்டு நம்பர் இப்போவே சொல்லிடட்டுமா?' },
    q1: { says: 'முதல் வாய்ப்பு ஓகே, லிங்க் அனுப்புங்க.' },
    q2: { says: 'இரண்டாவது வாய்ப்பு ஓகே, லிங்க் அனுப்புங்க.' },
    details: { says: 'விவரங்களை WhatsApp-ல அனுப்புங்க.' },
    discount: { says: 'இன்னும் அதிகம் தான். ஏதாவது discount தர முடியுமா?' },
    yesAdvisor: { says: 'சரி, பண்ணுங்க.' },
    noThanks: { says: 'வேண்டாம், நன்றி.' },
    yesNewVehicle: { says: 'சரி, பண்ணுங்க.' },
    right: { says: 'ஆமாம், சரி.' },
    notRight: { says: 'இல்லை, வேற நேரம் சொல்றேன்.' },
    skip: { says: 'அது சொல்ல விருப்பமில்லை.' },
    ok: { says: 'சரி, நன்றி.' },
    eve: { says: 'சாயங்காலம் 6 மணிக்கு மேல கூப்பிடுங்க.' },
    mor: { says: 'நாளைக்கு காலையில கூப்பிடுங்க.' },
    slot: { says: '{{slot}} கூப்பிடுங்க.' },
    otherTime: { says: 'வேற நேரத்துல கூப்பிடுங்க.' },
    ins: { says: '{{insurer}}-ல எடுத்தேன்.' },
    insOther: { says: 'வேற கம்பெனியில எடுத்தேன்.' },
    expsame: { says: 'அடுத்த வருஷம் {{date}} வரைக்கும்.' },
    expskip: { says: 'சரியா தெரியலை.' },
    lang: { says: '{{language}}-ல பேசலாமா?' },
  },
  messages: {
    payment: 'வணக்கம் {{customer_name}}, இது {{broker_name}}. உங்கள் {{vehicle}} ({{registration_last4}} முடிவு) வாகன காப்பீட்டைப் புதுப்பிக்க பாதுகாப்பான லிங்க்: {{payment_link}}. {{insurer}}, பிரீமியம் ரூ {{premium}}. அழைப்பிலோ சாட்டிலோ கார்டு விவரம், OTP, கடவுச்சொல் நாங்கள் கேட்க மாட்டோம்.',
    missed: 'வணக்கம் {{customer_name}}, இது {{broker_name}}. {{expiry_date}} அன்று முடியும் உங்கள் வாகன காப்பீடு புதுப்பிப்பு பற்றி உங்களை அழைக்க முயன்றோம். இதே எண்ணில் எங்களை அழைக்கலாம், அல்லது உங்களுக்கு வசதியான நேரத்தை பதிலளிக்கவும்.',
    callback: 'வணக்கம் {{customer_name}}, பேசியபடி, உங்கள் வாகன காப்பீடு புதுப்பிப்பு பற்றி {{callback_time}} அழைக்கிறோம். இந்த நேரம் வசதியில்லை என்றால் புதிய நேரத்தை பதிலளிக்கவும். - {{broker_name}}',
    renewed: 'வணக்கம் {{customer_name}}, நன்றி. உங்கள் {{vehicle}} ({{registration_last4}} முடிவு) புதுப்பிப்பு பெறப்பட்டது. பாலிசி ஆவணம் விரைவில் பகிரப்படும். உதவிக்கு இந்த செய்திக்குப் பதிலளிக்கவும். - {{broker_name}}',
    quotes: 'வணக்கம் {{customer_name}}, பேசியபடி, உங்கள் {{vehicle}} ({{registration_last4}} முடிவு) புதுப்பிப்பு வாய்ப்புகள்: தற்போது {{insurer}} ரூ {{premium}}; {{quote_1}}; {{quote_2}}. வாய்ப்பு எண்ணைப் பதிலளிக்கவும். - {{broker_name}}',
    reminder: 'வணக்கம் {{customer_name}}, இது {{broker_name}}. நினைவூட்டல்: உங்கள் {{vehicle}} ({{registration_last4}} முடிவு) வாகன காப்பீட்டுப் புதுப்பிப்புக்கான கட்டணம் இன்னும் செலுத்தப்படவில்லை. பாதுகாப்பான லிங்க்: {{payment_link}}. {{insurer}}, பிரீமியம் ரூ {{premium}}. ஏற்கனவே செலுத்தியிருந்தால் இந்தச் செய்தியைப் புறக்கணிக்கவும். அழைப்பிலோ சாட்டிலோ கார்டு விவரம், OTP, கடவுச்சொல் நாங்கள் கேட்க மாட்டோம்.',
  },
  grammar: {
    customerName: p => p.nameByLang?.ta ?? p.nameTa ?? p.name,
    vehicle: vt => ta.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' ரூபாய்',
    date: spokenDate,
    slot: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    slotLabel: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    quote: q => {
      const hl = q.hlByLang?.ta ?? q.hlTa;
      return hl ? { line: 'quote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
