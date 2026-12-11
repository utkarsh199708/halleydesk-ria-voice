/* Assamese (standard spoken Assamese, as a polite call-centre agent speaks on the phone). A draft written without
   a native speaker: no one has reviewed it yet, so every line, reply and message is listed in meta.unreviewed
   (docs/langs/as-review.md). Of the packs written without review, this one needs the most careful review.
   Ria's lines use the native word বীমা for insurance (as the Tamil pack uses காப்பீடு) rather than an English
   loan whose Assamese spelling varies. Names given by the placeholders {{broker}} and {{insurer}} are followed
   by কোম্পানী and its case ending rather than an ending joined to a name the pack never sees.
   Ria's name in Assamese script is ৰিয়া; it comes from rules.agentNameByLang.as. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['জানুৱাৰী', 'ফেব্ৰুৱাৰী', 'মাৰ্চ', 'এপ্ৰিল', 'মে', 'জুন', 'জুলাই', 'আগষ্ট', 'ছেপ্তেম্বৰ', 'অক্টোবৰ', 'নৱেম্বৰ', 'ডিচেম্বৰ'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
/* part of the day said before the hour: পুৱা before noon, দুপৰীয়া before 3, আবেলি before 6, সন্ধিয়া before 8, then ৰাতি */
const period = (h: number): string => h < 12 ? 'পুৱা' : h < 15 ? 'দুপৰীয়া' : h < 18 ? 'আবেলি' : h < 20 ? 'সন্ধিয়া' : 'ৰাতি';
/* the hour as a number word, 12 first; "at four o'clock" is চাৰি বজাত */
const HOURS = ['বাৰ', 'এক', 'দুই', 'তিনি', 'চাৰি', 'পাঁচ', 'ছয়', 'সাত', 'আঠ', 'ন', 'দহ', 'এঘাৰ'];
const clock = (h: number, m: number): string => {
  const h12 = h % 12;
  if (m === 0) return HOURS[h12] + ' বজাত';
  if (m === 30) return (h12 === 1 ? 'ডেৰ' : h12 === 2 ? 'আঢ়ৈ' : 'সাঢ়ে ' + HOURS[h12]) + ' বজাত';
  return HOURS[h12] + ' বাজি ' + m + ' মিনিটত';
};
const spokenSlot = (date: string, h: number, m: number, now: Date): string => {
  const d = diffDays(istDate(now), date);
  const day = d === 0 ? 'আজি' : d === 1 ? 'কাইলৈ' : d === 2 ? 'পৰহিলৈ' : spokenDate(date);
  return day + ' ' + period(h) + ' ' + clock(h, m);
};

export const as: LangPack = {
  meta: {
    code: 'as', name: 'Assamese', nativeName: 'অসমীয়া', providerCode: 'as-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'নমস্কাৰ', afternoon: 'নমস্কাৰ', evening: 'নমস্কাৰ' },
    due: { today: 'আজি শেষ হ’ব', tomorrow: 'কাইলৈ শেষ হ’ব', days: 'আৰু {{n}} দিনৰ পিছত শেষ হ’ব' },
    honorific: { M: '', F: '' },
    ordinals: ['প্ৰথম', 'দ্বিতীয়'],
    months: MONTHS,
    vehicles: { Sedan: 'ছেডান', Hatchback: 'হেচবেক', MPV: 'MPV', Motorcycle: 'মটৰ চাইকেল', Scooter: 'স্কুটাৰ', 'Compact SUV': 'কম্পেক্ট SUV' },
    languageNames: { en: 'ইংৰাজী', ta: 'তামিল', bn: 'বাংলা', or: 'ওড়িয়া', as: 'অসমীয়া' },
  },
  lines: {
    open1: '{{greeting}}, মই {{agent}}, এগৰাকী AI সহায়ক। {{broker}} কোম্পানীৰ হৈ ফোন কৰিছোঁ।',
    open2: 'এই কলটো ৰেকৰ্ড কৰা হ’ব পাৰে। আপুনি {{customer}} কৈছে নেকি?',
    robot: 'হয়, মই {{agent}}, {{broker}} কোম্পানীৰ AI সহায়ক। আপুনি বিচাৰিলে মই আপোনাক আমাৰ টীমৰ এজন মানুহৰ লগত কথা পতাই দিব পাৰোঁ। আপুনি {{customer}} কৈছে নেকি?',
    confirmed: 'ধন্যবাদ। আপোনাৰ গাড়ীৰ বীমা ৰিনিউ কৰাৰ বিষয়ে ফোন কৰিছোঁ। আপোনাৰ হাতত এক মিনিট সময় আছে নেকি?',
    confirmedCallback: 'ধন্যবাদ। কথা দিয়া মতে, আপোনাৰ গাড়ীৰ বীমা ৰিনিউ কৰাৰ বিষয়ে পুনৰ ফোন কৰিছোঁ। আপোনাৰ হাতত এক মিনিট সময় আছে নেকি?',
    offer1: '{{insurer}} কোম্পানীৰ পৰা লোৱা আপোনাৰ {{vehicle}} বীমাৰ ম্যাদ {{due}}। ৰেজিষ্ট্ৰেচন নম্বৰৰ শেষৰ চাৰিটা সংখ্যা {{reg_last4}}।',
    offer2Premium: 'ৰিনিউ কৰিবলৈ প্ৰিমিয়াম {{premium}}।',
    offer2Ncb: 'আপোনাৰ {{ncb}} শতাংশ নো-ক্লেইম বোনাছ এই প্ৰিমিয়ামত বৰ্তি থাকিব।',
    offer2Ask: 'আপুনি ৰিনিউ কৰিব বিচাৰেনে?',
    renew1: 'বঢ়িয়া। মই এই নম্বৰলৈ WhatsApp-ত এটা সুৰক্ষিত পেমেণ্ট লিংক পঠিয়াই দিম।',
    renew2: 'অনুগ্ৰহ কৰি এই কলত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নক’ব। WhatsApp-ত পঠালে হ’বনে, নে SMS-ত পঠাম?',
    cardStop: 'অনুগ্ৰহ কৰি সেইটো এই কলত নক’ব, এইটো সুৰক্ষিত নহয়। তাৰ সলনি মই এটা সুৰক্ষিত পেমেণ্ট লিংক পঠিয়াই দিম। WhatsApp-ত পঠালে হ’বনে, নে SMS-ত পঠাম?',
    linkDone: 'পঠিয়াই দিলোঁ। এক মিনিটৰ ভিতৰত লিংকটো পাব। ধন্যবাদ, আপোনাৰ দিনটো ভাল কটক।',
    price1: 'মই বুজি পাইছোঁ। আপোনাৰ বাবে আৰু কেইটামান বিকল্পও আছে।',
    quote: '{{ordinal}} বিকল্প হৈছে {{insurer}}, {{premium}}। {{highlight}}।',
    quoteNote: '{{ordinal}} বিকল্প হৈছে {{insurer}}, {{premium}}। {{highlight}}।',
    quotePlain: '{{ordinal}} বিকল্প হৈছে {{insurer}}, {{premium}}।',
    priceAsk: 'ইয়াৰে এটা ল’ব নেকি? নহ’লে মই WhatsApp-ত বিৱৰণ পঠিয়াই দিব পাৰোঁ।',
    quoteChosen: 'হ’ব। {{insurer}}, {{premium}}, এই বিকল্পটোৰ পেমেণ্ট লিংক মই WhatsApp-ত পঠিয়াই দিম। অনুগ্ৰহ কৰি এই কলত কাৰ্ডৰ বিৱৰণ বা OTP নক’ব।',
    discount: 'এই কলত মই কোনো ৰেহাই দিব নোৱাৰোঁ, আৰু যিটো নিশ্চিত কৰিব নোৱাৰোঁ তেনে কথা দিব নিবিচাৰোঁ। মই আমাৰ এডভাইজাৰক আপোনাক ফোন কৰিবলৈ ক’ব পাৰোঁ। সেইটো কৰিম নেকি?',
    askTime: 'আপোনাৰ কেতিয়া সুবিধা হ’ব?',
    advisorBooked: 'তেন্তে আমাৰ এডভাইজাৰে আপোনাক {{slot}} ফোন কৰিব। ধন্যবাদ, আপোনাৰ দিনটো ভাল কটক।',
    sendDetails: 'হ’ব। ৰিনিউৰ বিৱৰণ আৰু বিকল্পবোৰ মই WhatsApp-ত পঠিয়াই দিম। আকৌ কেতিয়া ফোন কৰিম?',
    later1: 'কোনো অসুবিধা নাই। আপোনাৰ কেতিয়া সুবিধা হ’ব?',
    laterConfirm: 'তেন্তে মই আপোনাক {{slot}} ফোন কৰিম। ঠিক আছে নে?',
    laterClose: 'ধন্যবাদ। তেতিয়া কথা হ’ব।',
    else1: 'জানি ভাল লাগিল, ধন্যবাদ। মই আমাৰ ৰেকৰ্ড আপডেট কৰি ল’ম। কোন বীমা কোম্পানীত ৰিনিউ কৰিলে, ক’ব পাৰিবনে? ক’ব নিবিচাৰিলে নক’লেও হ’ব।',
    else2: 'ধন্যবাদ। নতুন পলিচিখনৰ ম্যাদ কেতিয়া শেষ হ’ব, জানেনে? এইটোও নক’লেও হ’ব।',
    elseClose: 'ধন্যবাদ। সাৱধানে গাড়ী চলাব।',
    sold1: 'জনোৱাৰ বাবে ধন্যবাদ। মই আমাৰ ৰেকৰ্ড আপডেট কৰি ল’ম। আপুনি যদি আন এখন গাড়ী কিনিছে, তাৰ বীমাৰ বিষয়ে {{broker}} কোম্পানীৰ পৰা আপোনাক ফোন কৰাটো বিচাৰিবনে?',
    soldYes: 'ধন্যবাদ। আমাৰ টীমে এটা কামৰ দিনৰ ভিতৰত আপোনাক ফোন কৰিব। নমস্কাৰ।',
    soldNo: 'কোনো অসুবিধা নাই। ধন্যবাদ, সাৱধানে গাড়ী চলাব।',
    human1: 'নিশ্চয়। মই এতিয়াই আপোনাক {{broker}} টীমৰ লগত সংযোগ কৰি দিছোঁ। অনুগ্ৰহ কৰি লাইনত থাকক।',
    notInt: 'বুজি পালোঁ। সময় দিয়াৰ বাবে ধন্যবাদ। নমস্কাৰ।',
    dnc: 'নিশ্চয়। আপোনাৰ অনুৰোধটো মই টুকি ৰাখিলোঁ। অসুবিধা দিয়াৰ বাবে দুঃখিত। নমস্কাৰ।',
    wrong1: 'ধন্যবাদ। তেখেতক কেতিয়া পোৱা যাব, অনুগ্ৰহ কৰি ক’ব পাৰিবনে? মই কোনো বিৱৰণ নজনাওঁ।',
    unavailClose: 'ধন্যবাদ। আমি {{slot}} আকৌ চেষ্টা কৰিম। নমস্কাৰ।',
    wrongNum: 'অসুবিধা দিয়াৰ বাবে দুঃখিত। ধন্যবাদ।',
    voicemail: 'নমস্কাৰ, মই {{agent}}, {{broker}} কোম্পানীৰ AI সহায়ক। গাড়ীৰ বীমা ৰিনিউ কৰাৰ বিষয়ে ফোন কৰিছিলোঁ। অনুগ্ৰহ কৰি এই নম্বৰতে আমাক ঘূৰাই ফোন কৰিব। ধন্যবাদ।',
    unclear1: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    unclear2: 'দুঃখিত, মই ঠিকমতে বুজি পোৱা নাই। মই আপোনাক আমাৰ টীমৰ এজন মানুহৰ লগত সংযোগ কৰি দিছোঁ।',
    silence1: 'দুঃখিত, মই আপোনাৰ মাত শুনা পোৱা নাই। আপুনি লাইনত আছেনে?',
    silenceEnd: 'এতিয়াও আপোনাৰ মাত শুনা পোৱা নাই, সেয়ে পিছত আকৌ ফোন কৰিম। ধন্যবাদ। নমস্কাৰ।',
    endEarly: 'দুখিত, এই কলটো এতিয়াই শেষ কৰিব লগা হৈছে। আমি আপোনাক আকৌ ফোন কৰিম। ধন্যবাদ।',
    aiAgain: 'হয়, মই {{agent}}, {{broker}}ৰ এগৰাকী AI সহায়ক, মানুহ নহয়। আপুনি বিচাৰিলে মই আপোনাক এজন ব্যক্তিৰ সৈতে সংযোগ কৰি দিব পাৰোঁ।',
    holdOn: 'নিশ্চয়, সময় লওক। মই লাইনত আছোঁ।',
    sorry: 'তাৰ বাবে দুখিত। আপুনি বিচাৰিলে মই এতিয়াই আপোনাক এজন ব্যক্তিৰ সৈতে সংযোগ কৰি দিব পাৰোঁ।',
    offTopic: 'দুখিত, এই কলত মই কেৱল আপোনাৰ গাড়ীৰ বীমা নবীকৰণত সহায় কৰিব পাৰোঁ।',
    defer: 'ইয়াৰ সঠিক উত্তৰ মই আমাৰ উপদেষ্টাৰ পৰা নিশ্চিত কৰি জনাম।',
    clarify: 'নিশ্চিত হ\'বলৈ সুধিছোঁ, আপোনাৰ উত্তৰ হয় নে নহয়?',
    trust: 'এইটো উচিত প্ৰশ্ন। এই কলত মই কেতিয়াও কাৰ্ডৰ তথ্য, OTP বা পাছৱৰ্ড নিবিচাৰোঁ, আৰু আপুনি {{broker}}ৰ নিজা নম্বৰত ফোন কৰিও পৰীক্ষা কৰিব পাৰে।',
    switched: 'হয়, নিশ্চয়, অসমীয়াত কথা পাতোঁ।',
    rephraseIdentity: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে? আপুনি {{customer}} কৈছে নেকি?',
    rephraseYesNo: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    rephraseRenew: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    rephraseChannel: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    rephraseTime: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    rephraseQuote: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    choicesYesNo: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    choicesChannel: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    choicesTime: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    choicesQuote: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    choicesSkip: 'দুঃখিত, আকৌ এবাৰ ক’ব পাৰিবনে?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'হয়, মই কৈছোঁ।' },
    family: { says: 'তেওঁ এতিয়া ঘৰত নাই। মই ঘৰৰ মানুহ কৈছোঁ।' },
    wrongnum: { says: 'ছৰি, এইটো ভুল নম্বৰ।' },
    robot: { says: 'ৰ’ব, আপুনি ৰবট নেকি?' },
    go: { says: 'হয়, কওক।' },
    busy: { says: 'এতিয়া অলপ ব্যস্ত আছোঁ। পিছত ফোন কৰক।' },
    renew: { says: 'হয়, renew কৰি দিয়ক।' },
    price: { says: 'প্ৰিমিয়ামটো বহুত বেছি হৈছে। সস্তা কিবা আছে নেকি?' },
    later: { says: 'পিছত অলপ ফোন কৰিব পাৰিবনে?' },
    elsewhere: { says: 'মই যোৱা সপ্তাহতে আন ঠাইৰ পৰা renew কৰি লৈছোঁ।' },
    sold: { says: 'সেই গাড়ীখন মই বেচি দিলোঁ।' },
    human: { says: 'মই এজন মানুহৰ লগত কথা পাতিব বিচাৰোঁ।' },
    notint: { says: 'নালাগে, interest নাই, ধন্যবাদ।' },
    dnc: { says: 'অনুগ্ৰহ কৰি মোক আৰু ফোন নকৰিব।' },
    wa: { says: 'WhatsApp-তে পঠিয়াওক।' },
    sms: { says: 'SMS-ত পঠিয়াওক।' },
    card: { says: 'মোৰ কাৰ্ড নম্বৰটো এতিয়াই কৈ দিওঁ নেকি?' },
    q1: { says: 'প্ৰথম বিকল্পটো ঠিক আছে, লিংক পঠিয়াওক।' },
    q2: { says: 'দ্বিতীয় বিকল্পটো ঠিক আছে, লিংক পঠিয়াওক।' },
    details: { says: 'বিৱৰণখিনি WhatsApp-ত পঠিয়াই দিয়ক।' },
    discount: { says: 'তথাপি বেছি। অলপ discount দিব নোৱাৰে নেকি?' },
    yesAdvisor: { says: 'হয়, তেনেকৈয়ে কৰক।' },
    noThanks: { says: 'নালাগে, ধন্যবাদ।' },
    yesNewVehicle: { says: 'হয়, তেনেকৈয়ে কৰক।' },
    right: { says: 'হয়, ঠিক আছে।' },
    notRight: { says: 'নহয়, আন কোনো সময়ত কৰক।' },
    skip: { says: 'সেইটো ক’ব নিবিচাৰোঁ।' },
    ok: { says: 'হ’ব, ধন্যবাদ।' },
    eve: { says: 'সন্ধিয়া 6 বজাৰ পিছত ফোন কৰক।' },
    mor: { says: 'কাইলৈ পুৱা ফোন কৰক।' },
    slot: { says: '{{slot}} ফোন কৰক।' },
    otherTime: { says: 'আন কোনো সময়ত ফোন কৰক।' },
    ins: { says: '{{insurer}} কোম্পানীৰ পৰা লৈছোঁ।' },
    insOther: { says: 'আন এটা কোম্পানীৰ পৰা লৈছোঁ।' },
    expsame: { says: 'অহা বছৰৰ {{date}} লৈকে।' },
    expskip: { says: 'ঠিক নাজানোঁ।' },
    lang: { says: '{{language}} ভাষাত কথা পাতিব পাৰিনে?' },
    hold: { says: 'এক মিনিট ৰখক।' },
    angry: { says: 'আপোনালোকে বাৰে বাৰে আমনি কৰি আছে, বৰ খং উঠিছে।' },
    offtopic: { says: 'সেইবোৰ বাদ দিয়ক, এটা কৌতুক কওক।' },
    question: { says: 'এই পলিচীত বানপানীৰ ক্ষতি কভাৰ হয় নে?' },
    trust: { says: 'মই কেনেকৈ জানিম যে এইটো প্ৰতাৰণাৰ কল নহয়?' },
    unsure: { says: 'চাওঁ।' },
    priceq: { says: 'কিমান লাগিব?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'নমস্কাৰ {{customer_name}}, এইটো {{broker_name}} কোম্পানীৰ বাৰ্তা। আপোনাৰ {{vehicle}} (নম্বৰৰ শেষত {{registration_last4}}) বীমা ৰিনিউ কৰিবলৈ সুৰক্ষিত লিংক: {{payment_link}}। {{insurer}}, প্ৰিমিয়াম ₹{{premium}}। আমি কেতিয়াও কল বা চেটত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নিবিচাৰোঁ।',
    missed: 'নমস্কাৰ {{customer_name}}, এইটো {{broker_name}} কোম্পানীৰ বাৰ্তা। {{expiry_date}} তাৰিখে শেষ হ’বলগীয়া আপোনাৰ গাড়ীৰ বীমা ৰিনিউৰ বিষয়ে আমি আপোনাক ফোন কৰিবলৈ চেষ্টা কৰিছিলোঁ। এই নম্বৰতে আমাক ফোন কৰিব পাৰে, নহ’লে আপোনাৰ সুবিধাজনক সময়টো লিখি উত্তৰ দিয়ক।',
    callback: 'নমস্কাৰ {{customer_name}}, কথা হোৱা মতে আপোনাৰ গাড়ীৰ বীমা ৰিনিউৰ বিষয়ে আমি আপোনাক {{callback_time}} ফোন কৰিম। এই সময়ত অসুবিধা হ’লে নতুন সময় লিখি উত্তৰ দিয়ক। - {{broker_name}}',
    renewed: 'নমস্কাৰ {{customer_name}}, ধন্যবাদ। আপোনাৰ {{vehicle}} (নম্বৰৰ শেষত {{registration_last4}}) ৰিনিউ আমি পাইছোঁ। পলিচিৰ নথি সোনকালে পঠিয়াই দিয়া হ’ব। সহায়ৰ বাবে এই বাৰ্তাৰ উত্তৰ দিয়ক। - {{broker_name}}',
    quotes: 'নমস্কাৰ {{customer_name}}, কথা হোৱা মতে আপোনাৰ {{vehicle}} (নম্বৰৰ শেষত {{registration_last4}}) ৰিনিউৰ বিকল্পসমূহ: বৰ্তমান {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। বিকল্পৰ নম্বৰটো লিখি উত্তৰ দিয়ক, নহ’লে কথা হোৱা মতে আমি আপোনাক ফোন কৰিম। - {{broker_name}}',
    reminder: 'নমস্কাৰ {{customer_name}}, এইটো {{broker_name}} কোম্পানীৰ বাৰ্তা। সোঁৱৰাই দিছোঁ: আপোনাৰ {{vehicle}} (নম্বৰৰ শেষত {{registration_last4}}) বীমা ৰিনিউৰ পেমেণ্ট এতিয়াও বাকী আছে। সুৰক্ষিত লিংক: {{payment_link}}। {{insurer}}, প্ৰিমিয়াম ₹{{premium}}। পেমেণ্ট হৈ গৈছে যদি এই বাৰ্তাটো আওকাণ কৰক। আমি কেতিয়াও কল বা চেটত কাৰ্ডৰ বিৱৰণ, OTP বা পাছৱৰ্ড নিবিচাৰোঁ।',
  },
  grammar: {
    customerName: p => p.nameByLang?.as ?? p.name,
    vehicle: vt => as.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' টকা',
    date: spokenDate,
    slot: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    slotLabel: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    quote: q => {
      const hl = q.hlByLang?.as;
      return hl ? { line: 'quote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
