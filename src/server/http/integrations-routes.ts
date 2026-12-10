/* API connection routes.

   POST /api/connections/test          administrator. Body { id } (the saved connection), { fields, secret? } (one
                                       being added) or { id, fields, secret? } (a saved one being edited: its saved
                                       key is used unless a new one is typed). Runs one request with sample values
                                       and replies { ok: true, test: ConnectionTest }. Only a test of the saved
                                       connection as it is ({ id } alone) is recorded on it (connections.recordTest,
                                       as the system); a test of unsaved edits says nothing about the saved one.
   POST /api/connections/signing-key   administrator. Body { id }. Replies { ok: true, key }: the key a receiver
                                       checks the after-call X-Ria-Signature with. Each reading is in the Activity log.
   GET|POST /api/sample/policy-lookup  demo mode only (404 otherwise), no sign-in, so the server can call itself:
                                       fixed sample policy JSON for the demo connection "Policy lookup (sample)".

   The test reply is wrapped in { ok: true, test } because a ConnectionTest has its own `ok`, and the web app's
   api() treats a top-level ok: false as an error. */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { CommandError, SYSTEM } from '../../core/kernel.js';
import { connectionFieldsSchema, type ConnectionDoc, type ConnectionTest } from '../../core/agents/types.js';
import { istIso } from '../../core/time.js';
import { afterCallSigningKey } from '../integrations/after-call.js';
import { createHttpExecutor, type HttpExecutor } from '../integrations/http-tool.js';
import { loadSecretOpener, selfAddress } from '../integrations/index.js';
import { testConnection } from '../integrations/test-connection.js';
import type { AppDeps } from './context.js';
import { actorOf, sendJson } from './context.js';
import { HttpRefusal } from './errors.js';
import { addressKey, RateLimiter } from './security.js';

export interface IntegrationRouteOptions {
  /** a ready executor (tests); otherwise one is built from the configuration */
  executor?: HttpExecutor;
  openSecret?: (sealed: string) => string;
  fetchImpl?: typeof fetch;
  resolveHost?: (host: string) => Promise<string[]>;
}

declare module './context.js' {
  interface AppDeps {
    /** what the API connection routes use in place of the configured parts (tests) */
    integrations?: IntegrationRouteOptions;
  }
}

const connectionId = z.string().min(1).max(40).regex(/^[\w.:-]+$/);
const testBody = z.object({
  id: connectionId.optional(),
  fields: connectionFieldsSchema.optional(),
  secret: z.string().max(4000).optional(),
}).strict();
const idBody = z.object({ id: connectionId }).strict();
const policyNo = z.string().min(1).max(40).regex(/^[A-Za-z0-9/_.-]+$/);

/** fixed, plainly made-up values: no real person, vehicle or policy */
export function samplePolicy(no: string) {
  return {
    sample: true,
    policy: {
      policy_no: no, status: 'active', insurer: 'Sample Insurer', expiry_date: '2027-01-15', premium: 14250,
      vehicle_no: 'XX 00 XX 0000', claim_status: 'none',
    },
  };
}

export async function registerIntegrationRoutes(app: FastifyInstance, deps: AppDeps, now: () => Date): Promise<void> {
  const { config, runner } = deps;
  const o = deps.integrations ?? {};
  const executor = o.executor ?? createHttpExecutor({
    openSecret: o.openSecret ?? (await loadSecretOpener(config.dataKey)),
    demo: config.demo, log: app.log, ...selfAddress(config),
    ...(o.fetchImpl ? { fetchImpl: o.fetchImpl } : {}), ...(o.resolveHost ? { resolveHost: o.resolveHost } : {}),
  });
  // each test is a request to an outside server: a person may not use the server to send many
  const tests = new RateLimiter(20, 60_000);
  const samples = new RateLimiter(120, 60_000);

  const loadConnection = (id: string) => runner.read((s) => s.get('connection', id));

  app.post('/api/connections/test', { config: { session: true, roles: ['admin'] } }, async (req, reply) => {
    const body = testBody.safeParse(req.body ?? {});
    if (!body.success || (!body.data.id && !body.data.fields)) {
      throw new HttpRefusal(400, 'bad_request', 'Send the id of a saved connection, or the connection\'s fields (and its key, if it has one).');
    }
    const actor = actorOf(req);
    const limit = tests.hit(actor.id);
    if (!limit.ok) throw new HttpRefusal(429, 'rate_limited', `Too many tests in a minute. Try again in ${limit.retryAfterSec} seconds.`, limit.retryAfterSec);
    const { id, fields, secret } = body.data;
    let saved: ConnectionDoc | undefined;
    if (id) {
      saved = await loadConnection(id);
      if (!saved) throw new HttpRefusal(404, 'not_found', `There is no connection ${id}. It may have been removed.`);
    }
    const target = fields ? { ...fields, ...(id ? { id } : {}), secretSealed: saved?.secretSealed ?? null } : saved!;
    const r = await testConnection(executor, target, secret || undefined);
    const test: ConnectionTest = { at: istIso(now()), ok: r.ok, status: r.status, ms: r.ms, detail: r.detail };
    if (id && !fields) {
      try {
        await runner.run('connections.recordTest', { id, test }, SYSTEM);
      } catch (err) {
        // the person still gets the result; a missing command or a removed connection only loses the record of it
        req.log.warn({ connection: id, code: err instanceof CommandError ? err.code : 'error' }, 'the result of a connection test could not be recorded');
      }
    }
    return sendJson(req, reply, 200, { ok: true, test }, 'connections.test');
  });

  app.post('/api/connections/signing-key', { config: { session: true, roles: ['admin'] } }, async (req, reply) => {
    const body = idBody.safeParse(req.body ?? {});
    if (!body.success) throw new HttpRefusal(400, 'bad_request', 'Send the id of a saved connection.');
    if (!config.dataKey) throw new HttpRefusal(503, 'not_configured', 'DATA_KEY is not set, so results are not signed.');
    const conn = await loadConnection(body.data.id);
    if (!conn) throw new HttpRefusal(404, 'not_found', `There is no connection ${body.data.id}. It may have been removed.`);
    const actor = actorOf(req);
    await runner.record(actor, 'integration', `${actor.name} viewed the signing key of the connection "${conn.name}".`);
    return sendJson(req, reply, 200, { ok: true, key: afterCallSigningKey(config.dataKey, conn.id) }, 'connections.signingKey');
  });

  const sample = async (req: import('fastify').FastifyRequest, reply: import('fastify').FastifyReply) => {
    if (!config.demo) throw new HttpRefusal(404, 'not_found', 'There is nothing at this address.');
    const limit = samples.hit('ip:' + addressKey(req.ip));
    if (!limit.ok) throw new HttpRefusal(429, 'rate_limited', 'Too many requests. Wait a moment and try again.', limit.retryAfterSec);
    const q = req.query as Record<string, unknown>;
    const b = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<string, unknown>;
    const given = b.policy_no ?? q.policy_no;
    if (given === undefined || given === '') return sendJson(req, reply, 200, samplePolicy('SAMPLE-0001'), 'sample');
    const no = policyNo.safeParse(given);
    if (!no.success) throw new HttpRefusal(400, 'bad_request', 'policy_no must be up to 40 letters, digits, / _ . or -.');
    return sendJson(req, reply, 200, samplePolicy(no.data), 'sample');
  };
  app.get('/api/sample/policy-lookup', { config: { public: true } }, sample);
  app.post('/api/sample/policy-lookup', { config: { public: true } }, sample);
}
