import { describe, expect, it } from 'vitest';
import { can, seesCall, seesLead, seesPolicy } from './permissions.js';
import { ADMIN, ARUN, DEEPA, VASANTH, SYSTEM_ACTOR } from './fixtures.js';

describe('can', () => {
  it('follows the demo table', () => {
    for (const a of ['rules', 'import', 'export', 'pay', 'reassign', 'undoDnc', 'seeAll', 'allowOutsideHours', 'team', 'approveScript'] as const) expect(can('admin', a)).toBe(true);
    expect(can('desk', 'export')).toBe(true);
    expect(can('desk', 'pay')).toBe(true);
    expect(can('desk', 'reassign')).toBe(true);
    expect(can('desk', 'seeAll')).toBe(true);
    for (const a of ['rules', 'import', 'undoDnc', 'allowOutsideHours', 'team', 'approveScript', 'setAwayOthers'] as const) expect(can('desk', a)).toBe(false);
    for (const a of ['export', 'pay', 'reassign', 'seeAll', 'undoDnc', 'team', 'approveScript', 'rules'] as const) expect(can('posp', a)).toBe(false);
  });
  it('lets everyone note, pause, mark lost, raise a complaint, work a task, accept a handover and record a do-not-call request', () => {
    for (const r of ['admin', 'desk', 'posp'] as const) for (const a of ['note', 'pause', 'lost', 'complaint', 'task', 'accept', 'dnc'] as const) expect(can(r, a)).toBe(true);
  });
  it('allows the system and Ria, and a customer nothing', () => {
    expect(can('system', 'undoDnc')).toBe(true);
    expect(can('ai', 'note')).toBe(true);
    expect(can('customer', 'note')).toBe(false);
  });
});

describe('who sees which customer', () => {
  const mine = { agent: 'Vasanth Raj' }, theirs = { agent: 'Arun Kumar Pandian' };
  it('a POSP sees only their own customers', () => {
    expect(seesPolicy(VASANTH, mine)).toBe(true);
    expect(seesPolicy(VASANTH, theirs)).toBe(false);
    expect(seesPolicy(VASANTH, null)).toBe(false);
    expect(seesPolicy(ARUN, theirs)).toBe(true);
  });
  it('desk, administrator and the system see everyone', () => {
    for (const a of [ADMIN, DEEPA, SYSTEM_ACTOR]) expect(seesPolicy(a, theirs)).toBe(true);
  });
  it('a POSP who took the handover sees that lead and that call', () => {
    expect(seesLead(VASANTH, { agent: 'Arun Kumar Pandian', handler: 'Vasanth Raj' }, theirs)).toBe(true);
    expect(seesLead(VASANTH, { agent: 'Arun Kumar Pandian' }, theirs)).toBe(false);
    expect(seesCall(VASANTH, { agent: 'Arun Kumar Pandian', handler: 'Vasanth Raj' })).toBe(true);
    expect(seesCall(VASANTH, { agent: 'Arun Kumar Pandian' })).toBe(false);
  });
  it('a lead off the list is judged by the lead itself', () => {
    expect(seesLead(VASANTH, { agent: 'Vasanth Raj' }, null)).toBe(true);
    expect(seesLead(ARUN, { agent: 'Vasanth Raj' }, null)).toBe(false);
  });
});
