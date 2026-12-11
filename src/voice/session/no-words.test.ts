import { describe, expect, it } from 'vitest';
import { noWords } from './no-words.js';

describe('an utterance with no words', () => {
  it('is empty, punctuation, or only thinking sounds', () => {
    for (const t of ['', '   ', '...', '?', 'hmm', 'Hmm... umm', 'uh, ah', 'हम्म', 'उम्म अं']) expect(noWords(t)).toBe(true);
  });
  it('is not an answer that sounds like one: yes-sounds, short words, digits, any other word', () => {
    for (const t of ['mhm', 'uh-huh', 'haan', 'ok', 'no', 'हाँ', 'हम', '5', 'hmm yes', 'hello']) expect(noWords(t)).toBe(false);
  });
});
