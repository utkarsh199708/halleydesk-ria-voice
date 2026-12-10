/* What every part of the HTTP layer shares: its dependencies, the session on a request,
   and the one way replies are sent (with secrets removed and phone numbers masked). */
import type { FastifyBaseLogger, FastifyReply, FastifyRequest } from 'fastify';
import type { Actor, CommandDef, Role } from '../../core/kernel.js';
import type { AppConfig, BuildClientState, Bus, PhoneVault, RouteDef } from '../contracts.js';
import type { ExportFn } from '../compose.js';
import type { VoiceHttp } from '../../voice/contracts.js';
import type { Auth, Session } from '../auth/index.js';
import type { HdSessions } from '../auth/hd-session.js';
import type { PlatformDb } from '../db/index.js';
import type { PlatformRunner } from '../runner.js';
import { maskLogLine } from './logger.js';

export interface StatusPart { part: string; ok: boolean; detail: string }

export interface Composition {
  commands: CommandDef<any, any>[];
  exportsByName: Record<string, ExportFn>;
  buildClientState: BuildClientState;
  /** what changed since a version, for this person (src/server/state clientDelta); without it every page fetches the whole state */
  buildClientDelta?: typeof import('../state/index.js').clientDelta;
  mayAct: (actor: Actor, policyOwner: string | undefined) => boolean;
}

export interface AppDeps {
  config: AppConfig;
  db: PlatformDb;
  runner: PlatformRunner;
  /** must be built on the same Db as the runner, so the import stores numbers in its transaction */
  vault: PhoneVault;
  bus: Bus;
  auth: Auth;
  /** the Halley Desk shared sign-in, when HD_SSO=on; without it the /auth/hd routes answer 404 */
  hd?: HdSessions;
  composition: Composition;
  /** extra routes from the Operations owner */
  routes?: RouteDef[];
  voiceHttp?: VoiceHttp;
  status?: () => StatusPart[];
  now?: () => Date;
  logger?: FastifyBaseLogger;
  /** directory of the built web app; default src/web/dist */
  webRoot?: string;
  /** Fastify trustProxy: true, the addresses of the reverse proxy, or a function of (address, hop) */
  trustProxy?: boolean | string | string[] | ((address: string, hop: number) => boolean);
  /** who owns a policy, for filtering live events; default reads the policy record's agent or owner */
  policyOwner?: (policyNo: string) => Promise<string | undefined>;
  heartbeatMs?: number;
  /** true while the server shuts down: new requests are refused, provider callbacks still served */
  isClosing?: () => boolean;
  signInLimits?: { perAddress: number; perAccount: number; windowMs: number };
  /** open live-update streams allowed per person and in all */
  streamLimits?: { perPerson: number; inAll: number };
}

declare module 'fastify' {
  interface FastifyRequest {
    session?: Session;
    rawBody?: string;
  }
  interface FastifyContextConfig {
    /** a signed-in person is needed */
    session?: boolean;
    /** roles allowed, when narrower than every signed-in person */
    roles?: Role[];
    /** reachable while the person must still choose a new password */
    duringPasswordChange?: boolean;
    /** provider webhooks and the voice routes: no session, no same-origin rule */
    public?: boolean;
  }
}

export function actorOf(req: FastifyRequest): Actor {
  if (!req.session) throw new Error('route used without a session');
  return req.session.actor;
}

/** remove every field named `secrets`, at any depth */
export function stripSecrets<T>(value: T, depth = 0): T {
  if (depth > 64 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((v) => stripSecrets(v, depth + 1)) as unknown as T;
  if (value instanceof Date) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k === 'secrets') continue;
    out[k] = stripSecrets(v, depth + 1);
  }
  return out as T;
}

/** send JSON with secrets removed; a full phone number that slipped through is masked and logged */
export function sendJson(req: FastifyRequest, reply: FastifyReply, status: number, payload: unknown, label: string): FastifyReply {
  const raw = JSON.stringify(stripSecrets(payload)) ?? 'null';
  const masked = maskLogLine(raw);
  if (masked !== raw) req.log.warn({ label }, 'a reply contained text that looks like a full phone number; it was masked before sending');
  return reply.status(status).type('application/json; charset=utf-8').send(masked);
}

export function publicUser(s: Session) {
  const u = s.user;
  return {
    id: u.id, name: u.name, email: u.email, role: u.role, mustChangePassword: u.mustChangePassword, sessionExpiresAt: s.expiresAt,
    // signed in with Halley Desk: the web app signs out through /auth/hd/logout
    ...(s.shared ? { sso: true } : {}),
  };
}
