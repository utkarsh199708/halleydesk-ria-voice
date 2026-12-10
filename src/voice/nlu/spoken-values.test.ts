import { describe, expect, it } from 'vitest';
import { tokenize } from './normalize.js';
import { parseAmounts, parseSpokenPhoneDigits, parseTime } from './values.js';

describe('numbers and times from speech (RR-248, RR-251)', () => {
  it('reads Hindi and Hinglish amounts', () => {
    expect(parseAmounts('teen hazaar')).toEqual([3000]);
    expect(parseAmounts('barah hazaar paanch sau')).toEqual([12500]);
    expect(parseAmounts('dedh lakh')).toEqual([150000]);
    expect(parseAmounts('teen hazaar nahi, chaar hazaar')).toEqual([4000]);
  });

  it('reads Hindi clock times', () => {
    expect(parseTime('saadhe paanch baje')).toMatchObject({ hour: 17, minute: 30 });
    expect(parseTime('do baje')).toMatchObject({ hour: 14, minute: 0 });
  });

  it('captures a phone number mixing English and Hindi digits', () => {
    expect(parseSpokenPhoneDigits('my number is nine aath seven chhe five')).toBe('98765');
  });

  it('leaves ordinary words alone', () => {
    expect(tokenize('No problem, do it').tokens).not.toContain('n2');
    expect(parseAmounts('Which premium do you want, so option one')).toEqual([]);
  });

  it('treats "ना" as a correction only when it is a word of its own', () => {
    expect(parseAmounts('हर महीना तीन हज़ार')).toEqual([3000]);
  });
});
