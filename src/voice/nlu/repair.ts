/* Repair: what a person says on a phone call when the conversation itself went wrong, not an answer to the question.
   "You're not listening", "wait", "say that again", "slowly", "hello? are you there?", "I don't understand". On a
   human call these come before anything else: the speaker stops, owns it and re-asks. So when one is heard and the
   script offers its intent (`rep_*`, offered at every point, the identity check included), it beats every other reading
   (rules.ts), with three exceptions that a person would also honour: do not call and a request for a person (checked
   first: compliance), and a named language ("talk in English" is followed, not apologised for).

   Two strengths:
   - strong: the complaint or request is the point ("why were you not listening to me", "repeat please", "dheere
     boliye", "samajh nahi aaya"). It wins.
   - weak: a lead-in that asks for the floor or checks the line ("listen, ...", "wait, ...", "hello?", "maine bola
     na ..."). Alone it is the repair; followed by a clear answer, the answer is what the customer means
     ("ek minute, haan main hi bol raha hoon" is `me`) and the lead-in only lowers the confidence of an ending.

   Matched on the customer's words in Roman letters: English, Hinglish, Hindi in Devanagari read through its Roman
   spelling and English written in Devanagari ("व्हाय वेयर यू नॉट लिसनिंग टू में" reads "why were you not listening to
   mein"); a few Tamil phrases on the native text. */
import { LANGUAGE_NAMES } from './lexicon.js';
import { cleanEnglish, romanizeHindi } from './normalize.js';

export const REPAIR_IDS = ['rep_notlistening', 'rep_confused', 'rep_slow', 'rep_repeat', 'rep_wait', 'rep_hello'] as const;
export type RepairId = typeof REPAIR_IDS[number];
export const IS_REPAIR = /^rep_/;

/** where a repair's own intent is not on offer, the nearest one that may be: saying the question again is the safe
    answer to any of them. Ria's script offers all six at every point (the identity check too), so this only serves a
    script that offers a plain "repeat" or fewer repairs. */
export const REPAIR_FALLBACK: Readonly<Record<RepairId, readonly string[]>> = {
  rep_notlistening: ['rep_repeat', 'repeat'],
  rep_confused: ['rep_repeat', 'repeat'],
  rep_slow: ['rep_repeat', 'repeat'],
  rep_repeat: ['repeat', 'again', 'say_again', 'pardon'],
  rep_hello: ['rep_repeat', 'repeat'],
  rep_wait: [],
};

interface RepairCue {
  id: RepairId;
  re: RegExp;
  /** a lead-in that yields to a clear answer said with it */
  weak?: boolean;
  /** only when it is all that was said (with fillers): "what?", "sorry?", "hello?" */
  whole?: boolean;
}

const r = (s: string) => new RegExp('\\b(?:' + s + ')\\b');
const W = (s: string) => new RegExp('^(?:' + s + ')$');

/* word groups */
const YOU = 'you|u|aap|ap|tum|tu';
/** words between "you" and "not" in "you were really not listening", "aap meri baat nahi sun rahi" */
const YOU_FILL = '(?:(?:are|were|r|is|do|did|does|have|had|can|could|will|would|still|just|even|really|clearly|obviously|simply|why|kyun|kyon|ji|meri|mera|hamari|humari|mujhe|mujhko|hamein|humein|hume|baat|hi|to|toh|bilkul|kabhi|bhi|log|madam|sir)\\s+){0,4}';
const NOT_FILL = '(?:(?:even|really|properly|carefully|at all|hi|meri|baat|bhi|to|toh|mujhe|me|ek|ki)\\s+){0,3}';
const LISTEN = 'listen\\w*|hear|hearing|heard|sun|sunti|sunte|sunta|suna|sunna';
const UNIT = 'minute|minutes|min|mins|second|seconds|sec|secs|moment|minat|pal';
const SAY_IT = 'bolo|boliye|bolna|bol|bolie|batao|bataiye|batana|kahiye|kaho|sunao|sunaiye|suna do';

const CUES: RepairCue[] = [
  /* ---------- "you are not listening": a complaint about Ria ---------- */
  { id: 'rep_notlistening', re: r('(?:' + YOU + ')\\s+' + YOU_FILL + '(?:not|never|nahi)\\s+' + NOT_FILL + '(?:' + LISTEN + ')') },
  { id: 'rep_notlistening', re: r('(?:are|r) (?:you|u) (?:even |really |actually |not |at all )?listening|not listening to (?:me|mein|what i|my)|nobody is listening|no one is listening|you never listen|you do not listen|you are not hearing') },
  { id: 'rep_notlistening', re: r('you (?:keep|kept) (?:on )?(?:talking|speaking|going on)|you are (?:not stopping|still talking)|(?:please )?stop (?:talking|speaking)|(?:do not|stop|please do not) interrupt\\w*|interrupt (?:mat|na|nahi)|you (?:do not|did not) understand me|you are not understanding') },
  // Hinglish: "aap sun nahi rahi", "sunti hi nahi ho", "meri baat nahi sun rahi", "aap sun rahi ho ya nahi"
  { id: 'rep_notlistening', re: r('(?:' + YOU + ')(?:\\s+\\S+){0,3}\\s+sun (?:hi )?(?:nahi|na) (?:rahi|rahe|raha|rahin|pa|paa|paati|paate|sakti|sakte)|sun (?:hi )?nahi (?:rahi|rahe|rahin) (?:ho|hain|hai)|nahi sun (?:rahi|rahe|rahin) (?:ho|hain|hai|aap|tum)|(?:sunti|sunte) (?:hi )?nahi(?! (?:hoon|hu|hun)\\b)|sun (?:rahi|rahe|raha) (?:ho |hain |hai )?(?:ya nahi|ki nahi|bhi ya)|(?:meri|hamari|humari) baat (?:hi |to |toh )?(?:nahi|na) sun\\w*|(?:aapne|tumne|apne) (?:meri baat )?(?:suna|suni) (?:hi )?nahi|(?:aap|tum) meri baat (?:bhi )?sun (?:rahi|rahe|raha) (?:ho|hain|hai)(?: (?:ki|ya) nahi| kya| na)?$|koi sun (?:hi )?nahi (?:raha|rahi)|(?:' + YOU + ') samajh (?:hi )?nahi (?:rahi|rahe|raha|pa|paa|paati)') },
  { id: 'rep_notlistening', re: r('beech (?:mein|me|main) (?:mat|na|nahi) (?:bolo|boliye|bolna|bol|boliyega)|chup (?:raho|rahiye|ho jao|ho jaiye|karo|kijiye|rahe)|(?:bolti|bolte|bole) (?:hi )?(?:ja|jaa) (?:rahi|rahe|raha)|sirf (?:aap|tum) (?:hi )?bol (?:rahi|rahe)|mujhe (?:bhi )?bolne (?:nahi|hi nahi) (?:de|diya|dete|deti)') },
  /* ---------- "listen", "suniye", "I told you": asking for the floor (a lead-in) ---------- */
  { id: 'rep_notlistening', weak: true, re: r('listen(?: to me)?(?: first| please| carefully| properly| once)?|please listen|just listen|hear me out|excuse me|suno|suniye|sunie|suniyega|sun lo|sun lijiye|suno zara|zara suniye|zara suno|ek baat suniye|ek baat suno|(?:meri|hamari) baat (?:to |toh |pehle )?(?:suno|suniye|sunie|sun lo|sun lijiye|suniyega)|pehle meri baat|mujhe (?:bhi )?bolne (?:do|dijiye|to do|dijie)|bolne (?:do|dijiye|to do|dijie)|let me (?:speak|talk)(?! (?:to|with|it over)\\b)|let me (?:finish|complete|say something)') },
  { id: 'rep_notlistening', weak: true, re: r('i (?:have )?(?:already |just )?(?:told|said)(?: (?:you|it|this|that|na))?(?: (?:already|before|earlier|(?:so )?many times|twice|again))?|(?:maine|main ne|mene) (?:pehle hi |already |abhi |aapko |to |toh )?(?:bola|kaha|bataya|boli|batayi|bol diya|bata diya|keh diya)(?: na| tha| hai)?|(?:bola|kaha|bataya) (?:na|to tha|toh tha) (?:maine|main ne)?') },

  /* ---------- "I don't understand" ---------- */
  { id: 'rep_confused', re: r('i (?:do|did|can|could) not (?:really )?understand|(?:do|did|can|could) not understand|not understanding|i am (?:getting |a bit |little |very |so )?confus\\w*|confusing|confused|what do you mean|what does (?:that|this|it) mean|what is the meaning|meaning kya|matlab kya|kya matlab|kya matlb|iska matlab|uska matlab|not clear to me|unclear|explain (?:again|properly|clearly|simply)|(?:say|tell|explain) (?:it )?(?:simply|in simple words)|in simple (?:words|language)|simple (?:words|bhasha) (?:mein|me)|aasan (?:shabdon|bhasha) (?:mein|me)') },
  { id: 'rep_confused', re: r('samajh (?:nahi|nai|na) (?:aaya|aayi|aa|aata|aati|i|aa raha|aa rahi|paya|paayi|payi|paaya)|samajh (?:mein|me|main) (?:nahi|nai)|(?:samjha|samjhi|samjhe) (?:nahi|nai)|(?:nahi|nai) (?:samjha|samjhi|samjhe)|kuch (?:bhi )?(?:samajh|samjha|samjhi) nahi|(?:samjhaiye|samjhao|samjhaao) (?:dobara|phir se|fir se|thoda|aaram se|theek se)|kya (?:bol|keh|kah) (?:rahi|rahe|raha) (?:ho|hain|hai|aap)|kya kehna chah\\w*|puriyala|puriyalai|puriyale|puriyavillai|puriyalainga') },

  /* ---------- "slowly" ---------- */
  { id: 'rep_slow', re: r('(?<!(?:internet|network|net|signal|phone|app|website|site|server|process|payment|link) (?:is |was |bahut |very |too |so |hai )?)slow(?:ly|er)?(?! (?:internet|network|net|phone|signal|hai|he|chal)\\b)|slow down|too fast|so fast|very fast|(?:bahut|itna|itni|kaafi|zyada) fast|fast fast|fast (?:mat|na|nahi) (?:bolo|boliye|bol)|fast bol (?:rahi|rahe|raha)|jaldi jaldi (?:mat|na|bol\\w*)|itni jaldi (?:mat|na|bol\\w*|kyun)|dheere|dhire|dheeme|dhime|aaram se (?:bolo|boliye|bataiye|batao|bol|boliyega)|aahista|ahista|ruk ruk (?:ke|kar)|mella|mellama|medhuva') },

  /* ---------- "say that again" ---------- */
  { id: 'rep_repeat', re: r('repeat\\w*|say (?:that|it|this) again|(?:tell|give|read) me (?:the |that |this |your )?(?:amount|premium|price|figure|number|date|time|details|offer)(?: once)? again|(?:tell|say) (?:me )?(?:that|it|this) (?:once )?again|say again|come again|pardon|once more|one more time|again please|please again|(?:can|could) you say (?:that|it) again|what did you (?:just )?say|what was that|what (?:was|is) the (?:amount|premium|price|date|time) again|i did not (?:catch|get|hear)|i could not (?:hear|catch|get)|i can not hear|did not hear (?:you|that|it|properly)|could not hear|not audible|(?:voice|awaaz|aawaz|awaz) (?:is )?(?:breaking|not clear|cutting|kat|toot|tut|clear nahi|saaf nahi)\\w*|breaking up|you are breaking|line is bad|network (?:issue|problem|is bad)') },
  { id: 'rep_repeat', re: r('(?:awaaz|aawaz|awaz|aavaaz) (?:nahi|nai|thik se nahi|theek se nahi|saaf nahi) (?:aa|aayi|aaya|aai)\\w*|sunai (?:nahi|nai) (?:de|diya|di|aa|aaya|aayi)\\w*|(?:maine|main|mujhe) (?:theek se |thik se )?(?:sun|suna|suni) (?:nahi|nai)|sun nahi (?:paya|paayi|paaya|payi|saka|saki)|(?:phir se|phir|fir se|dobara|dubara|ek baar aur|ek baar phir|ek baar fir|once again) (?:' + SAY_IT + ')|kya (?:bola|boli|bole|kaha|kahaa|bataya) (?:aapne|apne|tumne)?|ek baar (?:aur|phir|fir)|thirumba sollunga|thirumba sollu|marubadiyum sollunga|thiruppi sollunga') },
  { id: 'rep_repeat', whole: true, re: W('(?:sorry|what|huh|pardon|eh|kya|enna|ennaa|ennanga|haan kya|ji kya|kya ji|sorry what|what sorry|sorry kya|kya sorry|sorry sorry|what what|kya kya|sorry come again|sorry say again|sorry ma am|sorry madam|sorry sir|what madam|what sir|sorry i missed (?:that|it))') },

  /* ---------- "wait", "ek minute" ---------- */
  { id: 'rep_wait', weak: true, re: r('wait(?! (?:for|till|until|tak)\\b)(?: (?:a|one|1) (?:' + UNIT + '))?(?: please)?|wait karo|wait kijiye|wait kariye|wait karna|hold on|hang on|hold the line|please hold|hold please|hold karo|hold kijiye|hold kariye|(?<!\\b(?:have|got|has|for|in|after|within|take|takes|took|only|spare)\\s)(?:just )?(?:a|one|1|ek|do|2) (?:' + UNIT + ')(?! (?:baad|mein|me|ke|later|after|call|before|pehle|ka|ki|hai|he|h|baat|time|de|nikal|free|is|ok|okay|only|bas|left|to talk|for you)\\b)|give me (?:a|one|1|two|2) (?:' + UNIT + ')|ruko|rukiye|rukie|ruk jao|ruk jaiye|ruk jaye|ruk jayie|ruko zara|zara ruko|thoda ruko|thodi der ruko|line (?:pe|par) (?:rahiye|raho|rahe)|abhi (?:aaya|aayi|aata hoon|aati hoon|aata hu|aati hu)|oru nimisham|oru nimidam|wait pannunga') },

  // "hold", said alone, asks her to wait
  { id: 'rep_wait', weak: true, whole: true, re: W('(?:please )?hold(?: please)?') },

  /* ---------- "hello? are you there?" ---------- */
  { id: 'rep_hello', weak: true, whole: true, re: W('(?:(?:haan|han|ha|haa|ji|haanji|hanji|arre|are|oh|o)\\s+)*(?:hello|helo|hallo|hullo|halo|hullo)(?:\\s+(?:hello|helo|hallo|halo|ji|haan|han|ha|sir|madam|maam|ma am|mam|bhai|hai|haan ji))*') },
  { id: 'rep_hello', weak: true, re: r('are (?:you|u) (?:still )?there|you there|r u there|(?:is )?any ?(?:one|body) there|is somebody there|still (?:on the line|there)|(?:can|could) (?:you|u) (?:hear|here) me|do you (?:hear|here) me|am i audible|is my voice (?:coming|audible|clear|reaching)|my voice is (?:coming|audible)|(?:kya )?(?:aap|tum) (?:wahan|wahaan|line pe|line par) (?:ho|hain|hai)|line (?:pe|par) (?:ho|hain|hai) (?:kya|na)|(?:meri )?(?:awaaz|aawaz|awaz) (?:aa rahi|pahunch rahi) (?:hai|he)|sunai de (?:raha|rahi) (?:hai|he)|(?:aap|tum) sun (?:rahi|rahe|raha) (?:ho|hain|hai)|sun (?:rahi|rahe) ho (?:kya|na)|(?<!\\b(?:main|mai|mein|hum|ham)\\s)sun (?:rahi|rahe|raha) (?:ho|hain|hai)(?! (?:na|ki|ya) nahi)|kahan (?:gayi|gaye|chali gayi|chale gaye)|irukkingala|irukeengala|kekkudha|kekkutha') },
];

/** the same requests in Tamil script (the Roman reading of Tamil covers only a few words) */
const NATIVE: Array<{ id: RepairId; re: RegExp; weak?: boolean }> = [
  { id: 'rep_repeat', re: /திரும்ப சொல்லுங்க|மறுபடியும் சொல்லுங்க|திருப்பி சொல்லுங்க/u },
  { id: 'rep_confused', re: /புரியல|புரியவில்லை|புரியலை/u },
  { id: 'rep_slow', re: /மெதுவா|மெதுவாக/u },
  { id: 'rep_wait', weak: true, re: /ஒரு நிமிஷம்|ஒரு நிமிடம்|வெயிட்/u },
  { id: 'rep_hello', weak: true, re: /கேக்குதா|கேட்குதா|இருக்கீங்களா/u },
];

/** among strong repairs, the order a person would answer them ("I don't understand, say it again slowly" is confused) */
const RANK: Record<RepairId, number> = { rep_notlistening: 0, rep_confused: 1, rep_slow: 2, rep_repeat: 3, rep_wait: 4, rep_hello: 5 };

/** a language named in the answer: a request to switch, which the call follows instead of apologising */
const LANGUAGE_WORDS = /\b(?:language|languages|bhasha|bhasa|bhaasha|zubaan)\b/;

/** spelling variants speech to text gives, in one form (a subset of cues.ts's: "kyun nahi" stays as said here) */
const CANON: Array<[RegExp, string]> = [
  [/\b(?:nahin|nhi|nahee|nahiin|nai)\b/g, 'nahi'], [/\b(?:pls|plz|plez)\b/g, 'please'], [/\b(?:kia)\b/g, 'kya'],
  [/\b(?:awaz|aawaz|aavaaz|avaaz|awaaj)\b/g, 'awaaz'], [/\b(?:helo|hallo|hullo|halo|hellow|hlo)\b/g, 'hello'],
  [/\b(?:suniye|suniya|suniyee|sunie|suniyega)\b/g, 'suniye'], [/\bwa+i+t\b/g, 'wait'], [/\b(?:samaj|samjh|samaz)\b/g, 'samajh'],
  [/\bi\s+m\b/g, 'i am'], [/\bu\b/g, 'you'], [/\br\b/g, 'are'],
];

export interface RepairHit { id: RepairId; weak: boolean; at: number; end: number }
export interface Repair {
  /** the repair the answer is, by strength and then by RANK */
  id: RepairId;
  weak: boolean;
  /** every repair heard */
  hits: RepairHit[];
  /** what is left of the (Roman) words once the repair words are taken out: the answer said with a lead-in */
  residue: string;
}

/** the words as the repair patterns read them */
export function repairText(text: string): string {
  let t = ' ' + cleanEnglish(romanizeHindi(text)).replace(/-/g, ' ') + ' ';
  for (const [re, rep] of CANON) t = t.replace(re, rep);
  return t.replace(/\s+/g, ' ').trim();
}

const FILLER = /\b(?:um|uh|umm|uhh|hmm|hm|er|ah|oh|aa|mm|mmm|huh|arre|are|ok|okay|ji|haan|han|ha|please|so|and|but|na|toh|to|yaar|bhai|madam|maam|ma am|sir|achha|accha|acha)\b/g;
const isFiller = (s: string) => !s.replace(FILLER, ' ').trim();

/** the repair in an answer, or null. `english` is the words as heard or translated, `native` the customer's own
    script when it differs. */
export function detectRepair(english: string, native = ''): Repair | null {
  const t = repairText(english);
  const n = native && native !== english ? repairText(native) : '';
  // "talk to me in English", "I don't understand Hindi": a language request, not a repair
  const nat = native.normalize('NFC');
  if (LANGUAGE_WORDS.test(t) || LANGUAGE_WORDS.test(n) || LANGUAGE_NAMES.some(([re]) => re.test(t) || re.test(n) || re.test(nat))) return null;
  const hits: RepairHit[] = [];
  const spans: Array<[number, number]> = [];
  for (const [part, isMain] of [[t, true], [n, false]] as const) {
    if (!part) continue;
    // fillers do not stop "hello?" or "what?" from being all that was said
    const bare = part.replace(/\b(?:um|uh|umm|uhh|hmm|hm|er|ah|oh|mm|mmm)\b/g, ' ').replace(/\s+/g, ' ').trim();
    for (const c of CUES) {
      if (c.whole) {
        if (c.re.test(bare)) { hits.push({ id: c.id, weak: !!c.weak, at: 0, end: part.length }); if (isMain) spans.push([0, part.length]); }
        continue;
      }
      const g = new RegExp(c.re.source, 'g');
      let found = false;
      for (let m = g.exec(part); m; m = g.exec(part)) {
        if (m[0] === '') { g.lastIndex++; continue; }
        if (!found) hits.push({ id: c.id, weak: !!c.weak, at: m.index, end: m.index + m[0].length });
        found = true;
        if (isMain) spans.push([m.index, m.index + m[0].length]);
      }
    }
  }
  for (const c of NATIVE) if (c.re.test(nat)) hits.push({ id: c.id, weak: !!c.weak, at: 0, end: 0 });
  if (!hits.length) return null;
  // a phrase that is a strong repair is not also counted as the weak one it contains ("hold on, say that again")
  // strong before weak; strong ones by RANK, weak ones as said first ("ruko ruko, suniye" is the wait)
  const best = [...hits].sort((a, b) => Number(a.weak) - Number(b.weak) || (a.weak ? a.at - b.at || RANK[a.id] - RANK[b.id] : RANK[a.id] - RANK[b.id] || a.at - b.at))[0];
  // the words outside every repair phrase (overlapping phrases merged first)
  const merged: Array<[number, number]> = [];
  for (const [a, b] of spans.sort((x, y) => x[0] - y[0])) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  let residue = t;
  for (const [a, b] of merged.reverse()) residue = residue.slice(0, a) + ' ' + residue.slice(b);
  residue = residue.replace(/\s+/g, ' ').trim();
  return { id: best.id, weak: best.weak, hits, residue: isFiller(residue) ? '' : residue };
}
