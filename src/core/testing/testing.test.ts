import { describe, expect, it } from 'vitest';
import { RIA } from '../kernel.js';
import { defaultRules, type Lead } from '../types.js';
import { samplePolicies } from '../sample/index.js';
import { istMoment } from '../time.js';
import { MemoryStore } from './memory-store.js';
import { makeCtx, TEST_ADMIN } from './ctx.js';

const now = istMoment('2026-11-22', 11 * 60);
const lead = (id: string, policyNo: string, temp: Lead['temp'], at: string): Lead => ({
  id, policyNo, name: 'X', vehicle: 'v', reg: 'r', agent: 'Deepa Rani', lang: 'en', outcome: 'callback_requested', temp, premium: 100, ins: 'A',
  paid: false, at, badge: '', summary: '', next: '', link: null,
});

describe('MemoryStore', () => {
  it('stores copies, so a caller cannot change stored data by holding an object', async () => {
    const s = new MemoryStore();
    const p = samplePolicies(now)[0];
    await s.put('policy', p.no, p);
    p.name = 'Changed';
    const got = (await s.get('policy', p.no))!;
    expect(got.name).toBe('Suresh Raja');
    got.name = 'Changed again';
    expect((await s.get('policy', p.no))!.name).toBe('Suresh Raja');
    expect(await s.get('policy', 'nope')).toBeUndefined();
  });

  it('lists with equality filters, order and limit', async () => {
    const s = new MemoryStore();
    await s.put('lead', 'L1', lead('L1', 'P1', 'warm', '2026-11-22T10:00:00+05:30'));
    await s.put('lead', 'L2', lead('L2', 'P2', 'hot', '2026-11-22T12:00:00+05:30'));
    await s.put('lead', 'L3', lead('L3', 'P3', 'warm', '2026-11-22T11:00:00+05:30'));
    expect((await s.list('lead', { where: { temp: 'warm' } })).map(l => l.id)).toEqual(['L1', 'L3']);
    expect((await s.list('lead', { orderBy: 'at', desc: true, limit: 2 })).map(l => l.id)).toEqual(['L2', 'L3']);
    await s.remove('lead', 'L2');
    expect((await s.list('lead')).map(l => l.id)).toEqual(['L1', 'L3']);
    expect((await s.list('lead', { where: { handler: null } })).length).toBe(2);
  });

  it('keeps rules, counters and an append-only activity log', async () => {
    const s = new MemoryStore();
    expect((await s.rules()).brokerName).toBe('SSG Insurance Brokers');
    await s.saveRules({ ...defaultRules(), brokerName: 'B' });
    expect((await s.rules()).brokerName).toBe('B');
    expect([await s.nextId('lead'), await s.nextId('lead'), await s.nextId('link')]).toEqual([1, 2, 1]);
    await s.appendAudit({ at: '2026-11-22T10:00:00+05:30', who: 'Ria', role: 'ai', action: 'call', text: 'a', policyNo: 'P1' });
    await s.appendAudit({ at: '2026-11-22T11:00:00+05:30', who: 'Deepa Rani', role: 'admin', action: 'note', text: 'b', policyNo: 'P2' });
    const e3 = await s.appendAudit({ at: '2026-11-22T12:00:00+05:30', who: 'Ria', role: 'ai', action: 'call', text: 'c', policyNo: 'P1' });
    expect(e3.id).toBe('A3');
    expect((await s.listAudit()).map(e => e.text)).toEqual(['c', 'b', 'a']);
    expect((await s.listAudit({ policyNo: 'P1', limit: 1 })).map(e => e.text)).toEqual(['c']);
    expect((await s.listAudit({ who: 'Deepa Rani' })).map(e => e.text)).toEqual(['b']);
    expect((await s.listAudit({ before: '2026-11-22T11:30:00+05:30' })).map(e => e.text)).toEqual(['b', 'a']);
  });

  it('starts from given documents', async () => {
    const s = new MemoryStore({ docs: { lead: { L9: lead('L9', 'P9', 'cold', '2026-11-22T10:00:00+05:30') } } });
    expect((await s.get('lead', 'L9'))!.temp).toBe('cold');
    expect(s.dump('lead').length).toBe(1);
  });
});

describe('makeCtx', () => {
  it('collects Activity entries and effects with the fixed clock and the actor', async () => {
    const t = makeCtx({ now });
    expect(t.ctx.actor).toEqual(TEST_ADMIN);
    t.ctx.audit('note', 'Added a note', 'P1');
    t.ctx.effect({ type: 'cancel_scheduled', policyNo: 'P1', reason: 'test' });
    expect(t.audits).toEqual([{ at: '2026-11-22T11:00:00+05:30', who: 'Deepa Rani', role: 'admin', action: 'note', text: 'Added a note', policyNo: 'P1' }]);
    expect(t.effects).toEqual([{ type: 'cancel_scheduled', policyNo: 'P1', reason: 'test' }]);
    const written = await t.flush();
    expect(written[0].id).toBe('A1');
    expect(t.audits).toEqual([]);
    expect((await t.store.listAudit()).length).toBe(1);
  });
  it('takes another actor, rules and store', () => {
    const store = new MemoryStore();
    const t = makeCtx({ now, actor: RIA, rules: { ...defaultRules(), holdoutPct: 10 }, store });
    expect(t.ctx.store).toBe(store);
    expect(t.ctx.rules.holdoutPct).toBe(10);
    t.ctx.audit('call', 'Called');
    expect(t.audits[0]).toMatchObject({ who: 'Ria', role: 'ai' });
    expect('policyNo' in t.audits[0]).toBe(false);
  });
});
