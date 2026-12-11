import { describe, expect, it } from 'vitest';
import { languageCodeOf, languageName, readLanguage } from './languages.js';

describe('language names in a renewal list', () => {
  it('reads Hinglish under its usual names, and Hindi stays Hindi', () => {
    for (const v of ['Hinglish', 'hinglish', 'Hindi English', 'hindi-english', 'HING', 'Hinglish (Hindi + English)', 'hg']) expect(languageCodeOf(v), v).toBe('hg');
    for (const v of ['Hindi', 'hindi', 'HIN', 'हिन्दी', 'हिंदी', 'hi']) expect(languageCodeOf(v), v).toBe('hi');
    expect(languageName('hg')).toBe('Hinglish');
  });
  it('loads Hinglish only where it is a call language', () => {
    expect(readLanguage('Hinglish', ['en', 'hi', 'hg', 'ta'], 'en')).toEqual({ lang: 'hg' });
    expect(readLanguage('Hinglish', ['en', 'ta'], 'en')).toMatchObject({ lang: 'en', warn: expect.stringMatching(/not a call language yet/) });
  });
});
