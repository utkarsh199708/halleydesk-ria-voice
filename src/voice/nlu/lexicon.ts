/* Words of the understanding rules. Everything is matched on the English rendering from speech
   to text; transliterated Hindi and Tamil appear there when the translation keeps a word as
   heard ("haan", "sari"), and a few native-script words are matched on the customer's own
   text. Concept tokens start with '#'. */

/** contractions and spellings speech to text produces without the apostrophe */
export const CONTRACTIONS: Array<[RegExp, string]> = [
  [/\b(do|does|did|is|are|was|were|has|have|had|could|would|should|must)n'?t\b/g, '$1 not'],
  [/\bcan'?t\b/g, 'can not'], [/\bcannot\b/g, 'can not'], [/\bwon'?t\b/g, 'will not'], [/\bain'?t\b/g, 'is not'],
  [/\bi'?m\b/g, 'i am'], [/\b(i|you|we|they|she|he|it|that)'d\b/g, '$1 would'], [/\b(i|you|we|they)'ll\b/g, '$1 will'],
  [/\b(i|you|we|they)'ve\b/g, '$1 have'], [/\b(you|we|they)'re\b/g, '$1 are'], [/\blet'?s\b/g, 'let us'],
  [/\b(it|that|what|who|there|here|he|she)'s\b/g, '$1 is'], [/\bdont\b/g, 'do not'], [/\bdoesnt\b/g, 'does not'],
  [/\bdidnt\b/g, 'did not'], [/\bisnt\b/g, 'is not'], [/\bim\b/g, 'i am'], [/\bwont\b/g, 'will not'],
];

/** phrases replaced before splitting into words (longest first is not needed: each is distinct) */
export const PHRASES: Array<[string, string]> = [
  // yes in many forms
  ['no problem', '#yes'], ['no issues', '#yes'], ['no issue', '#yes'], ['not a problem', '#yes'], ['why not', '#yes'], ['no worries', '#yes'],
  ['of course', '#yes'], ['go ahead', '#yes'], ['all right', '#yes'], ['that is right', '#yes'], ['that is correct', '#yes'], ['yes yes', '#yes'],
  ['theek hai', '#yes'], ['thik hai', '#yes'], ['haan ji', '#yes'], ['ji haan', '#yes'], ['ha ji', '#yes'], ['sari sari', '#yes'], ['seri seri', '#yes'],
  ['sure thing', '#yes'], ['tell me', '#yes'], ['carry on', '#yes'], ['please continue', '#yes'], ['bolo', '#yes'], ['boliye', '#yes'],
  ['sollunga', '#yes'], ['sollu', '#yes'], ['it is me', '#yes #speak'], ['this is he', '#yes #speak'], ['this is she', '#yes #speak'],
  ['bol raha', '#speak'], ['bol rahi', '#speak'], ['bol rahe', '#speak'], ['pesuren', '#speak'], ['naan than', '#yes #speak'], ['nan than', '#yes #speak'], ['main hi', '#yes #speak'], ['main bol raha', '#yes #speak'], ['main bol rahi', '#yes #speak'],
  // time-ish phrases that must not read as yes
  ['right now', 'now'], ['just now', 'now'],
  // later
  ['not now', '#later'], ['call back', '#later #call'], ['call me back', '#later #call'], ['another time', '#later'], ['some other time', '#later'],
  ['baad mein', '#later'], ['baad me', '#later'], ['thodi der', '#later'], ['abhi nahi', '#later'], ['ippo venda', '#later'], ['ippo illa', '#later'],
  ['in a meeting', '#later'], ['call later', '#later #call'],
  // absent / family
  ['not here', '#absent'], ['not available', '#absent'], ['not at home', '#absent'], ['not in', '#absent'], ['gone out', '#absent'], ['went out', '#absent'],
  ['is out', '#absent'], ['ghar pe nahi', '#absent'], ['ghar par nahi', '#absent'], ['veetla illa', '#absent'], ['veettil illai', '#absent'], ['illainga', '#absent'],
  // wrong number
  ['wrong number', '#wrong #number'], ['no one by that name', '#wrong'], ['nobody by that name', '#wrong'], ['no such person', '#wrong'],
  ['galat number', '#wrong #number'], ['thappana number', '#wrong #number'], ['thappu number', '#wrong #number'], ['do not know any', '#wrong'],
  // price
  ['too much', '#price'], ['too high', '#price'], ['very high', '#price'], ['too costly', '#price'], ['bahut zyada', '#price'], ['romba adhigam', '#price'],
  ['romba athigam', '#price'], ['romba adhigama', '#price'], ['can not afford', '#price'],
  // already renewed / sold
  ['already done', '#already'], ['renewed elsewhere', '#already #renew'], ['another company', '#already'], ['other company', '#already'],
  ['different company', '#already'], ['with someone else', '#already'], ['already insured', '#already #renew'], ['insured elsewhere', '#already #renew'], ['some other company', '#already'], ['vera company', '#already'], ['dusri company', '#already'], ['pehle hi', '#already'],
  ['no longer have', '#sold'], ['bech diya', '#sold'], ['bech di', '#sold'], ['vithutten', '#sold'], ['vithuten', '#sold'], ['vittuten', '#sold'],
  // renew
  ['send the link', '#renew'], ['send link', '#renew'], ['send me the link', '#renew'], ['renew kar do', '#renew'], ['renew karo', '#renew'],
  ['renew pannidalam', '#renew'], ['renew pannunga', '#renew'], ['link bhejo', '#renew'], ['link anuppunga', '#renew'],
  // human, card, details
  ['customer care', '#human'], ['real person', '#human'], ['live person', '#human'], ['some one', '#human'],
  ['card number', '#card'], ['bank details', '#card'], ['account number', '#card'],
  ['let me think', '#details'], ['think about it', '#details'], ['send me the details', '#details'], ['send details', '#details'],
  ['not interested', '#not #interest'], ['interest illa', '#not #interest'], ['interest nahi', '#not #interest'],
  ['sounds good', '#yes'], ['would be good', '#yes'], ['that is good', '#yes'], ['theek rahega', '#yes'], ['thik rahega', '#yes'], ['chalega', '#yes'],
  ['bol rha', '#speak'], ['bol rhaa', '#speak'], ['bol rhi', '#speak'],
  ['no way', '#no'], ['not at all', '#no'], ['bilkul nahi', '#no'], ['bilkul nahin', '#no'], ['hargiz nahi', '#no'], ['kabhi nahi', '#no'],
  ['no time', '#later'], ['can not talk', '#later'], ['can not speak', '#later'], ['baat nahi kar sakta', '#later'], ['baat nahi kar sakti', '#later'], ['do not have time', '#later'], ['have no time', '#later'], ['go ahed', '#yes'],
  ['time nahi', '#later'], ['time nahin', '#later'], ['waqt nahi', '#later'],
  ['nahi chahiye', '#not #interest'], ['nahin chahiye', '#not #interest'], ['nai chahiye', '#not #interest'], ['mat karo', '#not #interest'],
  ['nahi karna', '#not #interest'], ['nahin karna', '#not #interest'], ['nahi karwana', '#not #interest'],
  ['text message', '#sms'], ['send a text', '#sms'], ['by text', '#sms'], ['normal message', '#sms'],
];

/** patterns too varied for a phrase list */
export const PATTERNS: Array<[RegExp, string]> = [
  // a negated renewal is a refusal, not a renewal ("renew nahi karna", "I won't renew")
  [/\b(renew|renewal|renu|rinew)\s+(nahi|nahin|nai|mat)\b/g, ' #not #interest '],
  [/\b(do not|not going to|will not|never) (want to |wish to |plan to )?(renew|renewal)\b/g, ' #not #interest '],
  [/\b(do not|does not|no longer|not) (have|own|use|drive) (the|that|this|my|a|any)?\s*(car|bike|vehicle|scooter|two wheeler|motorcycle)\b/g, ' #sold #vehicle '],
  [/\b(car|bike|vehicle|scooter|gaadi|vandi) (is|was|got)?\s*(sold|gone)\b/g, ' #sold #vehicle '],
];

/** single words to concept tokens or canonical words */
export const WORDS: Record<string, string> = {
  yes: '#yes', yeah: '#yes', yep: '#yes', yup: '#yes', ya: '#yes', yah: '#yes', yea: '#yes', sure: '#yes', ok: '#yes', okay: '#yes', okk: '#yes', okey: '#yes',
  k: '#yes', fine: '#yes', alright: '#yes', right: '#yes', correct: '#yes', exactly: '#yes', definitely: '#yes', absolutely: '#yes', certainly: '#yes',
  haan: '#yes', haa: '#yes', han: '#yes', haanji: '#yes', hanji: '#yes', ha: '#yes', theek: '#yes', thik: '#yes', accha: '#yes', acha: '#yes', achha: '#yes',
  sari: '#yes', seri: '#yes', sariya: '#yes', aama: '#yes', aamaa: '#yes', aam: '#yes', ama: '#yes', amam: '#yes', aamam: '#yes', aamanga: '#yes', confirmed: '#yes',
  no: '#no', nope: '#no', nah: '#no', nahi: '#no', nahin: '#no', nai: '#no', illa: '#no', illai: '#no', venda: '#no', vendam: '#no', vendaam: '#no', venaam: '#no',
  not: '#not', never: '#not', nothing: '#not',
  price: '#price', premium: '#price', cost: '#price', costly: '#price', expensive: '#price', high: '#price', higher: '#price', cheap: '#price', cheaper: '#price',
  cheapest: '#price', lower: '#price', lowest: '#price', less: '#price', reduce: '#price', rate: '#price', amount: '#price', mehenga: '#price', mahenga: '#price',
  mehnga: '#price', zyada: '#price', jyada: '#price', jaada: '#price', adhigam: '#price', athigam: '#price', adhikam: '#price', adhigama: '#price', kammi: '#price',
  afford: '#price', budget: '#price', sasta: '#price',
  discount: '#discount', concession: '#discount',
  later: '#later', busy: '#later', driving: '#later', drive: '#later', meeting: '#later', baad: '#later', baadmein: '#later', appuram: '#later', apram: '#later',
  aprom: '#later', sometime: '#later', office: '#later', callback: '#later',
  call: '#call', calling: '#call', called: '#call', phone: '#call', ring: '#call', koopidunga: '#call', kooppidunga: '#call', koopidu: '#call', kupidunga: '#call',
  person: '#human', human: '#human', agent: '#human', someone: '#human', somebody: '#human', executive: '#human', representative: '#human', manager: '#human',
  staff: '#human', officer: '#human', advisor: '#human', adviser: '#human', insaan: '#human', aadmi: '#human', aal: '#human', operator: '#human',
  speak: '#speak', speaking: '#speak', talk: '#speak', talking: '#speak', pesanum: '#speak', pesunga: '#speak', pesuren: '#speak', baat: '#speak',
  // speech-to-text spellings of the same word
  renu: '#renew', rinew: '#renew', rinue: '#renew', renyu: '#renew', renual: '#renew', renewel: '#renew', rinewal: '#renew',
  whatsap: '#whatsapp', watsap: '#whatsapp', whatsaap: '#whatsapp', vatsap: '#whatsapp', whatapp: '#whatsapp',
  renew: '#renew', renewal: '#renew', renewed: '#renew', renewing: '#renew', pay: '#renew', payment: '#renew', link: '#renew', proceed: '#renew', pannidalam: '#renew',
  already: '#already', elsewhere: '#already', eppove: '#already', yerkanave: '#already', ergenave: '#already',
  sold: '#sold', sell: '#sold', selling: '#sold',
  wrong: '#wrong', galat: '#wrong', thappu: '#wrong', thappana: '#wrong',
  family: '#family', husband: '#family', wife: '#family', son: '#family', daughter: '#family', father: '#family', mother: '#family', brother: '#family',
  sister: '#family', relative: '#family', dad: '#family', mom: '#family', papa: '#family', mummy: '#family', amma: '#family', appa: '#family',
  whatsapp: '#whatsapp', watsapp: '#whatsapp', whatsup: '#whatsapp', sms: '#sms',
  card: '#card', otp: '#card', cvv: '#card', pin: '#card', password: '#card', upi: '#card',
  details: '#details', detail: '#details', information: '#details', info: '#details', think: '#details', brochure: '#details',
  interested: '#interest', interest: '#interest',
  thanks: '#thanks', thank: '#thanks', nandri: '#thanks', shukriya: '#thanks', dhanyavad: '#thanks', dhanyavaad: '#thanks',
  vehicle: '#vehicle', car: '#vehicle', bike: '#vehicle', scooter: '#vehicle', vandi: '#vehicle', gaadi: '#vehicle', gadi: '#vehicle',
  number: '#number', again: '#again',
  // time words keep their own identity (morning and evening must stay apart)
  tomorrow: 'tomorrow', naalaikku: 'tomorrow', nalaikku: 'tomorrow', naalai: 'tomorrow', kal: 'tomorrow', today: 'today', aaj: 'today', indru: 'today', inniki: 'today',
  innaikku: 'today', tonight: 'tonight', morning: 'morning', subah: 'morning', kaalai: 'morning', kalai: 'morning', evening: 'evening', shaam: 'evening',
  saayangalam: 'evening', sayankalam: 'evening', saayankaalam: 'evening', maalai: 'evening', afternoon: 'afternoon', dopahar: 'afternoon', madhiyam: 'afternoon',
  night: 'night', raat: 'night', iravu: 'night',
};

/** native-script words for the same concepts (the customer's own text) */
export const NATIVE_WORDS: Array<[RegExp, string]> = [
  [/^(ஆமா|ஆமாம்|ஆமாங்க|சரி|சரிங்க|ஓகே|ஓக்கே)/u, '#yes'],
  [/^(இல்லை|இல்ல|வேண்டாம்|வேணாம்)/u, '#no'],
  [/^(हाँ|हां|हा|जी|ठीक|अच्छा|ओके)/u, '#yes'],
  [/^(नहीं|नही|ना)$/u, '#no'],
];

/** words that carry no meaning for choosing an intent */
export const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'we', 'us', 'our',
  'it', 'its', 'this', 'that', 'these', 'those', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'and', 'or', 'so', 'do', 'does', 'did', 'done', 'will', 'would',
  'can', 'could', 'shall', 'should', 'may', 'might', 'have', 'has', 'had', 'just', 'please', 'pls', 'plz', 'sir', 'madam', 'maam', 'mam', 'ji', 'ma',
  'he', 'she', 'him', 'her', 'they', 'them', 'there', 'here', 'what', 'which', 'want', 'like', 'need', 'wish', 'let', 'very', 'really', 'actually',
  'um', 'uh', 'umm', 'uhh', 'hmm', 'hm', 'er', 'ah', 'oh', 'well', 'also', 'now', 'then', 'one', 'some', 'any', 'anything', 'something', 'from', 'about',
  'hai', 'hain', 'ho', 'hoon', 'hu', 'main', 'mein', 'me', 'ka', 'ki', 'ke', 'ko', 'se', 'kar', 'karo', 'karna', 'karni', 'do', 'de', 'na', 'to', 'bhi',
  'nga', 'unga', 'enna', 'ennoda', 'en', 'naan', 'nan', 'neenga', 'ithu', 'adhu', 'antha', 'indha', 'la', 'le', 'ah', 'pa', 'ma', 'da', 'konjam',
  'get', 'got', 'give', 'go', 'going', 'come', 'make', 'it', 'if', 'but', 'as', 'by', 'up', 'out', 'into', 'than', 'too', 'still', 'more', 'much', 'raha', 'rahi', 'rahe', 'itself',
  'aur', 'bhi', 'pe', 'par', 'wala', 'wali', 'bhej', 'bhejo', 'bhejiye', 'bhejna', 'rha', 'rhaa', 'rhi', 'rahaa',
  'hello', 'hi', 'hey', 'send', 'sending', 'tell', 'say', 'said', 'know', 'see', 'thing', 'things', 'ok so',
]);

/** fillers that make an utterance "nothing said" when they are all there is */
export const FILLERS = new Set(['um', 'uh', 'umm', 'uhh', 'hmm', 'hm', 'er', 'ah', 'oh', 'hello', 'hi', 'hey', 'aa', 'mm', 'mmm', 'huh']);

export const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  'forty-five': 45, fortyfive: 45,
};

/** Number words plus Hindi and Hinglish ones, for amounts, phone digits and clock times only. The
 * tokenizer must not use these: "do", "sat" and "das" are ordinary words in other sentences. */
export const SPOKEN_NUMBERS: Record<string, number> = {
  ...NUMBER_WORDS,
  shunya: 0, sunya: 0, ek: 1, eka: 1, do: 2, teen: 3, tin: 3, chaar: 4, char: 4, paanch: 5, panch: 5,
  chhe: 6, chhah: 6, che: 6, saat: 7, sat: 7, aath: 8, aat: 8, nau: 9, das: 10, gyarah: 11,
  gyaarah: 11, barah: 12, baarah: 12, terah: 13, chaudah: 14, pandrah: 15, solah: 16, satrah: 17,
  atharah: 18, unnis: 19, bees: 20, bis: 20, ikkis: 21, baees: 22, teis: 23, chaubis: 24, pachis: 25,
  chhabis: 26, sattais: 27, athais: 28, untis: 29, tees: 30, chalis: 40, chaalis: 40, pachaas: 50,
  pachas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90, sau: 100, hazaar: 1000, hajar: 1000,
  lakh: 100000, lac: 100000, crore: 10000000, karod: 10000000, dedh: 1.5, dhai: 2.5,
  शून्य: 0, एक: 1, दो: 2, तीन: 3, चार: 4, पाँच: 5, पांच: 5, छः: 6, छह: 6, सात: 7, आठ: 8, नौ: 9, दस: 10,
  ग्यारह: 11, बारह: 12, तेरह: 13, चौदह: 14, पंद्रह: 15, सोलह: 16, सत्रह: 17, अठारह: 18, उन्नीस: 19,
  बीस: 20, तीस: 30, चालीस: 40, पचास: 50, साठ: 60, सत्तर: 70, अस्सी: 80, नब्बे: 90,
  सौ: 100, हजार: 1000, हज़ार: 1000, लाख: 100000, करोड़: 10000000, डेढ़: 1.5, ढाई: 2.5,
};

export const ORDINALS: Record<string, number> = {
  first: 1, '1st': 1, second: 2, '2nd': 2, third: 3, '3rd': 3, fourth: 4, '4th': 4, fifth: 5, '5th': 5,
  pehla: 1, pehli: 1, pahla: 1, pahli: 1, doosra: 2, dusra: 2, doosri: 2, dusri: 2, teesra: 3, tisra: 3, teesri: 3,
  mudhal: 1, muthal: 1, modhal: 1, mudal: 1, rendavathu: 2, irandavathu: 2, randavathu: 2, moonavathu: 3, munavathu: 3,
};

/** language names, English, transliterated and native, to ISO 639 codes */
export const LANGUAGE_NAMES: Array<[RegExp, string]> = [
  [/\b(english|angrezi|angreji|inglish|ingilish)\b/, 'en'],
  [/\b(hindi|hindhi)\b/, 'hi'], [/(हिंदी|हिन्दी)/u, 'hi'],
  [/\b(tamil|tamizh|thamizh|thamil|tamizhla|tamil-la)\b/, 'ta'], [/தமிழ/u, 'ta'],
  [/\b(telugu|telegu)\b/, 'te'], [/తెలుగు/u, 'te'],
  [/\b(kannada|kanada)\b/, 'kn'], [/ಕನ್ನಡ/u, 'kn'],
  [/\b(malayalam)\b/, 'ml'], [/മലയാളം/u, 'ml'],
  [/\b(marathi)\b/, 'mr'], [/मराठी/u, 'mr'],
  [/\b(bengali|bangla)\b/, 'bn'], [/বাংলা/u, 'bn'],
  [/\b(gujarati)\b/, 'gu'], [/ગુજરાતી/u, 'gu'],
  [/\b(punjabi)\b/, 'pa'], [/ਪੰਜਾਬੀ/u, 'pa'],
  [/\b(odia|oriya)\b/, 'or'], [/ଓଡ଼ିଆ/u, 'or'],
  [/\b(assamese)\b/, 'as'], [/\b(urdu)\b/, 'ur'],
];

export const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
export const WEEKDAY_SHORT: Record<string, string> = { sun: 'sunday', mon: 'monday', tue: 'tuesday', tues: 'tuesday', wed: 'wednesday', thu: 'thursday', thur: 'thursday', thurs: 'thursday', fri: 'friday', sat: 'saturday' };
