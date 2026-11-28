import { describe, expect, it } from 'vitest';
import { acceptHandover, dueHandovers, expireHandover, raiseHandover } from './handover.js';
import { transferTarget } from './routing.js';
import { ARUN, DEEPA, KOWSALYA, NOW, SYSTEM_ACTOR, VASANTH, callFor, code, exec, leadFor, world } from './fixtures.js';

const later = (secs: number): Date => new Date(NOW.getTime() + secs * 1000);

function setup(away: string[] = []) {
  const w0 = world();
  const p = w0.policy('00102'); // Priya Devi, owner Vasanth Raj (POSP)
  const lead = leadFor(p, 'transferred_to_human');
  const call = callFor(p, { outcome: 'transferred_to_human' });
  const w = world({ away, leads: [lead], calls: [call], policies: w0.policies });
  return { w, p, lead, call };
}

describe('transferTarget', () => {
  it('goes to the owner when they are in', async () => {
    const { w, p } = setup();
    expect(await transferTarget(w.ctx(SYSTEM_ACTOR).ctx, p)).toBe('Vasanth Raj');
  });
  it('goes to the backup when the owner is away', async () => {
    const { w, p } = setup(['Vasanth Raj']);
    expect(await transferTarget(w.ctx(SYSTEM_ACTOR).ctx, p)).toBe('Kowsalya Ravi');
  });
  it('then the renewal desk, then another desk member who is in', async () => {
    const a = setup(['Vasanth Raj', 'Kowsalya Ravi']);
    expect(await transferTarget(a.w.ctx(SYSTEM_ACTOR).ctx, a.p)).toBe('Deepa Rani');
    const b = setup(['Vasanth Raj']);
    const w = world({ away: ['Vasanth Raj', 'Kowsalya Ravi'], policies: b.w.policies, rules: { transferDesk: 'Arun Kumar Pandian', transferBackup: '' } });
    // Arun is a POSP named as the desk and is in: Rules come first
    expect(await transferTarget(w.ctx(SYSTEM_ACTOR).ctx, b.p)).toBe('Arun Kumar Pandian');
    const w2 = world({ away: ['Vasanth Raj', 'Kowsalya Ravi', 'Arun Kumar Pandian'], policies: b.w.policies, rules: { transferDesk: 'Arun Kumar Pandian', transferBackup: 'Kowsalya Ravi' } });
    expect(await transferTarget(w2.ctx(SYSTEM_ACTOR).ctx, b.p)).toBe('Deepa Rani');
  });
  it('always names someone, even when everyone is away', async () => {
    const { w, p } = setup(['Vasanth Raj', 'Kowsalya Ravi', 'Deepa Rani', 'Arun Kumar Pandian', 'Lalitha Sekar']);
    expect(await transferTarget(w.ctx(SYSTEM_ACTOR).ctx, p)).toBe('Kowsalya Ravi');
  });
});

describe('a handover', () => {
  it('is raised for the owner, with the wait from Rules and a notify effect', async () => {
    const { w, p, lead, call } = setup();
    const tc = w.ctx(SYSTEM_ACTOR);
    const r = await raiseHandover(tc.ctx, { policyNo: p.no, leadId: lead.id, callId: call.id });
    expect(r.target).toBe('Vasanth Raj');
    const h = await w.store.get('handover', r.id);
    expect(h?.status).toBe('waiting');
    expect(h?.wait).toBe(w.rules.handoverWaitSecs);
    expect(h?.backup).toBe('Kowsalya Ravi');
    expect(Date.parse(h!.expiresAt) - NOW.getTime()).toBe(w.rules.handoverWaitSecs * 1000);
    expect(tc.effects).toContainEqual(expect.objectContaining({ type: 'notify', to: 'Vasanth Raj', kind: 'handover', policyNo: p.no }));
    expect((await w.store.get('lead', lead.id))?.handoverTo).toBe('Vasanth Raj');
    expect((await w.store.get('call', call.id))?.handoverTo).toBe('Vasanth Raj');
    expect(tc.audits[0].text).toBe('Handover raised for Vasanth Raj: Priya Devi asked for a person. It waits 60 seconds for someone to accept it.');
  });

  it('goes to the backup when the owner is away', async () => {
    const { w, p, lead, call } = setup(['Vasanth Raj']);
    const r = await raiseHandover(w.ctx(SYSTEM_ACTOR).ctx, { policyNo: p.no, leadId: lead.id, callId: call.id });
    expect(r.target).toBe('Kowsalya Ravi');
    expect((await w.store.get('handover', r.id))?.backup).toBe('Deepa Rani');
  });

  it('is accepted by the person: the lead has a handler and the owner stays the owner', async () => {
    const { w, p, lead, call } = setup();
    const r = await raiseHandover(w.ctx(SYSTEM_ACTOR).ctx, { policyNo: p.no, leadId: lead.id, callId: call.id });
    const tc = w.ctx(DEEPA, later(12));
    await exec(acceptHandover, tc, { id: r.id });
    const l = await w.store.get('lead', lead.id);
    expect(l?.handler).toBe('Deepa Rani');
    expect(l?.agent).toBe('Vasanth Raj');
    expect(l?.next).toBe('Deepa Rani has the conversation; Vasanth Raj stays the owner. Ria makes no more calls unless asked.');
    expect((await w.store.get('call', call.id))?.handler).toBe('Deepa Rani');
    expect(tc.audits[0]).toMatchObject({ action: 'handover', text: 'Accepted the handover for Priya Devi (it was for Vasanth Raj), 12 seconds after it was raised.', policyNo: p.no });
    expect(await code(exec(acceptHandover, w.ctx(KOWSALYA, later(14)), { id: r.id }))).toBe('conflict');
  });

  it('cannot be accepted by a POSP who does not see the customer', async () => {
    const { w, p, lead, call } = setup();
    const r = await raiseHandover(w.ctx(SYSTEM_ACTOR).ctx, { policyNo: p.no, leadId: lead.id, callId: call.id });
    expect(await code(exec(acceptHandover, w.ctx(ARUN, later(5)), { id: r.id }))).toBe('forbidden');
    expect(await code(exec(acceptHandover, w.ctx(VASANTH, later(5)), { id: r.id }))).toBe('ok');
  });

  it('becomes an urgent task for the backup when nobody accepts in time', async () => {
    const { w, p, lead, call } = setup();
    const r = await raiseHandover(w.ctx(SYSTEM_ACTOR).ctx, { policyNo: p.no, leadId: lead.id, callId: call.id });
    expect(await dueHandovers(w.store, later(59))).toHaveLength(0);
    expect(await code(exec(expireHandover, w.ctx(SYSTEM_ACTOR, later(30)), { id: r.id }))).toBe('conflict');
    const due = await dueHandovers(w.store, later(60));
    expect(due.map(h => h.id)).toEqual([r.id]);
    const tc = w.ctx(SYSTEM_ACTOR, later(60));
    await exec(expireHandover, tc, { id: r.id });
    const h = await w.store.get('handover', r.id);
    expect(h?.status).toBe('missed');
    expect(tc.audits[0].text).toBe('Handover for Priya Devi was not accepted within 60 seconds. It is now an urgent task for Kowsalya Ravi.');
    expect(tc.effects).toContainEqual(expect.objectContaining({ type: 'notify', to: 'Kowsalya Ravi', kind: 'task' }));
    expect((await w.store.get('lead', lead.id))?.next).toBe('Kowsalya Ravi calls Priya back now: nobody accepted the handover within 60 seconds. Vasanth Raj stays the owner.');
    // once missed it cannot be accepted, and a second expiry changes nothing
    expect(await code(exec(acceptHandover, w.ctx(VASANTH, later(61)), { id: r.id }))).toBe('conflict');
    const again = w.ctx(SYSTEM_ACTOR, later(70));
    expect((await exec(expireHandover, again, { id: r.id })).changed).toBe(false);
    expect(again.audits).toHaveLength(0);
  });

  it('can only be expired by the system', async () => {
    const { w, p, lead, call } = setup();
    const r = await raiseHandover(w.ctx(SYSTEM_ACTOR).ctx, { policyNo: p.no, leadId: lead.id, callId: call.id });
    expect(await code(exec(expireHandover, w.ctx(DEEPA, later(90)), { id: r.id }))).toBe('forbidden');
  });
});
