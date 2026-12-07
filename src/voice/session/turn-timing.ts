/* Prompt-aware endpoint timing for the current turn. The runtime receives completed utterances
   from the REST STT interface, so this is a conservative rule set; streaming semantic scores
   can replace it once the provider exposes partial transcripts. */

export interface TurnTiming {
  endPauseMs: number;
  yesNoEndPauseMs: number;
  openQuestionEndPauseMs: number;
  numberGroupPauseMs: number;
}

const NUMBER_PROMPT = /\b(?:budget|premium|amount|gst|phone|mobile|address|digits?|pin\s*code|registration\s*(?:number|no\.?))\b/i;
const YES_NO_START = /\b(?:am|are|is|do|does|did|can|could|will|would|have|has|had|may|should|shall)\s+(?:i|you|we|it|they|he|she)\b/i;
const OPEN_CONTENT = /\b(?:what|how|where|which|when|who|why|tell\s+me|describe|explain|walk\s+me\s+through)\b/i;

/** Use a longer boundary while the caller is spelling or grouping a value. */
export function endpointPauseForPrompt(prompt: string, timing: TurnTiming): number {
  const flat = prompt.split(/\n/).join(' ').trim();
  const question = flat.match(/[^?]*\?/g)?.at(-1)?.trim() ?? flat;
  if (NUMBER_PROMPT.test(question)) return timing.numberGroupPauseMs;
  if (question.includes('?') && OPEN_CONTENT.test(question)) return timing.openQuestionEndPauseMs;
  if (question.includes('?') && YES_NO_START.test(question)) return timing.yesNoEndPauseMs;
  if (question.includes('?')) return timing.openQuestionEndPauseMs;
  return timing.endPauseMs;
}
