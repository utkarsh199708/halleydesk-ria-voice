import { describe, expect, it } from 'vitest';
import { createVoice } from '../voice.js';
import { MemoryAudioCache } from '../cache/memory-cache.js';
import { FakeTts } from '../providers/fake-tts.js';
import { createPronouncer, parsePronunciations, withCustomerName } from './pronunciation.js';

const line = (speak: string) => ({ key: 'k', lang: 'en', text: speak, speak, personal: false } as never);

describe('pronunciation dictionary (RR-279)', () => {
  it('replaces every entry of a 100-word test set and leaves the rest alone', () => {
    const words = Array.from({ length: 100 }, (_, i) => 'Brand' + String.fromCharCode(97 + (i % 26)) + Math.floor(i / 26));
    const entries = words.map((w, i) => ({ word: w, say: 'say-' + i }));
    const p = createPronouncer(entries);
    const text = words.join(' ') + ' and plain words';
    expect(p(text, 'en')).toBe(words.map((_, i) => 'say-' + i).join(' ') + ' and plain words');
  });
  it('changes the output when an entry is added', () => {
    const before = createPronouncer([])('Welcome to Coimbatore', 'en');
    const after = createPronouncer(parsePronunciations([{ word: 'Coimbatore', say: 'Koimbatore' }]))('Welcome to Coimbatore', 'en');
    expect(before).toBe('Welcome to Coimbatore');
    expect(after).toBe('Welcome to Koimbatore');
  });
  it('matches whole words only', () => {
    const p = createPronouncer([{ word: 'Ria', say: 'Reeya' }]);
    expect(p('Ria, Maria and Riaan said Ria.', 'en')).toBe('Reeya, Maria and Riaan said Reeya.');
  });
  it('works next to Tamil letters and is not applied twice', () => {
    const p = createPronouncer([{ word: 'Ria', say: 'Ria Ria' }, { word: 'Chennai', say: 'Chennai', lang: 'ta' }]);
    expect(p('Ria', 'en')).toBe('Ria Ria');
    expect(p('சென்னை Chennai', 'en')).toBe('சென்னை Chennai');
  });
  it('prefers the longer entry and honours the language and case', () => {
    const p = createPronouncer([{ word: 'Star', say: 'S' }, { word: 'Star Health', say: 'Star Helth' }, { word: 'ria', say: 'x', caseSensitive: true, lang: 'hi' }]);
    expect(p('Star Health and Star', 'en')).toBe('Star Helth and S');
    expect(p('Ria ria', 'en')).toBe('Ria ria');
    expect(p('Ria ria', 'hi-IN')).toBe('Ria x');
  });
  it('rejects a bad entry with its number', () => {
    expect(() => parsePronunciations([{ word: 'a', say: 'b' }, { word: '', say: 'x' }])).toThrow(/entry 2/);
    expect(() => parsePronunciations([{ word: 'a', say: 'b', extra: 1 }])).toThrow(/pronunciation dictionary/);
  });
  it('adds a customer name for one call', () => {
    const p = createPronouncer(withCustomerName([], 'Thiruvengadam', 'Thiru-ven-ga-dam'));
    expect(p('Hello Thiruvengadam ji', 'en')).toBe('Hello Thiru-ven-ga-dam ji');
  });
  it('is part of the voice cache key, so an edit regenerates the clip', () => {
    const mk = (pronunciations: Array<{ word: string; say: string }>) => createVoice({ tts: new FakeTts('v'), cache: new MemoryAudioCache(), pronunciations });
    const l = line('Welcome to Ria Motors');
    const a = mk([]), b = mk([{ word: 'Ria', say: 'Reeya' }]);
    expect(b.textFor(l)).toBe('Welcome to Reeya Motors');
    expect(a.keyFor(l)).not.toBe(b.keyFor(l));
  });
});
