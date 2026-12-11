/* Malayalam. A draft translated from the English pack, not yet reviewed by a native speaker: every line, reply
   and message is listed in meta.unreviewed until that review. Insurer and brand names stay in English, as in the
   Tamil pack. Ria uses the respectful നിങ്ങൾ form with polite verb endings (-ാമോ, -ൂ); "renew" in her lines is
   the everyday native verb പുതുക്കുക, as the Tamil pack uses புதுப்பி. */
import { LINE_KEYS, MESSAGE_KEYS, REPLY_KEYS, type LangPack } from './pack.js';
import { CONV_LINES_EN, CONV_REPLIES_EN, HUMAN_LINES_EN, HUMAN_REPLIES_EN } from './en.js';
import { grp } from '../format.js';
import { diffDays, istDate } from '../time.js';

const MONTHS = ['ജനുവരി', 'ഫെബ്രുവരി', 'മാർച്ച്', 'ഏപ്രിൽ', 'മേയ്', 'ജൂൺ', 'ജൂലൈ', 'ഓഗസ്റ്റ്', 'സെപ്റ്റംബർ', 'ഒക്ടോബർ', 'നവംബർ', 'ഡിസംബർ'];
/* Malayalam says the month first: 'നവംബർ 22' */
const spokenDate = (date: string): string => { const [, mo, d] = date.split('-').map(Number); return MONTHS[mo - 1] + ' ' + d; };
/* part of the day said before the hour, with the same boundaries as the Tamil pack */
const period = (h: number): string => h < 12 ? 'രാവിലെ' : h < 16 ? 'ഉച്ചയ്ക്ക്' : h < 19 ? 'വൈകുന്നേരം' : 'രാത്രി';
const spokenSlot = (date: string, h: number, m: number, now: Date): string => {
  const d = diffDays(istDate(now), date);
  // a later date takes -ന് after the digit, written with a hyphen as Malayalam does: 'നവംബർ 25-ന്'
  const day = d === 0 ? 'ഇന്ന്' : d === 1 ? 'നാളെ' : d === 2 ? 'മറ്റന്നാൾ' : spokenDate(date) + '-ന്';
  const hh = ((h + 11) % 12) + 1;
  return day + ' ' + period(h) + ' ' + hh + (m ? ':' + String(m).padStart(2, '0') : '') + ' മണിക്ക്';
};

export const ml: LangPack = {
  meta: {
    code: 'ml', name: 'Malayalam', nativeName: 'മലയാളം', providerCode: 'ml-IN', status: 'draft',
    unreviewed: [...LINE_KEYS, ...REPLY_KEYS.map(k => 'reply.' + k), ...MESSAGE_KEYS.map(k => 'message.' + k)],
  },
  words: {
    greeting: { morning: 'നമസ്കാരം', afternoon: 'നമസ്കാരം', evening: 'നമസ്കാരം' },
    due: { today: 'ഇന്ന് അവസാനിക്കും', tomorrow: 'നാളെ അവസാനിക്കും', days: 'ഇനി {{n}} ദിവസത്തിനുള്ളിൽ അവസാനിക്കും' },
    honorific: { M: '', F: '' },
    ordinals: ['ഒന്നാമത്തെ', 'രണ്ടാമത്തെ'],
    months: MONTHS,
    vehicles: { Sedan: 'സെഡാൻ', Hatchback: 'ഹാച്ച്ബാക്ക്', MPV: 'MPV', Motorcycle: 'മോട്ടോർ സൈക്കിൾ', Scooter: 'സ്കൂട്ടർ', 'Compact SUV': 'കോംപാക്ട് SUV' },
    languageNames: { en: 'English', hi: 'ഹിന്ദി', ta: 'തമിഴ്', te: 'തെലുങ്ക്', kn: 'കന്നഡ', ml: 'മലയാളം' },
  },
  lines: {
    open1: '{{greeting}}, ഞാൻ {{agent}} ആണ്. {{broker}} സ്ഥാപനത്തിനു വേണ്ടി വിളിക്കുന്ന AI അസിസ്റ്റന്റ് ആണ്.',
    open2: 'ഈ കോൾ റെക്കോർഡ് ചെയ്തേക്കാം. {{customer}} ആണോ സംസാരിക്കുന്നത്?',
    robot: 'അതെ, ഞാൻ {{agent}}, {{broker}} സ്ഥാപനത്തിന്റെ AI അസിസ്റ്റന്റ് ആണ്. വേണമെങ്കിൽ ഒരാളുമായി കണക്ട് ചെയ്യാം. {{customer}} ആണോ സംസാരിക്കുന്നത്?',
    confirmed: 'നന്ദി. നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനാണ് വിളിച്ചത്. ഒരു മിനിറ്റ് സമയമുണ്ടോ?',
    confirmedCallback: 'നന്ദി. പറഞ്ഞതുപോലെ, നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിന് വീണ്ടും വിളിക്കുകയാണ്. ഒരു മിനിറ്റ് സമയമുണ്ടോ?',
    offer1: 'നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ {{insurer}} ഇൻഷുറൻസ് {{due}}. രജിസ്ട്രേഷൻ നമ്പറിന്റെ അവസാന നാല് അക്കം {{reg_last4}}.',
    offer2Premium: 'പുതുക്കാനുള്ള പ്രീമിയം {{premium}} ആണ്.',
    offer2Ncb: 'നിങ്ങളുടെ {{ncb}} ശതമാനം നോ-ക്ലെയിം ബോണസ് ഈ പ്രീമിയത്തിൽ തുടരും.',
    offer2Ask: 'പുതുക്കാൻ താൽപ്പര്യമുണ്ടോ?',
    renew1: 'നല്ലത്. ഈ നമ്പറിലേക്ക് WhatsApp-ൽ സുരക്ഷിതമായ പേയ്മെന്റ് ലിങ്ക് അയയ്ക്കാം.',
    renew2: 'ദയവായി കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് ഒന്നും ഈ കോളിൽ പറയരുത്. WhatsApp മതിയോ, അതോ SMS വേണോ?',
    cardStop: 'ദയവായി അത് ഈ കോളിൽ പറയരുത്. അത് സുരക്ഷിതമല്ല. പകരം സുരക്ഷിതമായ പേയ്മെന്റ് ലിങ്ക് അയയ്ക്കാം. WhatsApp മതിയോ, അതോ SMS വേണോ?',
    linkDone: 'അയച്ചിട്ടുണ്ട്. ഒരു മിനിറ്റിനുള്ളിൽ ലിങ്ക് കിട്ടും. നന്ദി, നല്ലൊരു ദിവസം ആശംസിക്കുന്നു.',
    price1: 'മനസ്സിലായി. നിങ്ങൾക്കായി വേറെ ഓപ്ഷനുകളും ഉണ്ട്.',
    quote: '{{ordinal}} ഓപ്ഷൻ: {{insurer}}, {{premium}}. {{highlight}}.',
    quoteNote: '{{ordinal}} ഓപ്ഷൻ: {{insurer}}, {{premium}}. {{highlight}}.',
    quotePlain: '{{ordinal}} ഓപ്ഷൻ: {{insurer}}, {{premium}}.',
    priceAsk: 'ഇവയിൽ ഏതെങ്കിലും ഒന്ന് വേണോ? അല്ലെങ്കിൽ വിവരങ്ങൾ WhatsApp-ൽ അയയ്ക്കട്ടെ?',
    quoteChosen: 'ശരി. {{insurer}}, {{premium}} ഓപ്ഷനുള്ള പേയ്മെന്റ് ലിങ്ക് WhatsApp-ൽ അയയ്ക്കാം. ദയവായി കാർഡ് വിവരങ്ങൾ, OTP ഒന്നും ഈ കോളിൽ പറയരുത്.',
    discount: 'ഈ കോളിൽ എനിക്ക് ഡിസ്കൗണ്ട് തരാൻ കഴിയില്ല. ഉറപ്പിക്കാൻ കഴിയാത്ത ഒരു കാര്യം വാഗ്ദാനം ചെയ്യാൻ ഞാൻ ആഗ്രഹിക്കുന്നില്ല. ഞങ്ങളുടെ അഡ്വൈസറോട് നിങ്ങളെ വിളിക്കാൻ പറയാം. പറയട്ടെ?',
    askTime: 'ഏത് സമയമാണ് നിങ്ങൾക്ക് സൗകര്യം?',
    advisorBooked: 'ശരി, {{slot}} ഞങ്ങളുടെ അഡ്വൈസർ നിങ്ങളെ വിളിക്കും. നന്ദി, നല്ലൊരു ദിവസം ആശംസിക്കുന്നു.',
    sendDetails: 'ശരി. പുതുക്കലിന്റെ വിവരങ്ങളും ഓപ്ഷനുകളും WhatsApp-ൽ അയയ്ക്കാം. എപ്പോഴാണ് തിരികെ വിളിക്കേണ്ടത്?',
    later1: 'കുഴപ്പമില്ല. ഏത് സമയമാണ് നിങ്ങൾക്ക് സൗകര്യം?',
    laterConfirm: 'അപ്പോൾ, {{slot}} ഞാൻ വിളിക്കാം. ശരിയല്ലേ?',
    laterClose: 'നന്ദി. അപ്പോൾ സംസാരിക്കാം.',
    else1: 'അറിയിച്ചതിന് നന്ദി. ഞങ്ങളുടെ റെക്കോർഡ് അപ്ഡേറ്റ് ചെയ്യാം. ഏത് ഇൻഷുറൻസ് കമ്പനിയിലാണ് പുതുക്കിയത് എന്ന് പറയാമോ? വേണമെങ്കിൽ ഇത് ഒഴിവാക്കാം.',
    else2: 'നന്ദി. പുതിയ പോളിസി എപ്പോൾ അവസാനിക്കും എന്ന് അറിയാമോ? ഇതും വേണമെങ്കിൽ ഒഴിവാക്കാം.',
    elseClose: 'നന്ദി. സൂക്ഷിച്ച് വാഹനം ഓടിക്കൂ.',
    sold1: 'അറിയിച്ചതിന് നന്ദി. ഞങ്ങളുടെ റെക്കോർഡ് അപ്ഡേറ്റ് ചെയ്യാം. നിങ്ങൾ വേറെ വാഹനം വാങ്ങിയിട്ടുണ്ടെങ്കിൽ, അതിന്റെ ഇൻഷുറൻസിനെക്കുറിച്ച് {{broker}} ടീമിൽ നിന്ന് നിങ്ങളെ വിളിക്കണോ?',
    soldYes: 'നന്ദി. ഞങ്ങളുടെ ടീം ഒരു പ്രവൃത്തി ദിവസത്തിനുള്ളിൽ നിങ്ങളെ വിളിക്കും. നമസ്കാരം.',
    soldNo: 'കുഴപ്പമില്ല. നന്ദി, സൂക്ഷിച്ച് വാഹനം ഓടിക്കൂ.',
    human1: 'ശരി. ഇപ്പോൾ തന്നെ {{broker}} ടീമിലേക്ക് കണക്ട് ചെയ്യാം. ദയവായി ലൈനിൽ തുടരൂ.',
    notInt: 'മനസ്സിലായി. സമയം തന്നതിന് നന്ദി. നമസ്കാരം.',
    dnc: 'തീർച്ചയായും. നിങ്ങളുടെ ആവശ്യം നോട്ട് ചെയ്തിട്ടുണ്ട്. ബുദ്ധിമുട്ടിച്ചതിൽ ക്ഷമിക്കണം. നമസ്കാരം.',
    wrong1: 'നന്ദി. അവരെ എപ്പോൾ വിളിച്ചാൽ കിട്ടും എന്ന് പറയാമോ? ഞാൻ ഒരു വിവരവും പറയില്ല.',
    unavailClose: 'നന്ദി. {{slot}} വീണ്ടും ശ്രമിക്കാം. നമസ്കാരം.',
    wrongNum: 'ബുദ്ധിമുട്ടിച്ചതിൽ ക്ഷമിക്കണം. നന്ദി.',
    voicemail: 'നമസ്കാരം, ഞാൻ {{agent}}, {{broker}} സ്ഥാപനത്തിന്റെ AI അസിസ്റ്റന്റ് ആണ്. ഒരു വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനാണ് വിളിച്ചത്. ദയവായി ഇതേ നമ്പറിൽ ഞങ്ങളെ തിരികെ വിളിക്കൂ. നന്ദി.',
    unclear1: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    unclear2: 'ക്ഷമിക്കണം, എനിക്ക് ശരിക്ക് മനസ്സിലാകുന്നില്ല. ഒരാളുമായി കണക്ട് ചെയ്യാം.',
    silence1: 'ക്ഷമിക്കണം, നിങ്ങൾ പറയുന്നത് കേൾക്കുന്നില്ല. ലൈനിൽ ഉണ്ടോ?',
    silenceEnd: 'ഇപ്പോഴും കേൾക്കുന്നില്ല. പിന്നീട് വീണ്ടും വിളിക്കാം. നന്ദി. നമസ്കാരം.',
    endEarly: 'ക്ഷമിക്കണം, ഈ കോൾ ഇപ്പോൾ അവസാനിപ്പിക്കേണ്ടി വരുന്നു. ഞങ്ങൾ വീണ്ടും വിളിക്കാം. നന്ദി.',
    aiAgain: 'അതെ, ഞാൻ {{agent}}, {{broker}}-ന്റെ AI അസിസ്റ്റന്റാണ്, മനുഷ്യനല്ല. വേണമെങ്കിൽ നിങ്ങളെ ഒരു വ്യക്തിയുമായി ബന്ധിപ്പിക്കാം.',
    holdOn: 'തീർച്ചയായും, സമയമെടുത്തോളൂ. ഞാൻ ലൈനിലുണ്ട്.',
    sorry: 'അതിൽ ക്ഷമിക്കണം. വേണമെങ്കിൽ ഇപ്പോൾ തന്നെ നിങ്ങളെ ഒരു വ്യക്തിയുമായി ബന്ധിപ്പിക്കാം.',
    offTopic: 'ക്ഷമിക്കണം, ഈ കോളിൽ നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കലിൽ മാത്രമേ എനിക്ക് സഹായിക്കാൻ കഴിയൂ.',
    defer: 'ഇതിന്റെ കൃത്യമായ ഉത്തരം ഞങ്ങളുടെ അഡ്വൈസറുമായി ഉറപ്പാക്കി അറിയിക്കാം.',
    clarify: 'ഉറപ്പാക്കാൻ ചോദിക്കുകയാണ്, നിങ്ങളുടെ ഉത്തരം അതെ എന്നാണോ അല്ല എന്നാണോ?',
    trust: 'അത് ന്യായമായ ചോദ്യമാണ്. ഈ കോളിൽ ഞാൻ ഒരിക്കലും കാർഡ് വിവരങ്ങളോ OTP-യോ പാസ്‌വേഡോ ചോദിക്കില്ല, {{broker}}-ന്റെ സാധാരണ നമ്പറിൽ വിളിച്ചും നിങ്ങൾക്ക് ഉറപ്പാക്കാം.',
    switched: 'ശരി, തീർച്ചയായും, മലയാളത്തിൽ സംസാരിക്കാം.',
    rephraseIdentity: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ? {{customer}} ആണോ സംസാരിക്കുന്നത്?',
    rephraseYesNo: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    rephraseRenew: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    rephraseChannel: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    rephraseTime: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    rephraseQuote: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    choicesYesNo: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    choicesChannel: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    choicesTime: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    choicesQuote: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    choicesSkip: 'ക്ഷമിക്കണം, ഒന്നുകൂടി പറയാമോ?',
    /* not translated yet: the English wording, listed as unreviewed */
    ...CONV_LINES_EN,
    ...HUMAN_LINES_EN,
  },
  replies: {
    me: { says: 'അതെ, ഞാൻ തന്നെയാണ്.' },
    family: { says: 'ആള് ഇപ്പോ ഇവിടെ ഇല്ല. ഞാൻ വീട്ടിലുള്ളതാണ്.' },
    wrongnum: { says: 'സോറി, ഇത് റോങ് നമ്പറാണ്.' },
    robot: { says: 'ഒരു മിനിറ്റ്, നിങ്ങൾ റോബോട്ടാണോ?' },
    go: { says: 'ശരി, പറഞ്ഞോളൂ.' },
    busy: { says: 'ഇപ്പോ കുറച്ച് ബിസിയാണ്. പിന്നെ വിളിക്കൂ.' },
    renew: { says: 'ശരി, renew ചെയ്യാം.' },
    price: { says: 'പ്രീമിയം വളരെ കൂടുതലാണ്. കുറഞ്ഞത് വല്ലതും ഉണ്ടോ?' },
    later: { says: 'പിന്നെ വിളിക്കാമോ?' },
    elsewhere: { says: 'കഴിഞ്ഞ ആഴ്ച തന്നെ വേറെ സ്ഥലത്ത് renew ചെയ്തു.' },
    sold: { says: 'ആ വണ്ടി ഞാൻ വിറ്റു.' },
    human: { says: 'എനിക്ക് ഒരു ആളോട് സംസാരിക്കണം.' },
    notint: { says: 'വേണ്ട, interest ഇല്ല.' },
    dnc: { says: 'ദയവായി ഇനി വിളിക്കരുത്.' },
    wa: { says: 'WhatsApp-ൽ തന്നെ അയച്ചോളൂ.' },
    sms: { says: 'SMS അയച്ചോളൂ.' },
    card: { says: 'എന്റെ കാർഡ് നമ്പർ ഇപ്പോ തന്നെ പറയട്ടെ?' },
    q1: { says: 'ഒന്നാമത്തെ ഓപ്ഷൻ ഓക്കേ, ലിങ്ക് അയച്ചോളൂ.' },
    q2: { says: 'രണ്ടാമത്തെ ഓപ്ഷൻ ഓക്കേ, ലിങ്ക് അയച്ചോളൂ.' },
    details: { says: 'ഡീറ്റെയിൽസ് WhatsApp-ൽ അയച്ചാൽ മതി.' },
    discount: { says: 'ഇപ്പോഴും കൂടുതലാണ്. എന്തെങ്കിലും discount തരാൻ പറ്റുമോ?' },
    yesAdvisor: { says: 'ശരി, അങ്ങനെ ചെയ്യൂ.' },
    noThanks: { says: 'വേണ്ട, താങ്ക്സ്.' },
    yesNewVehicle: { says: 'ശരി, അങ്ങനെ ചെയ്യൂ.' },
    right: { says: 'അതെ, ശരിയാണ്.' },
    notRight: { says: 'അല്ല, വേറെ സമയം പറയാം.' },
    skip: { says: 'അത് പറയാൻ താൽപ്പര്യമില്ല.' },
    ok: { says: 'ശരി, താങ്ക്സ്.' },
    eve: { says: 'വൈകുന്നേരം 6 മണി കഴിഞ്ഞ് വിളിക്കൂ.' },
    mor: { says: 'നാളെ രാവിലെ വിളിക്കൂ.' },
    slot: { says: '{{slot}} വിളിച്ചോളൂ.' },
    otherTime: { says: 'വേറെ ഒരു സമയത്ത് വിളിക്കൂ.' },
    ins: { says: '{{insurer}}-ൽ ആണ് എടുത്തത്.' },
    insOther: { says: 'വേറെ കമ്പനിയിൽ ആണ് എടുത്തത്.' },
    expsame: { says: 'അടുത്ത വർഷം {{date}} വരെ ഉണ്ട്.' },
    expskip: { says: 'കൃത്യമായി അറിയില്ല.' },
    lang: { says: 'ഭാഷ {{language}} ആക്കാമോ?' },
    hold: { says: 'ഒരു മിനിറ്റ് നിൽക്കൂ.' },
    angry: { says: 'നിങ്ങൾ വീണ്ടും വീണ്ടും ശല്യപ്പെടുത്തുന്നു, നല്ല ദേഷ്യം വരുന്നുണ്ട്.' },
    offtopic: { says: 'അത് വിടൂ, ഒരു തമാശ പറയൂ.' },
    question: { says: 'ഈ പോളിസിയിൽ വെള്ളപ്പൊക്ക നാശം കവർ ആകുമോ?' },
    trust: { says: 'ഇത് തട്ടിപ്പ് കോൾ അല്ലെന്ന് എങ്ങനെ അറിയും?' },
    unsure: { says: 'നോക്കാം.' },
    priceq: { says: 'എത്രയാകും?' },
    ...CONV_REPLIES_EN,
    ...HUMAN_REPLIES_EN,
  },
  messages: {
    payment: 'നമസ്കാരം {{customer_name}}, ഇത് {{broker_name}} ആണ്. നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{registration_last4}}) ഇൻഷുറൻസ് പുതുക്കാനുള്ള സുരക്ഷിത ലിങ്ക്: {{payment_link}}. {{insurer}}, പ്രീമിയം ₹{{premium}}. കോളിലോ ചാറ്റിലോ ഞങ്ങൾ ഒരിക്കലും കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് എന്നിവ ചോദിക്കില്ല.',
    missed: 'നമസ്കാരം {{customer_name}}, ഇത് {{broker_name}} ആണ്. {{expiry_date}}-ന് അവസാനിക്കുന്ന നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനായി നിങ്ങളെ വിളിക്കാൻ ശ്രമിച്ചു. ഇതേ നമ്പറിൽ ഞങ്ങളെ തിരികെ വിളിക്കാം, അല്ലെങ്കിൽ സൗകര്യമുള്ള സമയം മറുപടിയായി അയയ്ക്കുക.',
    callback: 'നമസ്കാരം {{customer_name}}, സംസാരിച്ചതുപോലെ, നിങ്ങളുടെ വാഹന ഇൻഷുറൻസ് പുതുക്കുന്ന കാര്യത്തിനായി {{callback_time}} ഞങ്ങൾ വിളിക്കും. ഈ സമയം സൗകര്യമല്ലെങ്കിൽ, പുതിയ സമയം മറുപടിയായി അയയ്ക്കുക. - {{broker_name}}',
    renewed: 'നമസ്കാരം {{customer_name}}, നന്ദി. നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{registration_last4}}) പുതുക്കൽ ഞങ്ങൾക്ക് ലഭിച്ചു. പോളിസി രേഖ ഉടൻ അയയ്ക്കും. സഹായത്തിന് ഈ മെസേജിന് മറുപടി നൽകുക. - {{broker_name}}',
    quotes: 'നമസ്കാരം {{customer_name}}, സംസാരിച്ചതുപോലെ, നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{registration_last4}}) പുതുക്കൽ ഓപ്ഷനുകൾ: ഇപ്പോഴത്തേത് {{insurer}} ₹{{premium}}; {{quote_1}}; {{quote_2}}. ഓപ്ഷൻ നമ്പർ മറുപടിയായി അയയ്ക്കുക, അല്ലെങ്കിൽ പറഞ്ഞതുപോലെ ഞങ്ങൾ വിളിക്കും. - {{broker_name}}',
    reminder: 'നമസ്കാരം {{customer_name}}, ഇത് {{broker_name}} ആണ്. ഓർമ്മപ്പെടുത്തൽ: നിങ്ങളുടെ {{vehicle}} വാഹനത്തിന്റെ (നമ്പർ അവസാനം {{registration_last4}}) ഇൻഷുറൻസ് പുതുക്കലിന്റെ പണമടയ്ക്കൽ ഇനിയും ബാക്കിയാണ്. സുരക്ഷിത ലിങ്ക്: {{payment_link}}. {{insurer}}, പ്രീമിയം ₹{{premium}}. ഇതിനകം പണമടച്ചെങ്കിൽ ഈ സന്ദേശം അവഗണിക്കുക. കോളിലോ ചാറ്റിലോ ഞങ്ങൾ ഒരിക്കലും കാർഡ് വിവരങ്ങൾ, OTP, പാസ്‌വേഡ് എന്നിവ ചോദിക്കില്ല.',
  },
  grammar: {
    customerName: p => p.nameByLang?.ml ?? p.name,
    vehicle: vt => ml.words.vehicles[vt] ?? vt,
    money: n => grp(n) + ' രൂപ',
    date: spokenDate,
    slot: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    slotLabel: (sl, now) => spokenSlot(sl.date, sl.h, sl.m, now),
    quote: q => {
      const hl = q.hlByLang?.ml;
      return hl ? { line: 'quote', highlight: hl } : { line: 'quotePlain', highlight: '' };
    },
  },
};
