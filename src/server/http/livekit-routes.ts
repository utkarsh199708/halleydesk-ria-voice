/* Routes for taking an AI call in the browser over LiveKit (signed in).

   GET /api/voice/livekit/settings          how calls reach a person on this server, for the call stage:
                                            { ok, voiceCall: { livekit: { mode, url }, speech } | null }. No keys.
                                            Served by every server (null without LiveKit), so the page never
                                            meets a missing address.
   GET /api/voice/livekit/join?callId=...   a join token for the call, for the person who started it, while the
                                            call waits for their browser: { ok, join: LiveKitJoin }. 404 while
                                            the call is not (or no longer) waiting; the page asks again.

   A person may join only a call they started, on a customer they may see. Tokens are never logged; the replies
   are written here, not through the operations routes' reply helper, because that one rewrites anything that
   looks like a phone number and a token is long enough to hold such a run of digits. */
import { z } from 'zod';
import type { Store } from '../../core/kernel.js';
import { seesPolicy } from '../../core/people/permissions.js';
import type { LiveKitCalls, LiveKitJoin, LiveKitMode } from '../../voice/livekit/contracts.js';
import type { RouteDef } from '../contracts.js';
import type { HttpOut } from '../../voice/contracts.js';
import { maskPhoneNumbers } from '../vault.js';

/** what the call stage is told: how a call reaches the person, and where the customer's words are recognised */
export interface VoiceCallSettings {
  livekit: { mode: LiveKitMode; url: string };
  speech: 'sarvam' | 'offline';
}

export interface LiveKitRouteOptions {
  calls: LiveKitCalls;
  /** a read of the records (the runner's read) */
  read<T>(fn: (store: Store) => Promise<T>): Promise<T>;
  settings: VoiceCallSettings;
  log: { error(o: object, m?: string): void };
}

const callIdSchema = z.string().min(1).max(64).regex(/^[\w.:-]+$/);
const JSON_TYPE = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const reply = (status: number, body: unknown): HttpOut => ({ status, headers: JSON_TYPE, body: JSON.stringify(body) });
const refuse = (status: number, code: string, message: string): HttpOut => reply(status, { ok: false, error: { code, message } });

/* what a failure may say in the log: never a token (anything shaped like a signed JWT is cut out) or a number */
const JWT = /[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
function errorWords(err: unknown): string {
  if (!(err instanceof Error)) return 'unknown error';
  return maskPhoneNumbers((err.name + ': ' + err.message).replace(JWT, '[token]')).slice(0, 300);
}

/** how calls reach a person on this server; voiceCall is null when they do not go over LiveKit */
export function voiceSettingsRoute(settings: VoiceCallSettings | null): RouteDef {
  return {
    method: 'GET', path: '/api/voice/livekit/settings', auth: 'session',
    async handler(req) {
      if (!req.actor) return refuse(401, 'signed_out', 'Please sign in.');
      const voiceCall = settings ? { livekit: { mode: settings.livekit.mode, url: settings.livekit.url }, speech: settings.speech } : null;
      return reply(200, { ok: true, voiceCall });
    },
  };
}

export function livekitRoutes(o: LiveKitRouteOptions): RouteDef[] {
  return [
    voiceSettingsRoute(o.settings),
    {
      method: 'GET', path: '/api/voice/livekit/join', auth: 'session',
      async handler(req) {
        const actor = req.actor;
        if (!actor) return refuse(401, 'signed_out', 'Please sign in.');
        const id = callIdSchema.safeParse(req.query.callId);
        if (!id.success) return refuse(400, 'bad_request', 'Give the call id: /api/voice/livekit/join?callId=...');
        const callId = id.data;
        try {
          const found = await o.read(async (s) => {
            const start = await s.get('callStart', callId);
            const policy = start ? await s.get('policy', start.policyNo) : undefined;
            return { start, policy };
          });
          if (!found.start) return refuse(404, 'not_found', 'No call ' + callId + ' was started.');
          if (!seesPolicy(actor, found.policy ?? null)) return refuse(403, 'forbidden', 'This customer is not one of yours, so you cannot take this call.');
          // by account id; a start recorded before the id was kept has only the name
          const starter = found.start.byId !== undefined ? found.start.byId === actor.id : found.start.by === actor.name;
          if (!starter) return refuse(403, 'forbidden', 'This call was started by ' + found.start.by + '. Only the person who started a call can take it in their browser.');
          if (found.start.state === 'finished') return refuse(404, 'not_found', 'This call has ended.');
          const join: LiveKitJoin | null = await o.calls.joinFor(callId);
          if (!join) return refuse(404, 'not_found', 'This call is not ready for your browser yet. Ask again in a moment.');
          return reply(200, { ok: true, join });
        } catch (err) {
          o.log.error({ route: '/api/voice/livekit/join', callId, err: errorWords(err) }, 'a browser join for a call could not be made');
          return refuse(500, 'internal', 'The call could not be opened in your browser. Try again; if it keeps happening, tell your administrator.');
        }
      },
    },
  ];
}

/** the settings the call stage gets, from the configuration, when calls go over LiveKit */
export function voiceCallSettings(v: { livekit?: { mode: LiveKitMode; publicUrl: string }; speech?: 'sarvam' | 'offline' }): VoiceCallSettings | null {
  if (!v.livekit) return null;
  return { livekit: { mode: v.livekit.mode, url: v.livekit.publicUrl }, speech: v.speech ?? 'sarvam' };
}
