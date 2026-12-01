import { describe, expect, it } from 'vitest';
import { istMoment, daysUntil } from '../time.js';
import { defaultRules, OUTCOMES } from '../types.js';
import { samplePolicies } from './index.js';

describe('samplePolicies', () => {
  const now = istMoment('2026-11-22', 600);
  const ps = samplePolicies(now);
  it('has the demo\'s twelve fictional policies with expiry counted from now', () => {
    expect(ps.length).toBe(12);
    expect(ps.map(p => daysUntil(now, p.expiry))).toEqual([6, 3, 4, 5, 9, 10, 14, 16, 21, 24, 25, 29]);
    expect(samplePolicies(istMoment('2027-03-01', 600))[0].expiry).toBe('2027-03-07');
  });
  it('carries the demo\'s quotes, masked phones and the one do-not-call customer, and no call history', () => {
    const p = ps[0];
    expect(p.quotes.map(q => [q.ins, q.premium])).toEqual([['A', 23460], ['C', 21970]]);
    expect(p.last4).toBe('6924');
    expect(p.phone).toMatch(/^\d{2}XXX XX\d{3}$/);
    const dnc = ps.filter(x => x.dnc);
    expect(dnc.map(x => x.no)).toEqual(['HD-MOT-2026-00117']);
    expect(dnc[0].status).toBe('Do not call');
    expect(dnc[0].dncReason).toContain('No calls or messages from Ria or the team, on any channel');
    for (const x of ps) {
      expect(x.events).toEqual([]);
      expect(x.link).toBeNull();
      expect(x.leadId).toBeNull();
      if (!x.dnc) expect(x.status).toBe('Not contacted');
      expect(Object.keys(defaultRules().insurers)).toContain(x.ins);
    }
    expect(ps.filter(x => x.urgent).map(x => x.no)).toEqual(['HD-MOT-2026-00101', 'HD-MOT-2026-00102', 'HD-MOT-2026-00103', 'HD-MOT-2026-00105']);
  });
});

describe('defaultRules and OUTCOMES', () => {
  it('leave money empty and keep the demo\'s cadence and window', () => {
    const r = defaultRules();
    expect(r.money).toEqual({});
    expect(r.cadenceDays).toEqual([30, 15, 7]);
    expect(r.callingWindow).toEqual({ start: '10:00', end: '19:00', utcOffsetMin: 330 });
    expect(r.languages).toEqual({ enabled: ['en', 'ta'], default: 'en', requireApproval: false });
    expect(r.callingPaused).toBe(false);
    expect(r.paymentLinkBase).toBe('');
  });
  it('has the demo\'s outcome table', () => {
    expect(OUTCOMES.renewal_agreed).toMatchObject({ label: 'Renewal agreed', temp: 'hot', status: 'Link sent', next: 'send_payment_link', connected: true });
    expect(OUTCOMES.no_answer_voicemail.connected).toBe(false);
    // the demo's 14, the call a member of staff stopped from the Live call screen, and a prompted agent's support call
    expect(Object.keys(OUTCOMES).length).toBe(16);
    expect(OUTCOMES.support_resolved).toMatchObject({ label: 'Resolved', status: null, next: 'none' });
    expect(OUTCOMES.stopped_by_team).toMatchObject({ label: 'Stopped by your team', status: 'Call stopped' });
  });
});
