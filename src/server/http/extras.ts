/* Routes contributed by other parts of the server: provider webhooks and simulator routes
   (RouteDef) and the carrier webhooks and audio sockets of the voice runtime (/voice/*). */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { HttpIn, HttpOut, WebSocketLike } from '../../voice/contracts.js';
import type { AppDeps } from './context.js';

function headersOf(req: FastifyRequest): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined) continue;
    out[k.toLowerCase()] = Array.isArray(v) ? v.join(', ') : String(v);
  }
  return out;
}

function queryOf(req: FastifyRequest): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries((req.query ?? {}) as Record<string, unknown>)) {
    if (typeof v === 'string') out[k] = v;
    else if (Array.isArray(v) && typeof v[0] === 'string') out[k] = v[0];
  }
  return out;
}

export function toHttpIn(req: FastifyRequest): HttpIn {
  return {
    method: req.method,
    path: req.url.split('?')[0]!,
    query: queryOf(req),
    headers: headersOf(req),
    body: req.body,
    ...(req.rawBody !== undefined ? { rawBody: req.rawBody } : {}),
  };
}

function send(reply: FastifyReply, out: HttpOut): FastifyReply {
  reply.status(out.status);
  for (const [k, v] of Object.entries(out.headers ?? {})) {
    // a contributed route may not replace the security headers or set cookies
    if (/^(set-cookie|content-security-policy|strict-transport-security)$/i.test(k)) continue;
    reply.header(k, v);
  }
  return reply.send(out.body ?? '');
}

export async function registerExtraRoutes(app: FastifyInstance, deps: AppDeps): Promise<void> {
  for (const r of deps.routes ?? []) {
    const isPublic = r.auth === 'public';
    app.route({
      method: r.method,
      url: r.path,
      config: isPublic ? { public: true } : { session: true },
      handler: async (req, reply) => send(reply, await r.handler({ ...toHttpIn(req), ...(req.session ? { actor: req.session.actor } : {}) })),
    });
  }

  const voice = deps.voiceHttp;
  if (!voice) return;
  await app.register((await import('@fastify/websocket')).default, { options: { maxPayload: 1024 * 1024 } });
  const http = async (req: FastifyRequest, reply: FastifyReply) => send(reply, await voice.http(toHttpIn(req)));
  app.route({
    method: 'GET',
    url: '/voice/*',
    config: { public: true },
    handler: http,
    wsHandler: (socket, req) => {
      voice.socket(req.url.split('?')[0]!, queryOf(req), socket as unknown as WebSocketLike);
    },
  });
  app.route({ method: ['POST', 'PUT', 'PATCH', 'DELETE'], url: '/voice/*', config: { public: true }, handler: http });
}
