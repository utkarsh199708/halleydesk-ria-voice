/* What the customer's browser is told about a line Ria says (LINE_TOPIC): the caption, and for a language whose
   lines are spoken in another script than they are shown in (Hinglish: shown in Roman letters, spoken from
   Devanagari) the words to speak and the voice's locale. A browser speaking an unvoiced line must say the same
   words Sarvam would be given, so the spoken form goes with the caption. The line's tone (src/core/langs/tone.ts)
   goes with it too, so the browser's voice says an apology softly and an amount slowly. */
import type { LangCode } from '../../core/kernel.js';
import { displayText } from '../../core/format.js';
import { getPack, hasPack } from '../../core/langs/index.js';
import { toneOf, type LineTone } from '../../core/langs/tone.js';
import { speechText } from '../text/index.js';
import type { LineMessage } from './contracts.js';

declare module './contracts.js' {
  interface LineMessage {
    /** how the line is said (src/core/langs/tone.ts); absent means neutral */
    tone?: LineTone;
  }
}

/** `key` is the script's line id ('offer1'), not the carrier's LineMessage.key: it only chooses the tone */
export interface SaidLine { text: string; lang: LangCode; speak?: string; voiced?: boolean; key?: string }

/** the LINE_TOPIC message for a line event of the call session */
export function lineMessage(line: SaidLine): LineMessage {
  const tone = toneOf(line.key);
  const msg: LineMessage = {
    text: displayText(line.text), lang: line.lang,
    ...(typeof line.voiced === 'boolean' ? { voiced: line.voiced } : {}),
    // neutral is the browser's default, so it is not sent
    ...(tone !== 'neutral' ? { tone } : {}),
  };
  const pack = hasPack(line.lang) ? getPack(line.lang) : null;
  const sp = pack?.speech;
  if (!sp || typeof line.speak !== 'string' || !line.speak.trim() || line.speak === line.text) return msg;
  // the voice's language spells the words: digits marked to be read one by one are spaced out, markup removed
  const speak = speechText(line.speak, sp.voiceLang).trim();
  if (!speak || speak === msg.text) return msg;
  const voice = hasPack(sp.voiceLang) ? getPack(sp.voiceLang).meta.providerCode : sp.voiceLang + '-IN';
  return { ...msg, speak, speakLang: voice };
}
