/* Requests that override whatever the script expects: a person, do not call, who is calling
   (or is this a machine), say that again. Checked first on every turn. */
import type { IntentOption } from '../contracts.js';
import { cleanEnglish } from './normalize.js';

export type OverrideKind = 'stop' | 'human' | 'who' | 'repeat';
export const OVERRIDE_ORDER: OverrideKind[] = ['stop', 'human', 'who', 'repeat'];

const LATER_WORDS = /\b(now|today|right now|at the moment|at this time|this time|till|until|before|after|later|tomorrow|evening|morning|afternoon|busy|driving|meeting)\b/;

const STOP: RegExp[] = [
  /\b(do not|never|stop|no more|not)\s+(call|calling|phone|phoning|ring|contact|disturb|bother)\w*\b.*\b(again|anymore|any more|ever|in future|back)\b/,
  /\bstop (calling|phoning|ringing|contacting|these calls)\b/,
  /\bnever (call|phone|contact|ring)\b/,
  /\b(remove|delete|take)\s+(my|me|this)\s*(number|name)?\s*(from|off)\b/,
  /\b(do not|dont) (call|phone|contact) (me|this number)\s*$/,
  /\b(do not disturb|dnd)\b/,
  /\bnot (call|phone|contact) (me )?(again|anymore|any more|ever)\b/,
  /\b(call|phone) (mat|mut) (karo|karna|kijiye|karein|kariye|karte|kare)\b/,
  /\b(dobara|phir se|fir se|kabhi bhi|kabhi|aage se)\b.{0,20}\b(call|phone)\b.{0,12}\b(mat|mut|nahi|nahin|na)\b/,
  /\b(call|phone) (karna|karne ki) (band|zarurat nahi)\b/,
  /\bnumber (hata|hatao|hata do|delete kar)\b/,
  /\b(inimel|inime|ini mel)\b.*\b(koopid|kooppid|kupid)\w*\b/,
  /\b(mera|my) number (hata|hatao|hata do|delete|remove|nikal)\w*\b/,
  /\b(remove|delete|erase|hata\w*)\s+(my|mera|this|the)\s+(mobile |phone )?(number|name|details|data)\b/,
  // "baar baar call mat karo", "roz roz call karna band karo"; the "nahi" of "baar baar call karte ho, sunte hi nahi
  // ho" belongs to the complaint about listening (a repair), not to the calls
  /\b(baar baar|roz roz|har din)\b.{0,20}\b(call|phone)\w*\s+(?:(?:karna|karne|kar|ka|ki)\s+)?(mat|mut|band|bandh|nahi|na)\b/,
  /\b(pareshan|disturb|tang)\s+(mat|na)\s+(karo|kijiye|karna|kariye|karein)\b/,
  /\b(calls?|phone) (band|bandh) (karo|kar do|kijiye|karein)\b/,
  /\b(never|kabhi) (ever )?(call|phone|contact)\b/,
  /\b(koopidatheenga|kooppidatheenga|koopidadheenga|kupidatheenga|koopida vendam)\b/,
  /\b(thirumba|marubadiyum|inimel|inime|ini mel)\b.{0,20}\b(call|phone|koopid\w*)\s*(pannatheenga|pannadheenga|pannaatheenga|pannatheengo|panna vendam|panna venaam|vendam|venaam)\b/,
  /\b(call|phone) (pannatheenga|pannadheenga|pannaatheenga|panna vendam|panna venaam)\b/,
];
const STOP_NATIVE: RegExp[] = [/கூப்பிடாதீங்க|கூப்பிட வேண்டாம்|அழைக்க வேண்டாம்/u, /(फोन|फ़ोन|कॉल) मत/u, /दोबारा (फोन|फ़ोन|कॉल) (मत|न)/u];
/* "abhi call mat karo, shaam ko karna" asks for a call later, not for no calls */
const HINGLISH_NOT_NOW = /\b(call|phone) (mat|mut|nahi|na)\b/;
const HINGLISH_LATER = /\b(abhi|kal|parso|shaam|sham|subah|dopahar|raat|baad|baje|busy|meeting|thodi der)\b/;
const HINGLISH_EVER = /\b(dobara|kabhi|phir|fir|aage se|band|baar baar|number)\b/;
/* "why did you not call me back?", "aapne phir se call nahi kiya": a complaint that a call did not come, not a request
   to stop calling (unless the request is said too) */
const NOT_CALLED = /^(?!.*\b(do not|dont|never|stop|mat|band|hata\w*|remove|delete)\b.{0,25}\b(call|phone|calling|contact)\w*\b)(?:.*\b(why|did|didn|kyun)\b.{0,25}\bnot (call|phone|ring|contact)\w*\b|.*\b(call|phone)\s+(nahi|nahin|na)\s+(kiya|kia|aaya|aya|ki|kara|karaya|karwaya|lagaya|mila)\b)/;

const HUMAN: RegExp[] = [
  /\b(speak|talk|connect|transfer|put me through|pass me|hand me over|give the phone)\b.{0,30}\b(person|human|someone|somebody|agent|executive|representative|manager|staff|officer|advisor|adviser|customer care|operator|real person|team)\b/,
  /\b(want|need|like|prefer|get me|give me)\s+(to talk to |to speak to |to speak with |to talk with )?(a |an |some |your )?(real |actual |live )?(person|human|agent|executive|representative|manager|operator|someone|somebody)\b/,
  /\b(is there|any) (a |any )?(real )?(person|human|agent|executive) (there|available|i can)\b/,
  /\b(insaan|aadmi|kisi|agent|manager|executive|staff|person|team|asli insaan)\s+(se|ko)\b.*\b(baat|connect|transfer|de do|dijiye)\b/,
  /\bkisi (insaan |aadmi |person |agent |senior |officer )?se baat (karao|karwao|karvao|karwa|kara|karni|karna hai|karwaiye|karaiye|karvaiye|chahiye|karwa do|kara do|karwa dijiye|kara dijiye)\b/,
  /\bkisi (insaan|aadmi|person|agent|senior|officer) se baat\b/,
  /\b(senior|manager|supervisor|team leader|executive|customer care|asli insaan|real insaan)\s+(se|ko)\s+(baat|connect|phone|call|de do|dijiye|transfer)\w*\b/,
  /\b(connect|transfer)\b.{0,15}\b(karo|kar do|kijiye|karwao|karaiye)\b/,
  /\b(insaan|human|real person) (se|ko|chahiye|do|dijiye)\b/,
  /\b(insaan|aadmi) (chahiye|se baat)\b/,
  /\b(aal|aalu|oru aal)\s*(kitta|kita)\b/,
  /\b(human|person|agent) please\b/,
  /^(a )?(human|person|agent|executive|operator)$/,
];
const HUMAN_NATIVE: RegExp[] = [/ஆள்கிட்ட|ஒருவரிடம் பேச/u, /(इंसान|आदमी|किसी) से बात/u];

const WHO: RegExp[] = [
  /\bwho (is|are) (this|you|calling|speaking|that)\b/,
  /\bwho is (it|on the line)\b/,
  /\bare you (a |an )?(robot|machine|bot|computer|recording|real|human|person|ai|artificial|automated|recorded)\b/,
  /\bis (this|that|it) (a |an )?(robot|machine|bot|computer|recording|recorded|real person|human|automated|ai|pre recorded|prerecorded)\b/,
  /\b(am i|i am) (talking|speaking) (to|with) (a |an )?(robot|machine|bot|computer|human|person|ai|real person)\b/,
  /\b(where|which company) are you calling from\b/,
  /\bwhere (are you )?(calling|speaking) from\b/,
  /\bwho gave you my number\b/,
  /\bwhy (are you|did you) call(ing)?\b/,
  /\bwhat is this (call )?(about|regarding|for)\b/,
  /^(robot|machine|bot)$/,
  /\b(kaun|kon) (bol|baat kar) (raha|rahi|rahe)\b/,
  /\baap kaun\b/,
  /\b(yaaru|yaar|yaru) (pesuradhu|pesurathu|pesureenga|neenga)\b/,
  /\b(robot|robota|robotaa|robo)\s*(va|vaa|ah|hai kya|ho kya)\b/,
  /\b(robot|machine|computer|bot|recording|recorded)\s+(ho|hai|hain|bol|se)\b/,
  /\b(ai|a i) (ho|hai|hain) (kya|na)\b/,
  /\b(insaan|insan|human) (ho|hai|hain) (ya|kya)\b/,
  /\b(real|asli) (ho|hai) (kya|ya)\b/,
];
const WHO_NATIVE: RegExp[] = [/ரோபோவா|யாரு பேசுறது|யார் பேசுவது|நீங்க யாரு/u, /कौन बोल|आप कौन|रोबोट हो/u];

const REPEAT: RegExp[] = [
  /\b(repeat|say (that|it|this) again|come again|pardon|once more|one more time|again please|please again)\b/,
  /\b(what did you say|what was that|did not (catch|get|hear|understand)|could not (hear|understand|catch)|can not (hear|understand)|not clear|not audible|voice is breaking|breaking up)\b/,
  /^(sorry|what|huh|pardon|eh|kya|enna|ennaa|ennanga)$/,
  /\b(phir se|dobara|fir se) (bolo|boliye|batao|bataiye|kahiye)\b/,
  /\b(thirumba|marubadiyum|thirupi|thiruppi) (sollunga|sollu|sonnunga)\b/,
  /\b(puriyala|puriyalai|samajh nahi aaya|samjha nahi|samajh nahi aya|samjhi nahi|samajh me nahi|samajh mein nahi|sunai nahi|awaaz nahi|aawaz nahi|awaz nahi|awaaz kat|kya bola|kya kaha|kya boli|kya bole)\b/,
];
const REPEAT_NATIVE: RegExp[] = [/திரும்ப சொல்லுங்க|மறுபடியும் சொல்லுங்க|புரியல/u, /फिर से बोल|दोबारा बोल|समझ नहीं/u];

/* "I'll ask my husband", "my agent handles it", "ghar pe kisi se baat karke batata hoon": the customer's own people,
   not a request to speak to one of ours */
const OWN_PEOPLE = /\b(my|mera|meri|mere|apne|apna|apni|our|hamara|humara|hamare)\s+(own\s+)?(insurance\s+)?(agent|advisor|adviser|dealer|husband|wife|son|daughter|father|mother|brother|family|papa|beta|bhai|boss|consultant)\b|\b(ghar|family|gharwal\w*|husband|wife|papa|beta|bete|bhai)\b.{0,25}\b(baat|puchh|pooch|discuss)\w*\b.{0,12}\b(karke|kar ke|karunga|karungi|kar lunga|kar lungi|bataunga|bataungi)\b|\b(baat|puchh|pooch)\w* (karke|kar ke) (bata|batata|batati|bataunga|bataungi|bolta|bolti)\w*\b/;

export function detectOverride(english: string, native = ''): OverrideKind | null {
  const raw = english.toLowerCase().trim();
  const e = cleanEnglish(english);
  const n = native.normalize('NFC');
  // "don't call me now, I'm driving" is a request to call later, not a do-not-call request
  const stopHit = STOP.some(r => r.test(e)) || STOP_NATIVE.some(r => r.test(n));
  const onlyNotNow = (/\b(do not|dont) (call|phone)\b/.test(e) && LATER_WORDS.test(e) && !/\b(again|anymore|any more|ever|never|stop)\b/.test(e))
    || (HINGLISH_NOT_NOW.test(e) && HINGLISH_LATER.test(e) && !HINGLISH_EVER.test(e));
  if (stopHit && !onlyNotNow && !NOT_CALLED.test(e)) return 'stop';
  if (!/\bare you (a |an )?(real )?(person|human)\b/.test(e) && !OWN_PEOPLE.test(e) && (HUMAN.some(r => r.test(e)) || HUMAN_NATIVE.some(r => r.test(n)))) return 'human';
  if (WHO.some(r => r.test(e)) || WHO_NATIVE.some(r => r.test(n))) return 'who';
  if (REPEAT.some(r => r.test(e)) || REPEAT_NATIVE.some(r => r.test(n)) || /^(sorry|what|pardon)\s*\?$/.test(raw)) return 'repeat';
  return null;
}

export const DEFAULT_OVERRIDE_IDS: Record<OverrideKind, string[]> = {
  stop: ['stop', 'dnc', 'do_not_call', 'dont_call', 'optout', 'opt_out'],
  human: ['human', 'person', 'agent', 'transfer', 'handover', 'wants_human'],
  who: ['who', 'robot', 'identity', 'who_is_calling', 'are_you_robot', 'bot', 'machine', 'faq_who'],
  repeat: ['rep_repeat', 'repeat', 'again', 'say_again', 'pardon'],
};

/** which offered option stands for an override: by id, or because its own examples are that request */
export function optionForOverride(kind: OverrideKind, options: IntentOption[], ids: Record<OverrideKind, string[]>): IntentOption | undefined {
  for (const id of ids[kind]) {
    const byId = options.find(o => o.id === id);
    if (byId) return byId;
  }
  return options.find(o => {
    const phrases = [o.label, ...o.examples].filter(Boolean);
    const hits = phrases.filter(p => detectOverride(p) === kind).length;
    return phrases.length > 0 && hits * 2 >= phrases.length && hits > 0;
  });
}

/** the override an option stands for, if any (such options take no yes/no meaning) */
export function overrideOfOption(o: IntentOption, ids: Record<OverrideKind, string[]>): OverrideKind | null {
  for (const k of OVERRIDE_ORDER) if (optionForOverride(k, [o], ids)) return k;
  return null;
}
