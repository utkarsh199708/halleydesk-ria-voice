/* The Live call routes (signed in).

   POST /api/live/stop     { callId }  runs calls.stop as the person, then asks the voice
                           runtime to end the call.
   POST /api/live/mute     { callId, muted }  mutes or unmutes what the customer says on a call that has
                           live audio (RR-225). A simulated call has none: the answer is 409.
   GET  /api/live/:callId              a simulated call the person plays: what Ria said and the
                                       replies the person may choose (only when calls are
                                       simulated).
   POST /api/live/reply    { callId, reply } with reply one of the ids the current turn
                           offers, or { callId, action: 'silence' | 'unclear' | 'hangup' |
                           'voicemail' }, or { callId, lang }. Values some replies carry:
                           slotIndex, quoteIndex, time, text.
   A person may drive a call only for a policy they may see. */
import { z } from 'zod';
import { CommandError } from '../../core/kernel.js';
import { seesPolicy } from '../../core/people/permissions.js';
import type { ManualCall } from '../../voice/index.js';
import type { Actor } from '../../core/kernel.js';
import type { RouteDef } from '../contracts.js';
import type { OpsContext } from '../scheduler/context.js';
import { bodyObject, fromError, json, refuse } from './reply.js';

const callIdSchema = z.string().min(1).max(64).regex(/^[\w.:-]+$/);
const stopBody = z.object({ callId: callIdSchema }).strict();
const muteBody = z.object({ callId: callIdSchema, muted: z.boolean() }).strict();
const replyBody = z.object({
  callId: callIdSchema,
  reply: z.string().min(1).max(64).optional(),
  action: z.enum(['silence', 'unclear', 'hangup', 'voicemail']).optional(),
  lang: z.string().min(2).max(8).optional(),
  text: z.string().max(500).optional(),
  slotIndex: z.number().int().min(0).max(20).optional(),
  quoteIndex: z.number().int().min(0).max(20).optional(),
  // "18:30", a full time, or the customer's own words ("tomorrow after six"), read by the understanding layer
  time: z.string().max(80).optional(),
}).strict().refine((b) => [b.reply, b.action, b.lang].filter((x) => x !== undefined).length === 1, 'Give exactly one of reply, action or lang.');

const IDLE_MS = 10 * 60_000;

/** the call a person plays, after checking they may see its customer */
async function playable(ctx: OpsContext, actor: Actor, callId: string): Promise<ManualCall> {
  const sim = ctx.simulator;
  if (!sim) throw new CommandError('not_found', 'Calls on this server are real calls; there is no simulated call to play.');
  const m = sim.manual(callId);
  if (!m) throw new CommandError('not_found', 'Call ' + callId + ' is not a simulated call being played now. Start one with "play the customer yourself".');
  const policy = await ctx.runner.read((s) => s.get('policy', m.view().policyNo));
  if (!seesPolicy(actor, policy ?? null)) throw new CommandError('forbidden', 'This customer is not one of yours, so you cannot play this call.');
  return m;
}

export function liveRoutes(ctx: OpsContext): { routes: RouteDef[]; close(): void } {
  /* a played call nobody answers for ten minutes is hung up, so it does not hold a line */
  const idle = new Map<string, ReturnType<typeof setTimeout>>();
  const touch = (callId: string, m: ManualCall) => {
    clearTimeout(idle.get(callId));
    if (m.ended) { idle.delete(callId); return; }
    const t = setTimeout(() => { idle.delete(callId); if (!m.ended) { try { m.hangup(); } catch { /* ended meanwhile */ } } }, IDLE_MS);
    t.unref?.();
    idle.set(callId, t);
  };
  const routes: RouteDef[] = [
    {
      method: 'POST', path: '/api/live/stop', auth: 'session',
      async handler(req) {
        if (!req.actor) return refuse(401, 'signed_out', 'Please sign in.');
        const b = stopBody.safeParse(bodyObject(req.body, req.rawBody));
        if (!b.success) return refuse(400, 'bad_request', 'Give the call id: {"callId": "..."}.');
        try {
          const result = await ctx.runner.run('calls.stop', { callId: b.data.callId }, req.actor);
          await ctx.voice.stop(b.data.callId);
          return json(200, { ok: true, result });
        } catch (err) { return fromError(ctx, err, '/api/live/stop'); }
      },
    },
    {
      method: 'POST', path: '/api/live/mute', auth: 'session',
      async handler(req) {
        if (!req.actor) return refuse(401, 'signed_out', 'Please sign in.');
        const b = muteBody.safeParse(bodyObject(req.body, req.rawBody));
        if (!b.success) return refuse(400, 'bad_request', 'Give the call id and whether to mute: {"callId": "...", "muted": true}.');
        try {
          const s = await ctx.runner.read((st) => st.get('callStart', b.data.callId));
          if (!s) throw new CommandError('not_found', 'No call ' + b.data.callId + ' is in progress.');
          const p = await ctx.runner.read((st) => st.get('policy', s.policyNo));
          if (p && !seesPolicy(req.actor, p)) throw new CommandError('forbidden', 'This customer is not one of yours, so you cannot mute the call.');
          const ok = ctx.voice.mute ? await ctx.voice.mute(b.data.callId, b.data.muted) : false;
          if (!ok) return refuse(409, 'no_live_audio', 'This call has no live audio to mute: it is simulated, or it has ended.');
          return json(200, { ok: true, muted: b.data.muted });
        } catch (err) { return fromError(ctx, err, '/api/live/mute'); }
      },
    },
    {
      method: 'GET', path: '/api/live/:callId', auth: 'session',
      async handler(req) {
        if (!req.actor) return refuse(401, 'signed_out', 'Please sign in.');
        let id = '';
        try { id = decodeURIComponent(req.path.split('/').pop() ?? ''); } catch { /* malformed escape: not a call id */ }
        if (!callIdSchema.safeParse(id).success) return refuse(400, 'bad_request', 'That is not a call id.');
        try {
          const m = await playable(ctx, req.actor, id);
          touch(id, m);
          return json(200, { ok: true, view: m.view() });
        } catch (err) { return fromError(ctx, err, '/api/live/:callId'); }
      },
    },
    {
      method: 'POST', path: '/api/live/reply', auth: 'session',
      async handler(req) {
        if (!req.actor) return refuse(401, 'signed_out', 'Please sign in.');
        const b = replyBody.safeParse(bodyObject(req.body, req.rawBody));
        if (!b.success) return refuse(400, 'bad_request', 'Give the call id and one reply: {"callId": "...", "reply": "<id of a reply shown>"}.');
        const a = b.data;
        try {
          const m = await playable(ctx, req.actor, a.callId);
          let view;
          if (a.reply) {
            view = m.reply(a.reply, {
              ...(a.text ? { text: a.text } : {}), ...(a.slotIndex !== undefined ? { slotIndex: a.slotIndex } : {}),
              ...(a.quoteIndex !== undefined ? { quoteIndex: a.quoteIndex } : {}), ...(a.time ? { time: a.time } : {}),
            });
          } else if (a.lang) {
            const r = m.setLang(a.lang);
            if (!r.ok) throw new CommandError('bad_request', 'Ria cannot speak that language on this call.');
            view = r.view;
          } else if (a.action === 'silence') view = m.silence();
          else if (a.action === 'unclear') view = m.unclear(a.text);
          else if (a.action === 'voicemail') view = m.voicemail();
          else view = m.hangup();
          touch(a.callId, m);
          return json(200, { ok: true, view });
        } catch (err) { return fromError(ctx, err, '/api/live/reply'); }
      },
    },
  ];
  return { routes, close: () => { for (const t of idle.values()) clearTimeout(t); idle.clear(); } };
}
