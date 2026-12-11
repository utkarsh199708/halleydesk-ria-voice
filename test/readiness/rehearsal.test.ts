import { describe, expect, it } from 'vitest';
import { CHECKS, rehearsalStatus, type RehearsalEntry } from './lib/rehearsal.js';

const pass = (n: number, where: RehearsalEntry['where'] = 'meeting laptop and network'): RehearsalEntry => ({ at: '2026-12-0' + (n % 9 + 1), where, failed: [] });
const fail = (): RehearsalEntry => ({ at: '2026-12-05', where: 'meeting laptop and network', failed: [CHECKS[3]], note: 'a trick question was heard as renew' });

describe('rehearsal count (RR-328)', () => {
  it('counts consecutive passes on the meeting laptop, and is done at 20', () => {
    expect(rehearsalStatus(Array.from({ length: 19 }, (_, i) => pass(i))).done).toBe(false);
    expect(rehearsalStatus(Array.from({ length: 20 }, (_, i) => pass(i))).done).toBe(true);
  });
  it('restarts from zero after a failure, keeping the failure to show', () => {
    const s = rehearsalStatus([...Array.from({ length: 15 }, (_, i) => pass(i)), fail(), pass(1), pass(2)]);
    expect(s.consecutivePasses).toBe(2);
    expect(s.done).toBe(false);
    expect(s.lastFailure?.note).toContain('trick question');
  });
  it('a run somewhere else does not count towards the 20', () => {
    expect(rehearsalStatus(Array.from({ length: 20 }, (_, i) => pass(i, 'other'))).consecutivePasses).toBe(0);
  });
});
