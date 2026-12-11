/* Punjabi, in Gurmukhi. A draft written from the English pack; every line, reply and message waits for a native
   reviewer (docs/langs/pa-review.md). Ria speaks as a woman and addresses the customer with ਤੁਸੀਂ; sentences
   addressed to the customer avoid verb forms that change with the customer's gender, because the lines do not
   know it. Customer replies avoid the speaker's gender for the same reason. The customer's name is followed by
   ਜੀ. Insurer, broker and brand names stay in Latin letters, as in the Tamil pack. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['ਜਨਵਰੀ', 'ਫ਼ਰਵਰੀ', 'ਮਾਰਚ', 'ਅਪ੍ਰੈਲ', 'ਮਈ', 'ਜੂਨ', 'ਜੁਲਾਈ', 'ਅਗਸਤ', 'ਸਤੰਬਰ', 'ਅਕਤੂਬਰ', 'ਨਵੰਬਰ', 'ਦਸੰਬਰ'];
const WEEKDAYS = ['ਐਤਵਾਰ', 'ਸੋਮਵਾਰ', 'ਮੰਗਲਵਾਰ', 'ਬੁੱਧਵਾਰ', 'ਵੀਰਵਾਰ', 'ਸ਼ੁੱਕਰਵਾਰ', 'ਸ਼ਨਿੱਚਰਵਾਰ'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
const dayOf = (date: string): number => new Date(date + 'T00:00:00Z').getUTCDay();
/* part of the day said before the hour, with the same limits as the Tamil pack */
const period = (h: number): string => h < 12 ? 'ਸਵੇਰੇ' : h < 16 ? 'ਦੁਪਹਿਰ' : h < 19 ? 'ਸ਼ਾਮ' : 'ਰਾਤ';
/* the clock as people say it: 4 ਵਜੇ, ਸਵਾ 4, ਸਾਢੇ 4 (ਡੇਢ and ਢਾਈ for 1:30 and 2:30), ਪੌਣੇ 5 */
const spokenClock = (h: number, m: number): string => {
  const hh = ((h + 11) % 12) + 1, next = (hh % 12) + 1;
  if (m === 0) return hh + ' ਵਜੇ';
  if (m === 30) return hh === 1 ? 'ਡੇਢ ਵਜੇ' : hh === 2 ? 'ਢਾਈ ਵਜੇ' : 'ਸਾਢੇ ' + hh + ' ਵਜੇ';
  if (m === 15) return 'ਸਵਾ ' + hh + ' ਵਜੇ';
  if (m === 45) return 'ਪੌਣੇ ' + next + ' ਵਜੇ';
  return hh + ' ਵੱਜ ਕੇ ' + m + ' ਮਿੰਟ ਤੇ';
};
const writtenClock = (h: number, m: number): string => ((h + 11) % 12) + 1 + ':' + String(m).padStart(2, '0') + ' ਵਜੇ';
const dayWord = (date: string, now: Date, written: boolean): string => {
  const d = diffDays(istDate(now), date);
  if (d === 0) return 'ਅੱਜ';
  if (d === 1) return 'ਕੱਲ੍ਹ';
  if (d === 2 && !written) return 'ਪਰਸੋਂ';
  return (written ? WEEKDAYS[dayOf(date)] + ', ' : '') + spokenDate(date) + ' ਨੂੰ';
};
const named = (p: { name: string; nameByLang?: Record<string, string> }): string => (p.nameByLang?.pa ?? p.name) + ' ਜੀ';

export const pa: LangPack = {
  meta: {
    code: 'pa', name: 'Punjabi', nativeName: 'ਪੰਜਾਬੀ', providerCode: 'pa-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ', afternoon: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ', evening: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ' },
    due: { today: 'ਅੱਜ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ', tomorrow: 'ਕੱਲ੍ਹ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ', days: '{{n}} ਦਿਨਾਂ ਵਿੱਚ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ' },
    honorific: { M: '', F: '' },
    ordinals: ['ਪਹਿਲਾ', 'ਦੂਜਾ'],
    months: MONTHS,
    vehicles: { Sedan: 'ਸੇਡਾਨ', Hatchback: 'ਹੈਚਬੈਕ', Motorcycle: 'ਮੋਟਰਸਾਈਕਲ', Scooter: 'ਸਕੂਟਰ', 'Compact SUV': 'ਕੰਪੈਕਟ SUV', MPV: 'MPV' },
    languageNames: { en: 'ਅੰਗਰੇਜ਼ੀ', ta: 'ਤਮਿਲ', hi: 'ਹਿੰਦੀ', mr: 'ਮਰਾਠੀ', gu: 'ਗੁਜਰਾਤੀ', pa: 'ਪੰਜਾਬੀ', as: 'ਅਸਾਮੀ', bn: 'ਬੰਗਾਲੀ', kn: 'ਕੰਨੜ', ml: 'ਮਲਿਆਲਮ', or: 'ਉੜੀਆ', te: 'ਤੇਲਗੂ' },
  },
  lines: {
    open1: '{{greeting}} ਜੀ, ਮੈਂ {{agent}} ਬੋਲ ਰਹੀ ਹਾਂ। ਮੈਂ {{broker}} ਵੱਲੋਂ ਕਾਲ ਕਰ ਰਹੀ ਇੱਕ AI ਅਸਿਸਟੈਂਟ ਹਾਂ।',
    open2: 'ਇਹ ਕਾਲ ਰਿਕਾਰਡ ਹੋ ਸਕਦੀ ਹੈ। ਕੀ ਮੇਰੀ ਗੱਲ {{customer}} ਨਾਲ ਹੋ ਰਹੀ ਹੈ?',
    robot: 'ਜੀ ਹਾਂ, ਮੈਂ {{agent}} ਹਾਂ, {{broker}} ਦੀ AI ਅਸਿਸਟੈਂਟ। ਤੁਸੀਂ ਚਾਹੋ ਤਾਂ ਮੈਂ ਤੁਹਾਨੂੰ ਕਿਸੇ ਵਿਅਕਤੀ ਨਾਲ ਜੋੜ ਸਕਦੀ ਹਾਂ। ਕੀ ਮੇਰੀ ਗੱਲ {{customer}} ਨਾਲ ਹੋ ਰਹੀ ਹੈ?',
    confirmed: 'ਧੰਨਵਾਦ ਜੀ। ਮੈਂ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਕਾਲ ਕਰ ਰਹੀ ਹਾਂ। ਕੀ ਤੁਹਾਡੇ ਕੋਲ ਇੱਕ ਮਿੰਟ ਹੈ?',
    confirmedCallback: 'ਧੰਨਵਾਦ ਜੀ। ਜਿਵੇਂ ਕਿਹਾ ਸੀ, ਮੈਂ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਦੁਬਾਰਾ ਕਾਲ ਕਰ ਰਹੀ ਹਾਂ। ਕੀ ਤੁਹਾਡੇ ਕੋਲ ਇੱਕ ਮਿੰਟ ਹੈ?',
    offer1: 'ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ ਦਾ {{insurer}} ਵਾਲਾ ਇੰਸ਼ੋਰੈਂਸ {{due}}। ਗੱਡੀ ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਚਾਰ ਅੰਕ {{reg_last4}} ਹਨ।',
    offer2Premium: 'ਰੀਨਿਊਅਲ ਪ੍ਰੀਮੀਅਮ {{premium}} ਹੈ।',
    offer2Ncb: 'ਤੁਹਾਡਾ {{ncb}} ਫ਼ੀਸਦੀ ਨੋ-ਕਲੇਮ ਬੋਨਸ ਇਸ ਪ੍ਰੀਮੀਅਮ ਵਿੱਚ ਬਰਕਰਾਰ ਹੈ।',
    offer2Ask: 'ਕੀ ਇਸਨੂੰ ਰੀਨਿਊ ਕਰ ਦੇਈਏ?',
    renew1: 'ਵਧੀਆ। ਮੈਂ ਇਸੇ ਨੰਬਰ ਦੇ WhatsApp ਤੇ ਇੱਕ ਸੁਰੱਖਿਅਤ ਪੇਮੈਂਟ ਲਿੰਕ ਭੇਜ ਦਿਆਂਗੀ।',
    renew2: 'ਕਿਰਪਾ ਕਰਕੇ ਇਸ ਕਾਲ ਤੇ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਾ ਦੱਸੋ। WhatsApp ਠੀਕ ਰਹੇਗਾ, ਜਾਂ SMS ਤੇ ਭੇਜਾਂ?',
    cardStop: 'ਕਿਰਪਾ ਕਰਕੇ ਇਹ ਇਸ ਕਾਲ ਤੇ ਨਾ ਦੱਸੋ। ਇਹ ਸੁਰੱਖਿਅਤ ਨਹੀਂ ਹੈ। ਇਸਦੀ ਥਾਂ ਮੈਂ ਇੱਕ ਸੁਰੱਖਿਅਤ ਪੇਮੈਂਟ ਲਿੰਕ ਭੇਜ ਦਿਆਂਗੀ। WhatsApp ਠੀਕ ਰਹੇਗਾ, ਜਾਂ SMS ਤੇ ਭੇਜਾਂ?',
    linkDone: 'ਹੋ ਗਿਆ। ਇੱਕ ਮਿੰਟ ਵਿੱਚ ਤੁਹਾਨੂੰ ਲਿੰਕ ਮਿਲ ਜਾਵੇਗਾ। ਧੰਨਵਾਦ ਜੀ, ਤੁਹਾਡਾ ਦਿਨ ਵਧੀਆ ਲੰਘੇ।',
    price1: 'ਮੈਂ ਸਮਝ ਸਕਦੀ ਹਾਂ। ਮੇਰੇ ਕੋਲ ਤੁਹਾਡੇ ਲਈ ਹੋਰ ਆਪਸ਼ਨ ਵੀ ਹਨ।',
    quote: '{{ordinal}} ਆਪਸ਼ਨ: {{insurer}}, ਪ੍ਰੀਮੀਅਮ {{premium}}, {{highlight}}।',
    quoteNote: '{{ordinal}} ਆਪਸ਼ਨ: {{insurer}}, ਪ੍ਰੀਮੀਅਮ {{premium}}। {{highlight}}।',
    quotePlain: '{{ordinal}} ਆਪਸ਼ਨ: {{insurer}}, ਪ੍ਰੀਮੀਅਮ {{premium}}।',
    priceAsk: 'ਕੀ ਇਹਨਾਂ ਵਿੱਚੋਂ ਕੋਈ ਆਪਸ਼ਨ ਠੀਕ ਰਹੇਗਾ? ਜਾਂ ਮੈਂ ਵੇਰਵੇ WhatsApp ਤੇ ਭੇਜ ਦਿਆਂ?',
    quoteChosen: 'ਜ਼ਰੂਰ। ਮੈਂ {{insurer}}, {{premium}} ਵਾਲੇ ਆਪਸ਼ਨ ਦਾ ਪੇਮੈਂਟ ਲਿੰਕ WhatsApp ਤੇ ਭੇਜ ਦਿਆਂਗੀ। ਕਿਰਪਾ ਕਰਕੇ ਇਸ ਕਾਲ ਤੇ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ ਜਾਂ OTP ਨਾ ਦੱਸੋ।',
    discount: 'ਮੈਂ ਇਸ ਕਾਲ ਤੇ ਕੋਈ ਡਿਸਕਾਊਂਟ ਨਹੀਂ ਦੇ ਸਕਦੀ। ਜਿਹੜੀ ਗੱਲ ਮੈਂ ਪੱਕੀ ਨਹੀਂ ਕਰ ਸਕਦੀ, ਉਸਦਾ ਵਾਅਦਾ ਨਹੀਂ ਕਰਨਾ ਚਾਹੁੰਦੀ। ਮੈਂ ਸਾਡੇ ਸਲਾਹਕਾਰ ਨੂੰ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰਨ ਲਈ ਕਹਿ ਸਕਦੀ ਹਾਂ। ਕੀ ਇਵੇਂ ਕਰ ਦਿਆਂ?',
    askTime: 'ਤੁਹਾਡੇ ਲਈ ਕਿਹੜਾ ਸਮਾਂ ਠੀਕ ਰਹੇਗਾ?',
    advisorBooked: 'ਤਾਂ ਸਾਡੇ ਸਲਾਹਕਾਰ ਤੁਹਾਨੂੰ {{slot}} ਕਾਲ ਕਰਨਗੇ। ਧੰਨਵਾਦ ਜੀ, ਤੁਹਾਡਾ ਦਿਨ ਵਧੀਆ ਲੰਘੇ।',
    sendDetails: 'ਜ਼ਰੂਰ। ਮੈਂ ਰੀਨਿਊਅਲ ਦੇ ਵੇਰਵੇ ਅਤੇ ਸਾਰੇ ਆਪਸ਼ਨ WhatsApp ਤੇ ਭੇਜ ਦਿਆਂਗੀ। ਮੈਂ ਤੁਹਾਨੂੰ ਦੁਬਾਰਾ ਕਦੋਂ ਕਾਲ ਕਰਾਂ?',
    later1: 'ਕੋਈ ਗੱਲ ਨਹੀਂ। ਤੁਹਾਡੇ ਲਈ ਕਿਹੜਾ ਸਮਾਂ ਠੀਕ ਰਹੇਗਾ?',
    laterConfirm: 'ਤਾਂ ਮੈਂ ਤੁਹਾਨੂੰ {{slot}} ਕਾਲ ਕਰਾਂਗੀ। ਠੀਕ ਹੈ ਨਾ?',
    laterClose: 'ਧੰਨਵਾਦ ਜੀ। ਫਿਰ ਗੱਲ ਕਰਦੇ ਹਾਂ।',
    else1: 'ਅੱਛਾ, ਦੱਸਣ ਲਈ ਧੰਨਵਾਦ। ਮੈਂ ਸਾਡੇ ਰਿਕਾਰਡ ਵਿੱਚ ਅੱਪਡੇਟ ਕਰ ਦਿਆਂਗੀ। ਤੁਸੀਂ ਕਿਹੜੀ ਇੰਸ਼ੋਰੈਂਸ ਕੰਪਨੀ ਤੋਂ ਰੀਨਿਊ ਕਰਵਾਇਆ, ਕੀ ਮੈਂ ਪੁੱਛ ਸਕਦੀ ਹਾਂ? ਨਾ ਦੱਸਣਾ ਚਾਹੋ ਤਾਂ ਕੋਈ ਗੱਲ ਨਹੀਂ।',
    else2: 'ਧੰਨਵਾਦ। ਅਤੇ ਕੀ ਤੁਹਾਨੂੰ ਪਤਾ ਹੈ ਕਿ ਨਵੀਂ ਪਾਲਿਸੀ ਕਦੋਂ ਖ਼ਤਮ ਹੋਵੇਗੀ? ਇਹ ਵੀ ਨਾ ਦੱਸਣਾ ਚਾਹੋ ਤਾਂ ਕੋਈ ਗੱਲ ਨਹੀਂ।',
    elseClose: 'ਧੰਨਵਾਦ ਜੀ। ਗੱਡੀ ਧਿਆਨ ਨਾਲ ਚਲਾਇਓ।',
    sold1: 'ਦੱਸਣ ਲਈ ਧੰਨਵਾਦ। ਮੈਂ ਸਾਡੇ ਰਿਕਾਰਡ ਵਿੱਚ ਅੱਪਡੇਟ ਕਰ ਦਿਆਂਗੀ। ਜੇ ਤੁਸੀਂ ਕੋਈ ਹੋਰ ਗੱਡੀ ਲਈ ਹੈ, ਤਾਂ ਕੀ {{broker}} ਤੁਹਾਨੂੰ ਉਸਦੇ ਇੰਸ਼ੋਰੈਂਸ ਬਾਰੇ ਕਾਲ ਕਰੇ?',
    soldYes: 'ਧੰਨਵਾਦ ਜੀ। ਸਾਡੀ ਟੀਮ ਇੱਕ ਕੰਮਕਾਜੀ ਦਿਨ ਦੇ ਅੰਦਰ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰੇਗੀ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ।',
    soldNo: 'ਕੋਈ ਗੱਲ ਨਹੀਂ। ਧੰਨਵਾਦ ਜੀ, ਗੱਡੀ ਧਿਆਨ ਨਾਲ ਚਲਾਇਓ।',
    human1: 'ਜ਼ਰੂਰ। ਮੈਂ ਤੁਹਾਨੂੰ ਹੁਣੇ {{broker}} ਦੀ ਟੀਮ ਨਾਲ ਜੋੜ ਰਹੀ ਹਾਂ। ਕਿਰਪਾ ਕਰਕੇ ਲਾਈਨ ਤੇ ਬਣੇ ਰਹੋ।',
    notInt: 'ਸਮਝ ਗਈ। ਤੁਹਾਡੇ ਸਮੇਂ ਲਈ ਧੰਨਵਾਦ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ।',
    dnc: 'ਬਿਲਕੁਲ। ਮੈਂ ਤੁਹਾਡੀ ਬੇਨਤੀ ਨੋਟ ਕਰ ਲਈ ਹੈ। ਤਕਲੀਫ਼ ਲਈ ਮਾਫ਼ੀ ਚਾਹੁੰਦੀ ਹਾਂ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ।',
    wrong1: 'ਧੰਨਵਾਦ ਜੀ। ਉਹਨਾਂ ਨਾਲ ਗੱਲ ਕਰਨ ਲਈ ਕਿਹੜਾ ਸਮਾਂ ਠੀਕ ਰਹੇਗਾ? ਮੈਂ ਕੋਈ ਵੀ ਜਾਣਕਾਰੀ ਸਾਂਝੀ ਨਹੀਂ ਕਰਾਂਗੀ।',
    unavailClose: 'ਧੰਨਵਾਦ ਜੀ। ਅਸੀਂ {{slot}} ਦੁਬਾਰਾ ਕੋਸ਼ਿਸ਼ ਕਰਾਂਗੇ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ।',
    wrongNum: 'ਤਕਲੀਫ਼ ਲਈ ਮਾਫ਼ੀ ਚਾਹੁੰਦੀ ਹਾਂ। ਧੰਨਵਾਦ।',
    voicemail: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ ਜੀ, ਮੈਂ {{agent}} ਹਾਂ, {{broker}} ਦੀ AI ਅਸਿਸਟੈਂਟ। ਮੈਂ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਕਾਲ ਕਰ ਰਹੀ ਹਾਂ। ਕਿਰਪਾ ਕਰਕੇ ਸਾਨੂੰ ਇਸੇ ਨੰਬਰ ਤੇ ਵਾਪਸ ਕਾਲ ਕਰੋ। ਧੰਨਵਾਦ।',
    unclear1: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    unclear2: 'ਮਾਫ਼ ਕਰਨਾ, ਮੈਨੂੰ ਠੀਕ ਤਰ੍ਹਾਂ ਸਮਝ ਨਹੀਂ ਆ ਰਿਹਾ। ਮੈਂ ਤੁਹਾਨੂੰ ਕਿਸੇ ਵਿਅਕਤੀ ਨਾਲ ਜੋੜ ਦਿੰਦੀ ਹਾਂ।',
    silence1: 'ਮਾਫ਼ ਕਰਨਾ, ਮੈਨੂੰ ਤੁਹਾਡੀ ਆਵਾਜ਼ ਨਹੀਂ ਆ ਰਹੀ। ਕੀ ਤੁਸੀਂ ਲਾਈਨ ਤੇ ਹੋ?',
    silenceEnd: 'ਮੈਨੂੰ ਹਾਲੇ ਵੀ ਤੁਹਾਡੀ ਆਵਾਜ਼ ਨਹੀਂ ਆ ਰਹੀ, ਇਸ ਲਈ ਮੈਂ ਬਾਅਦ ਵਿੱਚ ਦੁਬਾਰਾ ਕਾਲ ਕਰਾਂਗੀ। ਧੰਨਵਾਦ। ਸਤ ਸ੍ਰੀ ਅਕਾਲ।',
    endEarly: 'ਮਾਫ਼ ਕਰਨਾ, ਮੈਨੂੰ ਇਹ ਕਾਲ ਹੁਣੇ ਖ਼ਤਮ ਕਰਨੀ ਪੈ ਰਹੀ ਹੈ। ਅਸੀਂ ਤੁਹਾਨੂੰ ਦੁਬਾਰਾ ਕਾਲ ਕਰਾਂਗੇ। ਧੰਨਵਾਦ।',
    aiAgain: 'ਜੀ ਹਾਂ, ਮੈਂ {{agent}} ਹਾਂ, {{broker}} ਦੀ AI ਅਸਿਸਟੈਂਟ, ਕੋਈ ਇਨਸਾਨ ਨਹੀਂ। ਤੁਸੀਂ ਚਾਹੋ ਤਾਂ ਮੈਂ ਤੁਹਾਨੂੰ ਕਿਸੇ ਵਿਅਕਤੀ ਨਾਲ ਜੋੜ ਸਕਦੀ ਹਾਂ।',
    holdOn: 'ਜ਼ਰੂਰ, ਆਰਾਮ ਨਾਲ। ਮੈਂ ਲਾਈਨ ਤੇ ਹਾਂ।',
    sorry: 'ਇਸ ਲਈ ਮਾਫ਼ੀ ਚਾਹੁੰਦੀ ਹਾਂ। ਤੁਸੀਂ ਚਾਹੋ ਤਾਂ ਮੈਂ ਹੁਣੇ ਤੁਹਾਨੂੰ ਕਿਸੇ ਵਿਅਕਤੀ ਨਾਲ ਜੋੜ ਸਕਦੀ ਹਾਂ।',
    offTopic: 'ਮਾਫ਼ ਕਰਨਾ, ਇਸ ਕਾਲ ਤੇ ਮੈਂ ਸਿਰਫ਼ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਵਿੱਚ ਮਦਦ ਕਰ ਸਕਦੀ ਹਾਂ।',
    defer: 'ਇਸਦਾ ਸਹੀ ਜਵਾਬ ਮੈਂ ਸਾਡੇ ਐਡਵਾਈਜ਼ਰ ਤੋਂ ਪੱਕਾ ਕਰਵਾ ਕੇ ਦੱਸਾਂਗੀ।',
    clarify: 'ਪੱਕਾ ਕਰਨ ਲਈ ਪੁੱਛ ਰਹੀ ਹਾਂ, ਤੁਹਾਡਾ ਜਵਾਬ ਹਾਂ ਹੈ ਜਾਂ ਨਹੀਂ?',
    trust: 'ਇਹ ਜਾਇਜ਼ ਸਵਾਲ ਹੈ। ਇਸ ਕਾਲ ਤੇ ਮੈਂ ਕਦੇ ਵੀ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਹੀਂ ਮੰਗਾਂਗੀ, ਅਤੇ ਤੁਸੀਂ {{broker}} ਦੇ ਆਮ ਨੰਬਰ ਤੇ ਕਾਲ ਕਰਕੇ ਵੀ ਪੱਕਾ ਕਰ ਸਕਦੇ ਹੋ।',
    switched: 'ਜੀ, ਬਿਲਕੁਲ, ਪੰਜਾਬੀ ਵਿੱਚ ਗੱਲ ਕਰਦੇ ਹਾਂ।',
    rephraseIdentity: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ? ਕੀ ਮੇਰੀ ਗੱਲ {{customer}} ਨਾਲ ਹੋ ਰਹੀ ਹੈ?',
    rephraseYesNo: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    rephraseRenew: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    rephraseChannel: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    rephraseTime: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    rephraseQuote: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    choicesYesNo: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    choicesChannel: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    choicesTime: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    choicesQuote: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    choicesSkip: 'ਮਾਫ਼ ਕਰਨਾ, ਕਿਰਪਾ ਕਰਕੇ ਇੱਕ ਵਾਰ ਫਿਰ ਦੱਸੋ?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'ਹਾਂ ਜੀ, ਮੈਂ ਹੀ ਹਾਂ।' },
    family: { says: '{{first}} ਜੀ ਹੁਣ ਘਰ ਨਹੀਂ ਨੇ। ਮੈਂ ਉਹਨਾਂ ਦੇ ਪਰਿਵਾਰ ਵਿੱਚੋਂ ਹਾਂ।' },
    wrongnum: { says: 'ਸੌਰੀ ਜੀ, ਇਹ ਰੌਂਗ ਨੰਬਰ ਹੈ।' },
    robot: { says: 'ਰੁਕੋ, ਤੁਸੀਂ ਰੋਬੋਟ ਹੋ?' },
    go: { says: 'ਹਾਂ ਜੀ, ਦੱਸੋ।' },
    busy: { says: 'ਹੁਣ ਥੋੜ੍ਹਾ ਬਿਜ਼ੀ ਹਾਂ। ਬਾਅਦ ਵਿੱਚ ਕਾਲ ਕਰਿਓ।' },
    renew: { says: 'ਹਾਂ ਜੀ, ਰੀਨਿਊ ਕਰ ਦਿਓ।' },
    price: { says: 'ਇਹ ਤਾਂ ਬਹੁਤ ਜ਼ਿਆਦਾ ਹੈ। ਕੋਈ ਸਸਤਾ ਨਹੀਂ ਹੈ?' },
    later: { says: 'ਬਾਅਦ ਵਿੱਚ ਕਾਲ ਕਰ ਸਕਦੇ ਹੋ?' },
    elsewhere: { says: 'ਮੈਂ ਤਾਂ ਪਿਛਲੇ ਹਫ਼ਤੇ ਹੀ ਰੀਨਿਊ ਕਰਵਾ ਲਿਆ।' },
    sold: { says: 'ਉਹ ਗੱਡੀ ਤਾਂ ਮੈਂ ਵੇਚ ਦਿੱਤੀ।' },
    human: { says: 'ਮੈਨੂੰ ਕਿਸੇ ਇਨਸਾਨ ਨਾਲ ਗੱਲ ਕਰਨੀ ਹੈ, ਪਲੀਜ਼।' },
    notint: { says: 'ਇੰਟਰੈਸਟ ਨਹੀਂ ਹੈ ਜੀ, ਥੈਂਕ ਯੂ।' },
    dnc: { says: 'ਪਲੀਜ਼ ਮੈਨੂੰ ਦੁਬਾਰਾ ਕਾਲ ਨਾ ਕਰਿਓ।' },
    wa: { says: 'WhatsApp ਠੀਕ ਹੈ।' },
    sms: { says: 'SMS ਭੇਜ ਦਿਓ।' },
    card: { says: 'ਮੈਂ ਆਪਣਾ ਕਾਰਡ ਨੰਬਰ ਹੁਣੇ ਦੱਸ ਦਿਆਂ?' },
    q1: { says: 'ਪਹਿਲਾ ਆਪਸ਼ਨ, ਲਿੰਕ ਭੇਜ ਦਿਓ।' },
    q2: { says: 'ਦੂਜਾ ਆਪਸ਼ਨ, ਲਿੰਕ ਭੇਜ ਦਿਓ।' },
    details: { says: 'ਬੱਸ ਡਿਟੇਲਾਂ WhatsApp ਤੇ ਭੇਜ ਦਿਓ।' },
    discount: { says: 'ਫਿਰ ਵੀ ਜ਼ਿਆਦਾ ਹੈ। ਕੋਈ ਡਿਸਕਾਊਂਟ ਮਿਲ ਸਕਦਾ ਹੈ?' },
    yesAdvisor: { says: 'ਹਾਂ ਜੀ, ਕਰਵਾ ਦਿਓ।' },
    noThanks: { says: 'ਨਹੀਂ ਜੀ, ਥੈਂਕ ਯੂ।' },
    yesNewVehicle: { says: 'ਹਾਂ ਜੀ, ਕਾਲ ਕਰਵਾ ਦਿਓ।' },
    right: { says: 'ਹਾਂ ਜੀ, ਠੀਕ ਹੈ।' },
    notRight: { says: 'ਨਹੀਂ, ਕਿਸੇ ਹੋਰ ਟਾਈਮ ਤੇ।' },
    skip: { says: 'ਉਹ ਰਹਿਣ ਦਿਓ, ਨਹੀਂ ਦੱਸਣਾ।' },
    ok: { says: 'ਠੀਕ ਹੈ, ਥੈਂਕ ਯੂ।' },
    eve: { says: 'ਸ਼ਾਮ 6 ਵਜੇ ਤੋਂ ਬਾਅਦ ਕਾਲ ਕਰਿਓ।' },
    mor: { says: 'ਕੱਲ੍ਹ ਸਵੇਰੇ ਕਾਲ ਕਰ ਲਿਓ।' },
    slot: { says: '{{slot}} ਠੀਕ ਰਹੇਗਾ।' },
    otherTime: { says: 'ਕਿਸੇ ਹੋਰ ਟਾਈਮ ਤੇ ਕਰਿਓ, ਪਲੀਜ਼।' },
    ins: { says: '{{insurer}} ਤੋਂ ਕਰਵਾਇਆ।' },
    insOther: { says: 'ਕਿਸੇ ਹੋਰ ਕੰਪਨੀ ਤੋਂ।' },
    expsame: { says: 'ਅਗਲੇ ਸਾਲ {{date}} ਦੇ ਆਸ-ਪਾਸ ਖ਼ਤਮ ਹੋਵੇਗੀ।' },
    expskip: { says: 'ਪੱਕਾ ਪਤਾ ਨਹੀਂ।' },
    lang: { says: '{{language}} ਵਿੱਚ ਗੱਲ ਕਰ ਸਕਦੇ ਹਾਂ?' },
    hold: { says: 'ਇੱਕ ਮਿੰਟ ਰੁਕੋ।' },
    angry: { says: 'ਤੁਸੀਂ ਲੋਕ ਵਾਰ-ਵਾਰ ਤੰਗ ਕਰਦੇ ਹੋ, ਬਹੁਤ ਗੁੱਸਾ ਆ ਰਿਹਾ ਹੈ।' },
    offtopic: { says: 'ਉਹ ਛੱਡੋ, ਕੋਈ ਚੁਟਕਲਾ ਸੁਣਾਓ।' },
    question: { says: 'ਕੀ ਇਸ ਪਾਲਿਸੀ ਵਿੱਚ ਹੜ੍ਹ ਦਾ ਨੁਕਸਾਨ ਕਵਰ ਹੁੰਦਾ ਹੈ?' },
    trust: { says: 'ਮੈਨੂੰ ਕਿਵੇਂ ਪਤਾ ਕਿ ਇਹ ਧੋਖੇ ਵਾਲੀ ਕਾਲ ਨਹੀਂ?' },
    unsure: { says: 'ਦੇਖਦੇ ਹਾਂ।' },
    priceq: { says: 'ਕਿੰਨੇ ਲੱਗਣਗੇ?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਇਹ ਸੁਨੇਹਾ {{broker_name}} ਵੱਲੋਂ ਹੈ। ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{registration_last4}}) ਦਾ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊ ਕਰਨ ਲਈ: {{insurer}}, ਪ੍ਰੀਮੀਅਮ ₹{{premium}}। ਅਸੀਂ ਕਾਲ ਜਾਂ ਚੈਟ ਤੇ ਕਦੇ ਵੀ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਹੀਂ ਮੰਗਦੇ। ਤੁਹਾਡਾ ਸੁਰੱਖਿਅਤ ਲਿੰਕ: {{payment_link}}',
    missed: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਇਹ ਸੁਨੇਹਾ {{broker_name}} ਵੱਲੋਂ ਹੈ। ਤੁਹਾਡੀ ਗੱਡੀ ਦਾ ਇੰਸ਼ੋਰੈਂਸ {{expiry_date}} ਨੂੰ ਖ਼ਤਮ ਹੋ ਰਿਹਾ ਹੈ, ਇਸਦੀ ਰੀਨਿਊਅਲ ਬਾਰੇ ਅਸੀਂ ਤੁਹਾਨੂੰ ਕਾਲ ਕੀਤੀ ਸੀ। ਤੁਸੀਂ ਇਸੇ ਨੰਬਰ ਤੇ ਸਾਨੂੰ ਕਾਲ ਕਰੋ, ਜਾਂ ਆਪਣੀ ਸਹੂਲਤ ਦਾ ਸਮਾਂ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ।',
    callback: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਗੱਲਬਾਤ ਮੁਤਾਬਕ, ਅਸੀਂ ਤੁਹਾਡੀ ਗੱਡੀ ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਬਾਰੇ ਤੁਹਾਨੂੰ {{callback_time}} ਕਾਲ ਕਰਾਂਗੇ। ਜੇ ਇਹ ਸਮਾਂ ਠੀਕ ਨਹੀਂ, ਤਾਂ ਨਵਾਂ ਸਮਾਂ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ। - {{broker_name}}',
    renewed: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਧੰਨਵਾਦ। ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{registration_last4}}) ਦੀ ਰੀਨਿਊਅਲ ਸਾਨੂੰ ਮਿਲ ਗਈ ਹੈ। ਤੁਹਾਡੀ ਪਾਲਿਸੀ ਦਾ ਦਸਤਾਵੇਜ਼ ਜਲਦੀ ਭੇਜਿਆ ਜਾਵੇਗਾ। ਮਦਦ ਲਈ ਇਸ ਸੁਨੇਹੇ ਦਾ ਜਵਾਬ ਦਿਓ। - {{broker_name}}',
    quotes: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਗੱਲਬਾਤ ਮੁਤਾਬਕ, ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{registration_last4}}) ਦੀ ਰੀਨਿਊਅਲ ਦੇ ਆਪਸ਼ਨ: ਮੌਜੂਦਾ {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। ਆਪਸ਼ਨ ਨੰਬਰ ਲਿਖ ਕੇ ਜਵਾਬ ਦਿਓ, ਜਾਂ ਤੈਅ ਸਮੇਂ ਤੇ ਅਸੀਂ ਤੁਹਾਨੂੰ ਕਾਲ ਕਰਾਂਗੇ। - {{broker_name}}',
    reminder: 'ਸਤ ਸ੍ਰੀ ਅਕਾਲ {{customer_name}}, ਇਹ ਸੁਨੇਹਾ {{broker_name}} ਵੱਲੋਂ ਹੈ। ਯਾਦ ਕਰਵਾ ਰਹੇ ਹਾਂ: ਤੁਹਾਡੀ {{vehicle}} ਗੱਡੀ (ਨੰਬਰ ਦੇ ਆਖ਼ਰੀ ਅੰਕ {{registration_last4}}) ਦੇ ਇੰਸ਼ੋਰੈਂਸ ਰੀਨਿਊਅਲ ਦੀ ਪੇਮੈਂਟ ਹਾਲੇ ਬਾਕੀ ਹੈ। ਸੁਰੱਖਿਅਤ ਲਿੰਕ: {{payment_link}}। {{insurer}}, ਪ੍ਰੀਮੀਅਮ ₹{{premium}}। ਜੇ ਪੇਮੈਂਟ ਹੋ ਚੁੱਕੀ ਹੈ, ਤਾਂ ਇਸ ਸੁਨੇਹੇ ਨੂੰ ਨਜ਼ਰਅੰਦਾਜ਼ ਕਰੋ। ਅਸੀਂ ਕਾਲ ਜਾਂ ਚੈਟ ਤੇ ਕਦੇ ਵੀ ਕਾਰਡ ਦੀ ਜਾਣਕਾਰੀ, OTP ਜਾਂ ਪਾਸਵਰਡ ਨਹੀਂ ਮੰਗਦੇ।',
  },
  grammar: {
    customerName: named,
    vehicle: vt => pa.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' ਰੁਪਏ',
    date: spokenDate,
    slot: (sl, now) => dayWord(sl.date, now, false) + ' ' + period(sl.h) + ' ' + spokenClock(sl.h, sl.m),
    slotLabel: (sl, now) => dayWord(sl.date, now, true) + ' ' + period(sl.h) + ' ' + writtenClock(sl.h, sl.m),
    quote: q => {
      const hl = q.hlByLang?.pa;
      return hl ? { line: 'quoteNote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
