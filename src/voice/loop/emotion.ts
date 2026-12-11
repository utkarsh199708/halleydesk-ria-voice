/* Emotion matching (RR-281): a warmer, slower, apologetic delivery when the caller sounds
   annoyed, a brighter one after a yes, the default for everyone else.

   The caller's mood is read from their words (rules, no model): irritation words, repeated
   complaints, raised-voice markers in the transcript. It is not read from the audio. The style
   changes pace (through the per-request pace of RR-277) and may add a short apology in front of the
   reply. "Brighter" is expressed as a slightly faster pace and a higher expressiveness hint for
   voices that take one; whether it is audibly brighter is a listening check this module cannot
   make. The apology wording is new and needs the broker's approval. */
export type Mood = 'annoyed' | 'positive' | 'neutral';

export interface DeliveryStyle {
  mood: Mood;
  /** multiplier on the configured pace */
  pace: number;
  /** a lead-in apology to speak first, when one fits */
  apology?: string;
  /** 0 to 1: how much expressiveness to ask of a voice that has such a setting */
  expressiveness: number;
}

const ANNOYED = /\b(annoy(?:ed|ing)|irritat(?:ed|ing)|angry|fed up|stop calling|again and again|how many times|waste of (?:my )?time|nonsense|rubbish|useless|why (?:do|are) you (?:keep )?call|disturb|pareshan|bakwas|baar baar|tang)\b/i;
const POSITIVE = /\b(yes|yeah|sure|great|perfect|sounds good|go ahead|please do|okay|ok|haan|theek hai|badhiya|achha|accha)\b/i;
const NEGATED = /\b(no|not|don't|dont|nahi|nahin)\b/i;

/** read the mood from what the caller said; `lastTwo` are the two turns before, for repeated irritation */
export function moodOf(callerText: string, earlier: readonly string[] = []): Mood {
  const t = callerText.trim();
  if (ANNOYED.test(t) || (earlier.slice(-2).filter(e => ANNOYED.test(e)).length >= 1 && /\b(again|still|already)\b/i.test(t))) return 'annoyed';
  if (POSITIVE.test(t) && !NEGATED.test(t)) return 'positive';
  return 'neutral';
}

export interface EmotionConfig {
  enabled: boolean;
  annoyedPace: number;
  positivePace: number;
}
export const DEFAULT_EMOTION: EmotionConfig = { enabled: true, annoyedPace: 0.92, positivePace: 1.04 };

const APOLOGY: Record<string, string> = { en: 'I\'m sorry about that.', hi: 'Maaf kijiye.' };

export function deliveryStyle(mood: Mood, lang: string, cfg: EmotionConfig = DEFAULT_EMOTION): DeliveryStyle {
  const neutral: DeliveryStyle = { mood: 'neutral', pace: 1, expressiveness: 0.5 };
  if (!cfg.enabled || mood === 'neutral') return neutral;
  if (mood === 'annoyed') {
    const apology = APOLOGY[lang.toLowerCase().split(/[-_]/)[0]];
    return { mood, pace: cfg.annoyedPace, ...(apology ? { apology } : {}), expressiveness: 0.35 };
  }
  return { mood, pace: cfg.positivePace, expressiveness: 0.7 };
}
