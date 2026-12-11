/* Kannada. A draft translated from the English pack, not yet reviewed by a native speaker: every line, reply and
   message is listed in meta.unreviewed until that review. Insurer and brand names stay in English, as in the
   Tamil pack. Ria uses the respectful ನೀವು form and ಅವರು after the customer's name; her verbs are standard
   spoken forms (ಕಳುಹಿಸುತ್ತೇನೆ), the customer's are colloquial (ಕಳ್ಸಿ), as the Tamil pack does. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['ಜನವರಿ', 'ಫೆಬ್ರವರಿ', 'ಮಾರ್ಚ್', 'ಏಪ್ರಿಲ್', 'ಮೇ', 'ಜೂನ್', 'ಜುಲೈ', 'ಆಗಸ್ಟ್', 'ಸೆಪ್ಟೆಂಬರ್', 'ಅಕ್ಟೋಬರ್', 'ನವೆಂಬರ್', 'ಡಿಸೆಂಬರ್'];
/* Kannada says the month first: 'ನವೆಂಬರ್ 22' */
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return MONTHS[mo - 1] + ' ' + d; };
/* part of the day said before the hour, with the same boundaries as the Tamil pack */
const period = (h: number): string => h < 12 ? 'ಬೆಳಿಗ್ಗೆ' : h < 16 ? 'ಮಧ್ಯಾಹ್ನ' : h < 19 ? 'ಸಂಜೆ' : 'ರಾತ್ರಿ';
const spokenSlot = (date: string, h: number, m: number, now: Date): string => {
  const d = diffDays(istDate(now), date);
  // a later date takes -ರಂದು ('ನವೆಂಬರ್ 25ರಂದು'), which attaches to the digit as Kannada writes it
  const day = d === 0 ? 'ಇವತ್ತು' : d === 1 ? 'ನಾಳೆ' : d === 2 ? 'ನಾಡಿದ್ದು' : spokenDate(date) + 'ರಂದು';
  const hh = ((h + 11) % 12) + 1;
  return day + ' ' + period(h) + ' ' + hh + (m ? ':' + String(m).padStart(2, '0') : '') + ' ಗಂಟೆಗೆ';
};

export const kn: LangPack = {
  meta: {
    code: 'kn', name: 'Kannada', nativeName: 'ಕನ್ನಡ', providerCode: 'kn-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'ನಮಸ್ಕಾರ', afternoon: 'ನಮಸ್ಕಾರ', evening: 'ನಮಸ್ಕಾರ' },
    due: { today: 'ಇವತ್ತಿಗೆ ಮುಗಿಯುತ್ತದೆ', tomorrow: 'ನಾಳೆಗೆ ಮುಗಿಯುತ್ತದೆ', days: 'ಇನ್ನು {{n}} ದಿನಗಳಲ್ಲಿ ಮುಗಿಯುತ್ತದೆ' },
    honorific: { M: '', F: '' },
    ordinals: ['ಮೊದಲನೇ', 'ಎರಡನೇ'],
    months: MONTHS,
    vehicles: { Sedan: 'ಸೆಡಾನ್', Hatchback: 'ಹ್ಯಾಚ್‌ಬ್ಯಾಕ್', MPV: 'MPV', Motorcycle: 'ಮೋಟಾರ್ ಸೈಕಲ್', Scooter: 'ಸ್ಕೂಟರ್', 'Compact SUV': 'ಕಾಂಪ್ಯಾಕ್ಟ್ SUV' },
    languageNames: { en: 'English', hi: 'ಹಿಂದಿ', ta: 'ತಮಿಳು', te: 'ತೆಲುಗು', kn: 'ಕನ್ನಡ', ml: 'ಮಲಯಾಳಂ' },
  },
  lines: {
    open1: '{{greeting}}, ನಾನು {{agent}}. {{broker}} ಪರವಾಗಿ ಕರೆ ಮಾಡುತ್ತಿರುವ AI ಅಸಿಸ್ಟೆಂಟ್.',
    open2: 'ಈ ಕರೆ ರೆಕಾರ್ಡ್ ಆಗಬಹುದು. ನಾನು {{customer}} ಅವರ ಜೊತೆ ಮಾತನಾಡುತ್ತಿದ್ದೇನಾ?',
    robot: 'ಹೌದು, ನಾನು {{agent}}, {{broker}} ಕಡೆಯಿಂದ AI ಅಸಿಸ್ಟೆಂಟ್. ನಿಮಗೆ ಬೇಕಾದರೆ ಒಬ್ಬ ವ್ಯಕ್ತಿಯ ಜೊತೆ ಕನೆಕ್ಟ್ ಮಾಡುತ್ತೇನೆ. ನಾನು {{customer}} ಅವರ ಜೊತೆ ಮಾತನಾಡುತ್ತಿದ್ದೇನಾ?',
    confirmed: 'ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ಕರೆ ಮಾಡಿದ್ದೇನೆ. ಒಂದು ನಿಮಿಷ ಮಾತನಾಡಬಹುದಾ?',
    confirmedCallback: 'ಧನ್ಯವಾದಗಳು. ಹೇಳಿದ ಹಾಗೆ, ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ಮತ್ತೆ ಕರೆ ಮಾಡುತ್ತಿದ್ದೇನೆ. ಒಂದು ನಿಮಿಷ ಮಾತನಾಡಬಹುದಾ?',
    offer1: 'ನಿಮ್ಮ {{vehicle}} ವಾಹನದ {{insurer}} ಇನ್ಶೂರೆನ್ಸ್ {{due}}. ರಿಜಿಸ್ಟ್ರೇಷನ್ ನಂಬರ್‌ನ ಕೊನೆಯ ನಾಲ್ಕು ಅಂಕೆಗಳು {{reg_last4}}.',
    offer2Premium: 'ರಿನ್ಯೂವಲ್ ಪ್ರೀಮಿಯಂ {{premium}}.',
    offer2Ncb: 'ನಿಮ್ಮ {{ncb}} ಪರ್ಸೆಂಟ್ ನೋ-ಕ್ಲೇಮ್ ಬೋನಸ್ ಈ ಪ್ರೀಮಿಯಂನಲ್ಲಿ ಮುಂದುವರಿಯುತ್ತದೆ.',
    offer2Ask: 'ರಿನ್ಯೂ ಮಾಡೋಣವಾ?',
    renew1: 'ಒಳ್ಳೆಯದು. ಈ ನಂಬರ್‌ಗೆ WhatsApp-ನಲ್ಲಿ ಸುರಕ್ಷಿತ ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಕಳುಹಿಸುತ್ತೇನೆ.',
    renew2: 'ದಯವಿಟ್ಟು ಈ ಕರೆಯಲ್ಲಿ ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಹೇಳಬೇಡಿ. WhatsApp ಸರಿಯಾ, ಅಥವಾ SMS ಬೇಕಾ?',
    cardStop: 'ದಯವಿಟ್ಟು ಅದನ್ನು ಈ ಕರೆಯಲ್ಲಿ ಹೇಳಬೇಡಿ. ಅದು ಸುರಕ್ಷಿತ ಅಲ್ಲ. ಬದಲಿಗೆ ಸುರಕ್ಷಿತ ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಕಳುಹಿಸುತ್ತೇನೆ. WhatsApp ಸರಿಯಾ, ಅಥವಾ SMS ಬೇಕಾ?',
    linkDone: 'ಕಳುಹಿಸಿದ್ದೇನೆ. ಒಂದು ನಿಮಿಷದಲ್ಲಿ ಲಿಂಕ್ ಬರುತ್ತದೆ. ಧನ್ಯವಾದಗಳು, ನಿಮ್ಮ ದಿನ ಚೆನ್ನಾಗಿರಲಿ.',
    price1: 'ಅರ್ಥವಾಯಿತು. ನಿಮಗಾಗಿ ಬೇರೆ ಆಯ್ಕೆಗಳೂ ಇವೆ.',
    quote: '{{ordinal}} ಆಯ್ಕೆ: {{insurer}}, {{premium}}. {{highlight}}.',
    quoteNote: '{{ordinal}} ಆಯ್ಕೆ: {{insurer}}, {{premium}}. {{highlight}}.',
    quotePlain: '{{ordinal}} ಆಯ್ಕೆ: {{insurer}}, {{premium}}.',
    priceAsk: 'ಇವುಗಳಲ್ಲಿ ಒಂದನ್ನು ತೆಗೆದುಕೊಳ್ಳುತ್ತೀರಾ? ಅಥವಾ ವಿವರಗಳನ್ನು WhatsApp-ನಲ್ಲಿ ಕಳುಹಿಸಲಾ?',
    quoteChosen: 'ಸರಿ. {{insurer}}, {{premium}} ಆಯ್ಕೆಗೆ ಪೇಮೆಂಟ್ ಲಿಂಕ್ ಅನ್ನು WhatsApp-ನಲ್ಲಿ ಕಳುಹಿಸುತ್ತೇನೆ. ದಯವಿಟ್ಟು ಈ ಕರೆಯಲ್ಲಿ ಕಾರ್ಡ್ ವಿವರ ಅಥವಾ OTP ಹೇಳಬೇಡಿ.',
    discount: 'ಈ ಕರೆಯಲ್ಲಿ ನಾನು ಡಿಸ್ಕೌಂಟ್ ಕೊಡಲು ಸಾಧ್ಯವಿಲ್ಲ. ಖಚಿತಪಡಿಸಲು ಆಗದ ವಿಷಯಕ್ಕೆ ಮಾತು ಕೊಡಲು ನನಗೆ ಇಷ್ಟವಿಲ್ಲ. ನಮ್ಮ ಅಡ್ವೈಸರ್ ನಿಮಗೆ ಕರೆ ಮಾಡುವ ಹಾಗೆ ಹೇಳಬಹುದು. ಹೇಳಲಾ?',
    askTime: 'ನಿಮಗೆ ಯಾವ ಸಮಯ ಅನುಕೂಲ?',
    advisorBooked: 'ಸರಿ, {{slot}} ನಮ್ಮ ಅಡ್ವೈಸರ್ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತಾರೆ. ಧನ್ಯವಾದಗಳು, ನಿಮ್ಮ ದಿನ ಚೆನ್ನಾಗಿರಲಿ.',
    sendDetails: 'ಸರಿ. ರಿನ್ಯೂವಲ್ ವಿವರಗಳು ಮತ್ತು ಆಯ್ಕೆಗಳನ್ನು WhatsApp-ನಲ್ಲಿ ಕಳುಹಿಸುತ್ತೇನೆ. ಮತ್ತೆ ಯಾವಾಗ ಕರೆ ಮಾಡಲಿ?',
    later1: 'ಪರವಾಗಿಲ್ಲ. ನಿಮಗೆ ಯಾವ ಸಮಯ ಅನುಕೂಲ?',
    laterConfirm: 'ಅಂದರೆ, {{slot}} ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇನೆ. ಸರಿಯಾ?',
    laterClose: 'ಧನ್ಯವಾದಗಳು. ಆಗ ಮಾತನಾಡೋಣ.',
    else1: 'ತಿಳಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಮ್ಮ ರೆಕಾರ್ಡ್ ಅಪ್‌ಡೇಟ್ ಮಾಡುತ್ತೇನೆ. ಯಾವ ಇನ್ಶೂರೆನ್ಸ್ ಕಂಪನಿಯಲ್ಲಿ ರಿನ್ಯೂ ಮಾಡಿದಿರಿ ಅಂತ ಹೇಳಬಹುದಾ? ಇಷ್ಟವಿಲ್ಲದಿದ್ದರೆ ಹೇಳಬೇಕಾಗಿಲ್ಲ.',
    else2: 'ಧನ್ಯವಾದಗಳು. ಹೊಸ ಪಾಲಿಸಿ ಯಾವಾಗ ಮುಗಿಯುತ್ತದೆ ಅಂತ ನಿಮಗೆ ಗೊತ್ತಿದೆಯಾ? ಇದನ್ನೂ ಹೇಳಬೇಕಾಗಿಲ್ಲ.',
    elseClose: 'ಧನ್ಯವಾದಗಳು. ಹುಷಾರಾಗಿ ವಾಹನ ಓಡಿಸಿ.',
    sold1: 'ತಿಳಿಸಿದ್ದಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಮ್ಮ ರೆಕಾರ್ಡ್ ಅಪ್‌ಡೇಟ್ ಮಾಡುತ್ತೇನೆ. ನೀವು ಬೇರೆ ವಾಹನ ತೆಗೆದುಕೊಂಡಿದ್ದರೆ, ಅದರ ಇನ್ಶೂರೆನ್ಸ್ ಬಗ್ಗೆ {{broker}} ಕಡೆಯಿಂದ ನಿಮಗೆ ಕರೆ ಮಾಡಬೇಕಾ?',
    soldYes: 'ಧನ್ಯವಾದಗಳು. ನಮ್ಮ ತಂಡ ಒಂದು ಕೆಲಸದ ದಿನದೊಳಗೆ ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತದೆ. ನಮಸ್ಕಾರ.',
    soldNo: 'ಪರವಾಗಿಲ್ಲ. ಧನ್ಯವಾದಗಳು, ಹುಷಾರಾಗಿ ವಾಹನ ಓಡಿಸಿ.',
    human1: 'ಸರಿ. ಈಗಲೇ ನಿಮ್ಮನ್ನು {{broker}} ತಂಡಕ್ಕೆ ಕನೆಕ್ಟ್ ಮಾಡುತ್ತೇನೆ. ದಯವಿಟ್ಟು ಲೈನ್‌ನಲ್ಲಿರಿ.',
    notInt: 'ಅರ್ಥವಾಯಿತು. ನಿಮ್ಮ ಸಮಯಕ್ಕೆ ಧನ್ಯವಾದಗಳು. ನಮಸ್ಕಾರ.',
    dnc: 'ಖಂಡಿತ. ನಿಮ್ಮ ಮನವಿಯನ್ನು ನೋಟ್ ಮಾಡಿಕೊಂಡಿದ್ದೇನೆ. ತೊಂದರೆಗೆ ಕ್ಷಮಿಸಿ. ನಮಸ್ಕಾರ.',
    wrong1: 'ಧನ್ಯವಾದಗಳು. ಅವರಿಗೆ ಯಾವಾಗ ಕರೆ ಮಾಡಿದರೆ ಸಿಗುತ್ತಾರೆ ಅಂತ ಹೇಳಬಹುದಾ? ನಾನು ಯಾವ ವಿವರವನ್ನೂ ಹೇಳುವುದಿಲ್ಲ.',
    unavailClose: 'ಧನ್ಯವಾದಗಳು. {{slot}} ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುತ್ತೇವೆ. ನಮಸ್ಕಾರ.',
    wrongNum: 'ತೊಂದರೆ ಕೊಟ್ಟಿದ್ದಕ್ಕೆ ಕ್ಷಮಿಸಿ. ಧನ್ಯವಾದಗಳು.',
    voicemail: 'ನಮಸ್ಕಾರ, ನಾನು {{agent}}, {{broker}} ಕಡೆಯಿಂದ AI ಅಸಿಸ್ಟೆಂಟ್. ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ಕರೆ ಮಾಡಿದ್ದೇನೆ. ದಯವಿಟ್ಟು ಇದೇ ನಂಬರ್‌ಗೆ ನಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡಿ. ಧನ್ಯವಾದಗಳು.',
    unclear1: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    unclear2: 'ಕ್ಷಮಿಸಿ, ನನಗೆ ಸರಿಯಾಗಿ ಅರ್ಥವಾಗುತ್ತಿಲ್ಲ. ನಿಮ್ಮನ್ನು ಒಬ್ಬ ವ್ಯಕ್ತಿಯ ಜೊತೆ ಕನೆಕ್ಟ್ ಮಾಡುತ್ತೇನೆ.',
    silence1: 'ಕ್ಷಮಿಸಿ, ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿಲ್ಲ. ಲೈನ್‌ನಲ್ಲಿ ಇದ್ದೀರಾ?',
    silenceEnd: 'ಇನ್ನೂ ನಿಮ್ಮ ಧ್ವನಿ ಕೇಳಿಸುತ್ತಿಲ್ಲ. ಆಮೇಲೆ ಮತ್ತೆ ಕರೆ ಮಾಡುತ್ತೇನೆ. ಧನ್ಯವಾದಗಳು. ನಮಸ್ಕಾರ.',
    endEarly: 'ಕ್ಷಮಿಸಿ, ಈ ಕರೆಯನ್ನು ಈಗಲೇ ಮುಗಿಸಬೇಕಾಗಿದೆ. ನಾವು ಮತ್ತೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. ಧನ್ಯವಾದಗಳು.',
    aiAgain: 'ಹೌದು, ನಾನು {{agent}}, {{broker}} ಪರವಾಗಿ AI ಸಹಾಯಕಿ, ಮನುಷ್ಯಳಲ್ಲ. ನೀವು ಬಯಸಿದರೆ ನಿಮ್ಮನ್ನು ಒಬ್ಬ ವ್ಯಕ್ತಿಗೆ ಸಂಪರ್ಕಿಸುತ್ತೇನೆ.',
    holdOn: 'ಖಂಡಿತ, ನಿಧಾನವಾಗಿ ಬನ್ನಿ. ನಾನು ಲೈನ್‌ನಲ್ಲೇ ಇದ್ದೇನೆ.',
    sorry: 'ಅದಕ್ಕಾಗಿ ಕ್ಷಮಿಸಿ. ನೀವು ಬಯಸಿದರೆ ಈಗಲೇ ನಿಮ್ಮನ್ನು ಒಬ್ಬ ವ್ಯಕ್ತಿಗೆ ಸಂಪರ್ಕಿಸುತ್ತೇನೆ.',
    offTopic: 'ಕ್ಷಮಿಸಿ, ಈ ಕರೆಯಲ್ಲಿ ನಾನು ನಿಮ್ಮ ವಾಹನ ವಿಮೆ ನವೀಕರಣದ ಬಗ್ಗೆ ಮಾತ್ರ ಸಹಾಯ ಮಾಡಬಲ್ಲೆ.',
    defer: 'ಇದಕ್ಕೆ ಸರಿಯಾದ ಉತ್ತರವನ್ನು ನಮ್ಮ ಸಲಹೆಗಾರರಿಂದ ಖಚಿತಪಡಿಸಿ ತಿಳಿಸುತ್ತೇವೆ.',
    clarify: 'ಖಚಿತಪಡಿಸಿಕೊಳ್ಳಲು ಕೇಳುತ್ತಿದ್ದೇನೆ, ನಿಮ್ಮ ಉತ್ತರ ಹೌದು ಅಥವಾ ಇಲ್ಲವೇ?',
    trust: 'ಇದು ನ್ಯಾಯವಾದ ಪ್ರಶ್ನೆ. ಈ ಕರೆಯಲ್ಲಿ ನಾನು ಎಂದಿಗೂ ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಕೇಳುವುದಿಲ್ಲ, ಮತ್ತು ನೀವು {{broker}} ಅವರ ಸಾಮಾನ್ಯ ನಂಬರ್‌ಗೆ ಕರೆ ಮಾಡಿ ಪರಿಶೀಲಿಸಬಹುದು.',
    switched: 'ಸರಿ, ಖಂಡಿತ, ಕನ್ನಡದಲ್ಲಿ ಮಾತಾಡೋಣ.',
    rephraseIdentity: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ? ನಾನು {{customer}} ಅವರ ಜೊತೆ ಮಾತನಾಡುತ್ತಿದ್ದೇನಾ?',
    rephraseYesNo: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    rephraseRenew: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    rephraseChannel: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    rephraseTime: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    rephraseQuote: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    choicesYesNo: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    choicesChannel: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    choicesTime: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    choicesQuote: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    choicesSkip: 'ಕ್ಷಮಿಸಿ, ಇನ್ನೊಮ್ಮೆ ಹೇಳುತ್ತೀರಾ?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'ಹೌದು, ನಾನೇ ಮಾತಾಡ್ತಿರೋದು.' },
    family: { says: 'ಅವರು ಈಗ ಇಲ್ಲ ರೀ. ನಾನು ಅವರ ಮನೆಯವರು.' },
    wrongnum: { says: 'ಸಾರಿ, ಇದು ರಾಂಗ್ ನಂಬರ್.' },
    robot: { says: 'ಒಂದ್ ನಿಮಿಷ, ನೀವು ರೋಬೋಟಾ?' },
    go: { says: 'ಸರಿ, ಹೇಳಿ.' },
    busy: { says: 'ಈಗ ಸ್ವಲ್ಪ ಬ್ಯುಸಿ ಇದೀನಿ. ಆಮೇಲೆ ಕಾಲ್ ಮಾಡಿ.' },
    renew: { says: 'ಸರಿ, renew ಮಾಡ್ಬಿಡೋಣ.' },
    price: { says: 'ಪ್ರೀಮಿಯಂ ತುಂಬಾ ಜಾಸ್ತಿ ಆಯ್ತು. ಕಮ್ಮಿದು ಏನಾದ್ರೂ ಇದ್ಯಾ?' },
    later: { says: 'ಆಮೇಲೆ ಕಾಲ್ ಮಾಡ್ತೀರಾ?' },
    elsewhere: { says: 'ನಾನು ಹೋದ ವಾರನೇ ಬೇರೆ ಕಡೆ renew ಮಾಡ್ಸಿದೀನಿ.' },
    sold: { says: 'ಆ ಗಾಡಿ ಮಾರ್ಬಿಟ್ಟೆ.' },
    human: { says: 'ನಾನು ಯಾರಾದ್ರೂ ಮನುಷ್ಯರ ಜೊತೆ ಮಾತಾಡ್ಬೇಕು.' },
    notint: { says: 'ಬೇಡ ರೀ, interest ಇಲ್ಲ.' },
    dnc: { says: 'ದಯವಿಟ್ಟು ಇನ್ಮೇಲೆ ಕಾಲ್ ಮಾಡ್ಬೇಡಿ.' },
    wa: { says: 'WhatsApp ಅಲ್ಲೇ ಕಳ್ಸಿ.' },
    sms: { says: 'SMS ಕಳ್ಸಿ.' },
    card: { says: 'ನನ್ನ ಕಾರ್ಡ್ ನಂಬರ್ ಈಗಲೇ ಹೇಳ್ಬಿಡ್ಲಾ?' },
    q1: { says: 'ಮೊದಲನೇ ಆಪ್ಷನ್ ಓಕೆ, ಲಿಂಕ್ ಕಳ್ಸಿ.' },
    q2: { says: 'ಎರಡನೇ ಆಪ್ಷನ್ ಓಕೆ, ಲಿಂಕ್ ಕಳ್ಸಿ.' },
    details: { says: 'ಡೀಟೇಲ್ಸ್ WhatsApp ಅಲ್ಲಿ ಕಳ್ಸಿ ಸಾಕು.' },
    discount: { says: 'ಇನ್ನೂ ಜಾಸ್ತಿನೇ ಇದೆ. ಏನಾದ್ರೂ discount ಕೊಡೋಕಾಗುತ್ತಾ?' },
    yesAdvisor: { says: 'ಸರಿ, ಹಾಗೇ ಮಾಡಿ.' },
    noThanks: { says: 'ಬೇಡ, ಥ್ಯಾಂಕ್ಸ್.' },
    yesNewVehicle: { says: 'ಸರಿ, ಹಾಗೇ ಮಾಡಿ.' },
    right: { says: 'ಹೌದು, ಸರಿ.' },
    notRight: { says: 'ಇಲ್ಲ, ಬೇರೆ ಟೈಮ್ ಹೇಳ್ತೀನಿ.' },
    skip: { says: 'ಅದನ್ನ ಹೇಳೋಕೆ ಇಷ್ಟ ಇಲ್ಲ.' },
    ok: { says: 'ಸರಿ, ಥ್ಯಾಂಕ್ಸ್.' },
    eve: { says: 'ಸಂಜೆ 6 ಗಂಟೆ ಮೇಲೆ ಕಾಲ್ ಮಾಡಿ.' },
    mor: { says: 'ನಾಳೆ ಬೆಳಿಗ್ಗೆ ಕಾಲ್ ಮಾಡಿ.' },
    slot: { says: '{{slot}} ಕಾಲ್ ಮಾಡಿ.' },
    otherTime: { says: 'ಬೇರೆ ಟೈಮಲ್ಲಿ ಕಾಲ್ ಮಾಡಿ.' },
    ins: { says: '{{insurer}} ಅಲ್ಲಿ ಮಾಡ್ಸಿದೀನಿ.' },
    insOther: { says: 'ಬೇರೆ ಕಂಪನೀಲಿ ಮಾಡ್ಸಿದೀನಿ.' },
    expsame: { says: 'ಮುಂದಿನ ವರ್ಷ {{date}} ವರೆಗೂ ಇದೆ.' },
    expskip: { says: 'ಸರಿಯಾಗಿ ಗೊತ್ತಿಲ್ಲ.' },
    lang: { says: '{{language}} ಅಲ್ಲಿ ಮಾತಾಡೋಣ್ವಾ?' },
    hold: { says: 'ಒಂದು ನಿಮಿಷ ಇರಿ.' },
    angry: { says: 'ನೀವು ಪದೇ ಪದೇ ತೊಂದರೆ ಕೊಡುತ್ತಿದ್ದೀರಿ, ತುಂಬಾ ಕೋಪ ಬರುತ್ತಿದೆ.' },
    offtopic: { says: 'ಅದನ್ನು ಬಿಡಿ, ಒಂದು ಜೋಕ್ ಹೇಳಿ.' },
    question: { says: 'ಈ ಪಾಲಿಸಿಯಲ್ಲಿ ಪ್ರವಾಹದ ಹಾನಿ ಕವರ್ ಆಗುತ್ತದೆಯೇ?' },
    trust: { says: 'ಇದು ವಂಚನೆಯ ಕರೆ ಅಲ್ಲ ಎಂದು ನನಗೆ ಹೇಗೆ ಗೊತ್ತು?' },
    unsure: { says: 'ನೋಡೋಣ.' },
    priceq: { says: 'ಎಷ್ಟು ಆಗುತ್ತದೆ?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಇದು {{broker_name}}. ನಿಮ್ಮ {{vehicle}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{registration_last4}}) ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂ ಮಾಡಲು ಸುರಕ್ಷಿತ ಲಿಂಕ್: {{payment_link}}. {{insurer}}, ಪ್ರೀಮಿಯಂ ₹{{premium}}. ಕರೆಯಲ್ಲಾಗಲೀ ಚಾಟ್‌ನಲ್ಲಾಗಲೀ ನಾವು ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಎಂದಿಗೂ ಕೇಳುವುದಿಲ್ಲ.',
    missed: 'ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಇದು {{broker_name}}. {{expiry_date}}ರಂದು ಮುಗಿಯುವ ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ ನಿಮಗೆ ಕರೆ ಮಾಡಲು ಪ್ರಯತ್ನಿಸಿದೆವು. ಇದೇ ನಂಬರ್‌ಗೆ ನಮಗೆ ಮರಳಿ ಕರೆ ಮಾಡಬಹುದು, ಅಥವಾ ನಿಮಗೆ ಅನುಕೂಲವಾದ ಸಮಯವನ್ನು ರಿಪ್ಲೈ ಮಾಡಿ.',
    callback: 'ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಮಾತನಾಡಿದಂತೆ, ನಿಮ್ಮ ವಾಹನ ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಬಗ್ಗೆ {{callback_time}} ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. ಈ ಸಮಯ ಅನುಕೂಲವಾಗದಿದ್ದರೆ, ಹೊಸ ಸಮಯವನ್ನು ರಿಪ್ಲೈ ಮಾಡಿ. - {{broker_name}}',
    renewed: 'ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ {{vehicle}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{registration_last4}}) ರಿನ್ಯೂವಲ್ ನಮಗೆ ತಲುಪಿದೆ. ನಿಮ್ಮ ಪಾಲಿಸಿ ದಾಖಲೆಯನ್ನು ಶೀಘ್ರದಲ್ಲೇ ಕಳುಹಿಸುತ್ತೇವೆ. ಸಹಾಯಕ್ಕಾಗಿ ಈ ಮೆಸೇಜ್‌ಗೆ ರಿಪ್ಲೈ ಮಾಡಿ. - {{broker_name}}',
    quotes: 'ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಮಾತನಾಡಿದಂತೆ, ನಿಮ್ಮ {{vehicle}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{registration_last4}}) ರಿನ್ಯೂವಲ್ ಆಯ್ಕೆಗಳು: ಈಗಿನದು {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. ಆಯ್ಕೆ ಸಂಖ್ಯೆಯೊಂದಿಗೆ ರಿಪ್ಲೈ ಮಾಡಿ, ಅಥವಾ ಒಪ್ಪಿದಂತೆ ನಾವು ನಿಮಗೆ ಕರೆ ಮಾಡುತ್ತೇವೆ. - {{broker_name}}',
    reminder: 'ನಮಸ್ಕಾರ {{customer_name}} ಅವರೇ, ಇದು {{broker_name}}. ನೆನಪಿಸುತ್ತಿದ್ದೇವೆ: ನಿಮ್ಮ {{vehicle}} ವಾಹನದ (ನಂಬರ್ ಕೊನೆಯಲ್ಲಿ {{registration_last4}}) ಇನ್ಶೂರೆನ್ಸ್ ರಿನ್ಯೂವಲ್ ಪಾವತಿ ಇನ್ನೂ ಬಾಕಿ ಇದೆ. ಸುರಕ್ಷಿತ ಲಿಂಕ್: {{payment_link}}. {{insurer}}, ಪ್ರೀಮಿಯಂ ₹{{premium}}. ಈಗಾಗಲೇ ಪಾವತಿಸಿದ್ದರೆ, ಈ ಸಂದೇಶವನ್ನು ನಿರ್ಲಕ್ಷಿಸಿ. ಕರೆಯಲ್ಲಾಗಲೀ ಚಾಟ್‌ನಲ್ಲಾಗಲೀ ನಾವು ಕಾರ್ಡ್ ವಿವರ, OTP ಅಥವಾ ಪಾಸ್‌ವರ್ಡ್ ಎಂದಿಗೂ ಕೇಳುವುದಿಲ್ಲ.',
  },
  grammar: {
    customerName: p => p.nameByLang?.kn ?? p.name,
    vehicle: vt => kn.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' ರೂಪಾಯಿ',
    date: spokenDate,
    slot: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    slotLabel: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    quote: q => {
      const hl = q.hlByLang?.kn;
      return hl ? { line: 'quote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
