/* The outcome-event contract, version 1.0, as this product uses it: the envelope, the keys
   that stand in for policy numbers and call ids, the event id, and the `data` of each event
   built from an outcome fact (src/core/types.outcomes.ts). Pure: no clock, no database, no
   network. docs/outcome-events.md says where every field comes from.

   Nothing personal goes into an event: no name, phone number, email, vehicle registration,
   raw policy number, call text, recording or comment. A policy and a call are named only by
   an HMAC of their own id. */
import { createHash, createHmac } from 'node:crypto';
import type { Role } from '../../core/kernel.js';
import type { OutcomeFact } from '../../core/types.outcomes.js';
import type { HdEventsSettings } from './settings.js';

export const SCHEMA_VERSION = '1.0';
export const PRODUCT = 'ria-voice';
export const MAX_EVENT_BYTES = 16 * 1024;
/** Fixed for ever: changing it would change every event id, and the collector would count the same facts twice. */
export const EVENT_ID_NAMESPACE = 'bad71089-7f28-48ce-8fa7-9d3c14b3316c';

export type EventName =
  | 'renewal.assigned' | 'renewal.contacted' | 'renewal.completed' | 'renewal.closed'
  | 'case.finished' | 'case.person_action';

export interface OutcomeEvent {
  event_id: string;
  event_name: EventName;
  schema_version: typeof SCHEMA_VERSION;
  tenant_id: string;
  product: typeof PRODUCT;
  occurred_at: string;
  data: Record<string, string | number | boolean>;
}

/** this product's roles as the roles every Halley Desk product shares */
export const SHARED_ROLE: Readonly<Record<Role, 'administrator' | 'operations' | 'dealer'>> = { admin: 'administrator', desk: 'operations', posp: 'dealer' };

/** An identifier as the contract compares it: as text, trimmed, upper-cased, spaces and hyphens removed. */
export function normaliseIdentifier(value: string): string {
  return String(value).trim().toUpperCase().replace(/[ -]/g, '');
}

/** HMAC-SHA256(secret, normalised identifier) as 64 lower-case hex characters. With the same secret another
    Halley Desk product gets the same key for the same policy number. */
export function keyFor(secret: string, identifier: string): string {
  const value = normaliseIdentifier(identifier);
  if (!value) throw new Error('an outcome event needs a record id to make its key from');
  return createHmac('sha256', secret).update(value, 'utf8').digest('hex');
}

/** UUID version 5 (RFC 4122: SHA-1 of the namespace and the name) */
export function uuidV5(namespace: string, name: string): string {
  const ns = Buffer.from(namespace.replace(/-/g, ''), 'hex');
  if (ns.length !== 16) throw new Error('the UUID namespace is not a UUID');
  const h = createHash('sha1').update(ns).update(name, 'utf8').digest().subarray(0, 16);
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.toString('hex');
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20, 32)}`;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const RULE_VERSION = /^[A-Za-z0-9._:-]{1,40}$/;

function time(name: string, v: string): string {
  if (typeof v !== 'string' || !TIME.test(v) || !Number.isFinite(Date.parse(v))) throw new Error(name + ' is not a time with an offset');
  return v;
}
function date(name: string, v: string): string {
  if (typeof v !== 'string' || !DATE.test(v) || !Number.isFinite(Date.parse(v + 'T00:00:00Z'))) throw new Error(name + ' is not a calendar date');
  return v;
}
/** whole days from the end date to the day of a moment, both as India calendar days (below zero: before the end date) */
function daysAfter(endDate: string, at: string): number {
  const day = new Date(Date.parse(at) + 330 * 60_000).toISOString().slice(0, 10);
  return Math.round((Date.parse(day + 'T00:00:00Z') - Date.parse(endDate + 'T00:00:00Z')) / 86_400_000);
}

/** Build the event for one fact. The event id is a UUID version 5 over the fixed namespace and a name made of the
    product, the tenant, the event name and the record's key, so the same fact always has the same id, however
    often and whenever it is stated. Throws when the fact cannot be a valid event (the caller logs and skips it). */
export function buildEvent(fact: OutcomeFact, s: Pick<HdEventsSettings, 'tenant' | 'hashSecret'>): OutcomeEvent {
  let record: string;
  let data: OutcomeEvent['data'];
  switch (fact.event) {
    case 'renewal.assigned': {
      const policy_key = keyFor(s.hashSecret, fact.policyNo), end_date = date('end_date', fact.endDate);
      if (!RULE_VERSION.test(fact.ruleVersion)) throw new Error('assignment_rule_version is not a short code');
      record = policy_key + '|' + end_date + '|' + fact.ruleVersion;
      data = { policy_key, end_date, group: fact.group, assignment_rule_version: fact.ruleVersion };
      break;
    }
    case 'renewal.contacted': {
      const policy_key = keyFor(s.hashSecret, fact.policyNo);
      record = policy_key + '|' + date('end date', fact.endDate);
      data = { policy_key, channel: 'voice' };
      break;
    }
    case 'renewal.completed': {
      const policy_key = keyFor(s.hashSecret, fact.policyNo), end = date('end date', fact.endDate);
      if (!Number.isFinite(fact.amount) || fact.amount < 0) throw new Error('total_premium_inr is not an amount of zero or more');
      record = policy_key + '|' + end;
      const late = daysAfter(end, fact.completedAt);
      data = {
        policy_key, closed_by: 'voice', completed_at: time('completed_at', fact.completedAt), basis: 'paid',
        person_involved: fact.personInvolved, total_premium_inr: Math.round(fact.amount * 100) / 100,
        // sent only for a payment on or after the end date: the contract does not say that a number below zero is accepted
        ...(late >= 0 ? { days_after_end_date: late } : {}),
        payment_confirmed_by: fact.confirmedBy,
      };
      break;
    }
    case 'renewal.closed': {
      const policy_key = keyFor(s.hashSecret, fact.policyNo);
      record = policy_key + '|' + date('end date', fact.endDate) + '|' + fact.reason;
      data = { policy_key, reason: fact.reason };
      break;
    }
    case 'case.finished': {
      const case_key = keyFor(s.hashSecret, fact.callId);
      record = case_key;
      data = {
        case_key, case_type: 'renewal_call', finished_at: time('finished_at', fact.finishedAt), outcome: fact.outcome,
        // this product has no step that corrects a finished call
        person_involved: fact.personInvolved, corrected: false, started_at: time('started_at', fact.startedAt),
      };
      break;
    }
    case 'case.person_action': {
      const case_key = keyFor(s.hashSecret, fact.callId);
      record = case_key + '|' + fact.action + '|' + normaliseIdentifier(fact.ref);
      data = { case_key, action: fact.action, actor_role: SHARED_ROLE[fact.actorRole] };
      if (!data.actor_role) throw new Error('actor_role is not one of this product\'s staff roles');
      break;
    }
    default: {
      const never: never = fact;
      throw new Error('unknown outcome fact ' + String((never as { event?: unknown }).event));
    }
  }
  return {
    event_id: uuidV5(EVENT_ID_NAMESPACE, [PRODUCT, s.tenant, fact.event, record].join('|')),
    event_name: fact.event,
    schema_version: SCHEMA_VERSION,
    tenant_id: s.tenant,
    product: PRODUCT,
    occurred_at: time('occurred_at', fact.at),
    data,
  };
}
