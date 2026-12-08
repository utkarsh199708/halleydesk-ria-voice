/* The contract as this product builds it: the keys, the event id, and the `data` of every
   event, each checked by the stand-in collector's own reading of the contract. */
import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { OutcomeFact } from '../../src/core/types.outcomes.js';
import { assignedFact, assignmentRuleVersion, caseOutcomeFor, closedReasonFor, lostReasonFor } from '../../src/core/calls/facts.js';
import { buildEvent, EVENT_ID_NAMESPACE, keyFor, normaliseIdentifier, SHARED_ROLE, uuidV5 } from '../../src/server/hd-events/contract.js';
import { eventsCredential } from '../../src/server/hd-events/credential.js';
import { checkEvent } from './collector.js';
import { SETTINGS } from './helpers.js';

const POLICY = 'DM-T-0001';
const renewal = { policyNo: POLICY, endDate: '2026-11-25', at: '2026-11-20T10:00:00+05:30' };
const FACTS: OutcomeFact[] = [
  { event: 'renewal.assigned', ...renewal, group: 'ria', ruleVersion: 'golden-v1:p0' },
  { event: 'renewal.contacted', ...renewal },
  { event: 'renewal.completed', ...renewal, completedAt: '2026-11-21T09:15:00+05:30', confirmedBy: 'gateway', amount: 16000, personInvolved: false },
  { event: 'renewal.closed', ...renewal, reason: 'opted_out' },
  { event: 'case.finished', callId: 'CALL-7', at: '2026-11-20T10:01:10+05:30', startedAt: '2026-11-20T10:00:00+05:30', finishedAt: '2026-11-20T10:01:10+05:30', outcome: 'done', personInvolved: false },
  { event: 'case.person_action', callId: 'CALL-7', at: '2026-11-20T10:02:00+05:30', action: 'takeover', actorRole: 'desk', ref: 'H-3' },
];

describe('keys', () => {
  it('are HMAC-SHA256 of the identifier trimmed, upper-cased, with spaces and hyphens removed', () => {
    const expected = createHmac('sha256', SETTINGS.hashSecret).update('DMT0001').digest('hex');
    expect(normaliseIdentifier('  dm-t 0001 ')).toBe('DMT0001');
    for (const written of ['DM-T-0001', ' dm-t-0001 ', 'dm t 0001', 'DMT0001']) expect(keyFor(SETTINGS.hashSecret, written)).toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
    // another secret gives another key; an empty identifier gives none
    expect(keyFor('another-throwaway-secret-for-tests-0003', POLICY)).not.toBe(expected);
    expect(() => keyFor(SETTINGS.hashSecret, ' - ')).toThrow();
  });
});

describe('event ids', () => {
  it('are UUID version 5: the published test value of RFC 9562, and values from another implementation', () => {
    // RFC 9562, appendix A.4: the DNS namespace and the name www.example.com
    expect(uuidV5('6ba7b810-9dad-11d1-80b4-00c04fd430c8', 'www.example.com')).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
    // worked out with Python's uuid.uuid5: the URL namespace, and this product's own namespace
    expect(uuidV5('6ba7b811-9dad-11d1-80b4-00c04fd430c8', 'https://www.example.com/renewals')).toBe('833ae792-5c54-528c-b2b9-f674a01f2cd1');
    expect(uuidV5(EVENT_ID_NAMESPACE, 'ria-voice|demo-motors|renewal.contacted|x')).toBe('fd023259-8c9d-5adc-a94c-c546e0f60770');
    expect(EVENT_ID_NAMESPACE).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('are the same for the same fact, whenever and however often it is stated', () => {
    for (const fact of FACTS) {
      const first = buildEvent(fact, SETTINGS);
      const later = buildEvent({ ...fact, at: '2026-12-01T18:30:00+05:30' }, SETTINGS);
      expect(later.event_id).toBe(first.event_id);
      expect(first.event_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    }
    // the policy number as another list wrote it is the same record
    expect(buildEvent({ ...FACTS[1]!, policyNo: 'dm t 0001' } as OutcomeFact, SETTINGS).event_id).toBe(buildEvent(FACTS[1]!, SETTINGS).event_id);
  });

  it('differ between facts: another event, policy, renewal year, reason, call or tenant', () => {
    const ids = new Set(FACTS.map((f) => buildEvent(f, SETTINGS).event_id));
    expect(ids.size).toBe(FACTS.length);
    const id = (f: OutcomeFact, tenant = SETTINGS.tenant): string => buildEvent(f, { ...SETTINGS, tenant }).event_id;
    const contacted = FACTS[1]!;
    expect(id({ ...contacted, policyNo: 'DM-T-0002' } as OutcomeFact)).not.toBe(id(contacted));
    expect(id({ ...contacted, endDate: '2027-11-25' } as OutcomeFact)).not.toBe(id(contacted));
    expect(id(contacted, 'demo-motors-two')).not.toBe(id(contacted));
    expect(id({ ...FACTS[3]!, reason: 'sold' } as OutcomeFact)).not.toBe(id(FACTS[3]!));
    expect(id({ ...FACTS[4]!, callId: 'CALL-8' } as OutcomeFact)).not.toBe(id(FACTS[4]!));
    // a new share of the comparison group is a new assignment; the same share is the same one
    expect(id({ ...FACTS[0]!, ruleVersion: 'golden-v1:p10' } as OutcomeFact)).not.toBe(id(FACTS[0]!));
  });
});

describe('events', () => {
  it('each kind is valid for the collector and carries the envelope of version 1.0', () => {
    for (const fact of FACTS) {
      const e = buildEvent(fact, SETTINGS);
      expect(checkEvent(JSON.parse(JSON.stringify(e)))).toEqual([]);
      expect(e).toMatchObject({ event_name: fact.event, schema_version: '1.0', tenant_id: 'demo-motors', product: 'ria-voice', occurred_at: fact.at });
    }
  });

  it('name a policy and a call only by their keys: no policy number or call id is in an event', () => {
    for (const fact of FACTS) {
      const body = JSON.stringify(buildEvent(fact, SETTINGS));
      for (const raw of [POLICY, 'DMT0001', 'CALL-7', 'CALL7', 'H-3', SETTINGS.hashSecret, SETTINGS.key]) expect(body).not.toContain(raw);
    }
    expect(buildEvent(FACTS[0]!, SETTINGS).data.policy_key).toBe(keyFor(SETTINGS.hashSecret, POLICY));
    expect(buildEvent(FACTS[4]!, SETTINGS).data.case_key).toBe(keyFor(SETTINGS.hashSecret, 'CALL-7'));
  });

  it('renewal.completed says who confirmed the payment, and counts days only from the end date on', () => {
    const base = FACTS[2]! as Extract<OutcomeFact, { event: 'renewal.completed' }>;
    const before = buildEvent(base, SETTINGS).data;
    expect(before).toEqual({
      policy_key: keyFor(SETTINGS.hashSecret, POLICY), closed_by: 'voice', completed_at: '2026-11-21T09:15:00+05:30', basis: 'paid',
      person_involved: false, total_premium_inr: 16000, payment_confirmed_by: 'gateway',
    });
    const day = (completedAt: string) => buildEvent({ ...base, completedAt }, SETTINGS).data.days_after_end_date;
    expect(day('2026-11-24T23:59:00+05:30')).toBeUndefined();
    expect(day('2026-11-25T00:01:00+05:30')).toBe(0);
    // the day is the India calendar day, whatever offset the moment was written with
    expect(day('2026-11-27T19:00:00Z')).toBe(3);
    expect(day('2026-11-28T12:00:00+05:30')).toBe(3);
    const insurer = buildEvent({ ...base, confirmedBy: 'insurer', personInvolved: true, amount: 16000.5 }, SETTINGS).data;
    expect([insurer.payment_confirmed_by, insurer.person_involved, insurer.total_premium_inr]).toEqual(['insurer', true, 16000.5]);
    expect('net_premium_inr' in insurer).toBe(false);
  });

  it('case.person_action carries the shared role, not this product\'s own word for it', () => {
    expect(SHARED_ROLE).toEqual({ admin: 'administrator', desk: 'operations', posp: 'dealer' });
    for (const [mine, shared] of Object.entries(SHARED_ROLE)) {
      const e = buildEvent({ ...FACTS[5]!, actorRole: mine } as OutcomeFact, SETTINGS);
      expect(e.data).toEqual({ case_key: keyFor(SETTINGS.hashSecret, 'CALL-7'), action: 'takeover', actor_role: shared });
      expect(checkEvent(e)).toEqual([]);
    }
  });

  it('a fact that cannot be a valid event is refused when it is built, naming the field', () => {
    expect(() => buildEvent({ ...FACTS[0]!, endDate: '25/11/2026' } as OutcomeFact, SETTINGS)).toThrow(/end_date/);
    expect(() => buildEvent({ ...FACTS[0]!, ruleVersion: 'rule one' } as OutcomeFact, SETTINGS)).toThrow(/assignment_rule_version/);
    expect(() => buildEvent({ ...FACTS[2]!, amount: -1 } as OutcomeFact, SETTINGS)).toThrow(/total_premium_inr/);
    expect(() => buildEvent({ ...FACTS[1]!, at: '2026-11-20 10:00' } as OutcomeFact, SETTINGS)).toThrow(/occurred_at/);
    expect(() => buildEvent({ ...FACTS[5]!, actorRole: 'system' } as unknown as OutcomeFact, SETTINGS)).toThrow(/actor_role/);
  });
});

describe('this product\'s words as the contract\'s', () => {
  it('the group and the rule version of an assignment', () => {
    expect(assignmentRuleVersion(0)).toBe('golden-v1:p0');
    expect(assignmentRuleVersion(10)).toBe('golden-v1:p10');
    expect(assignedFact({ no: POLICY, expiry: '2026-11-25', holdout: false }, 0, renewal.at)).toMatchObject({ event: 'renewal.assigned', group: 'ria', ruleVersion: 'golden-v1:p0' });
    expect(assignedFact({ no: POLICY, expiry: '2026-11-25', holdout: true }, 20, renewal.at)).toMatchObject({ group: 'holdout', ruleVersion: 'golden-v1:p20' });
  });

  it('call outcomes that end the journey, and those that do not', () => {
    expect(['do_not_call_requested', 'vehicle_sold', 'already_renewed_elsewhere', 'not_interested', 'wrong_person', 'transferred_to_human', 'human_followup_needed'].map((o) => closedReasonFor(o as never)))
      .toEqual(['opted_out', 'sold', 'renewed_elsewhere', 'not_interested', 'wrong_person', 'handed_to_person', 'handed_to_person']);
    for (const o of ['renewal_agreed', 'callback_requested', 'no_answer', 'busy', 'voicemail', 'call_failed']) expect(closedReasonFor(o as never)).toBeNull();
    expect(['renewal_agreed', 'transferred_to_human', 'not_interested', 'do_not_call_requested', 'vehicle_sold', 'already_renewed_elsewhere'].map((o) => caseOutcomeFor(o as never)))
      .toEqual(['done', 'done', 'rejected', 'rejected', 'closed', 'closed']);
  });

  it('the reasons a person gives for a lost lead', () => {
    expect(['Renewed with another broker or insurer', 'Price too high', 'Vehicle sold', 'Could not reach the customer', 'Customer declined', 'Other'].map(lostReasonFor))
      .toEqual(['renewed_elsewhere', 'not_interested', 'sold', null, 'not_interested', null]);
  });
});

describe('the credential', () => {
  it('is read through one function, each time it is needed', async () => {
    const settings = { key: 'throwaway-credential-one-for-tests-000001' };
    const credential = eventsCredential(settings);
    expect(await credential()).toBe('throwaway-credential-one-for-tests-000001');
  });
});
