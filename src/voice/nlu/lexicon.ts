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
  // Hinglish first: longer phrases that would otherwise be read word by word
  ['main hi hoon', '#yes #speak'], ['haan main hoon', '#yes #speak'], ['ji main hoon', '#yes #speak'], ['ji bol raha', '#yes #speak'], ['ji bol rahi', '#yes #speak'],
  ['rehne do', '#no'], ['rehne dijiye', '#no'], ['rahne do', '#no'], ['sahi nahi', '#no'], ['galat hai', '#no'], ['theek nahi', '#no'],
  ['renew kar liya', '#already #renew'], ['renew karwa liya', '#already #renew'], ['renew ho gaya', '#already #renew'], ['renew ho chuka', '#already #renew'],
  ['ho chuka', '#already'], ['kar chuka', '#already'], ['kar chuki', '#already'], ['karwa liya', '#already'],
  ['renew kar dijiye', '#renew'], ['renew kijiye', '#renew'], ['renew karna hai', '#renew'], ['renew karwa do', '#renew'], ['link bhej do', '#renew'], ['link bhejiye', '#renew'],
  ['kam karo', '#price #discount'], ['kam kar do', '#price #discount'], ['kam kijiye', '#price #discount'], ['kam kar dijiye', '#price #discount'], ['thoda kam', '#price #discount'],
  ['kuch kam', '#price #discount'], ['kam ho sakta', '#price #discount'], ['discount do', '#discount'], ['discount milega', '#discount'],
  ['nahi chahiye', '#no #not #interest'], ['nahi ji', '#no'], ['nahin ji', '#no'], ['zarurat nahi', '#no #not #interest'], ['zaroorat nahi', '#no #not #interest'], ['renew nahi karna', '#not #interest'],
  ['haan haan bilkul nahi', '#no'], ['haan haan, bilkul nahi', '#no'], ['yeah right no way', '#no'],
  ['nahi karna', '#not #interest'], ['mann nahi', '#not #interest'],
  ['time nahi', '#later'], ['abhi busy', '#later'], ['baad mein call', '#later #call'], ['baad me call', '#later #call'], ['call karna', '#later #call'], ['call kar lena', '#later #call'],
  ['call kijiye', '#later #call'], ['call karo', '#later #call'], ['phone karna', '#later #call'],
  ['bahar gaye', '#absent'], ['bahar gayi', '#absent'], ['bahar hain', '#absent'], ['ghar pe nahi', '#absent'], ['ghar par nahi', '#absent'], ['nahi hain abhi', '#absent'],
  ['is naam ka koi nahi', '#wrong'], ['is naam se koi nahi', '#wrong'], ['koi nahi rehta', '#wrong'],
  ['bik gayi', '#sold'], ['bik gaya', '#sold'], ['bech chuka', '#sold'], ['bech chuki', '#sold'], ['bech dali', '#sold'], ['bech dala', '#sold'],
  ['soch ke', '#details'], ['sochta hoon', '#details'], ['sochti hoon', '#details'], ['soch kar', '#details'], ['details bhej', '#details'],
  ['pata nahi', 'not know'], ['maloom nahi', 'not know'], ['malum nahi', 'not know'], ['yaad nahi', 'not know'], ['agle saal', 'next year'], ['agle sal', 'next year'],
  // yes in many forms
  ['no problem', '#yes'], ['no issues', '#yes'], ['no issue', '#yes'], ['not a problem', '#yes'], ['why not', '#yes'], ['no worries', '#yes'],
  ['of course', '#yes'], ['go ahead', '#yes'], ['all right', '#yes'], ['that is right', '#yes'], ['that is correct', '#yes'], ['yes yes', '#yes'],
  // "I have time / I am listening": a yes to "do you have a minute?" (Hinglish and English)
  ['not have time', '#later'], ['not have a minute', '#later'], ['not got time', '#later'], ['time nahi hai', '#later'], ['time nahin hai', '#later'],
  ['abhi time hai', '#yes'], ['time hai', '#yes'], ['have time', '#yes'], ['have a minute', '#yes'], ['got a minute', '#yes'], ['got time', '#yes'],
  ['sun raha', '#yes'], ['sun rahi', '#yes'], ['sun rahe', '#yes'], ['bataiye', '#yes'], ['batao', '#yes'], ['boliye na', '#yes'],
  ['theek hai', '#yes'], ['thik hai', '#yes'], ['sahi hai', '#yes'], ['haan bolo', '#yes'], ['ji bolo', '#yes'], ['ji boliye', '#yes'], ['haan haan', '#yes'], ['haan ji', '#yes'], ['ji haan', '#yes'], ['ha ji', '#yes'], ['sari sari', '#yes'], ['seri seri', '#yes'],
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
  /* bare "ji"/"जी" is yes; "nahi ji" is the phrase #no above (ji alone is not a stopword) */
  sahi: '#yes', bilkul: '#yes', zaroor: '#yes', zarur: '#yes', jarur: '#yes', jaroor: '#yes', batao: '#yes', bataiye: '#yes', chalega: '#yes', ji: '#yes',
  sari: '#yes', seri: '#yes', sariya: '#yes', aama: '#yes', aamaa: '#yes', aam: '#yes', ama: '#yes', amam: '#yes', aamam: '#yes', aamanga: '#yes', confirmed: '#yes',
  no: '#no', nope: '#no', nah: '#no', nahi: '#no', nahin: '#no', nai: '#no', illa: '#no', illai: '#no', venda: '#no', vendam: '#no', vendaam: '#no', venaam: '#no',
  not: '#not', never: '#not', nothing: '#not',
  price: '#price', premium: '#price', cost: '#price', costly: '#price', expensive: '#price', high: '#price', higher: '#price', cheap: '#price', cheaper: '#price',
  cheapest: '#price', lower: '#price', lowest: '#price', less: '#price', reduce: '#price', rate: '#price', amount: '#price', mehenga: '#price', mahenga: '#price',
  mehnga: '#price', zyada: '#price', jyada: '#price', jaada: '#price', adhigam: '#price', athigam: '#price', adhikam: '#price', adhigama: '#price', kammi: '#price',
  afford: '#price', budget: '#price', sasta: '#price', mehengi: '#price', mahengi: '#price', mehnge: '#price',
  discount: '#discount', concession: '#discount', chhoot: '#discount', chhut: '#discount',
  later: '#later', busy: '#later', driving: '#later', drive: '#later', meeting: '#later', baad: '#later', baadmein: '#later', appuram: '#later', apram: '#later',
  aprom: '#later', sometime: '#later', office: '#later', callback: '#later', vyast: '#later',
  call: '#call', calling: '#call', called: '#call', phone: '#call', ring: '#call', koopidunga: '#call', kooppidunga: '#call', koopidu: '#call', kupidunga: '#call',
  person: '#human', human: '#human', agent: '#human', someone: '#human', somebody: '#human', executive: '#human', representative: '#human', manager: '#human',
  staff: '#human', officer: '#human', advisor: '#human', adviser: '#human', insaan: '#human', aadmi: '#human', aal: '#human', operator: '#human',
  speak: '#speak', speaking: '#speak', talk: '#speak', talking: '#speak', pesanum: '#speak', pesunga: '#speak', pesuren: '#speak', baat: '#speak',
  // speech-to-text spellings of the same word
  renu: '#renew', rinew: '#renew', rinue: '#renew', renyu: '#renew', renual: '#renew', renewel: '#renew', rinewal: '#renew',
  whatsap: '#whatsapp', watsap: '#whatsapp', whatsaap: '#whatsapp', vatsap: '#whatsapp', whatapp: '#whatsapp',
  renew: '#renew', renewal: '#renew', renewed: '#renew', renewing: '#renew', pay: '#renew', payment: '#renew', link: '#renew', proceed: '#renew', pannidalam: '#renew',
  already: '#already', alredy: '#already', allready: '#already', elsewhere: '#already', eppove: '#already', yerkanave: '#already', ergenave: '#already',
  interested: '#interest', intrested: '#interest', intrest: '#interest', interest: '#interest',
  sold: '#sold', sell: '#sold', selling: '#sold', bech: '#sold', becha: '#sold', bechi: '#sold', bechdi: '#sold',
  wrong: '#wrong', galat: '#wrong', thappu: '#wrong', thappana: '#wrong',
  family: '#family', husband: '#family', wife: '#family', son: '#family', daughter: '#family', father: '#family', mother: '#family', brother: '#family',
  sister: '#family', relative: '#family', dad: '#family', mom: '#family', papa: '#family', mummy: '#family', amma: '#family', appa: '#family',
  whatsapp: '#whatsapp', watsapp: '#whatsapp', whatsup: '#whatsapp', sms: '#sms', sandesh: '#sms',
  card: '#card', otp: '#card', cvv: '#card', pin: '#card', password: '#card', upi: '#card',
  details: '#details', detail: '#details', information: '#details', info: '#details', think: '#details', brochure: '#details', jaankari: '#details', jankari: '#details',
  ruchi: '#interest', dilchaspi: '#interest',
  thanks: '#thanks', thank: '#thanks', nandri: '#thanks', shukriya: '#thanks', dhanyavad: '#thanks', dhanyavaad: '#thanks',
  vehicle: '#vehicle', car: '#vehicle', bike: '#vehicle', scooter: '#vehicle', vandi: '#vehicle', gaadi: '#vehicle', gadi: '#vehicle',
  number: '#number', again: '#again',
  // what the questions in the middle of the call are about (so an example "What is IDV?" and "IDV kya hai" meet)
  idv: '#idv', ncb: '#ncb', bonus: '#ncb', claim: '#claim', fraud: '#fraud', scam: '#fraud', spam: '#fraud', fake: '#fraud', farzi: '#fraud', genuine: '#fraud',
  dhokha: '#fraud', coverage: '#cover', comprehensive: '#cover', zerodep: '#addon', roadside: '#addon', addon: '#addon', addons: '#addon',
  documents: '#docs', document: '#docs', papers: '#docs', kagaz: '#docs', emi: '#emi', installment: '#emi', kisht: '#emi', lapse: '#lapse', inspection: '#lapse',
  dealer: '#dealer', showroom: '#dealer', salary: '#salary', tankhwah: '#salary',
  // time words keep their own identity (morning and evening must stay apart)
  parso: 'day_after', parson: 'day_after',
  tomorrow: 'tomorrow', naalaikku: 'tomorrow', nalaikku: 'tomorrow', naalai: 'tomorrow', kal: 'tomorrow', today: 'today', aaj: 'today', indru: 'today', inniki: 'today',
  innaikku: 'today', tonight: 'tonight', morning: 'morning', subah: 'morning', kaalai: 'morning', kalai: 'morning', evening: 'evening', shaam: 'evening',
  saayangalam: 'evening', sayankalam: 'evening', saayankaalam: 'evening', maalai: 'evening', afternoon: 'afternoon', dopahar: 'afternoon', madhiyam: 'afternoon',
  night: 'night', raat: 'night', iravu: 'night', sham: 'evening',
};

/** native-script words for the same concepts (the customer's own text) */
export const NATIVE_WORDS: Array<[RegExp, string]> = [
  [/^(ஆமா|ஆமாம்|ஆமாங்க|சரி|சரிங்க|ஓகே|ஓக்கே)/u, '#yes'],
  [/^(இல்லை|இல்ல|வேண்டாம்|வேணாம்)/u, '#no'],
  [/^(சொல்லுங்க|சொல்லு|சொல்லுங்கள்)/u, '#yes'], [/^(ரினியூ|ரின்யூ|ரெனியூ|புதுப்பி)/u, '#renew'], [/^(வாட்ஸ்அப்|வாட்ஸப்|வாட்ஸ்ஆப்)/u, '#whatsapp'],
  [/^(வீட்டில்|வீட்ல|வெளியே|வெளியில)/u, '#absent'], [/^(எஸ்எம்எஸ்|மெசேஜ்)/u, '#sms'],
  /* जी alone is an honorific ("नहीं जी"), not a yes — हाँ जी / जी हाँ are phrases after romanization */
  [/^(हाँ|हां|हा|ठीक|अच्छा|ओके)/u, '#yes'],
  [/^(नहीं|नही|ना)$/u, '#no'],
];

/** words that carry no meaning for choosing an intent */
export const STOPWORDS = new Set([
  'a', 'an', 'the', 'is', 'am', 'are', 'was', 'were', 'be', 'been', 'being', 'i', 'me', 'my', 'mine', 'myself', 'you', 'your', 'yours', 'we', 'us', 'our',
  'it', 'its', 'this', 'that', 'these', 'those', 'to', 'of', 'in', 'on', 'at', 'for', 'with', 'and', 'or', 'so', 'do', 'does', 'did', 'done', 'will', 'would',
  'can', 'could', 'shall', 'should', 'may', 'might', 'have', 'has', 'had', 'just', 'please', 'pls', 'plz', 'sir', 'madam', 'maam', 'mam', 'ma',
  'he', 'she', 'him', 'her', 'they', 'them', 'there', 'here', 'what', 'which', 'want', 'like', 'need', 'wish', 'let', 'very', 'really', 'actually',
  'um', 'uh', 'umm', 'uhh', 'hmm', 'hm', 'er', 'ah', 'oh', 'well', 'also', 'now', 'then', 'one', 'some', 'any', 'anything', 'something', 'from', 'about',
  'hai', 'hain', 'ho', 'hoon', 'hu', 'main', 'mein', 'me', 'ka', 'ki', 'ke', 'ko', 'se', 'kar', 'karo', 'karna', 'karni', 'do', 'de', 'na', 'to', 'bhi',
  'nga', 'unga', 'enna', 'ennoda', 'en', 'naan', 'nan', 'neenga', 'ithu', 'adhu', 'antha', 'indha', 'la', 'le', 'ah', 'pa', 'ma', 'da', 'konjam',
  'get', 'got', 'give', 'go', 'going', 'come', 'make', 'it', 'if', 'but', 'as', 'by', 'up', 'out', 'into', 'than', 'too', 'still', 'more', 'much', 'raha', 'rahi', 'rahe', 'itself',
  'aur', 'bhi', 'pe', 'par', 'wala', 'wali', 'bhej', 'bhejo', 'bhejiye', 'bhejna', 'rha', 'rhaa', 'rhi', 'rahaa',
  'hello', 'hi', 'hey', 'send', 'sending', 'tell', 'say', 'said', 'know', 'see', 'thing', 'things', 'ok so',
  // Hinglish words that carry no meaning for choosing an intent ("bhej do" is "send", which is a stopword too)
  'bhej', 'bhejo', 'bhejiye', 'bhejna', 'bhejdo', 'bhejdijiye', 'dijiye', 'kijiye', 'karein', 'kariye', 'kare', 'karen', 'karenge', 'karunga', 'karungi',
  'liya', 'liye', 'lijiye', 'diya', 'di', 'dena', 'dedo', 'gaya', 'gayi', 'gaye', 'tha', 'thi', 'the', 'pe', 'par', 'yeh', 'ye', 'woh', 'wo', 'aap', 'aapko',
  'aapka', 'aapki', 'mujhe', 'mujhko', 'mera', 'meri', 'mere', 'humko', 'hum', 'abhi', 'toh', 'aur', 'kuch', 'yaar', 'bhai', 'hoga', 'hogi', 'wala', 'wali',
  'wale', 'naa', 'unki', 'unka', 'unke', 'iska', 'uska', 'isko', 'usko', 'ab', 'bas', 'zara', 'jara', 'jaldi',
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
  chhe: 6, chhah: 6, chah: 6, che: 6, saat: 7, sat: 7, aath: 8, aat: 8, nau: 9, das: 10, gyarah: 11,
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
  [/\b(hinglish|hindi english|hindi-english|hing)\b/, 'hg'],
  [/\b(english|angrezi|angreji|inglish|ingilish)\b/, 'en'], [/(इंग्लिश|अंग्रेज़ी|अंग्रेजी)/u, 'en'],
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

/* Hindi in Devanagari, word by word, to the Roman spelling the words above use: a Hindi reply then goes through
   the same phrases and words as Hinglish ("कल शाम चार बजे" -> "kal shaam char baje"). Only words a renewal call
   needs; anything else stays as it was and is read by NATIVE_WORDS or not at all. Keys are compared without the
   nukta and with chandrabindu read as anusvara, so "ज़्यादा" and "ज्यादा", "हाँ" and "हां" are the same. */
export const DEVANAGARI_WORDS: Record<string, string> = {
  'हाँ': 'haan', 'हा': 'haan', 'हाँजी': 'haanji', 'जी': 'ji', 'जीहाँ': 'ji haan', 'ठीक': 'theek', 'है': 'hai', 'हैं': 'hain', 'था': 'tha', 'थी': 'thi',
  'नहीं': 'nahi', 'नही': 'nahi', 'ना': 'na', 'न': 'na', 'मैं': 'main', 'में': 'mein', 'मे': 'mein', 'ही': 'hi', 'हूँ': 'hoon', 'हू': 'hoon', 'हु': 'hoon',
  'बोल': 'bol', 'रहा': 'raha', 'रही': 'rahi', 'रहे': 'rahe', 'बोलिए': 'boliye', 'बोलिये': 'boliye', 'बोलो': 'bolo', 'बताइए': 'bataiye', 'बताइये': 'bataiye',
  'बताओ': 'batao', 'अच्छा': 'acha', 'ओके': 'ok', 'ओक': 'ok', 'सही': 'sahi', 'बिल्कुल': 'bilkul', 'बिलकुल': 'bilkul', 'जरूर': 'zaroor', 'चलेगा': 'chalega',
  'रिन्यू': 'renew', 'रीन्यू': 'renew', 'रिन्युअल': 'renewal', 'रिन्यूअल': 'renewal', 'नवीनीकरण': 'renewal', 'पॉलिसी': 'policy', 'पालिसी': 'policy',
  'कर': 'kar', 'करो': 'karo', 'करें': 'karein', 'करे': 'kare', 'करना': 'karna', 'करनी': 'karni', 'कीजिए': 'kijiye', 'कीजिये': 'kijiye', 'करिए': 'kariye',
  'दो': 'do', 'दीजिए': 'dijiye', 'दीजिये': 'dijiye', 'दे': 'de', 'दें': 'de', 'दी': 'di', 'दिया': 'diya', 'लिया': 'liya', 'ली': 'li', 'लिए': 'liye',
  'व्हाट्सएप': 'whatsapp', 'व्हाट्सऐप': 'whatsapp', 'वॉट्सऐप': 'whatsapp', 'वाट्सएप': 'whatsapp', 'व्हाट्सअप': 'whatsapp', 'वॉट्सएप': 'whatsapp', 'वाट्सअप': 'whatsapp',
  'पर': 'par', 'पे': 'pe', 'भेज': 'bhej', 'भेजो': 'bhejo', 'भेजिए': 'bhejiye', 'भेजिये': 'bhejiye', 'भेजना': 'bhejna',
  'एसएमएस': 'sms', 'मैसेज': 'message', 'संदेश': 'sandesh', 'लिंक': 'link', 'टेक्स्ट': 'text',
  'महंगा': 'mehenga', 'मंहगा': 'mehenga', 'महंगी': 'mehengi', 'ज्यादा': 'zyada', 'बहुत': 'bahut', 'कम': 'kam', 'सस्ता': 'sasta', 'सस्ती': 'sasta',
  'डिस्काउंट': 'discount', 'छूट': 'chhoot', 'प्रीमियम': 'premium', 'कीमत': 'price', 'दाम': 'price', 'थोड़ा': 'thoda', 'थोड़ी': 'thodi', 'कुछ': 'kuch',
  'बाद': 'baad', 'अभी': 'abhi', 'कल': 'kal', 'आज': 'aaj', 'परसों': 'parso', 'सुबह': 'subah', 'शाम': 'shaam', 'दोपहर': 'dopahar', 'रात': 'raat', 'बजे': 'baje',
  'साढ़े': 'saadhe', 'सवा': 'sawa', 'बिज़ी': 'busy', 'बिजी': 'busy', 'व्यस्त': 'vyast', 'मीटिंग': 'meeting', 'गाड़ी': 'gaadi', 'चला': 'chala',
  'कॉल': 'call', 'काल': 'call', 'फोन': 'phone', 'मत': 'mat', 'दोबारा': 'dobara', 'फिर': 'phir', 'से': 'se', 'को': 'ko', 'का': 'ka', 'की': 'ki', 'के': 'ke',
  'किसी': 'kisi', 'इंसान': 'insaan', 'आदमी': 'aadmi', 'व्यक्ति': 'person', 'एजेंट': 'agent', 'मैनेजर': 'manager', 'बात': 'baat', 'कराओ': 'karao', 'कराइए': 'karaiye',
  'करवाओ': 'karwao', 'करवाइए': 'karwaiye', 'करवा': 'karwa', 'करा': 'kara',
  'मुझे': 'mujhe', 'मुझको': 'mujhko', 'मेरा': 'mera', 'मेरी': 'meri', 'मेरे': 'mere', 'आप': 'aap', 'आपको': 'aapko', 'मैंने': 'maine', 'हमने': 'humne',
  'पहले': 'pehle', 'चुका': 'chuka', 'चुकी': 'chuki', 'गया': 'gaya', 'गई': 'gayi', 'गयी': 'gayi', 'हो': 'ho',
  'बेच': 'bech', 'बेचा': 'becha', 'बेची': 'bechi', 'बिक': 'bik', 'वाहन': 'vehicle', 'कार': 'car', 'बाइक': 'bike', 'स्कूटर': 'scooter',
  'इंटरेस्ट': 'interest', 'इंट्रेस्ट': 'interest', 'रुचि': 'ruchi', 'दिलचस्पी': 'dilchaspi', 'चाहिए': 'chahiye', 'चाहिये': 'chahiye', 'जरूरत': 'zarurat',
  'नंबर': 'number', 'गलत': 'galat', 'घर': 'ghar', 'वो': 'woh', 'वह': 'woh', 'बाहर': 'bahar', 'पत्नी': 'wife', 'पति': 'husband', 'बेटा': 'son', 'बेटी': 'daughter',
  'पहला': 'pehla', 'पहली': 'pehli', 'दूसरा': 'doosra', 'दूसरी': 'doosri', 'दुसरा': 'doosra', 'वाला': 'wala', 'वाली': 'wali', 'कंपनी': 'company',
  'डिटेल्स': 'details', 'डिटेल': 'details', 'जानकारी': 'jaankari', 'सोच': 'soch', 'सोचता': 'sochta', 'सोचती': 'sochti', 'पता': 'pata', 'मालूम': 'maloom',
  'अगले': 'agle', 'साल': 'saal', 'धन्यवाद': 'dhanyavad', 'शुक्रिया': 'shukriya', 'हिंदी': 'hindi', 'हिन्दी': 'hindi', 'अंग्रेजी': 'english', 'इंग्लिश': 'english',
  'एक': 'ek', 'तीन': 'teen', 'चार': 'char', 'पांच': 'paanch', 'छह': 'chhe', 'छः': 'chhe', 'सात': 'saat', 'आठ': 'aath', 'नौ': 'nau', 'दस': 'das',
  'ग्यारह': 'gyarah', 'बारह': 'barah', 'लेकिन': 'lekin', 'मगर': 'magar', 'पर्सन': 'person', 'रोबोट': 'robot', 'मशीन': 'machine', 'कौन': 'kaun', 'ओटीपी': 'otp', 'कार्ड': 'card',
  // questions in the middle of the call (FAQs) and soft objections
  'कहाँ': 'kahan', 'कहा': 'kaha', 'किधर': 'kidhar', 'मिला': 'mila', 'मिली': 'mili', 'मिल': 'mil', 'किसने': 'kisne', 'कैसे': 'kaise', 'क्यों': 'kyun', 'क्यूं': 'kyun',
  'क्या': 'kya', 'कितना': 'kitna', 'कितनी': 'kitni', 'कितने': 'kitne', 'कब': 'kab', 'तक': 'tak', 'कौनसी': 'kaunsi', 'कौनसा': 'kaunsa', 'किस': 'kis', 'नाम': 'naam',
  'धोखा': 'dhokha', 'धोखाधड़ी': 'dhokhadhadi', 'फ्रॉड': 'fraud', 'फ्रोड': 'fraud', 'फर्जी': 'farzi', 'ठगी': 'thagi', 'नकली': 'nakli', 'असली': 'asli', 'भरोसा': 'bharosa',
  'यकीन': 'yakeen', 'विश्वास': 'vishwas', 'स्पैम': 'spam', 'फेक': 'fake', 'जेनुइन': 'genuine',
  'आईडीवी': 'idv', 'वैल्यू': 'value', 'मार्केट': 'market', 'एनसीबी': 'ncb', 'बोनस': 'bonus', 'क्लेम': 'claim', 'नो': 'no',
  'कवर': 'cover', 'कवरेज': 'coverage', 'कॉम्प्रिहेंसिव': 'comprehensive', 'कंप्रिहेंसिव': 'comprehensive', 'थर्ड': 'third', 'पार्टी': 'party', 'ओन': 'own', 'डैमेज': 'damage',
  'ज़ीरो': 'zero', 'जीरो': 'zero', 'डेप': 'dep', 'डेप्रिसिएशन': 'depreciation', 'रोडसाइड': 'roadside', 'ऐड': 'add', 'एड': 'add', 'ऑन': 'on', 'इंजन': 'engine', 'प्रोटेक्ट': 'protect',
  'पेमेंट': 'payment', 'भुगतान': 'bhugtan', 'यूपीआई': 'upi', 'ईएमआई': 'emi', 'किस्त': 'kisht', 'किश्त': 'kisht', 'किस्तों': 'kishton', 'नेट': 'net', 'बैंकिंग': 'banking',
  'कैश': 'cash', 'नकद': 'cash', 'चेक': 'cheque', 'पेटीएम': 'paytm', 'फोनपे': 'phonepe', 'गूगल': 'google',
  'डॉक्यूमेंट': 'document', 'डॉक्यूमेंट्स': 'documents', 'डाक्यूमेंट': 'document', 'कागज': 'kagaz', 'कागजात': 'kagzat', 'दस्तावेज': 'dastavez', 'आरसी': 'rc', 'लाइसेंस': 'license',
  'अपलोड': 'upload', 'सुरक्षित': 'surakshit', 'सेफ': 'safe', 'एक्सपायर': 'expire', 'एक्सपायरी': 'expiry', 'तारीख': 'tarikh', 'डेट': 'date', 'लास्ट': 'last', 'ड्यू': 'due',
  'खत्म': 'khatam', 'निकल': 'nikal', 'लैप्स': 'lapse', 'इंस्पेक्शन': 'inspection', 'अगर': 'agar', 'तो': 'to', 'होगा': 'hoga', 'होता': 'hota', 'हुआ': 'hua', 'हुई': 'hui',
  'मिस': 'miss', 'लेट': 'late', 'देर': 'der', 'बदल': 'badal', 'बदलना': 'badalna', 'बदलनी': 'badalni', 'चेंज': 'change', 'शिफ्ट': 'shift', 'और': 'aur', 'इंश्योरेंस': 'insurance', 'बीमा': 'bima',
  'सोचना': 'sochna', 'सोचूंगा': 'sochunga', 'सोचूंगी': 'sochungi', 'सोचकर': 'sochkar', 'सोचके': 'sochke', 'सोचेंगे': 'sochenge', 'देखता': 'dekhta', 'देखती': 'dekhti',
  'देखते': 'dekhte', 'देखेंगे': 'dekhenge', 'देखूंगा': 'dekhunga', 'देख': 'dekh', 'बताता': 'batata', 'बताती': 'batati', 'बताऊंगा': 'bataunga', 'बताऊंगी': 'bataungi', 'बता': 'bata',
  'दूंगा': 'dunga', 'दूंगी': 'dungi', 'देंगे': 'denge', 'पूछ': 'puchh', 'पूछना': 'puchhna', 'पूछकर': 'puchhkar', 'पूछके': 'puchhke', 'पूछूंगा': 'puchhunga', 'पूछूंगी': 'puchhungi',
  'बेटे': 'bete', 'घरवालों': 'gharwalon', 'घरवाले': 'gharwale', 'परिवार': 'family', 'पापा': 'papa', 'मम्मी': 'mummy', 'भाई': 'bhai', 'हसबैंड': 'husband', 'वाइफ': 'wife',
  'सैलरी': 'salary', 'तनख्वाह': 'tankhwah', 'वेतन': 'vetan', 'पैसे': 'paise', 'पैसा': 'paisa', 'महीने': 'mahine', 'महीना': 'mahina', 'हफ्ते': 'hafte', 'हफ्ता': 'hafta', 'अगला': 'agla',
  'डीलर': 'dealer', 'शोरूम': 'showroom', 'अपना': 'apna', 'अपने': 'apne', 'अपनी': 'apni', 'हमारा': 'hamara', 'संभालता': 'sambhalta', 'संभालते': 'sambhalte',
  'पिछले': 'pichle', 'पिछली': 'pichli', 'बार': 'baar', 'बढ़': 'badh', 'बढ़ा': 'badha', 'बढ़ी': 'badhi', 'इतना': 'itna', 'इतनी': 'itni',
  'लंच': 'lunch', 'खाने': 'khane', 'खाना': 'khana', 'ऑफिस': 'office', 'दफ्तर': 'office', 'काम': 'kaam', 'वीकेंड': 'weekend', 'ढाई': 'dhai', 'डेढ़': 'dedh', 'पौने': 'paune',
  'सोमवार': 'monday', 'मंगलवार': 'tuesday', 'बुधवार': 'wednesday', 'गुरुवार': 'thursday', 'बृहस्पतिवार': 'thursday', 'शुक्रवार': 'friday', 'शनिवार': 'saturday', 'रविवार': 'sunday', 'इतवार': 'sunday',
  'संडे': 'sunday', 'मंडे': 'monday', 'सैटरडे': 'saturday', 'फ्राइडे': 'friday', 'घंटे': 'ghante', 'घंटा': 'ghanta', 'आधे': 'aadhe', 'मिनट': 'minute', 'आस': 'aas', 'पास': 'paas',
  'इस': 'is', 'कोई': 'koi', 'यहाँ': 'yahan', 'रहता': 'rehta', 'रहती': 'rehti', 'जानता': 'jaanta', 'जानती': 'jaanti', 'उनकी': 'unki', 'उनका': 'unka', 'उनके': 'unke', 'सो': 'so',
  'गए': 'gaye', 'गये': 'gaye', 'सकता': 'sakta', 'सकती': 'sakti', 'सकते': 'sakte', 'खुद': 'khud', 'लूंगा': 'lunga', 'लूंगी': 'lungi', 'करूंगा': 'karunga', 'करूंगी': 'karungi',
  'लेंगे': 'lenge', 'ऑनलाइन': 'online', 'ले': 'le', 'लेना': 'lena', 'हटा': 'hata', 'हटाओ': 'hatao', 'हटाइए': 'hataiye', 'परेशान': 'pareshan', 'बंद': 'band', 'कभी': 'kabhi',
  'दुबारा': 'dobara', 'चलो': 'chalo', 'चलिए': 'chaliye', 'रखो': 'rakho', 'रखिए': 'rakhiye', 'वही': 'wahi', 'सेम': 'same', 'जाएगा': 'jayega', 'जायेगा': 'jayega', 'जाएगी': 'jayegi',
  'कट': 'kat', 'कटेगा': 'katega', 'किया': 'kiya', 'कराया': 'karaya', 'करवाया': 'karwaya', 'करवाना': 'karwana', 'आपके': 'aapke', 'आपने': 'aapne', 'आपका': 'aapka',
  'सुन': 'sun', 'सुनिए': 'suniye', 'कहिए': 'kahiye', 'टाइम': 'time', 'फ्री': 'free', 'ड्राइव': 'drive', 'ट्रेन': 'train',
  'इंटरेस्टेड': 'interested', 'ज़रूरत': 'zarurat', 'ईमेल': 'email', 'मेल': 'mail', 'शेयर': 'share', 'कोटेशन': 'quotation', 'कोट': 'quote', 'ऑप्शन': 'option', 'ऑप्शंस': 'options',
  'साफ': 'saaf', 'सी': 'si', 'सा': 'sa', 'चोरी': 'chori', 'स्क्रैप': 'scrap', 'ट्रांसफर': 'transfer', 'वाले': 'wale', 'एडवाइजर': 'advisor', 'सलाह': 'salah', 'आएगी': 'aayegi', 'आएंगे': 'aayenge', 'आने': 'aane',
  // repair: "आप सुन नहीं रही", "एक मिनट रुको", "फिर से बोलिए", "समझ नहीं आया", "धीरे बोलिए", "आवाज़ आ रही है?"
  'सुनो': 'suno', 'सुनिये': 'suniye', 'सुनिएगा': 'suniyega', 'सुनती': 'sunti', 'सुनते': 'sunte', 'सुनता': 'sunta', 'सुना': 'suna', 'सुनी': 'suni', 'सुनाई': 'sunai',
  'सुनना': 'sunna', 'सुनाओ': 'sunao', 'सुनाइए': 'sunaiye', 'लो': 'lo', 'लीजिए': 'lijiye', 'लीजिये': 'lijiye',
  'रुको': 'ruko', 'रुकिए': 'rukiye', 'रुकिये': 'rukiye', 'रुक': 'ruk', 'जाओ': 'jao', 'जाइए': 'jaiye', 'जाइये': 'jaiye', 'जरा': 'zara', 'ज़रा': 'zara', 'पल': 'pal',
  'समझ': 'samajh', 'समझा': 'samjha', 'समझी': 'samjhi', 'समझे': 'samjhe', 'समझाइए': 'samjhaiye', 'समझाओ': 'samjhao', 'आया': 'aaya', 'आ': 'aa', 'आता': 'aata', 'आती': 'aati',
  'मतलब': 'matlab', 'धीरे': 'dheere', 'धीमे': 'dheeme', 'आराम': 'aaram', 'आहिस्ता': 'aahista', 'आवाज': 'awaaz', 'आवाज़': 'awaaz', 'वहाँ': 'wahan', 'वहां': 'wahan',
  'बोला': 'bola', 'बोली': 'boli', 'बोले': 'bole', 'बोलना': 'bolna', 'बोलने': 'bolne', 'बोलती': 'bolti', 'बोलते': 'bolte', 'कह': 'keh', 'कहो': 'kaho', 'बताया': 'bataya',
  'चुप': 'chup', 'रहो': 'raho', 'रहिए': 'rahiye', 'रहिये': 'rahiye', 'बीच': 'beech', 'पहुंच': 'pahunch', 'बताना': 'batana', 'मैने': 'maine', 'तुम': 'tum', 'तुमने': 'tumne',
  'क्यूँ': 'kyun', 'गयीं': 'gayi', 'गईं': 'gayi', 'चली': 'chali', 'लगातार': 'lagatar', 'सिर्फ': 'sirf', 'अरे': 'arre',
};

/* English words as Google's hi-IN recogniser writes them in Devanagari when a customer speaks English on a Hindi or
   Hinglish call ("यस प्लीज़ रिन्यू इट"). Read as the English words before understanding, and an answer made only of
   these is English for following the customer's language. Words that are also everyday Hindi ("दो" two/give,
   "से" from, "पे" on, "या" or, "ही", "कम" less, "हर" every, "मे" in) are left out, so a Hindi answer is never taken for English. Spellings with and
   without the nukta, and with chandrabindu or anusvara, all match (see normalize.ts). */
export const DEVANAGARI_ENGLISH: Record<string, string> = {
  // yes, no, politeness
  'यस': 'yes', 'येस': 'yes', 'येह': 'yeah', 'यप': 'yep', 'नो': 'no', 'नोप': 'nope', 'नॉट': 'not', 'नोट': 'not',
  'ओके': 'ok', 'ओक': 'ok', 'ओकै': 'okay', 'ओकाय': 'okay', 'ओकेय': 'okay', 'श्योर': 'sure', 'फाइन': 'fine', 'फ़ाइन': 'fine',
  'राइट': 'right', 'करेक्ट': 'correct', 'कॅरेक्ट': 'correct', 'करैक्ट': 'correct', 'प्लीज़': 'please', 'प्लीज': 'please', 'प्लिज': 'please',
  'थैंक': 'thank', 'थैंक्स': 'thanks', 'थेंक': 'thank', 'थेंक्स': 'thanks', 'थैंक्यू': 'thank you', 'सॉरी': 'sorry', 'सोरी': 'sorry',
  'हेलो': 'hello', 'हैलो': 'hello', 'हल्लो': 'hello', 'हाय': 'hi', 'गुड': 'good', 'ग्रेट': 'great', 'वेल': 'well', 'बैड': 'bad',
  // pronouns and small words
  'आई': 'i', 'आय': 'i', 'मी': 'me', 'माय': 'my', 'माइ': 'my', 'यू': 'you', 'यूअर': 'your', 'योर': 'your', 'वी': 'we', 'अस': 'us', 'आवर': 'our',
  'शी': 'she', 'हिम': 'him', 'हिज़': 'his', 'देय': 'they', 'देम': 'them', 'इट': 'it', 'इट्स': 'its', 'दिस': 'this',
  'दैट': 'that', 'देट': 'that', 'देयर': 'there', 'हियर': 'here', 'व्हाट': 'what', 'वॉट': 'what', 'व्हेन': 'when', 'वेन': 'when',
  'व्हेयर': 'where', 'वाय': 'why', 'व्हाय': 'why', 'हाउ': 'how', 'व्हिच': 'which',
  'द': 'the', 'एंड': 'and', 'ऑर': 'or', 'बट': 'but', 'इफ़': 'if', 'इफ': 'if', 'ऑफ': 'of', 'ऑफ़': 'of', 'टू': 'to', 'ऑन': 'on', 'एट': 'at',
  'फॉर': 'for', 'फ़ॉर': 'for', 'विथ': 'with', 'फ्रॉम': 'from', 'बाय': 'by', 'अबाउट': 'about', 'आफ्टर': 'after', 'बिफोर': 'before', 'बिफ़ोर': 'before',
  // verbs
  'इज़': 'is', 'इज': 'is', 'एम': 'am', 'ऐम': 'am', 'आर': 'are', 'वॉज़': 'was', 'वाज़': 'was', 'बी': 'be', 'डू': 'do', 'डज़': 'does', 'डिड': 'did',
  'डोंट': 'dont', 'डोन्ट': 'dont', 'हैव': 'have', 'हेव': 'have', 'हैज़': 'has', 'हैड': 'had', 'विल': 'will', 'वुड': 'would', 'कैन': 'can', 'केन': 'can',
  'कुड': 'could', 'शुड': 'should', 'शैल': 'shall', 'कांट': 'cant', 'कान्ट': 'cant', 'वोंट': 'wont', 'आयम': 'im', 'आईएम': 'im',
  'स्पीकिंग': 'speaking', 'स्पीक': 'speak', 'टॉक': 'talk', 'टॉकिंग': 'talking', 'टेल': 'tell', 'गो': 'go', 'गोइंग': 'going',
  'अहेड': 'ahead', 'कॉल': 'call', 'कालिंग': 'calling', 'कॉलिंग': 'calling', 'बैक': 'back', 'लेटर': 'later', 'नाउ': 'now',
  'सेंड': 'send', 'सेन्ड': 'send', 'सेंट': 'sent', 'वांट': 'want', 'वॉन्ट': 'want', 'नीड': 'need', 'लाइक': 'like',   'थिंक': 'think', 'गेट': 'get', 'गिव': 'give', 'टेक': 'take', 'मेक': 'make', 'लेट्स': 'lets', 'यूज़': 'use', 'सी': 'see',
  'चेक': 'check', 'हेल्प': 'help', 'स्टॉप': 'stop', 'सेल': 'sell', 'सोल्ड': 'sold', 'रिन्यूड': 'renewed', 'कनेक्ट': 'connect',
  // time
  'टाइम': 'time', 'टाईम': 'time', 'टुडे': 'today', 'टुमॉरो': 'tomorrow', 'टुमारो': 'tomorrow', 'टुमोरो': 'tomorrow', 'टुनाइट': 'tonight',
  'मॉर्निंग': 'morning', 'मोर्निंग': 'morning', 'इवनिंग': 'evening', 'ईवनिंग': 'evening', 'आफ्टरनून': 'afternoon', 'नाइट': 'night',
  'वीक': 'week', 'नेक्स्ट': 'next', 'मिनट': 'minute', 'मिनिट': 'minute', 'मोमेंट': 'moment', 'बिज़ी': 'busy', 'बिजी': 'busy',
  'ड्राइविंग': 'driving', 'मीटिंग': 'meeting', 'वन': 'one', 'थ्री': 'three', 'फोर': 'four', 'फाइव': 'five', 'सिक्स': 'six', 'सेवन': 'seven',
  'नाइन': 'nine', 'टेन': 'ten', 'इलेवन': 'eleven', 'ट्वेल्व': 'twelve', 'पीएम': 'pm', 'एएम': 'am', 'ओक्लॉक': 'oclock',
  // the renewal
  'रिन्यू': 'renew', 'रीन्यू': 'renew', 'रिन्यूअल': 'renewal', 'रिन्युअल': 'renewal', 'पॉलिसी': 'policy', 'पालिसी': 'policy', 'प्रीमियम': 'premium',
  'प्राइस': 'price', 'प्राईस': 'price', 'कॉस्ट': 'cost', 'कॉस्टली': 'costly', 'कोस्टली': 'costly', 'एक्सपेंसिव': 'expensive', 'चीप': 'cheap',
  'चीपर': 'cheaper', 'हाई': 'high', 'मच': 'much', 'वेरी': 'very', 'लेस': 'less', 'मोर': 'more', 'डिस्काउंट': 'discount',
  'ऑफर': 'offer', 'ऑफ़र': 'offer', 'लिंक': 'link', 'पेमेंट': 'payment', 'मैसेज': 'message', 'मेसेज': 'message', 'टेक्स्ट': 'text',
  'व्हाट्सएप': 'whatsapp', 'व्हाट्सऐप': 'whatsapp', 'वॉट्सऐप': 'whatsapp', 'वाट्सएप': 'whatsapp', 'व्हाट्सअप': 'whatsapp', 'वॉट्सएप': 'whatsapp',
  'एसएमएस': 'sms', 'ईमेल': 'email', 'डिटेल्स': 'details', 'डिटेल': 'details', 'कोट': 'quote', 'ऑप्शन': 'option', 'ऑपशन': 'option',
  'फर्स्ट': 'first', 'फ़र्स्ट': 'first', 'सेकंड': 'second', 'सेकेंड': 'second', 'इंटरेस्टेड': 'interested', 'इंट्रेस्टेड': 'interested',
  'इंटरेस्ट': 'interest', 'ऑलरेडी': 'already', 'ऑलरेडि': 'already', 'एल्सव्हेयर': 'elsewhere', 'कंपनी': 'company', 'कार': 'car', 'बाइक': 'bike',
  'व्हीकल': 'vehicle', 'नंबर': 'number', 'रॉन्ग': 'wrong', 'रोंग': 'wrong', 'पर्सन': 'person', 'ह्यूमन': 'human', 'समवन': 'someone',
  'एजेंट': 'agent', 'रियल': 'real', 'रोबोट': 'robot', 'मशीन': 'machine', 'नेवर': 'never', 'अगेन': 'again', 'एनी': 'any', 'एनीमोर': 'anymore',
  'जस्ट': 'just', 'ओनली': 'only', 'ऑल्सो': 'also', 'इंश्योरेंस': 'insurance', 'इन्शुरन्स': 'insurance', 'क्लेम': 'claim', 'कार्ड': 'card',
  'बैंक': 'bank', 'ओटीपी': 'otp', 'इंग्लिश': 'english', 'हिंदी': 'hindi', 'हिन्दी': 'hindi', 'लैंग्वेज': 'language', 'स्किप': 'skip',
  // repair and small talk ("व्हाय वेयर यू नॉट लिसनिंग टू में", "वेट अ मिनट", "कैन यू हियर मी", "सो टेल मी व्हाट इस द मैटर")
  'लिसन': 'listen', 'लिसनिंग': 'listening', 'लिसिनिंग': 'listening', 'लिशनिंग': 'listening', 'लिस्निंग': 'listening', 'लिसेन': 'listen',
  'वेयर': 'were', 'वेट': 'wait', 'वेइट': 'wait', 'होल्ड': 'hold', 'हैंग': 'hang', 'रिपीट': 'repeat', 'पार्डन': 'pardon',
  'स्लो': 'slow', 'स्लोली': 'slowly', 'स्लोवली': 'slowly', 'फास्ट': 'fast', 'डाउन': 'down', 'अंडरस्टैंड': 'understand', 'अंडरस्टेंड': 'understand',
  'अंडरस्टूड': 'understood', 'मीन': 'mean', 'मीनिंग': 'meaning', 'कन्फ्यूज्ड': 'confused', 'कंफ्यूज्ड': 'confused', 'कन्फ्यूज़': 'confuse', 'कंफ्यूज': 'confuse',
  'हियरिंग': 'hearing', 'मैटर': 'matter', 'प्रॉब्लम': 'problem', 'प्रोब्लम': 'problem', 'लाइन': 'line', 'वॉइस': 'voice', 'वॉयस': 'voice', 'क्लियर': 'clear',
  'ऑडिबल': 'audible', 'एक्सक्यूज़': 'excuse', 'एक्सक्यूज': 'excuse', 'इंटरप्ट': 'interrupt', 'फिनिश': 'finish', 'स्टिल': 'still', 'ईवन': 'even',
  'रियली': 'really', 'एक्सप्लेन': 'explain', 'सेड': 'said', 'टोल्ड': 'told', 'सेकंड्स': 'seconds', 'मिनट्स': 'minutes', 'एनीवन': 'anyone', 'ब्रेकिंग': 'breaking',
};
