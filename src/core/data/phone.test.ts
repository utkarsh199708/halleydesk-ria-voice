import { describe, expect, it } from 'vitest';
import { isValidMobile, maskNumbersIn, maskPhone, readPhone } from './phone.js';

describe('Indian mobile numbers', () => {
  it('reads the forms people type and gives E.164 and the one masked form', () => {
    for (const s of ['9876543417', '98765 43417', '+91 98765 43417', '+91-98765-43417', '919876543417', '09876543417', "'9876543417", '(98765) 43417']) {
      const r = readPhone(s);
      expect(r.e164, s).toBe('+919876543417');
      expect(r.masked).toBe('98XXX XX417');
      expect(r.issue).toBe('');
    }
  });
  it('refuses numbers that cannot be dialled, in the demo words', () => {
    expect(readPhone('').issue).toBe('No phone number in the file');
    expect(readPhone('9.87654E+09').issue).toBe('Phone number was changed to 1e-style by a spreadsheet');
    expect(readPhone('5876543417').issue).toBe('Phone number is not a 10-digit mobile number');
    expect(readPhone('98765').issue).toBe('Phone number is not a 10-digit mobile number');
    expect(readPhone('044 2345 6789').e164).toBeNull();
    const hidden = readPhone('98XXX XX417');
    expect(hidden.e164).toBeNull();
    expect(hidden.alreadyMasked).toBe(true);
    expect(hidden.masked).toBe('98XXX XX417');
    expect(isValidMobile('+919876543417')).toBe(true);
    expect(isValidMobile('12345')).toBe(false);
  });
  it('masks numbers inside free text', () => {
    expect(maskPhone('9876543417')).toBe('98XXX XX417');
    expect(maskNumbersIn('call +91 98765 43417 or 9123456789')).toBe('call 98XXX XX417 or 91XXX XX789');
  });
});
