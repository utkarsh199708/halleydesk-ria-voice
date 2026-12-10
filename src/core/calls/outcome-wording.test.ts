import { describe, expect, it } from 'vitest';
import { summaryText, type Wording } from './outcomes.js';
import { policy, result } from './testkit.js';

describe('the outcome card after a handover', () => {
  const wording = (handover: 'asked' | 'unclear'): Wording => ({
    policy: policy(), result: result('transferred_to_human', { humanAsked: handover === 'asked', handover }), status: 'completed', ria: 'Ria',
    now: new Date('2026-12-02T12:54:00+05:30'), linkChannel: null, msgChannel: null, quotesChannel: null,
    handover: { to: 'Kowsalya Ravi', backup: 'Deepa Rani', wait: 60 }, link: null, maxAttempts: 3, retryGapHours: 4, insurer: (k) => k,
  });

  it('says Ria could not understand three answers in a row (after two simpler questions), not "twice"', () => {
    const text = summaryText('transferred_to_human', wording('unclear'));
    expect(text).toMatch(/could not understand the answers three times in a row and offered a person/);
    expect(text).not.toMatch(/twice/);
    expect(summaryText('transferred_to_human', wording('asked'))).toMatch(/^Asked to speak to a person/);
  });
});
