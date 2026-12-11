/* Gujarati. A draft written from the English pack; every line, reply and message waits for a native reviewer
   (docs/langs/gu-review.md). Ria speaks as a woman and addresses the customer with આપ. The customer is named
   the Gujarati way, ભાઈ or બેન joined to the first name (સુરેશભાઈ રાજા); with no gender on the policy, જી after
   the name. Customer replies avoid the speaker's gender, because the simulator plays them for any customer.
   Insurer, broker and brand names stay in Latin letters, as in the Tamil pack. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import type { Policy } from '../types.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['જાન્યુઆરી', 'ફેબ્રુઆરી', 'માર્ચ', 'એપ્રિલ', 'મે', 'જૂન', 'જુલાઈ', 'ઑગસ્ટ', 'સપ્ટેમ્બર', 'ઑક્ટોબર', 'નવેમ્બર', 'ડિસેમ્બર'];
const WEEKDAYS = ['રવિવાર', 'સોમવાર', 'મંગળવાર', 'બુધવાર', 'ગુરુવાર', 'શુક્રવાર', 'શનિવાર'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
const dayOf = (date: string): number => new Date(date + 'T00:00:00Z').getUTCDay();
/* part of the day said before the hour, with the same limits as the Tamil pack */
const period = (h: number): string => h < 12 ? 'સવારે' : h < 16 ? 'બપોરે' : h < 19 ? 'સાંજે' : 'રાત્રે';
/* the clock as people say it: 4 વાગ્યે, સવા 4, સાડા 4 (દોઢ and અઢી for 1:30 and 2:30), પોણા 5 */
const spokenClock = (h: number, m: number): string => {
  const hh = ((h + 11) % 12) + 1, next = (hh % 12) + 1;
  if (m === 0) return hh + ' વાગ્યે';
  if (m === 30) return hh === 1 ? 'દોઢ વાગ્યે' : hh === 2 ? 'અઢી વાગ્યે' : 'સાડા ' + hh + ' વાગ્યે';
  if (m === 15) return 'સવા ' + hh + ' વાગ્યે';
  if (m === 45) return 'પોણા ' + next + ' વાગ્યે';
  return hh + ' વાગીને ' + m + ' મિનિટે';
};
const writtenClock = (h: number, m: number): string => ((h + 11) % 12) + 1 + ':' + String(m).padStart(2, '0') + ' વાગ્યે';
const dayWord = (date: string, now: Date, written: boolean): string => {
  const d = diffDays(istDate(now), date);
  if (d === 0) return 'આજે';
  if (d === 1) return 'કાલે';
  if (d === 2 && !written) return 'પરમ દિવસે';
  return (written ? WEEKDAYS[dayOf(date)] + ', ' : '') + spokenDate(date) + 'ના રોજ';
};
/* ભાઈ / બેન is joined to the first name (સુરેશભાઈ રાજા). A name not yet in Gujarati script gets the suffix in
   Latin letters, the way such names are written in English ('Sureshbhai Raja'), rather than mixing scripts
   inside one word. */
const named = (p: Policy): string => {
  const own = p.nameByLang?.gu;
  const male = p.g === 'M', female = p.g === 'F';
  if (!male && !female) return (own ?? p.name) + ' જી';
  const [first, ...rest] = (own ?? p.name).split(/\s+/);
  const suffix = own ? (male ? 'ભાઈ' : 'બેન') : (male ? 'bhai' : 'ben');
  return [first + suffix, ...rest].join(' ');
};

export const gu: LangPack = {
  meta: {
    code: 'gu', name: 'Gujarati', nativeName: 'ગુજરાતી', providerCode: 'gu-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'નમસ્તે', afternoon: 'નમસ્તે', evening: 'નમસ્તે' },
    due: { today: 'આજે પૂરો થાય છે', tomorrow: 'કાલે પૂરો થાય છે', days: '{{n}} દિવસમાં પૂરો થાય છે' },
    honorific: { M: '', F: '' },
    ordinals: ['પહેલો', 'બીજો'],
    months: MONTHS,
    vehicles: { Sedan: 'સેડાન', Hatchback: 'હેચબેક', Motorcycle: 'મોટરસાઇકલ', Scooter: 'સ્કૂટર', 'Compact SUV': 'કૉમ્પેક્ટ SUV', MPV: 'MPV' },
    languageNames: { en: 'અંગ્રેજી', ta: 'તમિલ', hi: 'હિન્દી', mr: 'મરાઠી', gu: 'ગુજરાતી', pa: 'પંજાબી', as: 'આસામી', bn: 'બંગાળી', kn: 'કન્નડ', ml: 'મલયાલમ', or: 'ઓડિયા', te: 'તેલુગુ' },
  },
  lines: {
    open1: '{{greeting}}, હું {{agent}} બોલું છું. હું {{broker}} તરફથી કૉલ કરતી AI આસિસ્ટન્ટ છું.',
    open2: 'આ કૉલ રેકોર્ડ થઈ શકે છે. શું હું {{customer}} સાથે વાત કરી રહી છું?',
    robot: 'હા, હું {{agent}} છું, {{broker}} તરફથી AI આસિસ્ટન્ટ. આપ ઇચ્છો તો હું આપને કોઈ વ્યક્તિ સાથે જોડી શકું છું. શું હું {{customer}} સાથે વાત કરી રહી છું?',
    confirmed: 'આભાર. હું આપની ગાડીનો વીમો રિન્યૂ કરાવવા વિશે કૉલ કરી રહી છું. શું આપની પાસે એક મિનિટ છે?',
    confirmedCallback: 'આભાર. કહ્યા પ્રમાણે, આપની ગાડીનો વીમો રિન્યૂ કરાવવા વિશે હું ફરીથી કૉલ કરી રહી છું. શું આપની પાસે એક મિનિટ છે?',
    offer1: 'આપની {{vehicle}} ગાડીનો {{insurer}} વાળો વીમો {{due}}. ગાડી નંબરના છેલ્લા ચાર અંક {{reg_last4}} છે.',
    offer2Premium: 'રિન્યૂઅલ પ્રીમિયમ {{premium}} છે.',
    offer2Ncb: 'આપનું {{ncb}} ટકા નો-ક્લેમ બોનસ આ પ્રીમિયમમાં ચાલુ રહે છે.',
    offer2Ask: 'શું આપ તેને રિન્યૂ કરાવવા માંગો છો?',
    renew1: 'સરસ. હું આ જ નંબર પર WhatsApp દ્વારા એક સુરક્ષિત પેમેન્ટ લિંક મોકલીશ.',
    renew2: 'કૃપા કરીને આ કૉલ પર કાર્ડની વિગતો, OTP કે પાસવર્ડ ન જણાવશો. WhatsApp ચાલશે, કે SMS મોકલું?',
    cardStop: 'કૃપા કરીને એ આ કૉલ પર ન જણાવશો. એ સુરક્ષિત નથી. એના બદલે હું સુરક્ષિત પેમેન્ટ લિંક મોકલીશ. WhatsApp ચાલશે, કે SMS મોકલું?',
    linkDone: 'થઈ ગયું. એક મિનિટમાં આપને લિંક મળી જશે. આભાર, આપનો દિવસ શુભ રહે.',
    price1: 'હું સમજી શકું છું. મારી પાસે આપના માટે બીજા વિકલ્પો પણ છે.',
    quote: '{{ordinal}} વિકલ્પ: {{insurer}}, પ્રીમિયમ {{premium}}, {{highlight}}.',
    quoteNote: '{{ordinal}} વિકલ્પ: {{insurer}}, પ્રીમિયમ {{premium}}. {{highlight}}.',
    quotePlain: '{{ordinal}} વિકલ્પ: {{insurer}}, પ્રીમિયમ {{premium}}.',
    priceAsk: 'આમાંથી કોઈ વિકલ્પ લેવો છે? કે પછી હું WhatsApp પર વિગતો મોકલી દઉં?',
    quoteChosen: 'ચોક્કસ. {{insurer}}, {{premium}} વાળા વિકલ્પની પેમેન્ટ લિંક હું WhatsApp પર મોકલીશ. કૃપા કરીને આ કૉલ પર કાર્ડની વિગતો કે OTP ન જણાવશો.',
    discount: 'હું આ કૉલ પર કોઈ ડિસ્કાઉન્ટ આપી શકતી નથી. જે હું પાકું કહી ન શકું, એનું વચન આપવા નથી માંગતી. હું અમારા સલાહકારને આપને કૉલ કરવાનું કહી શકું છું. શું એવું કરું?',
    askTime: 'આપને કયો સમય ફાવશે?',
    advisorBooked: 'તો અમારા સલાહકાર આપને {{slot}} કૉલ કરશે. આભાર, આપનો દિવસ શુભ રહે.',
    sendDetails: 'ચોક્કસ. હું રિન્યૂઅલની વિગતો અને બધા વિકલ્પો WhatsApp પર મોકલીશ. હું આપને ફરી ક્યારે કૉલ કરું?',
    later1: 'કોઈ વાંધો નહીં. આપને કયો સમય ફાવશે?',
    laterConfirm: 'તો હું આપને {{slot}} કૉલ કરીશ. બરાબર છે ને?',
    laterClose: 'આભાર. ત્યારે વાત કરીએ.',
    else1: 'સારું, જણાવવા બદલ આભાર. હું અમારા રેકોર્ડમાં અપડેટ કરી દઈશ. આપે કઈ ઇન્શ્યોરન્સ કંપનીમાંથી રિન્યૂ કરાવ્યો, એ જણાવશો? ન જણાવવું હોય તો કોઈ વાંધો નહીં.',
    else2: 'આભાર. અને નવી પોલિસી ક્યારે પૂરી થાય છે, એ આપને ખબર છે? આ પણ ન જણાવવું હોય તો કોઈ વાંધો નહીં.',
    elseClose: 'આભાર. ગાડી સંભાળીને ચલાવજો.',
    sold1: 'જણાવવા બદલ આભાર. હું અમારા રેકોર્ડમાં અપડેટ કરી દઈશ. જો આપે બીજી ગાડી લીધી હોય, તો શું {{broker}} આપને એના વીમા વિશે કૉલ કરે?',
    soldYes: 'આભાર. અમારી ટીમ એક કામકાજના દિવસમાં આપને કૉલ કરશે. આવજો.',
    soldNo: 'કોઈ વાંધો નહીં. આભાર, ગાડી સંભાળીને ચલાવજો.',
    human1: 'ચોક્કસ. હું આપને હમણાં {{broker}} ની ટીમ સાથે જોડું છું. કૃપા કરીને લાઇન પર રહો.',
    notInt: 'સમજી ગઈ. આપના સમય બદલ આભાર. આવજો.',
    dnc: 'ચોક્કસ. મેં આપની વિનંતી નોંધી લીધી છે. તકલીફ બદલ માફ કરશો. આવજો.',
    wrong1: 'આભાર. એમની સાથે વાત કરવા માટે કયો સમય યોગ્ય રહેશે? હું કોઈ વિગત શેર નહીં કરું.',
    unavailClose: 'આભાર. અમે {{slot}} ફરી પ્રયત્ન કરીશું. આવજો.',
    wrongNum: 'તકલીફ બદલ માફ કરશો. આભાર.',
    voicemail: 'નમસ્તે, હું {{agent}}, {{broker}} તરફથી AI આસિસ્ટન્ટ. ગાડીના વીમાના રિન્યૂઅલ વિશે કૉલ કરી રહી છું. કૃપા કરીને આ જ નંબર પર અમને પાછો કૉલ કરશો. આભાર.',
    unclear1: 'માફ કરશો, ફરી એક વાર કહેશો?',
    unclear2: 'માફ કરશો, મને બરાબર સમજાતું નથી. હું આપને કોઈ વ્યક્તિ સાથે જોડું છું.',
    silence1: 'માફ કરશો, મને આપનો અવાજ સંભળાતો નથી. શું આપ લાઇન પર છો?',
    silenceEnd: 'મને હજુ પણ આપનો અવાજ સંભળાતો નથી, એટલે હું પછી ફરી કૉલ કરીશ. આભાર. આવજો.',
    endEarly: 'માફ કરશો, મારે આ કૉલ હમણાં જ પૂરો કરવો પડશે. અમે આપને ફરી કૉલ કરીશું. આભાર.',
    aiAgain: 'હા, હું {{agent}} છું, {{broker}} ની AI આસિસ્ટન્ટ, કોઈ માણસ નથી. આપ ઇચ્છો તો હું આપને કોઈ વ્યક્તિ સાથે જોડી શકું છું.',
    holdOn: 'ચોક્કસ, આરામથી. હું લાઇન પર છું.',
    sorry: 'એ બદલ માફ કરશો. આપ ઇચ્છો તો હું હમણાં જ આપને કોઈ વ્યક્તિ સાથે જોડી શકું છું.',
    offTopic: 'માફ કરશો, આ કૉલ પર હું ફક્ત આપની ગાડીના ઇન્શ્યોરન્સ રિન્યૂઅલમાં મદદ કરી શકું છું.',
    defer: 'આનો સાચો જવાબ હું અમારા એડવાઇઝર પાસેથી કન્ફર્મ કરાવીને આપીશ.',
    clarify: 'ખાતરી કરવા પૂછું છું, આપનો જવાબ હા છે કે ના?',
    trust: 'આ યોગ્ય પ્રશ્ન છે. આ કૉલ પર હું ક્યારેય કાર્ડની વિગતો, OTP કે પાસવર્ડ નહીં માગું, અને આપ {{broker}} ના નિયમિત નંબર પર કૉલ કરીને પણ ખાતરી કરી શકો છો.',
    switched: 'હા, ચોક્કસ, ગુજરાતીમાં વાત કરીએ.',
    rephraseIdentity: 'માફ કરશો, ફરી એક વાર કહેશો? શું હું {{customer}} સાથે વાત કરી રહી છું?',
    rephraseYesNo: 'માફ કરશો, ફરી એક વાર કહેશો?',
    rephraseRenew: 'માફ કરશો, ફરી એક વાર કહેશો?',
    rephraseChannel: 'માફ કરશો, ફરી એક વાર કહેશો?',
    rephraseTime: 'માફ કરશો, ફરી એક વાર કહેશો?',
    rephraseQuote: 'માફ કરશો, ફરી એક વાર કહેશો?',
    choicesYesNo: 'માફ કરશો, ફરી એક વાર કહેશો?',
    choicesChannel: 'માફ કરશો, ફરી એક વાર કહેશો?',
    choicesTime: 'માફ કરશો, ફરી એક વાર કહેશો?',
    choicesQuote: 'માફ કરશો, ફરી એક વાર કહેશો?',
    choicesSkip: 'માફ કરશો, ફરી એક વાર કહેશો?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'હા, હું જ બોલું છું.' },
    family: { says: '{{first}} અત્યારે ઘરે નથી. હું એમના ઘરેથી બોલું છું.' },
    wrongnum: { says: 'સોરી, રોંગ નંબર છે.' },
    robot: { says: 'એક મિનિટ, તમે રોબોટ છો?' },
    go: { says: 'હા, બોલો.' },
    busy: { says: 'અત્યારે થોડું કામમાં છું. પછી ફોન કરજો.' },
    renew: { says: 'હા, રિન્યૂ કરી દો.' },
    price: { says: 'આ તો બહુ વધારે છે. કંઈ સસ્તું છે?' },
    later: { says: 'પછી ફોન કરી શકશો?' },
    elsewhere: { says: 'મેં તો ગયા અઠવાડિયે જ રિન્યૂ કરાવી લીધું.' },
    sold: { says: 'એ ગાડી તો મેં વેચી દીધી.' },
    human: { says: 'મારે કોઈ માણસ સાથે વાત કરવી છે, પ્લીઝ.' },
    notint: { says: 'ઇન્ટરેસ્ટ નથી, થેંક યુ.' },
    dnc: { says: 'પ્લીઝ, મને ફરીથી ફોન ન કરતા.' },
    wa: { says: 'WhatsApp ચાલશે.' },
    sms: { says: 'SMS મોકલી દો.' },
    card: { says: 'હું મારો કાર્ડ નંબર અત્યારે જ કહી દઉં?' },
    q1: { says: 'પહેલો ઓપ્શન, લિંક મોકલી દો.' },
    q2: { says: 'બીજો ઓપ્શન, લિંક મોકલી દો.' },
    details: { says: 'બસ, ડિટેલ્સ WhatsApp પર મોકલી દો.' },
    discount: { says: 'હજુ પણ વધારે છે. કંઈ ડિસ્કાઉન્ટ મળશે?' },
    yesAdvisor: { says: 'હા, ચાલશે.' },
    noThanks: { says: 'ના, થેંક યુ.' },
    yesNewVehicle: { says: 'હા, ફોન કરજો.' },
    right: { says: 'હા, બરાબર.' },
    notRight: { says: 'ના, બીજા કોઈ ટાઇમે.' },
    skip: { says: 'એ નથી કહેવું.' },
    ok: { says: 'સારું, થેંક યુ.' },
    eve: { says: 'સાંજે 6 પછી ફોન કરજો.' },
    mor: { says: 'કાલે સવારે ફોન કરજો.' },
    slot: { says: '{{slot}} ફાવશે.' },
    otherTime: { says: 'બીજા કોઈ ટાઇમે કરજો, પ્લીઝ.' },
    ins: { says: '{{insurer}} માંથી કરાવ્યો.' },
    insOther: { says: 'બીજી કંપનીમાંથી.' },
    expsame: { says: 'આવતા વર્ષે {{date}}ની આસપાસ પૂરી થશે.' },
    expskip: { says: 'પાકી ખબર નથી.' },
    lang: { says: 'આપણે {{language}}માં વાત કરી શકીએ?' },
    hold: { says: 'એક મિનિટ રોકાઓ.' },
    angry: { says: 'તમે લોકો વારંવાર હેરાન કરો છો, બહુ ગુસ્સો આવે છે.' },
    offtopic: { says: 'એ છોડો, કોઈ જોક સંભળાવો.' },
    question: { says: 'શું આ પોલિસીમાં પૂરનું નુકસાન કવર થાય છે?' },
    trust: { says: 'મને કેવી રીતે ખબર પડે કે આ છેતરપિંડીનો કૉલ નથી?' },
    unsure: { says: 'જોઈએ.' },
    priceq: { says: 'કેટલા થશે?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'નમસ્તે {{customer_name}}, આ સંદેશ {{broker_name}} તરફથી છે. આપની {{vehicle}} ગાડીનો (નંબરના છેલ્લા અંક {{registration_last4}}) વીમો રિન્યૂ કરવા માટે: {{insurer}}, પ્રીમિયમ ₹{{premium}}. અમે કૉલ કે ચેટ પર ક્યારેય કાર્ડની વિગતો, OTP કે પાસવર્ડ માંગતા નથી. આપની સુરક્ષિત લિંક: {{payment_link}}',
    missed: 'નમસ્તે {{customer_name}}, આ સંદેશ {{broker_name}} તરફથી છે. આપની ગાડીનો વીમો {{expiry_date}}ના રોજ પૂરો થાય છે, તેના રિન્યૂઅલ વિશે અમે આપને કૉલ કર્યો હતો. આપ આ જ નંબર પર અમને કૉલ કરી શકો છો, અથવા આપને ફાવે તે સમય લખીને જવાબ આપો.',
    callback: 'નમસ્તે {{customer_name}}, વાત થયા મુજબ, આપની ગાડીના વીમાના રિન્યૂઅલ વિશે અમે આપને {{callback_time}} કૉલ કરીશું. જો આ સમય ન ફાવે, તો નવો સમય લખીને જવાબ આપો. - {{broker_name}}',
    renewed: 'નમસ્તે {{customer_name}}, આભાર. આપની {{vehicle}} ગાડીનું (નંબરના છેલ્લા અંક {{registration_last4}}) રિન્યૂઅલ અમને મળી ગયું છે. આપની પોલિસીનો દસ્તાવેજ ટૂંક સમયમાં મોકલવામાં આવશે. મદદ માટે આ સંદેશનો જવાબ આપો. - {{broker_name}}',
    quotes: 'નમસ્તે {{customer_name}}, વાત થયા મુજબ, આપની {{vehicle}} ગાડીના (નંબરના છેલ્લા અંક {{registration_last4}}) રિન્યૂઅલના વિકલ્પો: હાલનો {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. વિકલ્પ નંબર લખીને જવાબ આપો, અથવા નક્કી થયા મુજબ અમે આપને કૉલ કરીશું. - {{broker_name}}',
    reminder: 'નમસ્તે {{customer_name}}, આ સંદેશ {{broker_name}} તરફથી છે. યાદ અપાવીએ: આપની {{vehicle}} ગાડીના (નંબરના છેલ્લા અંક {{registration_last4}}) વીમા રિન્યૂઅલનું પેમેન્ટ હજુ બાકી છે. સુરક્ષિત લિંક: {{payment_link}}. {{insurer}}, પ્રીમિયમ ₹{{premium}}. જો પેમેન્ટ થઈ ગયું હોય, તો આ સંદેશને અવગણો. અમે કૉલ કે ચેટ પર ક્યારેય કાર્ડની વિગતો, OTP કે પાસવર્ડ માંગતા નથી.',
  },
  grammar: {
    customerName: named,
    vehicle: vt => gu.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' રૂપિયા',
    date: spokenDate,
    slot: (sl, now) => dayWord(sl.date, now, false) + ' ' + period(sl.h) + ' ' + spokenClock(sl.h, sl.m),
    slotLabel: (sl, now) => dayWord(sl.date, now, true) + ' ' + period(sl.h) + ' ' + writtenClock(sl.h, sl.m),
    quote: q => {
      const hl = q.hlByLang?.gu;
      return hl ? { line: 'quoteNote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
