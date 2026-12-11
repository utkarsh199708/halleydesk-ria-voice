/* Bengali (Kolkata colloquial register, as a call-centre agent speaks on the phone). A draft: no native speaker
   has reviewed it yet, so every line, reply and message is listed in meta.unreviewed (docs/langs/bn-review.md).
   Insurer, broker and brand names stay as they are given. Names given by the placeholders {{broker}} and
   {{insurer}} are joined with postpositions (থেকে) rather than case endings, because the right ending
   (-র or -এর) depends on how a name the pack never sees ends.
   Ria's name in Bengali script is রিয়া; it comes from rules.agentNameByLang.bn. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['জানুয়ারি', 'ফেব্রুয়ারি', 'মার্চ', 'এপ্রিল', 'মে', 'জুন', 'জুলাই', 'আগস্ট', 'সেপ্টেম্বর', 'অক্টোবর', 'নভেম্বর', 'ডিসেম্বর'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
/* part of the day said before the hour: সকাল before noon, দুপুর before 3, বিকেল before 6, সন্ধ্যা before 8, then রাত */
const period = (h: number): string => h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 18 ? 'বিকেল' : h < 20 ? 'সন্ধ্যা' : 'রাত';
/* the hour as said on the clock ("চারটে"), 12 first; the locative "at" is the same ending -য় on every form */
const HOURS = ['বারোটা', 'একটা', 'দুটো', 'তিনটে', 'চারটে', 'পাঁচটা', 'ছটা', 'সাতটা', 'আটটা', 'নটা', 'দশটা', 'এগারোটা'];
const clock = (h: number, m: number): string => {
  const h12 = h % 12;
  if (m === 0) return HOURS[h12] + 'য়';
  if (m === 30) return h12 === 1 ? 'দেড়টায়' : h12 === 2 ? 'আড়াইটেয়' : 'সাড়ে ' + HOURS[h12] + 'য়';
  return HOURS[h12] + ' বেজে ' + m + ' মিনিটে';
};
const spokenSlot = (date: string, h: number, m: number, now: Date): string => {
  const d = diffDays(istDate(now), date);
  const day = d === 0 ? 'আজ' : d === 1 ? 'আগামীকাল' : d === 2 ? 'পরশু' : spokenDate(date);
  return day + ' ' + period(h) + ' ' + clock(h, m);
};

export const bn: LangPack = {
  meta: {
    code: 'bn', name: 'Bengali', nativeName: 'বাংলা', providerCode: 'bn-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'নমস্কার', afternoon: 'নমস্কার', evening: 'নমস্কার' },
    due: { today: 'আজ শেষ হচ্ছে', tomorrow: 'আগামীকাল শেষ হচ্ছে', days: 'আর {{n}} দিন পরে শেষ হচ্ছে' },
    honorific: { M: '', F: '' },
    ordinals: ['প্রথম', 'দ্বিতীয়'],
    months: MONTHS,
    vehicles: { Sedan: 'সেডান', Hatchback: 'হ্যাচব্যাক', MPV: 'MPV', Motorcycle: 'মোটরসাইকেল', Scooter: 'স্কুটার', 'Compact SUV': 'কমপ্যাক্ট SUV' },
    languageNames: { en: 'ইংরেজি', ta: 'তামিল', bn: 'বাংলা', or: 'ওড়িয়া', as: 'অসমীয়া' },
  },
  lines: {
    open1: '{{greeting}}, আমি {{agent}}, একজন AI সহকারী। {{broker}} থেকে ফোন করছি।',
    open2: 'এই কলটি রেকর্ড করা হতে পারে। আপনি কি {{customer}} বলছেন?',
    robot: 'হ্যাঁ, আমি {{agent}}, {{broker}} থেকে একজন AI সহকারী। আপনি চাইলে আমি আপনাকে আমাদের একজন কর্মীর সঙ্গে কানেক্ট করে দিতে পারি। আপনি কি {{customer}} বলছেন?',
    confirmed: 'ধন্যবাদ। আমি আপনার গাড়ির ইনস্যুরেন্স রিনিউ করার ব্যাপারে ফোন করছি। এক মিনিট সময় হবে?',
    confirmedCallback: 'ধন্যবাদ। কথামতো আবার ফোন করছি, আপনার গাড়ির ইনস্যুরেন্স রিনিউ করার ব্যাপারে। এক মিনিট সময় হবে?',
    offer1: '{{insurer}} থেকে নেওয়া আপনার {{vehicle}} ইনস্যুরেন্সের মেয়াদ {{due}}। রেজিস্ট্রেশন নম্বরের শেষ চারটে সংখ্যা {{reg_last4}}।',
    offer2Premium: 'রিনিউ করার প্রিমিয়াম হচ্ছে {{premium}}।',
    offer2Ncb: 'আপনার {{ncb}} পার্সেন্ট নো-ক্লেম বোনাস এই প্রিমিয়ামে বজায় থাকছে।',
    offer2Ask: 'আপনি কি রিনিউ করতে চান?',
    renew1: 'খুব ভালো। আমি এই নম্বরে WhatsApp-এ একটা নিরাপদ পেমেন্ট লিংক পাঠিয়ে দিচ্ছি।',
    renew2: 'দয়া করে এই কলে কার্ডের তথ্য, OTP বা পাসওয়ার্ড বলবেন না। WhatsApp-এ পাঠালে চলবে, নাকি SMS-এ পাঠাব?',
    cardStop: 'দয়া করে এই কলে ওটা বলবেন না, এটা নিরাপদ নয়। তার বদলে আমি একটা নিরাপদ পেমেন্ট লিংক পাঠিয়ে দিচ্ছি। WhatsApp-এ পাঠালে চলবে, নাকি SMS-এ পাঠাব?',
    linkDone: 'পাঠিয়ে দিয়েছি। এক মিনিটের মধ্যে লিংকটা পেয়ে যাবেন। ধন্যবাদ, আপনার দিনটা ভালো কাটুক।',
    price1: 'বুঝতে পারছি। আপনার জন্য আরও কয়েকটা অপশন আছে।',
    quote: '{{ordinal}} অপশন হল {{insurer}}, {{premium}}। {{highlight}}।',
    quoteNote: '{{ordinal}} অপশন হল {{insurer}}, {{premium}}। {{highlight}}।',
    quotePlain: '{{ordinal}} অপশন হল {{insurer}}, {{premium}}।',
    priceAsk: 'এর মধ্যে কোনওটা নেবেন? নাকি আমি WhatsApp-এ বিস্তারিত পাঠিয়ে দেব?',
    quoteChosen: 'ঠিক আছে। {{insurer}}, {{premium}}, এই অপশনের পেমেন্ট লিংক আমি WhatsApp-এ পাঠিয়ে দিচ্ছি। দয়া করে এই কলে কার্ডের তথ্য বা OTP বলবেন না।',
    discount: 'এই কলে আমি কোনও ছাড় দিতে পারব না, আর যেটা নিশ্চিত করতে পারব না, তেমন কোনও কথা দিতে চাই না। আমি আমাদের অ্যাডভাইজারকে বলতে পারি আপনাকে ফোন করতে। সেটা করব?',
    askTime: 'কখন আপনার সুবিধা হবে?',
    advisorBooked: 'তাহলে আমাদের অ্যাডভাইজার আপনাকে {{slot}} ফোন করবেন। ধন্যবাদ, আপনার দিনটা ভালো কাটুক।',
    sendDetails: 'ঠিক আছে। রিনিউয়ালের বিস্তারিত আর অপশনগুলো আমি WhatsApp-এ পাঠিয়ে দিচ্ছি। কখন আবার ফোন করব?',
    later1: 'কোনও অসুবিধা নেই। কখন আপনার সুবিধা হবে?',
    laterConfirm: 'তাহলে আমি আপনাকে {{slot}} ফোন করব। ঠিক আছে তো?',
    laterClose: 'ধন্যবাদ। তখন কথা হবে।',
    else1: 'জেনে ভালো লাগল, ধন্যবাদ। আমি আমাদের রেকর্ড আপডেট করে নিচ্ছি। কোন ইনস্যুরেন্স কোম্পানিতে রিনিউ করেছেন, বলবেন? না বলতে চাইলে বলতে হবে না।',
    else2: 'ধন্যবাদ। নতুন পলিসির মেয়াদ কবে শেষ হচ্ছে, জানেন? এটাও না বললে চলবে।',
    elseClose: 'ধন্যবাদ। সাবধানে চালাবেন।',
    sold1: 'জানানোর জন্য ধন্যবাদ। আমি আমাদের রেকর্ড আপডেট করে নিচ্ছি। আপনি যদি অন্য কোনও গাড়ি কিনে থাকেন, তার ইনস্যুরেন্সের ব্যাপারে {{broker}} থেকে আপনাকে ফোন করা হোক, আপনি কি চান?',
    soldYes: 'ধন্যবাদ। আমাদের টিম এক কাজের দিনের মধ্যে আপনাকে ফোন করবে। নমস্কার।',
    soldNo: 'কোনও অসুবিধা নেই। ধন্যবাদ, সাবধানে চালাবেন।',
    human1: 'নিশ্চয়ই। আমি এখনই আপনাকে {{broker}} টিমের সঙ্গে কানেক্ট করে দিচ্ছি। একটু লাইনে থাকুন।',
    notInt: 'বুঝলাম। সময় দেওয়ার জন্য ধন্যবাদ। নমস্কার।',
    dnc: 'অবশ্যই। আপনার অনুরোধটা আমি নোট করে নিয়েছি। বিরক্ত করার জন্য দুঃখিত। নমস্কার।',
    wrong1: 'ধন্যবাদ। ওনাকে কখন পাওয়া যাবে, একটু বলবেন? আমি কোনও তথ্য শেয়ার করব না।',
    unavailClose: 'ধন্যবাদ। আমরা {{slot}} আবার চেষ্টা করব। নমস্কার।',
    wrongNum: 'বিরক্ত করার জন্য দুঃখিত। ধন্যবাদ।',
    voicemail: 'নমস্কার, আমি {{agent}}, {{broker}} থেকে একজন AI সহকারী। গাড়ির ইনস্যুরেন্স রিনিউ করার ব্যাপারে ফোন করেছিলাম। দয়া করে এই নম্বরে আমাদের ফোন করবেন। ধন্যবাদ।',
    unclear1: 'দুঃখিত, আর একবার বলবেন?',
    unclear2: 'দুঃখিত, আমি ঠিক বুঝতে পারছি না। আমি আপনাকে আমাদের একজন কর্মীর সঙ্গে কানেক্ট করে দিচ্ছি।',
    silence1: 'দুঃখিত, আমি আপনার কথা শুনতে পাচ্ছি না। আপনি কি লাইনে আছেন?',
    silenceEnd: 'এখনও আপনার কথা শুনতে পাচ্ছি না, তাই পরে আবার ফোন করব। ধন্যবাদ। নমস্কার।',
    endEarly: 'দুঃখিত, এই কলটি এখনই শেষ করতে হচ্ছে। আমরা আবার আপনাকে ফোন করব। ধন্যবাদ।',
    aiAgain: 'হ্যাঁ, আমি {{agent}}, {{broker}}-এর একজন AI সহকারী, কোনো মানুষ নই। আপনি চাইলে আমি আপনাকে একজন ব্যক্তির সঙ্গে যোগাযোগ করিয়ে দিতে পারি।',
    holdOn: 'নিশ্চয়ই, সময় নিন। আমি লাইনে আছি।',
    sorry: 'এর জন্য দুঃখিত। আপনি চাইলে এখনই আপনাকে একজন ব্যক্তির সঙ্গে যোগাযোগ করিয়ে দিতে পারি।',
    offTopic: 'দুঃখিত, এই কলে আমি শুধু আপনার গাড়ির বিমা নবীকরণে সাহায্য করতে পারি।',
    defer: 'এর সঠিক উত্তর আমি আমাদের উপদেষ্টার কাছ থেকে নিশ্চিত করে জানাব।',
    clarify: 'নিশ্চিত হওয়ার জন্য জিজ্ঞেস করছি, আপনার উত্তর কি হ্যাঁ, না কি না?',
    trust: 'এটা ন্যায্য প্রশ্ন। এই কলে আমি কখনও কার্ডের তথ্য, OTP বা পাসওয়ার্ড চাইব না, আর আপনি {{broker}}-এর নিজস্ব নম্বরে ফোন করেও যাচাই করতে পারেন।',
    switched: 'হ্যাঁ, নিশ্চয়ই, বাংলায় কথা বলি।',
    rephraseIdentity: 'দুঃখিত, আর একবার বলবেন? আপনি কি {{customer}} বলছেন?',
    rephraseYesNo: 'দুঃখিত, আর একবার বলবেন?',
    rephraseRenew: 'দুঃখিত, আর একবার বলবেন?',
    rephraseChannel: 'দুঃখিত, আর একবার বলবেন?',
    rephraseTime: 'দুঃখিত, আর একবার বলবেন?',
    rephraseQuote: 'দুঃখিত, আর একবার বলবেন?',
    choicesYesNo: 'দুঃখিত, আর একবার বলবেন?',
    choicesChannel: 'দুঃখিত, আর একবার বলবেন?',
    choicesTime: 'দুঃখিত, আর একবার বলবেন?',
    choicesQuote: 'দুঃখিত, আর একবার বলবেন?',
    choicesSkip: 'দুঃখিত, আর একবার বলবেন?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'হ্যাঁ, বলছি।' },
    family: { says: 'উনি এখন বাড়িতে নেই। আমি ওনার বাড়ির লোক বলছি।' },
    wrongnum: { says: 'সরি, ভুল নম্বরে ফোন করেছেন।' },
    robot: { says: 'দাঁড়ান, আপনি কি রোবট?' },
    go: { says: 'হ্যাঁ, বলুন।' },
    busy: { says: 'এখন একটু বিজি আছি। পরে ফোন করবেন।' },
    renew: { says: 'হ্যাঁ, renew করে দিন।' },
    price: { says: 'প্রিমিয়ামটা অনেক বেশি হয়ে যাচ্ছে। এর থেকে কম কিছু আছে?' },
    later: { says: 'পরে একটু ফোন করবেন?' },
    elsewhere: { says: 'আমি তো গত সপ্তাহেই অন্য জায়গা থেকে renew করে নিয়েছি।' },
    sold: { says: 'ওই গাড়িটা আমি বিক্রি করে দিয়েছি।' },
    human: { says: 'আমি একজন লোকের সঙ্গে কথা বলতে চাই, প্লিজ।' },
    notint: { says: 'না, interested নই, থ্যাংক ইউ।' },
    dnc: { says: 'প্লিজ, আমাকে আর ফোন করবেন না।' },
    wa: { says: 'WhatsApp-এই পাঠান।' },
    sms: { says: 'SMS-এ পাঠান।' },
    card: { says: 'আমার কার্ড নম্বরটা এখনই বলে দেব?' },
    q1: { says: 'প্রথম অপশনটা ঠিক আছে, লিংক পাঠিয়ে দিন।' },
    q2: { says: 'দ্বিতীয় অপশনটা ঠিক আছে, লিংক পাঠিয়ে দিন।' },
    details: { says: 'ডিটেলসটা WhatsApp-এ পাঠিয়ে দিন।' },
    discount: { says: 'তাও তো বেশি। একটু discount দেওয়া যায় না?' },
    yesAdvisor: { says: 'হ্যাঁ, সেটাই করুন।' },
    noThanks: { says: 'না, থাক, ধন্যবাদ।' },
    yesNewVehicle: { says: 'হ্যাঁ, সেটাই করুন।' },
    right: { says: 'হ্যাঁ, ঠিক আছে।' },
    notRight: { says: 'না, অন্য কোনও সময়ে করুন।' },
    skip: { says: 'ওটা বলতে চাই না।' },
    ok: { says: 'আচ্ছা, ধন্যবাদ।' },
    eve: { says: 'সন্ধে 6টার পরে ফোন করবেন।' },
    mor: { says: 'কাল সকালে ফোন করবেন।' },
    slot: { says: '{{slot}} ফোন করবেন।' },
    otherTime: { says: 'অন্য কোনও সময়ে ফোন করবেন।' },
    ins: { says: '{{insurer}} থেকে করিয়েছি।' },
    insOther: { says: 'অন্য একটা কোম্পানি থেকে করিয়েছি।' },
    expsame: { says: 'সামনের বছর {{date}} পর্যন্ত।' },
    expskip: { says: 'ঠিক জানি না।' },
    lang: { says: '{{language}} ভাষায় কথা বলা যাবে?' },
    hold: { says: 'এক মিনিট দাঁড়ান।' },
    angry: { says: 'আপনারা বারবার বিরক্ত করছেন, খুব রাগ হচ্ছে।' },
    offtopic: { says: 'ওসব ছাড়ুন, একটা জোক বলুন।' },
    question: { says: 'এই পলিসিতে কি বন্যার ক্ষতি কভার হয়?' },
    trust: { says: 'কীভাবে বুঝব এটা প্রতারণার কল নয়?' },
    unsure: { says: 'দেখি।' },
    priceq: { says: 'কত টাকা লাগবে?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'নমস্কার {{customer_name}}, {{broker_name}} থেকে জানাচ্ছি। আপনার {{vehicle}} (নম্বরের শেষে {{registration_last4}}) ইনস্যুরেন্স রিনিউ করার নিরাপদ লিংক: {{payment_link}}। {{insurer}}, প্রিমিয়াম ₹{{premium}}। আমরা কখনও কল বা চ্যাটে কার্ডের তথ্য, OTP বা পাসওয়ার্ড চাই না।',
    missed: 'নমস্কার {{customer_name}}, {{broker_name}} থেকে জানাচ্ছি। {{expiry_date}} তারিখে আপনার গাড়ির ইনস্যুরেন্সের মেয়াদ শেষ হচ্ছে, তার রিনিউয়ালের ব্যাপারে আমরা আপনাকে ফোন করার চেষ্টা করেছিলাম। এই নম্বরে আমাদের ফোন করতে পারেন, অথবা আপনার সুবিধামতো সময় লিখে উত্তর দিন।',
    callback: 'নমস্কার {{customer_name}}, কথামতো আপনার গাড়ির ইনস্যুরেন্স রিনিউয়ালের ব্যাপারে আমরা আপনাকে {{callback_time}} ফোন করব। এই সময়ে অসুবিধা হলে নতুন সময় লিখে উত্তর দিন। - {{broker_name}}',
    renewed: 'নমস্কার {{customer_name}}, ধন্যবাদ। আপনার {{vehicle}} (নম্বরের শেষে {{registration_last4}}) রিনিউয়াল আমরা পেয়েছি। পলিসির ডকুমেন্ট শীঘ্রই পাঠানো হবে। সাহায্যের জন্য এই মেসেজের উত্তর দিন। - {{broker_name}}',
    quotes: 'নমস্কার {{customer_name}}, কথামতো আপনার {{vehicle}} (নম্বরের শেষে {{registration_last4}}) রিনিউয়ালের অপশনগুলি: এখনকার {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। অপশন নম্বর লিখে উত্তর দিন, নাহলে কথামতো আমরা আপনাকে ফোন করব। - {{broker_name}}',
    reminder: 'নমস্কার {{customer_name}}, {{broker_name}} থেকে জানাচ্ছি। মনে করিয়ে দিচ্ছি: আপনার {{vehicle}} (নম্বরের শেষে {{registration_last4}}) ইনস্যুরেন্স রিনিউয়ের পেমেন্ট এখনও বাকি আছে। নিরাপদ লিংক: {{payment_link}}। {{insurer}}, প্রিমিয়াম ₹{{premium}}। পেমেন্ট হয়ে গিয়ে থাকলে এই মেসেজটি উপেক্ষা করুন। আমরা কখনও কল বা চ্যাটে কার্ডের তথ্য, OTP বা পাসওয়ার্ড চাই না।',
  },
  grammar: {
    customerName: p => p.nameByLang?.bn ?? p.name,
    vehicle: vt => bn.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' টাকা',
    date: spokenDate,
    slot: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    slotLabel: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    quote: q => {
      const hl = q.hlByLang?.bn;
      return hl ? { line: 'quote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
