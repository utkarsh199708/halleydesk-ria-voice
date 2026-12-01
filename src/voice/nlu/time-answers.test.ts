import { describe, expect, it } from 'vitest';
import { classifyByRules } from './rules.js';

/* "Do you have a minute?" answered in whole sentences, in English and Hinglish: the answer a customer gives right
   after switching language must be understood, not met with "say that again" */
const opts = [
  { id: 'go', label: 'Yes, go ahead', hint: 'has time', examples: ['yes', 'go ahead', 'tell me'] },
  { id: 'busy', label: 'Busy now', hint: 'no time now', examples: ['I am busy', 'call later', 'not now'] },
];
const top = (t: string) => classifyByRules({ heard: { text: t, english: t, audioSec: 1, ms: 1 }, options: opts as never, lang: 'hg', lastLineEnglish: 'Do you have a minute?' }).ranked[0]?.id;

describe('"do you have a minute?" in whole sentences', () => {
  for (const t of ['Haan bolo, mujhe abhi time hai', 'Haan, time hai', 'mujhe abhi time hai', 'Yes, I have time', 'Haan bolo, main sun raha hoon']) {
    it('yes: ' + t, () => { expect(top(t)).toBe('go'); });
  }
  for (const t of ['abhi time nahi hai', 'I do not have time', "I don't have a minute"]) {
    it('busy: ' + t, () => { expect(top(t)).toBe('busy'); });
  }
});
