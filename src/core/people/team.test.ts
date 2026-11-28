import { describe, expect, it } from 'vitest';
import { addMember, removeMember, setAway, updateMember } from './team.js';
import { transferTarget } from './routing.js';
import { ADMIN, ARUN, DEEPA, SYSTEM_ACTOR, VASANTH, code, exec, world } from './fixtures.js';

describe('the team', () => {
  it('only the administrator adds, changes or removes people', async () => {
    const w = world();
    for (const a of [DEEPA, VASANTH]) {
      expect(await code(exec(addMember, w.ctx(a), { name: 'New Person', role: 'desk' }))).toBe('forbidden');
      expect(await code(exec(updateMember, w.ctx(a), { id: 'u4', title: 'x' }))).toBe('forbidden');
      expect(await code(exec(removeMember, w.ctx(a), { id: 'u4' }))).toBe('forbidden');
    }
  });

  it('adds a person, refuses a second person of the same name, and keeps Rules in step', async () => {
    const w = world();
    const tc = w.ctx(ADMIN);
    const { member } = await exec(addMember, tc, { id: 'acct-9', name: 'Meena Iyer', role: 'posp', title: 'POSP, Velachery' });
    expect(member).toMatchObject({ id: 'acct-9', name: 'Meena Iyer', role: 'posp', away: false, active: true });
    expect(tc.audits[0]).toMatchObject({ action: 'team', text: 'Added Meena Iyer to the team as POSP (POSP, Velachery).' });
    expect((await w.store.rules()).team['Meena Iyer']).toEqual({ role: 'POSP, Velachery' });
    expect((await w.store.rules()).team['Lalitha Sekar']).toBeUndefined();
    expect(await code(exec(addMember, w.ctx(ADMIN), { name: 'meena iyer', role: 'desk' }))).toBe('conflict');
  });

  it('renames a person everywhere they own customers', async () => {
    const w = world();
    const priya = w.policy('00102');
    const tc = w.ctx(ADMIN);
    await exec(updateMember, tc, { id: 'u4', name: 'Vasanth Rajan', role: 'desk' });
    expect((await w.store.get('policy', priya.no))?.agent).toBe('Vasanth Rajan');
    expect(tc.audits[0].text).toBe('Changed Vasanth Raj on the team: name changed from Vasanth Raj to Vasanth Rajan, role changed from POSP to renewal desk.');
    const rules = await w.store.rules();
    expect(rules.team['Vasanth Rajan']).toBeDefined();
    expect(rules.team['Vasanth Raj']).toBeUndefined();
  });

  it('keeps at least one administrator', async () => {
    const w = world();
    expect(await code(exec(updateMember, w.ctx(ADMIN), { id: 'u1', role: 'desk' }))).toBe('conflict');
    expect(await code(exec(removeMember, w.ctx(ADMIN), { id: 'u1' }))).toBe('conflict');
  });

  it('removes a person only when their customers have someone, and never the renewal desk in Rules', async () => {
    const w = world();
    expect(await code(exec(removeMember, w.ctx(ADMIN), { id: 'u2' }))).toBe('conflict'); // Deepa is the desk in Rules
    expect(await code(exec(removeMember, w.ctx(ADMIN), { id: 'u4' }))).toBe('conflict'); // Vasanth owns customers
    const tc = w.ctx(ADMIN);
    const r = await exec(removeMember, tc, { id: 'u4', reassignTo: 'Arun Kumar Pandian' });
    expect(r.reassigned).toBe(5);
    expect((await w.store.get('policy', w.policy('00102').no))?.agent).toBe('Arun Kumar Pandian');
    expect((await w.store.get('teamMember', 'u4'))?.active).toBe(false);
    expect(tc.audits[0].text).toBe('Removed Vasanth Raj from the team. Their 5 customers now belong to Arun Kumar Pandian.');
  });

  it('a person marks themselves away; only the administrator marks someone else', async () => {
    const w = world();
    expect(await code(exec(setAway, w.ctx(ARUN), { id: 'u4', away: true }))).toBe('forbidden');
    expect(await code(exec(setAway, w.ctx(DEEPA), { id: 'u4', away: true }))).toBe('forbidden');
    const tc = w.ctx(VASANTH);
    await exec(setAway, tc, { id: 'u4', away: true });
    expect(tc.audits[0]).toMatchObject({ action: 'away', text: 'Marked themselves away. Handovers for their customers go to Kowsalya Ravi.' });
    expect(await transferTarget(w.ctx(SYSTEM_ACTOR).ctx, w.policy('00102'))).toBe('Kowsalya Ravi');
    const t2 = w.ctx(ADMIN);
    await exec(setAway, t2, { id: 'u4', away: false });
    expect(t2.audits[0].text).toBe('Marked Vasanth Raj in.');
    expect(await transferTarget(w.ctx(SYSTEM_ACTOR).ctx, w.policy('00102'))).toBe('Vasanth Raj');
  });
});
