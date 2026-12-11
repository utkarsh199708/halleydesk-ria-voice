/* Odia (standard spoken Odia of coastal Odisha, as a polite call-centre agent speaks on the phone). A draft: no
   native speaker has reviewed it yet, so every line, reply and message is listed in meta.unreviewed
   (docs/langs/or-review.md). The pack's code is 'or' (ISO 639-1); the speech provider's code is 'od-IN'.
   Names given by the placeholders {{broker}} and {{insurer}} are followed by separate postpositions
   (ତରଫରୁ, ଠାରୁ) rather than case endings joined to a name the pack never sees.
   Ria's name in Odia script is ରିଆ; it comes from rules.agentNameByLang.or. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['ଜାନୁଆରୀ', 'ଫେବୃଆରୀ', 'ମାର୍ଚ୍ଚ', 'ଅପ୍ରେଲ', 'ମଇ', 'ଜୁନ', 'ଜୁଲାଇ', 'ଅଗଷ୍ଟ', 'ସେପ୍ଟେମ୍ବର', 'ଅକ୍ଟୋବର', 'ନଭେମ୍ବର', 'ଡିସେମ୍ବର'];
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return d + ' ' + MONTHS[mo - 1]; };
/* part of the day said before the hour: ସକାଳ before noon, ଦିନ before 3, ବିକାଳ before 6, ସନ୍ଧ୍ୟା before 8, then ରାତି */
const period = (h: number): string => h < 12 ? 'ସକାଳ' : h < 15 ? 'ଦିନ' : h < 18 ? 'ବିକାଳ' : h < 20 ? 'ସନ୍ଧ୍ୟା' : 'ରାତି';
/* the hour as said on the clock ("ଚାରିଟା"), 12 first */
const HOURS = ['ବାରଟା', 'ଏକଟା', 'ଦୁଇଟା', 'ତିନିଟା', 'ଚାରିଟା', 'ପାଞ୍ଚଟା', 'ଛଅଟା', 'ସାତଟା', 'ଆଠଟା', 'ନଅଟା', 'ଦଶଟା', 'ଏଗାରଟା'];
const clock = (h: number, m: number): string => {
  const h12 = h % 12;
  if (m === 0) return HOURS[h12] + ' ବେଳେ';
  if (m === 30) return (h12 === 1 ? 'ଦେଢ଼ଟା' : h12 === 2 ? 'ଅଢ଼େଇଟା' : 'ସାଢ଼େ ' + HOURS[h12]) + ' ବେଳେ';
  return HOURS[h12] + ' ' + m + ' ମିନିଟରେ';
};
const spokenSlot = (date: string, h: number, m: number, now: Date): string => {
  const d = diffDays(istDate(now), date);
  const day = d === 0 ? 'ଆଜି' : d === 1 ? 'ଆସନ୍ତାକାଲି' : d === 2 ? 'ପଅରଦିନ' : spokenDate(date);
  return day + ' ' + period(h) + ' ' + clock(h, m);
};

export const or: LangPack = {
  meta: {
    code: 'or', name: 'Odia', nativeName: 'ଓଡ଼ିଆ', providerCode: 'od-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'ନମସ୍କାର', afternoon: 'ନମସ୍କାର', evening: 'ନମସ୍କାର' },
    due: { today: 'ଆଜି ଶେଷ ହେବ', tomorrow: 'ଆସନ୍ତାକାଲି ଶେଷ ହେବ', days: 'ଆଉ {{n}} ଦିନ ପରେ ଶେଷ ହେବ' },
    honorific: { M: '', F: '' },
    ordinals: ['ପ୍ରଥମ', 'ଦ୍ୱିତୀୟ'],
    months: MONTHS,
    vehicles: { Sedan: 'ସେଡାନ', Hatchback: 'ହ୍ୟାଚବ୍ୟାକ', MPV: 'MPV', Motorcycle: 'ମୋଟରସାଇକେଲ', Scooter: 'ସ୍କୁଟର', 'Compact SUV': 'କମ୍ପାକ୍ଟ SUV' },
    languageNames: { en: 'ଇଂରାଜୀ', ta: 'ତାମିଲ', bn: 'ବଙ୍ଗଳା', or: 'ଓଡ଼ିଆ', as: 'ଅସମୀୟା' },
  },
  lines: {
    open1: '{{greeting}}, ମୁଁ {{agent}}, ଜଣେ AI ସହାୟକ। {{broker}} ତରଫରୁ ଫୋନ୍ କରୁଛି।',
    open2: 'ଏହି କଲ୍ ରେକର୍ଡ ହୋଇପାରେ। ଆପଣ କ’ଣ {{customer}} କହୁଛନ୍ତି, ଆଜ୍ଞା?',
    robot: 'ହଁ, ମୁଁ {{agent}}, {{broker}} ତରଫରୁ ଜଣେ AI ସହାୟକ। ଆପଣ ଚାହିଁଲେ ମୁଁ ଆପଣଙ୍କୁ ଆମ ଟିମର ଜଣେ ଲୋକଙ୍କ ସହ କନେକ୍ଟ କରିଦେଇପାରିବି। ଆପଣ କ’ଣ {{customer}} କହୁଛନ୍ତି, ଆଜ୍ଞା?',
    confirmed: 'ଧନ୍ୟବାଦ। ମୁଁ ଆପଣଙ୍କ ଗାଡ଼ିର ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ କରିବା ବିଷୟରେ ଫୋନ୍ କରୁଛି। ଆପଣଙ୍କ ପାଖରେ ଏକ ମିନିଟ୍ ସମୟ ଅଛି କି?',
    confirmedCallback: 'ଧନ୍ୟବାଦ। କଥା ଦେଇଥିବା ଅନୁସାରେ, ଆପଣଙ୍କ ଗାଡ଼ିର ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ କରିବା ବିଷୟରେ ପୁଣି ଫୋନ୍ କରୁଛି। ଆପଣଙ୍କ ପାଖରେ ଏକ ମିନିଟ୍ ସମୟ ଅଛି କି?',
    offer1: '{{insurer}} ଠାରୁ ନେଇଥିବା ଆପଣଙ୍କ {{vehicle}} ଇନସ୍ୟୁରାନ୍ସର ମିଆଦ {{due}}। ରେଜିଷ୍ଟ୍ରେସନ ନମ୍ବରର ଶେଷ ଚାରି ଅଙ୍କ {{reg_last4}}।',
    offer2Premium: 'ରିନ୍ୟୁ କରିବା ପାଇଁ ପ୍ରିମିୟମ ହେଉଛି {{premium}}।',
    offer2Ncb: 'ଆପଣଙ୍କ {{ncb}} ପ୍ରତିଶତ ନୋ-କ୍ଲେମ ବୋନସ ଏହି ପ୍ରିମିୟମରେ ବଜାୟ ରହୁଛି।',
    offer2Ask: 'ଆପଣ ରିନ୍ୟୁ କରିବାକୁ ଚାହୁଁଛନ୍ତି କି?',
    renew1: 'ବହୁତ ଭଲ। ମୁଁ ଏହି ନମ୍ବରକୁ WhatsApp-ରେ ଗୋଟିଏ ସୁରକ୍ଷିତ ପେମେଣ୍ଟ ଲିଙ୍କ ପଠାଉଛି।',
    renew2: 'ଦୟାକରି ଏହି କଲରେ କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ କୁହନ୍ତୁ ନାହିଁ। WhatsApp ଠିକ୍ ଅଛି, ନା SMS ଭଲ ହେବ?',
    cardStop: 'ଦୟାକରି ସେଇଟା ଏହି କଲରେ କୁହନ୍ତୁ ନାହିଁ, ଏହା ସୁରକ୍ଷିତ ନୁହେଁ। ତା’ ବଦଳରେ ମୁଁ ଗୋଟିଏ ସୁରକ୍ଷିତ ପେମେଣ୍ଟ ଲିଙ୍କ ପଠାଉଛି। WhatsApp ଠିକ୍ ଅଛି, ନା SMS ଭଲ ହେବ?',
    linkDone: 'ପଠାଇଦେଲି। ଏକ ମିନିଟ୍ ଭିତରେ ଲିଙ୍କ ପାଇଯିବେ। ଧନ୍ୟବାଦ, ଆପଣଙ୍କ ଦିନ ଶୁଭ ହେଉ।',
    price1: 'ମୁଁ ବୁଝିପାରୁଛି। ଆପଣଙ୍କ ପାଇଁ ଆଉ କିଛି ଅପସନ ବି ଅଛି।',
    quote: '{{ordinal}} ଅପସନ ହେଉଛି {{insurer}}, {{premium}}। {{highlight}}।',
    quoteNote: '{{ordinal}} ଅପସନ ହେଉଛି {{insurer}}, {{premium}}। {{highlight}}।',
    quotePlain: '{{ordinal}} ଅପସନ ହେଉଛି {{insurer}}, {{premium}}।',
    priceAsk: 'ଏଥିରୁ କୌଣସି ଗୋଟିଏ ନେବେ କି? ନହେଲେ ମୁଁ WhatsApp-ରେ ବିବରଣୀ ପଠାଇଦେଇପାରିବି।',
    quoteChosen: 'ଠିକ୍ ଅଛି। {{insurer}}, {{premium}}, ଏହି ଅପସନର ପେମେଣ୍ଟ ଲିଙ୍କ ମୁଁ WhatsApp-ରେ ପଠାଉଛି। ଦୟାକରି ଏହି କଲରେ କାର୍ଡ ବିବରଣୀ କିମ୍ବା OTP କୁହନ୍ତୁ ନାହିଁ।',
    discount: 'ଏହି କଲରେ ମୁଁ କୌଣସି ରିହାତି ଦେଇପାରିବି ନାହିଁ, ଆଉ ଯାହା ନିଶ୍ଚିତ କରିପାରିବି ନାହିଁ ସେଭଳି କିଛି କଥା ଦେବାକୁ ଚାହେଁ ନାହିଁ। ମୁଁ ଆମ ଆଡଭାଇଜରଙ୍କୁ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବାକୁ କହିପାରେ। ସେମିତି କରିବି କି?',
    askTime: 'ଆପଣଙ୍କୁ କେତେବେଳେ ସୁବିଧା ହେବ?',
    advisorBooked: 'ତେବେ ଆମ ଆଡଭାଇଜର {{slot}} ଆପଣଙ୍କୁ ଫୋନ୍ କରିବେ। ଧନ୍ୟବାଦ, ଆପଣଙ୍କ ଦିନ ଶୁଭ ହେଉ।',
    sendDetails: 'ଠିକ୍ ଅଛି। ରିନ୍ୟୁ ବିବରଣୀ ଆଉ ଅପସନଗୁଡ଼ିକ ମୁଁ WhatsApp-ରେ ପଠାଉଛି। ପୁଣି କେତେବେଳେ ଫୋନ୍ କରିବି?',
    later1: 'କିଛି ଅସୁବିଧା ନାହିଁ। ଆପଣଙ୍କୁ କେତେବେଳେ ସୁବିଧା ହେବ?',
    laterConfirm: 'ତେବେ ମୁଁ ଆପଣଙ୍କୁ {{slot}} ଫୋନ୍ କରିବି। ଠିକ୍ ତ?',
    laterClose: 'ଧନ୍ୟବାଦ। ସେତେବେଳେ କଥା ହେବା।',
    else1: 'ଜାଣି ଭଲ ଲାଗିଲା, ଧନ୍ୟବାଦ। ମୁଁ ଆମ ରେକର୍ଡ ଅପଡେଟ କରିଦେଉଛି। କେଉଁ ଇନସ୍ୟୁରାନ୍ସ କମ୍ପାନୀରେ ରିନ୍ୟୁ କରିଛନ୍ତି, କହିପାରିବେ କି? କହିବାକୁ ନ ଚାହିଁଲେ ଛାଡ଼ି ଦେଇପାରନ୍ତି।',
    else2: 'ଧନ୍ୟବାଦ। ନୂଆ ପଲିସିର ମିଆଦ କେବେ ଶେଷ ହେବ, ଜାଣିଛନ୍ତି କି? ଏହା ମଧ୍ୟ ଛାଡ଼ି ଦେଇପାରନ୍ତି।',
    elseClose: 'ଧନ୍ୟବାଦ। ସାବଧାନରେ ଗାଡ଼ି ଚଲାନ୍ତୁ।',
    sold1: 'ଜଣାଇଥିବାରୁ ଧନ୍ୟବାଦ। ମୁଁ ଆମ ରେକର୍ଡ ଅପଡେଟ କରିଦେଉଛି। ଯଦି ଆପଣ ଆଉ ଗୋଟିଏ ଗାଡ଼ି କିଣିଛନ୍ତି, ତା’ର ଇନସ୍ୟୁରାନ୍ସ ବିଷୟରେ {{broker}} ତରଫରୁ ଆପଣଙ୍କୁ ଫୋନ୍ କରାଯାଉ ବୋଲି ଚାହିଁବେ କି?',
    soldYes: 'ଧନ୍ୟବାଦ। ଆମ ଟିମ ଗୋଟିଏ କାମ ଦିନ ଭିତରେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବ। ନମସ୍କାର।',
    soldNo: 'କିଛି ଅସୁବିଧା ନାହିଁ। ଧନ୍ୟବାଦ, ସାବଧାନରେ ଗାଡ଼ି ଚଲାନ୍ତୁ।',
    human1: 'ନିଶ୍ଚୟ। ମୁଁ ଏବେ ଆପଣଙ୍କୁ {{broker}} ଟିମ ସହ କନେକ୍ଟ କରୁଛି। ଦୟାକରି ଲାଇନରେ ରୁହନ୍ତୁ।',
    notInt: 'ବୁଝିଲି। ଆପଣଙ୍କ ସମୟ ପାଇଁ ଧନ୍ୟବାଦ। ନମସ୍କାର।',
    dnc: 'ନିଶ୍ଚୟ। ମୁଁ ଆପଣଙ୍କ ଅନୁରୋଧ ନୋଟ କରିନେଲି। ଅସୁବିଧା ପାଇଁ କ୍ଷମା କରିବେ। ନମସ୍କାର।',
    wrong1: 'ଧନ୍ୟବାଦ। ତାଙ୍କୁ କେତେବେଳେ ପାଇହେବ, ଦୟାକରି କହିପାରିବେ କି? ମୁଁ କୌଣସି ବିବରଣୀ କହିବି ନାହିଁ।',
    unavailClose: 'ଧନ୍ୟବାଦ। ଆମେ {{slot}} ପୁଣି ଚେଷ୍ଟା କରିବୁ। ନମସ୍କାର।',
    wrongNum: 'ଅସୁବିଧା ପାଇଁ କ୍ଷମା କରିବେ। ଧନ୍ୟବାଦ।',
    voicemail: 'ନମସ୍କାର, ମୁଁ {{agent}}, {{broker}} ତରଫରୁ ଜଣେ AI ସହାୟକ। ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଫୋନ୍ କରିଥିଲି। ଦୟାକରି ଏହି ନମ୍ବରରେ ଆମକୁ ଫେରି ଫୋନ୍ କରନ୍ତୁ। ଧନ୍ୟବାଦ।',
    unclear1: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    unclear2: 'କ୍ଷମା କରିବେ, ମୁଁ ଠିକ୍ ବୁଝିପାରୁନି। ମୁଁ ଆପଣଙ୍କୁ ଆମ ଟିମର ଜଣେ ଲୋକଙ୍କ ସହ କନେକ୍ଟ କରୁଛି।',
    silence1: 'କ୍ଷମା କରିବେ, ମୁଁ ଆପଣଙ୍କ କଥା ଶୁଣିପାରୁନି। ଆପଣ ଲାଇନରେ ଅଛନ୍ତି କି?',
    silenceEnd: 'ଏବେ ବି ଆପଣଙ୍କ କଥା ଶୁଣିପାରୁନି, ତେଣୁ ପରେ ପୁଣି ଫୋନ୍ କରିବି। ଧନ୍ୟବାଦ। ନମସ୍କାର।',
    endEarly: 'ଦୁଃଖିତ, ଏହି କଲ୍ ଏବେ ଶେଷ କରିବାକୁ ପଡୁଛି। ଆମେ ପୁଣି ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। ଧନ୍ୟବାଦ।',
    aiAgain: 'ହଁ, ମୁଁ {{agent}}, {{broker}}ର ଜଣେ AI ସହାୟକ, ମଣିଷ ନୁହେଁ। ଆପଣ ଚାହିଁଲେ ମୁଁ ଆପଣଙ୍କୁ ଜଣେ ବ୍ୟକ୍ତିଙ୍କ ସହ ଯୋଡ଼ି ଦେଇପାରିବି।',
    holdOn: 'ନିଶ୍ଚୟ, ଧୀରେ ଧୀରେ। ମୁଁ ଲାଇନରେ ଅଛି।',
    sorry: 'ସେଥିପାଇଁ ଦୁଃଖିତ। ଆପଣ ଚାହିଁଲେ ମୁଁ ଏବେ ହିଁ ଆପଣଙ୍କୁ ଜଣେ ବ୍ୟକ୍ତିଙ୍କ ସହ ଯୋଡ଼ି ଦେଇପାରିବି।',
    offTopic: 'ଦୁଃଖିତ, ଏହି କଲରେ ମୁଁ କେବଳ ଆପଣଙ୍କ ଗାଡ଼ିର ବୀମା ନବୀକରଣରେ ସାହାଯ୍ୟ କରିପାରିବି।',
    defer: 'ଏହାର ସଠିକ ଉତ୍ତର ମୁଁ ଆମ ପରାମର୍ଶଦାତାଙ୍କ ଠାରୁ ନିଶ୍ଚିତ କରି ଜଣାଇବି।',
    clarify: 'ନିଶ୍ଚିତ ହେବା ପାଇଁ ପଚାରୁଛି, ଆପଣଙ୍କ ଉତ୍ତର ହଁ ନା ନାହିଁ?',
    trust: 'ଏହା ଉଚିତ ପ୍ରଶ୍ନ। ଏହି କଲରେ ମୁଁ କେବେ ବି କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ ମାଗିବି ନାହିଁ, ଏବଂ ଆପଣ {{broker}}ର ସାଧାରଣ ନମ୍ବରରେ ଫୋନ କରି ମଧ୍ୟ ଯାଞ୍ଚ କରିପାରିବେ।',
    switched: 'ହଁ, ନିଶ୍ଚୟ, ଓଡ଼ିଆରେ କଥା ହେବା।',
    rephraseIdentity: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି? ଆପଣ କ’ଣ {{customer}} କହୁଛନ୍ତି, ଆଜ୍ଞା?',
    rephraseYesNo: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    rephraseRenew: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    rephraseChannel: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    rephraseTime: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    rephraseQuote: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    choicesYesNo: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    choicesChannel: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    choicesTime: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    choicesQuote: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    choicesSkip: 'କ୍ଷମା କରିବେ, ଆଉ ଥରେ କହିବେ କି?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'ହଁ, ମୁଁ କହୁଛି।' },
    family: { says: 'ସେ ଏବେ ଘରେ ନାହାନ୍ତି। ମୁଁ ତାଙ୍କ ଘର ଲୋକ କହୁଛି।' },
    wrongnum: { says: 'ସରି, ଏଇଟା ଭୁଲ ନମ୍ବର।' },
    robot: { says: 'ରୁହନ୍ତୁ, ଆପଣ କ’ଣ ରୋବଟ?' },
    go: { says: 'ହଁ, କୁହନ୍ତୁ।' },
    busy: { says: 'ଏବେ ଟିକେ ବିଜି ଅଛି। ପରେ ଫୋନ୍ କରନ୍ତୁ।' },
    renew: { says: 'ହଁ, renew କରିଦିଅନ୍ତୁ।' },
    price: { says: 'ପ୍ରିମିୟମ ବହୁତ ବେଶି ହେଉଛି। ଶସ୍ତା କିଛି ଅଛି କି?' },
    later: { says: 'ପରେ ଟିକେ ଫୋନ୍ କରିବେ କି?' },
    elsewhere: { says: 'ମୁଁ ତ ଗଲା ସପ୍ତାହରେ ଅନ୍ୟ ଜାଗାରୁ renew କରିସାରିଛି।' },
    sold: { says: 'ସେ ଗାଡ଼ିଟା ମୁଁ ବିକିଦେଇଛି।' },
    human: { says: 'ମୁଁ ଜଣେ ଲୋକଙ୍କ ସହ କଥା ହେବାକୁ ଚାହୁଁଛି।' },
    notint: { says: 'ନା, interest ନାହିଁ, ଧନ୍ୟବାଦ।' },
    dnc: { says: 'ଦୟାକରି ମୋତେ ଆଉ ଫୋନ୍ କରନ୍ତୁ ନାହିଁ।' },
    wa: { says: 'WhatsApp-ରେ ପଠାନ୍ତୁ।' },
    sms: { says: 'SMS-ରେ ପଠାନ୍ତୁ।' },
    card: { says: 'ମୋ କାର୍ଡ ନମ୍ବର ଏବେ କହିଦେବି କି?' },
    q1: { says: 'ପ୍ରଥମ ଅପସନଟା ଠିକ୍ ଅଛି, ଲିଙ୍କ ପଠାନ୍ତୁ।' },
    q2: { says: 'ଦ୍ୱିତୀୟ ଅପସନଟା ଠିକ୍ ଅଛି, ଲିଙ୍କ ପଠାନ୍ତୁ।' },
    details: { says: 'ବିବରଣୀଟା WhatsApp-ରେ ପଠାଇଦିଅନ୍ତୁ।' },
    discount: { says: 'ତଥାପି ବହୁତ ବେଶି। କିଛି discount ମିଳିବ କି?' },
    yesAdvisor: { says: 'ହଁ, ସେମିତି କରନ୍ତୁ।' },
    noThanks: { says: 'ନା, ଧନ୍ୟବାଦ।' },
    yesNewVehicle: { says: 'ହଁ, ସେମିତି କରନ୍ତୁ।' },
    right: { says: 'ହଁ, ଠିକ୍ ଅଛି।' },
    notRight: { says: 'ନା, ଅନ୍ୟ କେଉଁ ସମୟରେ କରନ୍ତୁ।' },
    skip: { says: 'ସେଇଟା କହିବାକୁ ଚାହୁଁନି।' },
    ok: { says: 'ଠିକ୍ ଅଛି, ଧନ୍ୟବାଦ।' },
    eve: { says: 'ସନ୍ଧ୍ୟା 6ଟା ପରେ ଫୋନ୍ କରନ୍ତୁ।' },
    mor: { says: 'କାଲି ସକାଳେ ଫୋନ୍ କରନ୍ତୁ।' },
    slot: { says: '{{slot}} ଫୋନ୍ କରନ୍ତୁ।' },
    otherTime: { says: 'ଅନ୍ୟ କେଉଁ ସମୟରେ ଫୋନ୍ କରନ୍ତୁ।' },
    ins: { says: '{{insurer}} ଠାରୁ ନେଇଛି।' },
    insOther: { says: 'ଅନ୍ୟ ଗୋଟିଏ କମ୍ପାନୀରୁ ନେଇଛି।' },
    expsame: { says: 'ଆସନ୍ତା ବର୍ଷ {{date}} ଯାଏଁ।' },
    expskip: { says: 'ଠିକ୍ ଜାଣିନି।' },
    lang: { says: '{{language}} ଭାଷାରେ କଥା ହୋଇପାରିବା କି?' },
    hold: { says: 'ଗୋଟିଏ ମିନିଟ ରୁହନ୍ତୁ।' },
    angry: { says: 'ଆପଣମାନେ ବାରମ୍ବାର ହଇରାଣ କରୁଛନ୍ତି, ବହୁତ ରାଗ ଲାଗୁଛି।' },
    offtopic: { says: 'ସେସବୁ ଛାଡ଼ନ୍ତୁ, ଗୋଟିଏ ମଜା କଥା କୁହନ୍ତୁ।' },
    question: { says: 'ଏହି ପଲିସିରେ ବନ୍ୟା କ୍ଷତି କଭର ହୁଏ କି?' },
    trust: { says: 'ମୁଁ କିପରି ଜାଣିବି ଯେ ଏହା ଠକେଇ କଲ ନୁହେଁ?' },
    unsure: { says: 'ଦେଖିବା।' },
    priceq: { says: 'କେତେ ଲାଗିବ?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'ନମସ୍କାର {{customer_name}}, {{broker_name}} ତରଫରୁ। ଆପଣଙ୍କ {{vehicle}} (ନମ୍ବର ଶେଷରେ {{registration_last4}}) ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ କରିବା ପାଇଁ ସୁରକ୍ଷିତ ଲିଙ୍କ: {{payment_link}}। {{insurer}}, ପ୍ରିମିୟମ ₹{{premium}}। ଆମେ କଲ କିମ୍ବା ଚାଟରେ କେବେ ବି କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ ମାଗୁନାହିଁ।',
    missed: 'ନମସ୍କାର {{customer_name}}, {{broker_name}} ତରଫରୁ। {{expiry_date}} ତାରିଖରେ ଶେଷ ହେଉଥିବା ଆପଣଙ୍କ ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଆମେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବାକୁ ଚେଷ୍ଟା କରିଥିଲୁ। ଏହି ନମ୍ବରରେ ଆମକୁ ଫୋନ୍ କରିପାରିବେ, କିମ୍ବା ଆପଣଙ୍କ ସୁବିଧା ସମୟ ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ।',
    callback: 'ନମସ୍କାର {{customer_name}}, କଥା ହୋଇଥିବା ଅନୁସାରେ ଆପଣଙ୍କ ଗାଡ଼ି ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ବିଷୟରେ ଆମେ {{callback_time}} ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। ଏହି ସମୟ ସୁବିଧା ନ ହେଲେ ନୂଆ ସମୟ ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ। - {{broker_name}}',
    renewed: 'ନମସ୍କାର {{customer_name}}, ଧନ୍ୟବାଦ। ଆପଣଙ୍କ {{vehicle}} (ନମ୍ବର ଶେଷରେ {{registration_last4}}) ରିନ୍ୟୁ ଆମକୁ ମିଳିଛି। ପଲିସି ଡକ୍ୟୁମେଣ୍ଟ ଶୀଘ୍ର ପଠାଯିବ। ସାହାଯ୍ୟ ପାଇଁ ଏହି ମେସେଜର ଉତ୍ତର ଦିଅନ୍ତୁ। - {{broker_name}}',
    quotes: 'ନମସ୍କାର {{customer_name}}, କଥା ହୋଇଥିବା ଅନୁସାରେ ଆପଣଙ୍କ {{vehicle}} (ନମ୍ବର ଶେଷରେ {{registration_last4}}) ରିନ୍ୟୁ ପାଇଁ ଅପସନଗୁଡ଼ିକ: ବର୍ତ୍ତମାନର {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}। ଅପସନ ନମ୍ବର ଲେଖି ଉତ୍ତର ଦିଅନ୍ତୁ, ନହେଲେ କଥା ହୋଇଥିବା ଅନୁସାରେ ଆମେ ଆପଣଙ୍କୁ ଫୋନ୍ କରିବୁ। - {{broker_name}}',
    reminder: 'ନମସ୍କାର {{customer_name}}, {{broker_name}} ତରଫରୁ। ମନେ ପକାଇ ଦେଉଛୁ: ଆପଣଙ୍କ {{vehicle}} (ନମ୍ବର ଶେଷରେ {{registration_last4}}) ଇନସ୍ୟୁରାନ୍ସ ରିନ୍ୟୁ ପେମେଣ୍ଟ ଏବେ ବି ବାକି ଅଛି। ସୁରକ୍ଷିତ ଲିଙ୍କ: {{payment_link}}। {{insurer}}, ପ୍ରିମିୟମ ₹{{premium}}। ପେମେଣ୍ଟ ହୋଇସାରିଥିଲେ ଏହି ମେସେଜକୁ ଧ୍ୟାନ ଦିଅନ୍ତୁ ନାହିଁ। ଆମେ କଲ କିମ୍ବା ଚାଟରେ କେବେ ବି କାର୍ଡ ବିବରଣୀ, OTP କିମ୍ବା ପାସୱାର୍ଡ ମାଗୁନାହିଁ।',
  },
  grammar: {
    customerName: p => p.nameByLang?.or ?? p.name,
    vehicle: vt => or.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' ଟଙ୍କା',
    date: spokenDate,
    slot: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    slotLabel: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    quote: q => {
      const hl = q.hlByLang?.or;
      return hl ? { line: 'quote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
