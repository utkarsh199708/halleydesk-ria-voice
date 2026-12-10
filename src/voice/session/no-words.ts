/* An utterance whose words are none, or only the sounds people make while thinking ("hmm", "umm", "हम्म"), is not an
   answer (see call-session.ts). Sounds that can mean yes ("mhm", "uh-huh", "haan") are words, and so is anything with a
   letter or digit outside this short list. */

const FILLERS = new Set([
  'hm', 'hmm', 'hmmm', 'hmmmm', 'mm', 'mmm', 'mmmm', 'um', 'umm', 'ummm', 'uh', 'uhh', 'uhhh', 'ah', 'ahh', 'aah', 'er', 'erm', 'eh',
  'हम्म', 'हम्म्म', 'ह्म', 'ह्म्म', 'उम्म', 'उम', 'अम्म', 'अं', 'उं', 'ऊं', 'आं',
]);

/** true when `text` holds no words, or only filler sounds */
export function noWords(text: string): boolean {
  const tokens = String(text ?? '').toLowerCase().normalize('NFC').match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  return tokens.every((t) => FILLERS.has(t));
}
