/* Does an inbound WhatsApp or SMS reply ask us to stop? Customers write "STOP" in many
   ways ("Stop.", "S T O P", "stopp", "pls stop", "unsubscribe", "don't call me"), and
   in Hindi or Tamil. A reply that clearly asks to stop puts the customer on the
   do-not-call list; a longer message that only mentions the word is left for a person to
   read, because "don't stop the renewal" must not end contact. */

/** Whole replies (letters only, spaces removed, lower case) that mean stop. */
const STOP_REPLIES = new Set<string>([
  'stop', 'stopp', 'stoppp', 'stp', 'stopall', 'stopit', 'stopnow', 'pleasestop', 'plsstop', 'plzstop', 'stopplease', 'stoppls',
  'unsubscribe', 'unsub', 'optout', 'end', 'quit', 'cancel', 'removeme',
  'stopcalling', 'stopcallingme', 'stopcalls', 'stopmessages', 'stopmessaging', 'stopsending', 'stopsendingmessages',
  'dontcall', 'dontcallme', 'donotcall', 'donotcallme', 'dontcontactme', 'donotcontactme', 'dontmessageme', 'donotdisturb', 'dnd',
  'nomorecalls', 'nomoremessages', 'nomore',
  // Hindi, in Latin letters and in Devanagari
  'bandkaro', 'bandhkaro', 'bandkijiye', 'bandhkijiye', 'callmatkaro', 'phonematkaro',
  'बंद', 'बंदकरो', 'बंदकरें', 'बंदकीजिए', 'कॉलमतकरो', 'फोनमतकरो',
  // Tamil
  'நிறுத்து', 'நிறுத்துங்கள்', 'நிறுத்தவும்', 'அழைக்கவேண்டாம்', 'கால்பண்ணவேண்டாம்',
]);

/** Letters of any script and digits only, lower case, no spaces or punctuation. */
function squash(text: string): string {
  return text.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '');
}

/** True when the reply as a whole asks us to stop contacting the customer. */
export function isStopReply(text: string | null | undefined): boolean {
  if (!text) return false;
  const s = squash(text);
  if (!s) return false;
  if (STOP_REPLIES.has(s)) return true;
  // "STOP 2291", "Stop!!! wrong number": a reply that starts with the word and says little else
  const words = text.normalize('NFC').toLowerCase().split(/[^\p{L}\p{M}\p{N}']+/u).filter(Boolean);
  const first = words[0] ?? '';
  return words.length <= 4 && /^(stop+|stp|unsubscribe)$/.test(first);
}
