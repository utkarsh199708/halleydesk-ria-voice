/* A stand-in for the Halley Desk collector, inside the test process.

   It checks every event against the version 1.0 contract as the ticket states it, and it is
   written from that text alone: nothing here is imported from src/server/hd-events, so a
   mistake in the product's own reading of the contract is not repeated here.

   It answers as the contract says: 201 accepted, 200 the same id with the same content,
   409 the same id with other content, 422 malformed (the problems listed by field name),
   401 a missing or wrong credential, 403 another tenant. A test can also make it answer a
   fixed code, never answer, or be reached over real HTTP on the loopback address. The real
   collector has not been seen: docs/outcome-events.md lists what that leaves unchecked. */
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

export interface Problem { field: string; problem: string }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const TENANT = /^[a-z0-9][a-z0-9-]{1,62}$/;
const KEY = /^[0-9a-f]{64}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const MOMENT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;
const SHORT_CODE = /^[A-Za-z0-9._:-]{1,64}$/;
const PRODUCTS = ['renewals', 'ria-voice', 'solutionai', 'ria', 'reconmate-runs', 'reconmate-payouts'];
const ROLES = ['administrator', 'operations', 'finance', 'compliance', 'dealer', 'read-only'];
const MAX_BYTES = 16 * 1024;

type Check = (v: unknown) => string | null;
const text = (re: RegExp, what: string): Check => (v) => (typeof v === 'string' && re.test(v) ? null : 'must be ' + what);
const oneOf = (...allowed: string[]): Check => (v) => (typeof v === 'string' && allowed.includes(v) ? null : 'must be one of: ' + allowed.join(', '));
const bool: Check = (v) => (typeof v === 'boolean' ? null : 'must be true or false');
const int: Check = (v) => (typeof v === 'number' && Number.isInteger(v) ? null : 'must be a whole number');
const day: Check = (v) => (typeof v === 'string' && DAY.test(v) && Number.isFinite(Date.parse(v + 'T00:00:00Z')) ? null : 'must be a date written YYYY-MM-DD');
const moment: Check = (v) => (typeof v === 'string' && MOMENT.test(v) && Number.isFinite(Date.parse(v)) ? null : 'must be a date and time with an offset');
const rupees: Check = (v) => {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) return 'must be an amount of zero or more';
  return Math.abs(v * 100 - Math.round(v * 100)) < 1e-6 ? null : 'must have at most 2 decimals';
};
const key = text(KEY, '64 lower-case hex characters');

interface Shape { required: Record<string, Check>; optional?: Record<string, Check> }

/** every event of the contract: the fields of `data`, and no others */
export const EVENTS: Record<string, Shape> = {
  'renewal.assigned': { required: { policy_key: key, end_date: day, group: oneOf('ria', 'holdout'), assignment_rule_version: text(SHORT_CODE, 'a short code') } },
  'renewal.contacted': { required: { policy_key: key, channel: oneOf('whatsapp', 'voice') } },
  'renewal.completed': {
    required: { policy_key: key, closed_by: oneOf('whatsapp', 'voice', 'customer_process'), completed_at: moment, basis: oneOf('issued', 'paid'), person_involved: bool },
    optional: { net_premium_inr: rupees, total_premium_inr: rupees, days_after_end_date: int, payment_confirmed_by: oneOf('gateway', 'insurer', 'staff') },
  },
  'renewal.closed': { required: { policy_key: key, reason: oneOf('opted_out', 'sold', 'renewed_elsewhere', 'not_interested', 'wrong_person', 'handed_to_person') } },
  'renewal.reversed': { required: { policy_key: key, reason: oneOf('cancelled', 'refunded', 'recorded_in_error') } },
  'case.finished': {
    required: { case_key: key, case_type: text(SHORT_CODE, 'a short code'), finished_at: moment, outcome: oneOf('done', 'rejected', 'closed'), person_involved: bool, corrected: bool },
    optional: { started_at: moment },
  },
  'case.person_action': { required: { case_key: key, action: oneOf('takeover', 'correction', 'approval', 'manual_message'), actor_role: oneOf(...ROLES) } },
  'case.reopened': { required: { case_key: key, reason: oneOf('correction', 'complaint', 'error_found', 'other') } },
};

const ENVELOPE: Record<string, Check> = {
  event_id: text(UUID, 'a UUID'),
  event_name: oneOf(...Object.keys(EVENTS)),
  schema_version: oneOf('1.0'),
  tenant_id: text(TENANT, 'a tenant id'),
  product: oneOf(...PRODUCTS),
  occurred_at: moment,
  data: (v) => (v && typeof v === 'object' && !Array.isArray(v) ? null : 'must be an object'),
};

/** Everything wrong with an event, by field name; an empty list means the event is valid. */
export function checkEvent(e: unknown): Problem[] {
  const problems: Problem[] = [];
  if (!e || typeof e !== 'object' || Array.isArray(e)) return [{ field: '(event)', problem: 'must be a JSON object' }];
  const env = e as Record<string, unknown>;
  for (const [name, check] of Object.entries(ENVELOPE)) {
    if (!(name in env)) { problems.push({ field: name, problem: 'is required' }); continue; }
    const why = check(env[name]);
    if (why) problems.push({ field: name, problem: why });
  }
  for (const name of Object.keys(env)) if (!(name in ENVELOPE)) problems.push({ field: name, problem: 'is not a field of the contract' });

  const shape = typeof env.event_name === 'string' ? EVENTS[env.event_name] : undefined;
  const data = env.data;
  if (!shape || !data || typeof data !== 'object' || Array.isArray(data)) return problems;
  const d = data as Record<string, unknown>;
  for (const [name, check] of Object.entries(shape.required)) {
    if (!(name in d)) { problems.push({ field: 'data.' + name, problem: 'is required' }); continue; }
    const why = check(d[name]);
    if (why) problems.push({ field: 'data.' + name, problem: why });
  }
  for (const [name, check] of Object.entries(shape.optional ?? {})) {
    if (!(name in d)) continue;
    const why = check(d[name]);
    if (why) problems.push({ field: 'data.' + name, problem: why });
  }
  for (const name of Object.keys(d)) {
    if (!(name in shape.required) && !(name in (shape.optional ?? {}))) problems.push({ field: 'data.' + name, problem: 'is not a field of the contract' });
    // nothing nested is part of version 1.0, so an object inside `data` is an unknown field one level down
    else if (d[name] !== null && typeof d[name] === 'object') problems.push({ field: 'data.' + name, problem: 'must not be an object or a list' });
  }
  return problems;
}

/** the same content whatever the order of the fields */
function canonical(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical((v as Record<string, unknown>)[k])).join(',') + '}';
  return JSON.stringify(v);
}

export interface StoredEvent {
  event_id: string;
  event_name: string;
  schema_version: string;
  tenant_id: string;
  product: string;
  occurred_at: string;
  data: Record<string, string | number | boolean>;
}

export interface Answer { status: number; body: string; headers?: Record<string, string> }
/** what the stand-in does with the next requests: check them (the default), answer a fixed code, never answer, or
    not be there at all */
export type Behaviour = 'check' | 'hang' | 'down' | { status: number; body?: string; headers?: Record<string, string> };

export interface SeenRequest { url: string; method: string; authorization: string | undefined; contentType: string | undefined; redirect: string | undefined; body: string; status: number | null }

export class StandInCollector {
  /** accepted events, in the order they arrived */
  readonly events: StoredEvent[] = [];
  /** every request, whatever the answer */
  readonly requests: SeenRequest[] = [];
  behaviour: Behaviour = 'check';
  private byId = new Map<string, string>();
  private hanging: (() => void)[] = [];

  constructor(private credential: string, private tenant: string, private product = 'ria-voice') {}

  /** check one request and answer as the contract says */
  receive(authorization: string | undefined, body: string): Answer {
    const json = (status: number, o: unknown): Answer => ({ status, body: JSON.stringify(o), headers: { 'content-type': 'application/json' } });
    if (authorization !== 'Bearer ' + this.credential) return json(401, { error: 'unauthorized' });
    if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) return json(422, { error: 'invalid_event', problems: [{ field: '(event)', problem: 'is larger than 16 KB' }] });
    let event: unknown;
    try { event = JSON.parse(body); } catch { return json(422, { error: 'invalid_event', problems: [{ field: '(event)', problem: 'is not JSON' }] }); }
    const problems = checkEvent(event);
    if (problems.length) return json(422, { error: 'invalid_event', problems });
    const e = event as StoredEvent;
    // a credential speaks for one tenant and one product
    if (e.tenant_id !== this.tenant || e.product !== this.product) return json(403, { error: 'forbidden' });
    const content = canonical(e);
    const held = this.byId.get(e.event_id);
    if (held === content) return json(200, { status: 'duplicate', event_id: e.event_id });
    if (held !== undefined) return json(409, { error: 'conflict', event_id: e.event_id });
    this.byId.set(e.event_id, content);
    this.events.push(e);
    return json(201, { status: 'accepted', event_id: e.event_id });
  }

  /** An in-process `fetch` for the sender. A request that is never answered ends, as with the real fetch, when its
      signal aborts. */
  fetch = async (url: string, init: { method: string; headers: Record<string, string>; body: string; redirect?: string; signal?: AbortSignal }): Promise<{ status: number; text(): Promise<string> }> => {
    const seen: SeenRequest = { url, method: init.method, authorization: init.headers.authorization, contentType: init.headers['content-type'], redirect: init.redirect, body: init.body, status: null };
    this.requests.push(seen);
    const b = this.behaviour;
    // as Node's fetch reports a connection that was refused
    if (b === 'down') throw Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error('connect ECONNREFUSED 127.0.0.1:9'), { code: 'ECONNREFUSED' }) });
    if (b === 'hang') {
      return new Promise((_, reject) => {
        const stop = (): void => reject(Object.assign(new Error('This operation was aborted'), { name: 'AbortError' }));
        if (init.signal?.aborted) stop(); else init.signal?.addEventListener('abort', stop, { once: true });
      });
    }
    const a = b === 'check' ? this.receive(init.headers.authorization, init.body) : { status: b.status, body: b.body ?? '' };
    seen.status = a.status;
    return { status: a.status, text: async () => a.body };
  };

  names(): string[] { return this.events.map((e) => e.event_name); }
  named(name: string): StoredEvent[] { return this.events.filter((e) => e.event_name === name); }

  /** The same stand-in over real HTTP on the loopback address, for the tests of the transport itself. */
  async listen(): Promise<{ url: string; close(): Promise<void> }> {
    const server: Server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        const authorization = req.headers.authorization;
        const seen: SeenRequest = { url: req.url ?? '', method: req.method ?? '', authorization, contentType: req.headers['content-type'], redirect: undefined, body, status: null };
        this.requests.push(seen);
        const b = this.behaviour;
        if (b === 'hang' || b === 'down') { this.hanging.push(() => res.destroy()); return; }
        const a: Answer = req.method !== 'POST' || req.url !== '/v1/events' ? { status: 404, body: '' }
          : b === 'check' ? this.receive(authorization, body) : { status: b.status, body: b.body ?? '', ...(b.headers ? { headers: b.headers } : {}) };
        seen.status = a.status;
        res.writeHead(a.status, a.headers ?? {});
        res.end(a.body);
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    return {
      url: 'http://127.0.0.1:' + port,
      close: async () => {
        for (const end of this.hanging.splice(0)) end();
        server.closeAllConnections();
        await new Promise<void>((resolve) => server.close(() => resolve()));
      },
    };
  }
}
