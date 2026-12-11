/* Cues: phrasings that say one intent clearly, in English, Hinglish (Roman) and Hindi (Devanagari, read through its
   Roman spelling). Keyed by the script's intent ids, so a realistic customer sentence reaches the right answer even
   when it shares few words with the option's English examples ("number kahan se mila" is `faq_number`, "dealer
   sasta de raha hai" is `dealer`).

   How a cue counts (see rules.ts): when a cue's intent is on offer, it scores at least the cue's strength and the
   other options are held below it, so the result is clear. A cue whose intent is not on offer may stand in for a
   near intent that is (`fallback`: "let me think" is `later` where `think` is not offered), and some cues keep a
   wrong reading out (`beats`: "my agent handles it" is never a request for a person). Several cues in one answer
   give the primary intent and a follow-up (`data.then`, see rules.ts). */
import { cleanEnglish, romanizeHindi } from './normalize.js';

export interface Cue {
  id: string;
  /** the score an offered option gets from this cue (0.7 a hint, 0.8 an ordinary answer, 0.9+ a specific question) */
  s: number;
  re: RegExp;
  /** not a hit when the words just before or after say "not" ("renew nahi karna", "do not want WhatsApp"); 'strict':
      only "not"/"nahi" right next to it, so "no, I already renewed" is still a hit */
  neg?: boolean | 'strict';
  /** not a hit when the answer also says this ("already done through the dealer" is not the dealer objection) */
  unless?: RegExp;
}

export interface CueHit { id: string; s: number; at: number; end: number }

/** intents the rules match only by a cue or a near-exact example: a FAQ answered by mistake derails the call */
export const CUE_ONLY = /^(faq_|think$|ask_family$|salary$|lastdate$|dealer$|agent$)/;

/** where an intent is not on offer, the nearest one that may be (in order) */
export const FALLBACK: Readonly<Record<string, readonly string[]>> = {
  think: ['details', 'later'],
  ask_family: ['think', 'later', 'details'],
  salary: ['later'],
  lastdate: ['later'],
  dealer: ['notint'],
  agent: ['notint'],
  details: ['think', 'later'],
  discount: ['price'],
  price: ['discount'],
  later: ['busy'],
  busy: ['later'],
  faq_claim_ncb: ['faq_ncb'],
};

/** intents a cue rules out wherever it is heard */
export const BEATS: Readonly<Record<string, readonly string[]>> = {
  agent: ['human'],
  ask_family: ['human', 'family'],
  faq_link: ['faq_fraud', 'faq_lapse'],
  faq_switch: ['elsewhere'],
  faq_price_up: ['price', 'discount'],
  faq_lapse: ['lastdate'],
  faq_claim_ncb: ['faq_ncb'],
  faq_addons: ['faq_ncb', 'faq_cover'],
  faq_number: ['robot', 'faq_who'],
  faq_fraud: ['robot'],
  lastdate: ['go', 'yes'],
  card: ['faq_pay'],
  dealer: ['price', 'notint'],
  salary: ['price'],
};

const r = (s: string) => new RegExp(s);
/** "renew nahi kiya", "not renewed yet", "abhi tak nahi karwaya": the renewal has not happened */
const NOT_DONE = /\b(?:renew\w*|karwa\w*|kara\w*|policy|insurance)\s+(?:abhi\s+tak\s+|still\s+|yet\s+)?(?:nahi|nahin|not)\b|\b(?:not|never)\s+(?:yet\s+|been\s+)?(?:renewed|done)\b|\b(?:nahi|nahin)\s+(?:kiya|karwaya|karaya|kara|hua|hui|karwai|karayi)\b/;
const NEAR = (a: string, b: string, n = 30) => r('\\b(?:' + a + ')\\b.{0,' + n + '}\\b(?:' + b + ')\\b|\\b(?:' + b + ')\\b.{0,' + n + '}\\b(?:' + a + ')\\b');

/* word groups */
const FAMILY = 'home|at home|husband|wife|son|daughter|father|dad|daddy|mother|mom|mummy|mum|papa|brother|sister|family|gharwal\\w*|ghar ke log|ghar (?:pe|par|mein|me)|parents|partner|beta|bete|beti|bhai|bhaiya|didi|pati|patni|mister|boss|in laws?|sasur|saas|bahu|damad|uncle|chacha|mama|mrs|mr|missus|husband ji';
const ASK = 'ask|asking|check with|consult|discuss|talk to|talk with|speak to|speak with|confirm with|puchh\\w*|pooch\\w*|puch\\w*|baat kar(?:ke| ke|kar|ni| lun| lu| loon)|baat karke|salah|mashwara|raay';
const PAST = 'already|alredy|allready|renewed|ho gaya|ho gayi|ho gya|ho chuka|ho chuki|kar liya|kar li|karwa liya|karwa li|kara liya|kara li|karva liya|le liya|le li|kar diya|kara diya|karwaya|karaya|kiya hai|kar chuka|kar chuki|done|pehle hi|pahle hi|bought|took|taken';
const QUESTION = 'why|what|how|kya|kyun|kyon|kaise|kab|kitna|kitni|kitne|which|kaunsa|konsa|can i|could i|will i|do i|does|is it|is there|hai kya|hoga kya|milega|batao|bataiye|tell me|explain|samjhao|samjhaiye';
const LATER = 'later|busy|bizy|driving|baad (?:mein|me|main)|some other time|another time|not now|not right now|abhi nahi|abhi nahin|thodi der|kuch der|call (?:me )?back|callback|in a meeting|meeting (?:mein|me|main)|not a good time|bad time|no time|time nahi|do not have time|can not talk|can not speak|baat nahi kar (?:sakta|sakti|sakte|paunga|paungi)|free (?:hoke|ho ke|hokar|hone par|hone pe)|remind me|maybe later|kabhi aur|vyast';

export const CUES: Cue[] = [
  /* ---------- FAQs (questions in the middle of the call) ---------- */
  { id: 'faq_number', s: 0.94, re: r('\\b(?:how|where|from where|who|kaise|kahan|kaha|kahaan|kidhar|kisne|kis ne)\\b.{0,30}\\b(?:got|get|gets|gave|give|given|find|found|have|has|having|mila|mili|liya|diya|aaya|aya|paya|nikala)\\b.{0,25}\\b(?:number|contact|details|data|phone|mobile)\\b') },
  { id: 'faq_number', s: 0.94, re: r('\\b(?:number|contact|details)\\b.{0,25}\\b(?:kahan|kaha|kahaan|kidhar|kaise|kisne|kis ne|kaha se|kahan se|from where)\\b') },
  { id: 'faq_number', s: 0.94, re: r('\\b(?:kahan|kaha|kahaan|kidhar|kisne|kis ne)\\b.{0,25}\\bnumber\\b') },
  { id: 'faq_number', s: 0.94, re: r('\\b(?:why|how) (?:do |did )?you (?:have|know|got) my (?:mobile |phone |cell )?(?:number|name|details|contact)\\b|\\bwho (?:gave|shared|sold) (?:you )?my\\b|\\bnumber (?:kaise|kahan se|kaha se) (?:mila|aaya|aya|liya)\\b') },

  { id: 'faq_fraud', s: 0.93, re: r('\\b(?:fraud|froud|farzi|farji|scam|scammer|spam|fake|dhokha|dhoka|dhokhadhadi|thagi|thug|cheat|cheating|cheater|420|genuine|legit|legitimate|authentic|nakli|bogus)\\b'), unless: /\blink\b|\bnot (?:a )?(?:fraud|fake|scam)\b.{0,12}\b(?:i|main) know\b/ },
  { id: 'faq_fraud', s: 0.93, re: r('\\bhow (?:do|can|will|should|would) i (?:know|trust|believe|verify|be sure)\\b|\\b(?:kaise|kyun|kyon) (?:maanu|manu|maan lu|maan loon|bharosa|bharosa karu|yakeen|yakin|vishwas|believe|trust)\\b|\\b(?:bharosa|yakeen|yakin|vishwas)\\b.{0,15}\\b(?:kaise|kyun|nahi|karu|karun|kare)\\b|\\bcan i trust\\b|\\bis this (?:call )?(?:real|safe|true)\\b|\\b(?:asli|sach) (?:hai|ho|call) (?:kya|na)\\b|\\bsach mein (?:aap|insurance|company)\\b') },

  { id: 'faq_who', s: 0.9, re: r('\\b(?:which|what) (?:company|insurance company|firm|organi[sz]ation|office|bank|broker)\\b|\\b(?:where|from where) (?:are )?(?:you )?(?:calling|speaking|call) from\\b|\\bcalling from where\\b|\\bwhere (?:are you|r u) (?:from|calling)\\b|\\bwho do you (?:work for|represent)\\b|\\bwhat is (?:your|the) (?:company|name of (?:the|your) company|name)\\b|\\byour (?:good )?name\\b'), unless: /\b(?:cheap|cheaper|sasta|quote|best|better|kam|robot|machine|bot|computer|recorded|human)\b|\bcompany (?:se|me|mein) (?:renew|karwa|kara)\b/ },
  { id: 'faq_who', s: 0.9, re: r('\\b(?:kahan|kaha|kahaan|kidhar) se (?:bol|baat|call|phone)\\b|\\b(?:kis|kaunsi|konsi|kaun si|kon si|kaunse|konse|kis) (?:company|bank|jagah|office|taraf)\\b|\\bcompany (?:ka|ki) naam\\b|\\b(?:aapka|tumhara|apka) naam\\b'), unless: /\b(?:cheap|sasta|sasti|quote|best|better|robot|machine)\b|\bnumber\b/ },
  /* plain "who is this?": where the robot answer is on offer (the opening) it gives who Ria is; elsewhere this */
  { id: 'faq_who', s: 0.86, re: r('\\bwho (?:is|are) (?:this|you|calling|speaking|that|it|on the line)\\b|\\bwho is calling\\b|\\bwho are you\\b|\\b(?:kaun|kon|koun)\\b.{0,12}\\b(?:bol|baat|call|phone)\\b|\\baap (?:kaun|kon|koun)\\b|\\b(?:aap|tum) (?:ho )?(?:kaun|kon)\\b'), unless: /\b(?:robot|machine|bot|computer|recorded|human|number)\b/ },
  { id: 'faq_who', s: 0.9, re: r('\\bare you from (?:the |an |a )?(?:insurance|company|bank|insurer|broker)\\b|\\b(?:insurance company|bank|insurer) se (?:ho|hain|bol|baat)\\b|\\b(?:what|which) company is this\\b') },

  { id: 'faq_idv', s: 0.93, re: r('\\b(?:idv|idb|i dv|insured declared value|declared value|sum insured|insured value|insured amount)\\b') },
  { id: 'faq_idv', s: 0.9, re: NEAR('value|valuation|market value|market price', 'car|bike|gaadi|gadi|vehicle|scooter|motor|scooty', 18) },

  { id: 'faq_claim_ncb', s: 0.95, re: NEAR('claim|claims|claimed|claiming|claim karne|claim karu|claim liya|claim kiya', 'ncb|bonus|lose|lost|loose|losing|chala jayega|chala jaega|chali jayegi|khatam|zero|kat|katega|kategi|cut|reduce|kam ho\\w*|affect|impact|effect|asar|farak|fark|badhega|increase|discount', 40) },
  { id: 'faq_claim_ncb', s: 0.93, re: r('\\b(?:if|agar|after|ke baad|liya tha|kiya tha|made|took|taken|filed|raised|had)\\b.{0,20}\\bclaims?\\b.{0,25}\\b(?:kya|what|hoga|happen\\w*|premium)\\b') },
  { id: 'faq_ncb', s: 0.9, re: r('\\b(?:ncb|no claims? bonus|no claims? discount|claim bonus|claim free|bonus|no claim)\\b') },

  { id: 'faq_price_up', s: 0.92, re: NEAR('why|kyun|kyon|kyu|kyoon|kiyon|how come|reason|wajah|vajah|kaaran|karan|kaise', 'high|higher|increase|increased|increasing|gone up|went up|go up|badh|badha|badhi|badhe|badh gaya|badh gayi|zyada|jyada|jada|mehenga|mehnga|mahenga|mehengi|costly|expensive|hike|hiked|itna|itni|so much|this much|more than last', 40), unless: /\b(?:claim|idv|ncb|bonus|link|number|document|docs)\b/ },
  { id: 'faq_price_up', s: 0.9, re: r('\\b(?:premium|price|amount|rate|cost|it)\\b.{0,20}\\b(?:increase|increased|gone up|went up|go up|hike|hiked|badh gaya|badh gayi|badha|badhi|badh)\\b|\\b(?:higher|more|zyada|jyada) than last (?:year|time)\\b|\\b(?:last year|pichle saal|pichli baar|last time)\\b.{0,25}\\b(?:se )?(?:zyada|jyada|more|higher|badh)\\b.{0,10}\\b(?:kyun|why|kaise)\\b') },
  { id: 'faq_price_up', s: 0.91, re: r('\\b(?:what|kitna|kitni|kya) (?:was|tha|thi)?\\s*(?:the )?last year s? (?:premium|price|amount)\\b|\\b(?:last year|pichle saal|pichli baar)\\b.{0,15}\\b(?:premium|price|amount)\\b.{0,15}\\b(?:what|kitna|kitni|kya tha)\\b|\\bwhy (?:is it )?(?:costlier|more|higher)\\b|\\bcostlier this year\\b') },

  { id: 'faq_cover', s: 0.9, re: NEAR('what|kya|which|kaunsa|kaun sa|konsa|kis|kitna|does|is it|hai kya|included|include|milta|milega|hota|hoga', 'cover|covers|covered|coverage|cowar', 25), unless: /\b(?:one|wala|wali|option)\b|\b(?:zerodep|roadside|add ?ons?|rsa|engine|passenger)\b/ },
  { id: 'faq_cover', s: 0.9, re: r('\\b(?:comprehensive|comprehensiv|third party|3rd party|own damage|od cover|package policy|full insurance|full cover|first party|1st party)\\b'), unless: /\b(?:comprehensive|full cover|third party)\s+(?:one|wala|wali|option|plan|vala)\b/ },

  { id: 'faq_addons', s: 0.93, re: r('\\b(?:add ?ons?|zerodep|nil dep|nil depreciation|bumper to bumper|roadside|road side|rsa|towing|engine protect\\w*|engine cover|return to invoice|rti|consumables?|key replacement|tyre protect\\w*|tire protect\\w*|ncb protect\\w*|passenger cover|personal accident|pa cover|extra cover|depreciation)\\b') },

  { id: 'faq_pay', s: 0.9, re: r('\\b(?:how|kaise|kis tarah|which way|what are the|kaha|kahan)\\b.{0,25}\\b(?:pay|payment|bhugtan|paise de\\w*|paisa de\\w*|bharna|bharu|bharun|bhare)\\b|\\b(?:payment|pay)\\b.{0,15}\\b(?:options?|modes?|methods?|kaise|how|tarika|tareeka)\\b') },
  { id: 'faq_pay', s: 0.9, re: r('\\b(?:emi|installments?|instalments?|kisht|kishton|kisto|kiston|part payment|monthly payment|pay monthly|mahine mahine)\\b') },
  { id: 'faq_pay', s: 0.88, re: r('\\b(?:upi|gpay|google pay|phonepe|phone pe|paytm|credit card|debit card|card|net banking|netbanking|cash|cheque|bhim|qr code|scanner)\\b.{0,30}\\b(?:can|could|kya|possible|accept|accepted|chalega|hoga|ho sakta|ho jayega|ho jaega|allowed|option|options|available|works|work|le lete|lete ho|lete hain|kar sakte|kar sakta|kar sakti)\\b|\\b(?:can|could|kya)\\b.{0,15}\\b(?:pay|payment|kar)\\b.{0,15}\\b(?:upi|gpay|google pay|phonepe|paytm|card|credit card|debit card|net banking|cash|cheque)\\b'), unless: /\b(?:card number|card details|cvv|otp|pin|password)\b/ },

  { id: 'faq_docs', s: 0.9, re: r('\\b(?:documents?|docs|papers?|paperwork|kagaz|kaagaz|kagzat|kagjat|dastavez|dastavej|rc copy|rc book|registration certificate|policy copy|kyc|photo copy|photocopy)\\b') },
  { id: 'faq_docs', s: 0.88, re: r('\\b(?:kya kya|what all|what else|anything else|kuch aur)\\b.{0,15}\\b(?:chahiye|lagega|lagenge|lagta|lagte|need|needed|required|submit|upload|dena|deni|dene)\\b|\\b(?:upload|submit|jama)\\b.{0,15}\\b(?:karna|karne|kuch|anything|something|padega|padenge)\\b') },
  { id: 'faq_docs', s: 0.88, re: r('\\b(?:need|chahiye|bhej\\w*|send|upload)\\b.{0,20}\\b(?:rc|old policy|purani policy|previous policy|pichli policy|license|licence|aadhaar|aadhar|pan)\\b|\\b(?:rc|old policy|purani policy|previous policy)\\b.{0,15}\\b(?:chahiye|need|needed|bhej\\w*|send|dena|deni)\\b') },

  { id: 'faq_link', s: 0.94, re: r('\\blink\\b.{0,30}\\b(?:safe|secure|surakshit|genuine|fake|fraud|virus|hack\\w*|expire\\w*|expiry|valid\\w*|kab tak|kitne din|how long|kitni der|time limit|kaam karega|work|chalega kab|open)\\b|\\b(?:safe|secure|surakshit|expire\\w*|valid)\\b.{0,25}\\blink\\b|\\b(?:is it|kya)\\b.{0,12}\\bsafe\\b.{0,15}\\b(?:click|open|pay|payment)\\b|\\blink (?:pe|par|on) click (?:karna|karu|karun) (?:safe|theek)\\b') },
  { id: 'faq_link', s: 0.93, re: r('\\blink\\b.{0,25}\\b(?:does not work|not working|not work|kaam nahi|nahi chal\\w*|nahi khul\\w*|open nahi|pay later|baad (?:mein|me) pay|baad (?:mein|me) bhi|later)\\b|\\b(?:same|usi|isi) link\\b|\\b(?:pay later|pay baad (?:mein|me)|baad (?:mein|me) pay)\\b.{0,20}\\blink\\b') },

  { id: 'faq_lapse', s: 0.9, re: r('\\b(?:lapse|lapsed|lapses|grace period|inspection|break in (?:insurance|policy|cover)|policy break|gap in (?:insurance|policy|cover))\\b') },
  { id: 'faq_lapse', s: 0.9, re: r('\\b(?:what|kya)\\b.{0,25}\\b(?:if|agar|happens|happen|hoga|hota|ho jayega|ho jaega)\\b.{0,40}\\b(?:miss|missed|late|delay|expire\\w*|due date|last date|nikal\\w*|khatam|lapse|not renew|do not renew|renew nahi|time pe nahi|der)\\b|\\b(?:agar|if)\\b.{0,40}\\b(?:miss|missed|late|der|delay|expire\\w*|nikal\\w*|khatam|due date|expiry|not renew|do not renew|renew nahi)\\b.{0,30}\\b(?:kya|what|hoga|happen\\w*|problem|dikkat|issue|nuksan|penalty|fine)\\b') },
  { id: 'faq_lapse', s: 0.9, re: r('\\b(?:date|due date|expiry|expiry date|last date|policy|time)\\b.{0,15}\\b(?:nikal|khatam|expire|miss|cross|lapse|beet)\\w*\\b.{0,25}\\b(?:kya hoga|kya hota|what happens|then what|phir kya|to kya|toh kya)\\b') },
  { id: 'faq_lapse', s: 0.88, re: r('\\b(?:after|ke baad|baad mein|baad me)\\b.{0,8}\\b(?:the )?(?:due date|expiry|expiry date|last date)\\b.{0,25}\\b(?:can|ho sakta|ho sakti|hoga|possible|allowed|kya|renew)\\b|\\b(?:due date|expiry date|expiry|last date)\\b.{0,10}\\b(?:ke baad|nikal\\w*|after|cross)\\b.{0,25}\\b(?:kya|what|can|ho sakta|hoga|possible)\\b') },
  { id: 'faq_lapse', s: 0.9, re: r('\\b(?:can|could|kya)\\b.{0,15}\\b(?:renew|pay)\\b.{0,15}\\b(?:after|once|baad)\\b.{0,12}\\b(?:it|the policy|policy|expiry)?\\s*(?:expires|expired|lapses|lapsed|expire hone|khatam)\\b|\\bif i pay late\\b|\\bwhat if i (?:pay|renew) (?:late|after)\\b') },

  { id: 'faq_switch', s: 0.9, re: r('\\b(?:change|changing|switch|switching|shift|move|badal|badalna|badalni|badalni|badli|badlo|port)\\w*\\b.{0,25}\\b(?:insurer|insurance company|company|companies|provider|insurance)\\b|\\b(?:insurer|company|insurance company)\\b.{0,15}\\b(?:change|switch|badal|badalna|badalni|badli|shift|port)\\w*\\b'), unless: r('\\b(?:' + PAST + ')\\b') },
  { id: 'faq_switch', s: 0.88, re: r('\\b(?:other|another|different|dusri|doosri|dusre|doosre|kisi aur|kisi dusri|alag)\\b.{0,6}\\b(?:insurer|company|companies|insurance company)\\b.{0,25}\\b(?:can|could|possible|ho sakta|ho sakti|kya|option|options|quote|quotes|le sakt\\w*|available|better|cheaper|sasta|sasti|chahiye|dikhao|batao)\\b|\\b(?:can|could|kya)\\b.{0,15}\\b(?:other|another|different|dusri|doosri|kisi aur)\\b.{0,6}\\b(?:insurer|company)\\b'), unless: r('\\b(?:' + PAST + ')\\b') },
  { id: 'faq_switch', s: 0.91, re: r('\\bif i (?:switch|change|move|port)\\b|\\b(?:want|chahiye|chahta|chahti) (?:a |an )?(?:different|another|dusri|doosri|alag|nayi) (?:insurance )?(?:company|insurer)\\b|\\bcompany badal\\w*|\\bswitch kar\\w*') },

  /* ---------- soft objections ---------- */
  { id: 'think', s: 0.87, re: r('\\b(?:let me think|i will think|need to think|have to think|want to think|think about it|think it over|think over|think and (?:tell|call|let|get back|revert)|give me (?:some )?time|(?:i )?need (?:some |more )?time|thoda time (?:do|dijiye|chahiye|lagega)|time (?:do|dijiye) (?:thoda|mujhe)|thinking about it|will decide|decide later|let me decide|not decided|i will let you know|let you know|consider it|let me see|i will see|will check and|i will check|let me check|get back to you|revert)\\b'), unless: /\b(?:husband|wife|son|daughter|family|papa|father|mother)\b/ },
  { id: 'think', s: 0.87, re: r('\\b(?:soch|sochna|sochta|sochti|sochte|sochenge|sochunga|sochungi|sochkar|sochke|soch ke|soch kar|vichar|vichaar|dekhta (?:hoon|hu|hun)|dekhti (?:hoon|hu|hun)|dekhte (?:hain|hai)|dekhenge|dekhunga|dekhungi|dekh ke|dekh kar|dekhkar|dekhke|check kar(?:ke| ke| lunga| lungi|unga|ungi)|bata (?:dunga|dungi|denge)|batata (?:hoon|hu|hun)|batati (?:hoon|hu|hun)|bataunga|bataungi|bataenge|batayenge|decide kar\\w*)\\b'), unless: /\b(?:nahi bataunga|nahi bataungi|nahi batana|time|kal|baje|shaam|subah)\b/ },

  { id: 'ask_family', s: 0.91, re: NEAR(ASK, FAMILY, 30) },
  { id: 'ask_family', s: 0.9, re: r('\\b(?:my|mera|meri|mere)\\s+(?:' + FAMILY + ')\\b.{0,30}\\b(?:decides?|handles?|will decide|karte|karti|karta|dekhte|dekhti|dekhta|decide kar\\w*|tay kar\\w*)\\b') },

  { id: 'salary', s: 0.88, re: r('\\b(?:salary|salery|sallary|tankhwah|tankhwa|tankha|tanakha|tankhah|vetan|payday|pay day|paycheck|pagaar|pagar)\\b') },
  { id: 'salary', s: 0.87, re: r('\\b(?:get paid|gets paid|paid next|tight this month|this month is tight|kharcha zyada|end of month|after the 1st|pehli tarikh|1 tarikh|paise aate hi|paise aa jaye|paisa aa jaye)\\b') },
  { id: 'salary', s: 0.87, re: r('\\b(?:paise|paisa|money|funds|cash|fund)\\b.{0,20}\\b(?:nahi|not|no|aane|aayenge|aayega|aaega|tight|short|low|arrange|kam|issue)\\b|\\b(?:next|agle|agla|agli|aane wale)\\s+(?:month|mahine|mahina|mahiny|week|hafte|hafta|weekend)\\b|\\b(?:month end|end of (?:the )?month|month ke end|mahine (?:ke|ki) (?:end|aakhir|shuru|pehli|starting|1)|first of (?:the )?month|beginning of (?:the )?month|1st of|1 tarikh|pehli tarikh|ek tarikh)\\b'), unless: /\b(?:afford|mehenga|expensive|costly)\b/ },

  { id: 'lastdate', s: 0.87, re: r('\\b(?:last date|due date|expiry date|last day|last moment|last minute|deadline|end date|expire)\\b.{0,25}\\b(?:renew|karunga|karungi|kar dunga|kar dungi|karenge|pay|will do|do it|karwa\\w*|kara\\w*|tak|pe|par|before|near|closer|around|on|se pehle|ke paas|pass|pehle)\\b|\\b(?:renew|pay|do it|karunga|karungi|kar dunga|kar dungi|karenge|karwa\\w*)\\b.{0,25}\\b(?:last date|due date|expiry date|last day|last moment|last minute|deadline|expiry (?:pe|par|ke paas|se pehle|tak))\\b'), unless: /\b(?:what if|kya hoga|happens?|agar|if i miss|miss)\b/ },
  { id: 'lastdate', s: 0.87, re: r('\\bexpiry (?:se pehle|pe|par|tak|ke paas|ke aas paas|wale din|ke din)\\b|\\b(?:expiry|expire\\w*|due date)\\b.{0,15}\\b(?:mein|me|main|ko)\\b.{0,10}\\b(?:time|din|days|month|mahina)\\b.{0,6}\\b(?:hai|baaki|left|bacha|bache)\\b'), unless: /\b(?:what if|kya hoga|happens?|agar)\b/ },
  { id: 'lastdate', s: 0.86, re: r('\\b(?:expiry|expire\\w*|due|policy|renewal)\\b.{0,25}\\b(?:abhi (?:bhi )?(?:time|din|bahut)|still (?:have )?(?:time|days|a month)|days left|din baaki|din bache|time baaki|time hai abhi|nahi hui|not yet|has not expired|is not expired|time left)\\b|\\b(?:still|abhi (?:to|toh|bhi)?)\\b.{0,15}\\b(?:time|days|din|month|mahina)\\b.{0,15}\\b(?:left|baaki|hai)\\b.{0,20}\\b(?:expiry|expire\\w*|due|policy|renew\\w*)\\b'), unless: /\b(?:what if|kya hoga|happens?|agar)\b/ },
  { id: 'lastdate', s: 0.86, re: r('\\b(?:still (?:have )?(?:time|days)|there is (?:still )?time|why (?:the )?hurry|what is the hurry|no hurry|koi jaldi nahi|jaldi kya hai|itni jaldi kya|kya jaldi hai|abhi (?:to|toh) (?:bahut )?(?:time|din)|abhi bahut (?:time|din)|closer to the (?:date|time)|near the date|not expired yet|has not expired|is not expired|expire nahi hu[ia]|expire hone (?:do|wali|ke time|ke paas)|just before it expires|jab expire)\\b'), unless: /\b(?:what if|kya hoga|happens?|agar|bolo|boliye|bataiye|batao|go ahead|tell me|have time to talk)\b/ },

  { id: 'dealer', s: 0.9, re: r('\\b(?:dealer|dealers|dealership|showroom|agency|delar|deeler)\\b'), unless: r('\\b(?:' + PAST + ')\\b') },
  { id: 'dealer', s: 0.9, re: NEAR('online|friend|friends|dost|someone else|somebody else|kisi aur|other company|dusri company|doosri company|policybazaar|acko|digit|bank|neighbour|padosi|relative|elsewhere|bahar', 'cheaper|cheap|sasta|sasti|saste|less|kam|lower|better price|better rate|better deal|quoted|quote|discount', 25), unless: r('\\b(?:' + PAST + '|which|kaunsa|konsa|can i|can you|switch|change|badal|dikhao|dikhaiye|show|batao|bataiye|kya)\\b') },
  { id: 'dealer', s: 0.88, re: r('\\b(?:got|have|mila|mil raha|mil rahi|milta) (?:a |an )?(?:lower|cheaper|better|kam|sasta|sasti) (?:quote|price|rate|offer|deal)\\b|\\b(?:lower|cheaper|better|kam|sasta) (?:quote|price|rate|offer) (?:mila|mil raha|hai mere paas|i have|i got)\\b') },
  { id: 'agent', s: 0.9, re: r('\\b(?:my|mera|meri|mere|apna|apne|apni|our|hamara|humara|hamare|family|own|personal|lic|purana|regular|known|jaan pehchan)\\s+(?:own\\s+)?(?:insurance\\s+)?(?:wala\\s+)?(?:agent|agents|advisor|adviser|consultant|broker|agentji|agent ji|insurance wala)\\b|\\bagent\\b.{0,20}\\b(?:handles?|does|karta|karte|karti|karega|karenge|dekhta|dekhte|sambhal\\w*|takes care|se karwa\\w*|se kara\\w*|ke through|through|hai mera|hai hamara)\\b|\\bthrough (?:an |my |the |our )?agent\\b'), unless: r('\\b(?:' + PAST + '|your agent|aapke agent|connect|transfer|baat karao|baat karwao)\\b') },
  { id: 'agent', s: 0.88, re: r('\\b(?:my|mera|meri|mere|our|hamara)\\s+(?:bank|insurance (?:person|guy|wala|wale)|ca|accountant|office)\\b.{0,20}\\b(?:does|handles?|karta|karte|karti|karega|dekhta|dekhte|sambhal\\w*|takes care|will renew|renew)\\b|\\b(?:bank|company|office)\\b.{0,10}\\b(?:does my insurance|handles my insurance|se hota hai|karta hai mera)\\b'), unless: r('\\b(?:' + PAST + ')\\b') },

  /* ---------- the call's ordinary answers ---------- */
  { id: 'me', s: 0.82, re: r('\\b(?:speaking|bol (?:raha|rahi|rahe) (?:hoon|hu|hun|hai|hain)|main hi|mai hi|me hi|myself|this is (?:he|she|him|her|me)|it is me|that is me|haan wahi|wahi (?:hoon|hu|hun)|(?:haan|han|ha|ji|yes) (?:main|mai) (?:hi )?(?:hoon|hu|hun|bol)|naan than|naan dhaan|nan than)\\b'), unless: /\b(?:who|kaun|kon|kahan|kaha|kidhar|kis|which|where|his|her|unka|unki|unke|uska|uski|wife|husband|son|daughter|beta|beti|father|mother|papa|mummy|bhai|brother|sister|hindi|english|tamil|language|can not|not)\b/ },
  /* PO echo: "…are you talking to Neha Gupta" confirms identity (not "talking to a machine") */
  { id: 'me', s: 0.86, re: r('\\b(?:(?:are|r) you |you are |you\'re )?(?:talking|speaking) to\\b'), unless: /\b(?:robot|machine|bot|computer|ai|human|person|who|kaun|kon)\b/ },
  { id: 'family', s: 0.88, re: r('\\b(?:his|her|unka|unki|unke|uska|uski|uske)\\s+(?:wife|husband|son|daughter|beta|beti|bhai|brother|sister|mother|father|mummy|papa|maa|bahu|relative|friend|driver|secretary|assistant|colleague|patni|pati)\\b|\\b(?:he|she|woh|vo|wo|papa|mummy|husband|wife|sahab|saab|madam)\\b.{0,20}\\b(?:not (?:at )?home|not here|not available|not in|out of (?:station|town|city)|gone out|went out|is out|bahar|ghar (?:pe|par|mein|me) nahi|nahi (?:hai|hain)|so (?:rahe|rahi|raha)|sleeping|bathroom|nahaa|naha (?:rahe|rahi)|busy (?:hai|hain)|office (?:gaye|gayi|gaya)|driving|travel\\w*|gaon|village|hospital)\\b') },
  { id: 'family', s: 0.86, re: r('\\b(?:not at home|not available|out of station|ghar (?:pe|par|mein|me) nahi|abhi nahi hain|bahar gaye|bahar gayi|office gaye|so rahe hain)\\b') },
  { id: 'wrongnum', s: 0.92, re: r('\\b(?:wrong number|galat number|number galat|rong number|no one by that name|nobody by that name|no such person|koi nahi rehta|koi nahi rehti|is naam (?:ka|ki|se) koi|aisa koi|aise koi|do not know (?:any|this|who|him|her)|not know (?:any|this) (?:person|guy|lady|one)|you have the wrong|galat jagah|galat (?:call|phone)|nahi jaanta|nahi jaanti|nahi janta|nahi janti|yahan koi nahi|aap galat|thappana number|thappu number|thappaana number|thavarana number|rong no|wrong no)\\b') },
  { id: 'wrongnum', s: 0.92, re: /(?:தப்பான|தவறான|ராங்) நம்பர்/u },

  { id: 'go', s: 0.8, re: r('\\b(?:go ahead|tell me|go on|carry on|continue|bolo|boliye|bataiye|batao|batayiye|kahiye|suniye|sun (?:raha|rahi|rahe)|haan bolo|yes tell|what is it|kya baat hai|kya kaam hai|kya hai bolo|time hai|have time|have a minute|got a minute|i am listening|ok tell|go for it|i am free|free hoon|free hu)\\b'), neg: true, unless: r('\\b(?:' + LATER + ')\\b') },
  { id: 'busy', s: 0.85, re: r('\\b(?:' + LATER + '|gaadi chala|gadi chala|bike chala|drive kar|office (?:mein|me|main) (?:hoon|hu|hun)|kaam (?:mein|me|main) (?:hoon|hu|hun)|khana kha|travel(?:ling)?|train (?:mein|me)|in the middle|hospital (?:mein|me)|bahar (?:hoon|hu|hun)|outside right now|on the road|road pe)\\b') },
  { id: 'later', s: 0.84, re: r('\\b(?:' + LATER + '|kal (?:call|phone|baat|karna|karo|kijiye)|call (?:me )?(?:tomorrow|kal|in the|after|at|on)|(?:phone|call) (?:karna|karo|kijiye|kariye|kar lena|kar dena|kar dijiye)|kuch din baad|after some (?:time|days)|ping me later|baad (?:mein|me) dekh\\w*)\\b') },
  /* "abhi call mat karo, shaam ko karna": not a do-not-call; call back later */
  { id: 'later', s: 0.88, re: r('\\b(?:abhi|now|filhal).{0,25}(?:call|phone)\\s+(?:mat|nahi|na)\\b.{0,40}\\b(?:shaam|sham|subah|kal|baad|evening|morning|later|dopahar)\\b') },
  { id: 'later', s: 0.86, re: r('\\b(?:call|phone)\\s+(?:mat|nahi|na)\\s+(?:karo|karna|kijiye).{0,30}\\b(?:shaam|sham|subah|kal|baad|evening|morning)\\b') },

  { id: 'renew', s: 0.7, re: r('\\b(?:renew|renewal|renu|rinew|renual)\\b'), neg: true },
  { id: 'renew', s: 0.86, re: r('\\b(?:renew|renewal|policy|insurance|bima|beema)\\b.{0,14}\\b(?:kar|karwa|kara|karva) ?(?:do|dijiye|dijie|dena|dein|de|lo|lijiye|denge|dalo|diye)\\b|\\b(?:haan|ha|han|ok|okay|theek hai|thik hai|ji|chalo|haanji|accha|acha|achha|yes) (?:ji )?(?:kar|karwa|kara|karva) ?(?:do|dijiye|dijie|dena|dein|de|lo|lijiye)\\b|\\b(?:continue (?:the|my|with)? ?(?:policy|same|it)|same policy|proceed|book it|go ahead with|let us do it|let us renew|let us go|i will pay|i will renew|renew it|renew karna hai|renew karwana hai|renew kar\\w*|pay kar (?:dunga|dungi|deta|deti|denge)|payment kar (?:dunga|dungi|deta|deti|denge|du|doon)|link bhej\\w*|bhej do link|send (?:me )?(?:the )?(?:payment )?link|wahi rakh\\w*|same rakh\\w*|continue kar\\w*|chalu rakh\\w*|done deal)\\b'), neg: true, unless: r('\\b(?:' + PAST + '|' + LATER + ')\\b') },

  { id: 'price', s: 0.84, re: r('\\b(?:too (?:much|high|costly|expensive)|very (?:high|costly|expensive)|so (?:high|costly|expensive)|bahut (?:zyada|jyada|jada|mehenga|mehnga|mahenga|paisa|paise|high)|kaafi (?:zyada|jyada|mehenga)|mehenga|mehnga|mahenga|mehengi|mahengi|expensive|costly|zyada (?:hai|lag|ho)|jyada (?:hai|lag)|can not afford|afford nahi|budget (?:nahi|se bahar|kam|is low|issue|problem)|kam (?:karo|kar do|kijiye|kar dijiye|ho sakta|hoga)|cheaper|sasta|saste|sasti|less (?:expensive|price)|lower (?:price|premium)|last year (?:it was|i paid|was) (?:less|lower|cheaper|only)|pichle saal (?:kam|sasta|itna nahi)|high (?:hai|lag)|rate (?:zyada|high|jyada)|premium (?:zyada|high|is high|jyada)|out of (?:my )?budget)\\b'), unless: /\b(?:cheaper|cheapest|sasta|sasti|saste|lower|lowest|kam)\b.{0,12}\b(?:one|wala|wali|vala|option|plan|quote)\b|\bthe (?:cheaper|cheapest)\b/ },
  { id: 'discount', s: 0.88, re: r('\\b(?:discount|dicount|discunt|chhoot|chhut|concession|cashback|cash back|best price|better price|final price|last price|aur kam|thoda kam|kuch kam|kam ho sakta|kam kar\\w*|reduce|negotiate|adjust|any offer|koi offer|offer hai)\\b') },

  { id: 'elsewhere', s: 0.9, re: r('\\b(?:renew|renewal|policy|insurance|bima|beema|insure)\\b.{0,25}\\b(?:ho gaya|ho gayi|ho gya|hogaya|ho chuka|ho chuki|kar liya|kar li|karwa liya|karwa li|kara liya|kara li|karva liya|le liya|le li|kar diya|kara diya|karwaya|karaya|kiya hai|done|kar chuka|kar chuki)\\b|(?<!\\b(?:told|said|asked|explained|mentioned|you) )\\b(?:already|alredy|allready|pehle hi|pahle hi)\\b(?! (?:told|said|say|asked|explained|mentioned|answered|bola|boli|bole|kaha|keh|bataya|batayi|bata (?:diya|chuka|chuki)|bol (?:diya|chuka|chuki)|mana))|\\bi (?:have |had )?(?:already |alredy )?(?:renewed|done it|taken it|bought)\\b|\\brenewed (?:it|already|elsewhere|last|yesterday|online|with|through)\\b|\\balredy renewed\\b|\\bdone (?:through|via|with|from|by|online)\\b'), neg: 'strict', unless: NOT_DONE },

  { id: 'elsewhere', s: 0.9, re: r('\\b(?:eppove|yerkanave|ergenave|erkanave)\\b|\\brenew (?:pannitten|panniten|pannittom|panniyachu|pannitaen)\\b|\\bvera (?:company|idathula|idathil|insurance)\\b') },
  { id: 'elsewhere', s: 0.9, re: /ஏற்கனவே|renew பண்ணிட்டேன்|renew பண்ணியாச்சு|வேற இடத்துல/u },
  // "dusri company se karwa liya", "agent se karwa liya tha": done through someone else
  { id: 'elsewhere', s: 0.88, re: r('\\b(?:se|say|through|via|from)\\s+(?:karwa|kara|karva|kar)\\s*(?:liya|li|diya|di|chuka|chuki)\\b|\\b(?:maine|humne|hamne|mene)\\b.{0,20}\\b(?:karwa|kara|karva) (?:liya|li)\\b'), neg: 'strict' },

  { id: 'sold', s: 0.9, re: /வித்துட்டேன்|விற்றுவிட்டேன்|வித்துட்டோம்|வித்தாச்சு/u },
  { id: 'sold', s: 0.93, re: r('\\b(?:bech (?:di|diya|dali|dala|chuka|chuki|diye|dee)|bik (?:gayi|gaya|gai|chuki|chuka)|sold|becha|bechi|no longer (?:have|own)|do not have (?:the |that |this |my |a |any )?(?:car|bike|vehicle|scooter|gaadi)|gaadi (?:ab )?(?:nahi|nahin) hai|(?:gaadi|car|bike) (?:mere|hamare) paas nahi|(?:mere|hamare|my) paas (?:ab )?(?:woh |wo |vo |ye |yeh )?(?:gaadi|car|bike|scooter|scooty|vehicle) (?:ab )?nahi|transfer kar (?:di|diya)|scrap\\w*|total loss|chori ho (?:gayi|gaya|gai)|stolen|vithutten|vithuten|vittuten|vithutom|vithachu|vittachu)\\b'), unless: /\b(?:not|never|nahi|nahin)\s+(?:yet\s+|abhi\s+)?(?:sold|sell|bech\w*|becha|bechi)\b|\b(?:bech|becha|bechi|bechne)\w*\s+(?:nahi|nahin|nhi)\b|\b(?:want|planning|plan|going|thinking|soch)\w*\s+(?:to\s+)?(?:sell|bech)\w*\b/ },

  { id: 'notint', s: 0.86, re: r('\\b(?:not interest(?:ed)?|not intrested|no interest|interest nahi|interested nahi|nahi chahiye|nahin chahiye|nahi karna|nahi karwana|nahi karana|zarurat nahi|zaroorat nahi|jarurat nahi|need nahi|do not want|do not need|no need|will not renew|not renewing|do it myself|renew myself|khud (?:kar|karwa|kara) (?:lunga|lungi|lenge|loonga|loongi|lu|lunga)|khud kar|kabhi nahi|bilkul nahi|forget it|no thanks|no thank you|not required|nahi lena|nahi leni|interest illa|interest illai|(?:renew|renewal|policy|insurance) (?:venda|vendam|vendaam|venaam|illa|illai)|nahi karwani|nahi karani|nahi karvana|nahi karwaunga|nahi karwaungi|nahi karaunga|nahi karunga|nahi karungi|nahi lunga|nahi lungi|(?:renew|renewal|policy|insurance|bima) (?:mat|na) (?:karo|kijiye|karna|kariye|karein)|mat karo renew|not going to renew|not gonna renew|will not take|(?:will|would|shall) never (?:renew|take|buy|do it|continue)|never (?:renew|take it|buy it)|do not want to (?:renew|continue|take)|not want (?:it|this|to renew))\\b'), unless: /\b(?:abhi|now|filhal|right now|at the moment|this time|is waqt|whatsapp|sms|message)\b/ },
  { id: 'notint', s: 0.84, re: r('^(?:never|kabhi nahi|bilkul nahi)$') },
  { id: 'notint', s: 0.86, re: /interest இல்ல|interest இல்லை|(?:renew|policy) வேண்டாம்/u },
  { id: 'notint', s: 0.84, re: r('(?:renew|renewal|policy|insurance|bima) (?:nahi|nahin)$') },
  /* "not interested this time", "abhi interest nahi hai": its own words with a "for now"; weaker, so a request to call
     later said with it wins, and the script confirms it */
  { id: 'notint', s: 0.78, re: r('\\b(?:not interested|no interest|interest nahi|interested nahi|nahi chahiye|do not want|do not need|not required)\\b'), unless: /\b(?:whatsapp|sms|message|link|details|call|phone)\b/ },

  { id: 'wa', s: 0.88, re: r('\\bwhatsapp\\b'), neg: true },
  { id: 'sms', s: 0.9, re: r('\\b(?:sms|text message|text me|send a text|by text|normal message|simple message|msg)\\b'), neg: true },
  { id: 'sms', s: 0.88, re: r('\\bmessage (?:kar|bhej|pe|par|me|mein|karo|kardo|kar do|kijiye)\\b|\\bmessage me\\b'), neg: true, unless: /\bwhatsapp\b/ },
  { id: 'sms', s: 0.92, re: r('\\bwhatsapp\\b.{0,12}\\b(?:nahi|nahin|not|na|no|band|mat|mut)\\b|\\b(?:no|not|nahi|do not (?:use|have)|without)\\b.{0,12}\\bwhatsapp\\b') },

  { id: 'card', s: 0.95, re: r('\\b(?:card (?:number|no|details|detail|ka number|ki details|ke details|number bata\\w*)|cvv|otp|upi pin|atm pin|pin(?! code)|password|expiry date|account (?:number|details|no)|bank details|net banking (?:password|id))\\b') },

  { id: 'details', s: 0.9, re: NEAR('send|bhej\\w*|share|mail|email|whatsapp|forward|dikhao|dikhaiye', 'details?|information|info|quotes?|quotation|brochure|jaankari|jankari|sab kuch|everything|in writing|likh ke|likhkar|comparison|options|compare', 25) },

  { id: 'skip', s: 0.88, re: r('\\b(?:rather not|prefer not|not telling|nahi bataunga|nahi bataungi|nahi batana|batana nahi|skip|does not matter|leave it|chhodo|chhod do|chodo|jaane do|jane do|mat poocho|mat puchho|kya fark|no comment|private)\\b') },
  { id: 'insother', s: 0.92, re: r('\\b(?:another|other|different|some other|kisi aur|dusri|doosri|alag)\\b.{0,10}\\b(?:company|insurer|insurance)\\b|\\b(?:bank|online|website|app|policybazaar|acko|digit|dealer|agent|showroom)\\b') },
  { id: 'expsame', s: 0.88, re: r('\\b(?:same (?:time|date|month)|next year|agle saal|agle sal|ek saal|one year|a year from|isi time|isi date|same time next)\\b') },
  { id: 'expskip', s: 0.88, re: r('\\b(?:not sure|no idea|do not know|do not remember|pata nahi|maloom nahi|malum nahi|yaad nahi|not know|pakka nahi|dekhna padega|idea nahi)\\b') },
];

const NEG_BEFORE = /\b(?:not|no|nahi|nahin|mat|never|dont|without|na)\s+(?:\S+\s+){0,2}$/;
const NEG_AFTER = /^\s*(?:\S+\s+)?(?:nahi|nahin|mat|not|never)\b/;
const NEG_BEFORE_STRICT = /\b(?:not|nahi|nahin|never|have not|has not)\s+(?:yet\s+)?$/;

/** Roman spelling variants speech to text and typing give, in one form */
const CANON: Array<[RegExp, string]> = [
  [/\b(?:nahin|nhi|nahee|nahiin|nai)\b/g, 'nahi'], [/\b(?:pls|plz|plez)\b/g, 'please'],
  [/\b(?:whats app|what is app|watts app|wats app|watsapp|watsap|whatsup|whatsap|wattsapp|vatsap|whtsapp|whatapp|what app|whats up|what s app|what sap|what sapp|whatsaap)\b/g, 'whatsapp'],
  [/\bs m s\b/g, 'sms'], [/\bi d v\b/g, 'idv'], [/\bn c b\b/g, 'ncb'], [/\be m i\b/g, 'emi'], [/\bu p i\b/g, 'upi'],
  [/\bo t p\b/g, 'otp'], [/\bc v v\b/g, 'cvv'], [/\br c\b/g, 'rc'], [/\bp a cover\b/g, 'pa cover'], [/\bl i c\b/g, 'lic'],
  [/\b(?:zero dep\w*|zero dip|zero deep|zero depreciation|0 dep\w*)\b/g, 'zerodep'],
  [/\b(?:no |the )?claims? (?:bonus|discount)\b/g, 'ncb'],
  [/\b(?:no problem|no issues?|no worries|koi baat nahi|koi dikkat nahi|koi problem nahi|not a problem)\b/g, 'ok'],
  // "why not" is a yes; "kyun nahi sun rahi" (why aren't you listening) is not
  [/\b(?:kyun nahi|kyon nahi|kyu nahi|why not)\b(?!\s+(?:sun|sunti|sunte|suna|bol|boli|bola|samajh|samjh|samjha|samjhi|kar|karti|karte|kiya|ho|de|di|diya|aa|aaya|aayi|mil|mila|listen|listening|hear|understand|call|called|tell|told|say|said|you|aap|tum|ji)\w*\b)/g, 'ok'],
  [/\b(?:kyon|kiyon|kyu|kyoon)\b/g, 'kyun'], [/\b(?:kia)\b/g, 'kya'], [/\b(?:gadi|gaari|gari)\b/g, 'gaadi'],
  [/\b(?:hai na)\b/g, 'hai'],
  // "I am not busy, tell me" is a yes to "do you have a minute?"
  [/\b(?:not|no longer|nahi) (?:busy|driving|in a meeting)\b|\b(?:busy|bizy) (?:nahi|nahin) (?:hoon|hu|hun|hai)\b/g, 'free'],
  [/\b(theek|thik|sahi|nahi|kya|ok|kar diya|ho gaya) h\b/g, '$1 hai'], [/\b(?:i ll|ill)\b/g, 'i will'],
];

/** the text cues read: the English rendering and the customer's own words, Devanagari in Roman spelling */
export function cueText(english: string, native = ''): string {
  const parts = [...new Set([english, native].filter(s => s && s.trim()).map(s => {
    let t = ' ' + cleanEnglish(romanizeHindi(s)).replace(/-/g, ' ') + ' ';
    for (const [re, rep] of CANON) t = t.replace(re, rep);
    return t.replace(/\s+/g, ' ').trim();
  }))];
  return parts.join(' | ');
}

/** every cue heard, in the order said; one hit per intent (its strongest) */
export function findCues(text: string): CueHit[] {
  const best = new Map<string, CueHit>();
  for (const c of CUES) {
    if (c.unless && c.unless.test(text)) continue;
    const re = new RegExp(c.re.source, 'g');
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (m[0] === '') { re.lastIndex++; continue; }
      const before = text.slice(Math.max(0, m.index - 30), m.index);
      if (c.neg && ((c.neg === 'strict' ? NEG_BEFORE_STRICT : NEG_BEFORE).test(before) || NEG_AFTER.test(text.slice(m.index + m[0].length, m.index + m[0].length + 20)))) continue;
      const prev = best.get(c.id);
      if (!prev || c.s > prev.s) best.set(c.id, { id: c.id, s: c.s, at: m.index, end: m.index + m[0].length });
      break;
    }
  }
  return [...best.values()].sort((a, b) => a.at - b.at);
}
