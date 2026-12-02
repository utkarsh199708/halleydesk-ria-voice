/* What the customer's browser is told about a line Ria says (LINE_TOPIC): the caption, and for a language whose
   lines are spoken in another script than they are shown in (Hinglish: shown in Roman letters, spoken from
   Devanagari) the words to speak and the voice's locale. A browser speaking an unvoiced line must say the same
   words Sarvam would be given, so the spoken form goes with the caption. */
import type { LangCode } from '../../core/kernel.js';
import { displayText } from '../../core/format.js';
import { getPack, hasPack } from '../../core/langs/index.js';
import { speechText } from '../text/index.js';
import type { LineMessage } from './contracts.js';

export interface SaidLine { text: string; lang: LangCode; speak?: string; voiced?: boolean }

/** the LINE_TOPIC message for a line event of the call session */
export function lineMessage(line: SaidLine): LineMessage {
  const msg: LineMessage = { text: displayText(line.text), lang: line.lang, ...(typeof line.voiced === 'boolean' ? { voiced: line.voiced } : {}) };
  const pack = hasPack(line.lang) ? getPack(line.lang) : null;
  const sp = pack?.speech;
  if (!sp || typeof line.speak !== 'string' || !line.speak.trim() || line.speak === line.text) return msg;
  // the voice's language spells the words: digits marked to be read one by one are spaced out, markup removed
  const speak = speechText(line.speak, sp.voiceLang).trim();
  if (!speak || speak === msg.text) return msg;
  const voice = hasPack(sp.voiceLang) ? getPack(sp.voiceLang).meta.providerCode : sp.voiceLang + '-IN';
  return { ...msg, speak, speakLang: voice };
}
