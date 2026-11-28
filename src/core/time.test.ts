import { describe, expect, it } from 'vitest';
import { defaultRules } from './types.js';
import {
  addDays, addYears, agoWords, buildSlots, callIdFor, dayWords, daysUntil, diffDays, eveningSlot, inCallingWindow, istAt, istDate,
  istIso, istMins, istMoment, istParts, morningSlot, nextWindowOpen, parseHM, slotAt, slotFromTime, stamp, windowLabel,
} from './time.js';

const rules = defaultRules();
const w = rules.callingWindow;

describe('India time', () => {
  it('reads a moment in India time whatever zone it is written in', () => {
    const d = new Date('2026-11-21T20:05:09Z'); // 1:35 AM on the 22nd in India
    expect(istIso(d)).toBe('2026-11-22T01:35:09+05:30');
    expect(istDate(d)).toBe('2026-11-22');
    expect(istMins(d)).toBe(95);
    expect(istParts(d)).toMatchObject({ y: 2026, mo: 10, d: 22, h: 1, mi: 35, dow: 0 });
    expect(istIso('2026-11-22T10:00:00-05:00')).toBe('2026-11-22T20:30:00+05:30');
  });
  it('turns an India date and clock into a moment and an ISO stamp', () => {
    expect(istMoment('2026-11-22', 990).toISOString()).toBe('2026-11-22T11:00:00.000Z');
    expect(istAt('2026-11-22', 990)).toBe('2026-11-22T16:30:00+05:30');
  });
  it('does day arithmetic on calendar dates', () => {
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(diffDays('2026-11-22', '2026-12-02')).toBe(10);
    expect(daysUntil(new Date('2026-11-21T19:00:00Z'), '2026-11-23')).toBe(1); // already the 22nd in India
    expect(addYears('2028-02-29', 1)).toBe('2029-02-28');
  });
  it('says days in words', () => {
    const now = istMoment('2026-11-22', 600);
    expect(dayWords('2026-11-22T09:00:00+05:30', now)).toBe('Today');
    expect(dayWords('2026-11-21', now)).toBe('Yesterday');
    expect(dayWords('2026-11-23', now)).toBe('Tomorrow');
    expect(dayWords('2026-11-20T23:00:00+05:30', now)).toBe('20 Nov');
    expect([agoWords(0, now), agoWords(1, now), agoWords(2, now)]).toEqual(['today', 'yesterday', 'on 20 Nov']);
    expect(stamp(istMoment('2026-11-21', 16 * 60 + 5))).toEqual({ at: '2026-11-21T16:05:00+05:30', time: '4:05 PM', date: '2026-11-21', when: 'today, 4:05 PM', label: 'Today, 4:05 PM', text: '21 Nov 2026, 4:05 PM IST' });
  });
});

describe('calling hours', () => {
  it('dials only inside the window, start included and end excluded', () => {
    expect(inCallingWindow(istMoment('2026-11-22', 599), w)).toBe(false);
    expect(inCallingWindow(istMoment('2026-11-22', 600), w)).toBe(true);
    expect(inCallingWindow(istMoment('2026-11-22', 1139), w)).toBe(true);
    expect(inCallingWindow(istMoment('2026-11-22', 1140), w)).toBe(false);
    expect(windowLabel(w)).toBe('10 AM to 7 PM IST');
    expect(parseHM('09:30')).toBe(570);
  });
  it('never dials outside 9 AM to 9 PM, even if the rules say so', () => {
    const wide = { start: '07:00', end: '23:00', utcOffsetMin: 330 };
    expect(inCallingWindow(istMoment('2026-11-22', 8 * 60 + 59), wide)).toBe(false);
    expect(inCallingWindow(istMoment('2026-11-22', 21 * 60), wide)).toBe(false);
    expect(inCallingWindow(istMoment('2026-11-22', 20 * 60 + 59), wide)).toBe(true);
  });
  it('finds when the window next opens', () => {
    expect(istIso(nextWindowOpen(istMoment('2026-11-22', 8 * 60), w))).toBe('2026-11-22T10:00:00+05:30');
    expect(istIso(nextWindowOpen(istMoment('2026-11-22', 20 * 60), w))).toBe('2026-11-23T10:00:00+05:30');
    const inside = istMoment('2026-11-22', 12 * 60);
    expect(nextWindowOpen(inside, w)).toBe(inside);
  });
});

describe('callback slots (the demo buildSlots)', () => {
  const at = (mins: number) => buildSlots(istMoment('2026-11-22', mins), rules).map(s => s.en);
  it('offers two hours ahead on the half hour, then tomorrow and the day after', () => {
    expect(at(10 * 60 + 30)).toEqual(['Today, 12:30 PM', 'Tomorrow, 11:00 AM', 'Tomorrow, 4:30 PM']);
    expect(at(16 * 60 + 30)).toEqual(['Today, 6:30 PM', 'Tomorrow, 11:00 AM', 'Tomorrow, 4:30 PM']);
    expect(at(17 * 60)).toEqual(['Tomorrow, 11:00 AM', 'Tomorrow, 4:30 PM', 'Tue 24 Nov, 10:30 AM']);
    expect(at(6 * 60)).toEqual(['Tomorrow, 11:00 AM', 'Tomorrow, 4:30 PM', 'Tue 24 Nov, 10:30 AM']);
  });
  it('keeps every slot inside the window', () => {
    const narrow = { ...rules, callingWindow: { start: '12:00', end: '14:00', utcOffsetMin: 330 } };
    expect(buildSlots(istMoment('2026-11-22', 600), narrow).map(s => s.en)).toEqual(['Today, 12:00 PM']);
    // nothing fits: an hour after tomorrow's opening
    expect(buildSlots(istMoment('2026-11-22', 13 * 60 + 30), narrow).map(s => s.en)).toEqual(['Tomorrow, 1:00 PM']);
  });
  it('has the evening and morning slots a family member can choose', () => {
    expect(eveningSlot(istMoment('2026-11-22', 600), rules).en).toBe('Today, 6:30 PM');
    expect(eveningSlot(istMoment('2026-11-22', 18 * 60 + 20), rules).en).toBe('Tomorrow, 6:30 PM');
    expect(morningSlot(istMoment('2026-11-22', 600), rules)).toMatchObject({ en: 'Tomorrow, 10:30 AM', at: '2026-11-23T10:30:00+05:30', day: 1 });
  });
  it('turns a time the customer names into a slot, refusing one outside calling hours or in the past', () => {
    const now = istMoment('2026-11-22', 600);
    expect(slotFromTime(now, '17:00', rules)?.en).toBe('Today, 5:00 PM');
    expect(slotFromTime(now, '09:30', rules)).toBeNull();
    expect(slotFromTime(istMoment('2026-11-22', 15 * 60), '11:00', rules)?.en).toBe('Tomorrow, 11:00 AM');
    expect(slotFromTime(now, '2026-11-21T11:00:00+05:30', rules)).toBeNull();
    expect(slotFromTime(now, 'soon', rules)).toBeNull();
    expect(slotAt(now, 0, 600).at).toBe('2026-11-22T10:00:00+05:30');
  });
});

describe('call ids', () => {
  it('are made of the India date and time and the policy number, unique within a list', () => {
    const at = '2026-11-22T16:05:00+05:30';
    expect(callIdFor(at, 'HD-MOT-2026-00102')).toBe('C-261122-1605-00102');
    expect(callIdFor(at, 'HD-MOT-2026-00102', ['C-261122-1605-00102'])).toBe('C-261122-1605-00102-2');
  });
});
