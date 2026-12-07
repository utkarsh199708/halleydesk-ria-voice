/* The stand-in collector itself: it must refuse what the contract refuses, or the other
   tests prove nothing by getting a 201 from it. */
import { describe, expect, it } from 'vitest';
import { checkEvent, StandInCollector } from './collector.js';

const KEY_A = 'a'.repeat(64);
const good = () => ({
  event_id: '0b0f1d2e-3c4a-5b6c-8d7e-9f0a1b2c3d4e', event_name: 'renewal.completed', schema_version: '1.0', tenant_id: 'demo-motors', product: 'ria-voice',
  occurred_at: '2026-11-03T10:00:00+05:30',
  data: { policy_key: KEY_A, closed_by: 'voice', completed_at: '2026-11-03T10:00:00+05:30', basis: 'paid', person_involved: false } as Record<string, unknown>,
});
const fields = (e: unknown): string[] => checkEvent(e).map((p) => p.field).sort();
const CREDENTIAL = 'throwaway-collector-credential-for-tests-0001';

describe('the stand-in collector checks the contract', () => {
  it('accepts a valid event, with and without the optional fields', () => {
    expect(checkEvent(good())).toEqual([]);
    const full = good();
    Object.assign(full.data, { net_premium_inr: 13559.32, total_premium_inr: 16000, days_after_end_date: 2, payment_confirmed_by: 'gateway' });
    expect(checkEvent(full)).toEqual([]);
  });

  it('refuses an unknown field at every level', () => {
    expect(fields({ ...good(), note: 'x' })).toEqual(['note']);
    const inData = good(); inData.data.customer_name = 'x';
    expect(fields(inData)).toEqual(['data.customer_name']);
    const nested = good(); nested.data.person_involved = { value: true };
    expect(fields(nested)).toContain('data.person_involved');
  });

  it('refuses a missing or wrong envelope field', () => {
    for (const name of ['event_id', 'event_name', 'schema_version', 'tenant_id', 'product', 'occurred_at', 'data']) {
      const e = good() as Record<string, unknown>; delete e[name];
      expect(fields(e)).toEqual([name]);
    }
    expect(fields({ ...good(), event_id: 'not-a-uuid' })).toEqual(['event_id']);
    expect(fields({ ...good(), event_name: 'renewal.paid' })).toEqual(['event_name']);
    expect(fields({ ...good(), schema_version: '1.1' })).toEqual(['schema_version']);
    expect(fields({ ...good(), tenant_id: 'Demo Motors' })).toEqual(['tenant_id']);
    expect(fields({ ...good(), tenant_id: '-demo' })).toEqual(['tenant_id']);
    expect(fields({ ...good(), product: 'voice' })).toEqual(['product']);
    expect(fields({ ...good(), occurred_at: '2026-11-03T10:00:00' })).toEqual(['occurred_at']);
    expect(fields({ ...good(), occurred_at: '2026-11-03' })).toEqual(['occurred_at']);
  });

  it('refuses a missing or wrong field of `data`', () => {
    const without = (name: string) => { const e = good(); delete e.data[name]; return fields(e); };
    for (const name of ['policy_key', 'closed_by', 'completed_at', 'basis', 'person_involved']) expect(without(name)).toEqual(['data.' + name]);
    const withData = (o: Record<string, unknown>) => { const e = good(); Object.assign(e.data, o); return fields(e); };
    expect(withData({ policy_key: 'DM-T-0001' })).toEqual(['data.policy_key']);
    expect(withData({ policy_key: KEY_A.toUpperCase() })).toEqual(['data.policy_key']);
    expect(withData({ closed_by: 'phone' })).toEqual(['data.closed_by']);
    expect(withData({ basis: 'promised' })).toEqual(['data.basis']);
    expect(withData({ person_involved: 'no' })).toEqual(['data.person_involved']);
    expect(withData({ total_premium_inr: -1 })).toEqual(['data.total_premium_inr']);
    expect(withData({ total_premium_inr: 10.123 })).toEqual(['data.total_premium_inr']);
    expect(withData({ total_premium_inr: '16000' })).toEqual(['data.total_premium_inr']);
    expect(withData({ days_after_end_date: 1.5 })).toEqual(['data.days_after_end_date']);
    expect(withData({ payment_confirmed_by: 'customer' })).toEqual(['data.payment_confirmed_by']);
  });

  it('knows the fields of every event of the contract', () => {
    const event = (event_name: string, data: Record<string, unknown>) => fields({ ...good(), event_name, data });
    expect(event('renewal.assigned', { policy_key: KEY_A, end_date: '2026-11-25', group: 'ria', assignment_rule_version: 'golden-v1:p0' })).toEqual([]);
    expect(event('renewal.assigned', { policy_key: KEY_A, end_date: '25-11-2026', group: 'control', assignment_rule_version: 'rule one' })).toEqual(['data.assignment_rule_version', 'data.end_date', 'data.group']);
    expect(event('renewal.contacted', { policy_key: KEY_A, channel: 'voice' })).toEqual([]);
    expect(event('renewal.contacted', { policy_key: KEY_A, channel: 'email' })).toEqual(['data.channel']);
    expect(event('renewal.closed', { policy_key: KEY_A, reason: 'handed_to_person' })).toEqual([]);
    expect(event('renewal.closed', { policy_key: KEY_A, reason: 'no_answer' })).toEqual(['data.reason']);
    expect(event('renewal.reversed', { policy_key: KEY_A, reason: 'refunded' })).toEqual([]);
    expect(event('case.finished', { case_key: KEY_A, case_type: 'renewal_call', finished_at: '2026-11-03T10:05:00+05:30', outcome: 'done', person_involved: false, corrected: false, started_at: '2026-11-03T10:00:00+05:30' })).toEqual([]);
    expect(event('case.finished', { case_key: KEY_A, case_type: 'renewal_call', finished_at: '2026-11-03T10:05:00+05:30', outcome: 'won', person_involved: false })).toEqual(['data.corrected', 'data.outcome']);
    expect(event('case.person_action', { case_key: KEY_A, action: 'takeover', actor_role: 'operations' })).toEqual([]);
    expect(event('case.person_action', { case_key: KEY_A, action: 'takeover', actor_role: 'desk' })).toEqual(['data.actor_role']);
    expect(event('case.reopened', { case_key: KEY_A, reason: 'complaint' })).toEqual([]);
  });
});

describe('the stand-in collector answers as the contract says', () => {
  it('201 once, 200 for the same event again, 409 for the same id with other content', () => {
    const c = new StandInCollector(CREDENTIAL, 'demo-motors');
    const body = JSON.stringify(good());
    expect(c.receive('Bearer ' + CREDENTIAL, body).status).toBe(201);
    expect(c.receive('Bearer ' + CREDENTIAL, body).status).toBe(200);
    // the same content with its fields in another order is still the same event
    const e = good();
    const { data, ...rest } = e;
    expect(c.receive('Bearer ' + CREDENTIAL, JSON.stringify({ data, ...rest })).status).toBe(200);
    const other = good(); other.data.person_involved = true;
    expect(c.receive('Bearer ' + CREDENTIAL, JSON.stringify(other)).status).toBe(409);
    expect(c.events).toHaveLength(1);
  });

  it('401 without the credential, 403 for another tenant, 422 for a malformed or oversized event with the fields named', () => {
    const c = new StandInCollector(CREDENTIAL, 'demo-motors');
    const body = JSON.stringify(good());
    expect(c.receive(undefined, body).status).toBe(401);
    expect(c.receive('Bearer something-else', body).status).toBe(401);
    expect(c.receive('Bearer ' + CREDENTIAL, JSON.stringify({ ...good(), tenant_id: 'other-motors' })).status).toBe(403);
    const bad = c.receive('Bearer ' + CREDENTIAL, JSON.stringify({ ...good(), extra: 1, schema_version: '2.0' }));
    expect(bad.status).toBe(422);
    expect(JSON.parse(bad.body).problems.map((p: { field: string }) => p.field).sort()).toEqual(['extra', 'schema_version']);
    expect(c.receive('Bearer ' + CREDENTIAL, '{not json').status).toBe(422);
    const big = good(); big.data.policy_key = 'a'.repeat(17 * 1024);
    expect(c.receive('Bearer ' + CREDENTIAL, JSON.stringify(big)).status).toBe(422);
    expect(c.events).toEqual([]);
  });
});
