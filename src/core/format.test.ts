import { describe, expect, it } from 'vitest';
import { displayText, fmtClock, fmtDate, fmtDayShort, fmtShort, fmtTime, grp, hashNum, initials, inr, istLong, linkCode, lowerFirst, mmss, slotWords } from './format.js';

describe('format', () => {
  it('groups digits the Indian way', () => {
    expect(grp(144170)).toBe('1,44,170');
    expect(grp(12345678)).toBe('1,23,45,678');
    expect(grp(999)).toBe('999');
    expect(grp(-1500)).toBe('-1,500');
    expect(grp(1499.6)).toBe('1,500');
    expect(inr(16600)).toBe('₹16,600');
  });
  it('writes dates and clock times in India time', () => {
    expect(fmtTime(0, 5)).toBe('12:05 AM');
    expect(fmtTime(12, 0)).toBe('12:00 PM');
    expect(fmtTime(16, 30)).toBe('4:30 PM');
    expect(fmtDate('2026-11-22')).toBe('22 Nov 2026');
    expect(fmtShort('2026-01-03')).toBe('3 Jan');
    expect(fmtDayShort('2026-11-24')).toBe('Tue 24 Nov');
    expect(fmtDate(new Date('2026-11-21T19:00:00Z'))).toBe('22 Nov 2026');
    expect(fmtClock('2026-11-22T10:35:00Z')).toBe('4:05 PM');
    expect(istLong('2026-11-22T10:35:00Z')).toBe('22 Nov 2026, 4:05 PM IST');
  });
  it('has the small helpers the screens use', () => {
    expect(initials('Arun Kumar Pandian')).toBe('AK');
    expect(lowerFirst('Today, 6:30 PM')).toBe('today, 6:30 PM');
    expect(mmss(161)).toBe('2:41');
    expect(slotWords({ day: 1, en: 'Tomorrow, 11:00 AM' })).toBe('tomorrow, 11:00 AM');
    expect(slotWords({ day: 2, en: 'Tue 24 Nov, 10:30 AM' })).toBe('on Tue 24 Nov, 10:30 AM');
    expect(displayText('ending [[d:2291]].')).toBe('ending 2291.');
  });
  it('makes the same link code as the demo for a policy', () => {
    expect(hashNum('abc')).toBe(hashNum('abc'));
    expect(linkCode('HD-MOT-2026-00102')).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(linkCode('HD-MOT-2026-00102')).not.toBe(linkCode('HD-MOT-2026-00102#2'));
  });
});
