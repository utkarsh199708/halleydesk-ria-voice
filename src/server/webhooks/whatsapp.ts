/* GET and POST /hooks/whatsapp: Meta's WhatsApp Cloud API webhook.

   GET   the verification handshake: hub.mode=subscribe and hub.verify_token equal to
         META_VERIFY_TOKEN; the reply is hub.challenge.
   POST  signed with X-Hub-Signature-256: sha256=<hex HMAC-SHA256 of the raw body under the app
         secret>. Inbound messages become replies.record for each policy whose stored number it
         is (a STOP reply puts the customer on the do-not-call list in the core; pending calls
         and messages for that policy are then cancelled here). Delivery statuses update the
         delivery record of the message. A number not on the list is counted and ignored.
         Each inbound message is applied once, however often Meta delivers it. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { CommandError, SYSTEM } from '../../core/kernel.js';
import { istIso } from '../../core/time.js';
import type { RouteDef } from '../contracts.js';
import { PgStore } from '../db/store.js';
import type { OpsContext } from '../scheduler/context.js';
import { claimMarker, type MessageDelivery } from '../scheduler/records.js';
import { errorLine } from '../scheduler/retry.js';
import { maskPhoneNumbers } from '../vault.js';
import { putDelivery } from '../scheduler/effects.js';
import { MESSAGE_NAMES } from '../../core/langs/index.js';
import { isMessageKey } from '../providers/messaging/templates.js';
import { refuse, text } from './reply.js';

const messageSchema = z.object({
  from: z.string().max(32),
  id: z.string().min(1).max(200),
  timestamp: z.string().max(20).optional(),
  type: z.string().max(40),
  text: z.object({ body: z.string().max(4096) }).optional(),
  button: z.object({ text: z.string().max(400).optional() }).passthrough().optional(),
  interactive: z.object({
    button_reply: z.object({ title: z.string().max(400) }).passthrough().optional(),
    list_reply: z.object({ title: z.string().max(400) }).passthrough().optional(),
  }).passthrough().optional(),
}).passthrough();
const statusSchema = z.object({
  id: z.string().min(1).max(200),
  status: z.string().max(40),
  timestamp: z.string().max(20).optional(),
  errors: z.array(z.object({ code: z.number().optional(), title: z.string().max(400).optional(), message: z.string().max(400).optional() }).passthrough()).optional(),
}).passthrough();
const payloadSchema = z.object({
  object: z.string().optional(),
  entry: z.array(z.object({
    changes: z.array(z.object({
      field: z.string().optional(),
      value: z.object({
        messages: z.array(messageSchema).max(1000).optional(),
        statuses: z.array(statusSchema).max(1000).optional(),
      }).passthrough(),
    }).passthrough()).max(1000),
  }).passthrough()).max(1000),
}).passthrough();

export function metaSignatureOk(rawBody: string, header: string | undefined, appSecret: string): boolean {
  if (!header || !appSecret || !header.startsWith('sha256=')) return false;
  const want = Buffer.from(createHmac('sha256', appSecret).update(rawBody, 'utf8').digest('hex'), 'utf8');
  const got = Buffer.from(header.slice(7).trim().toLowerCase(), 'utf8');
  return want.length === got.length && timingSafeEqual(want, got);
}

function sameText(a: string | undefined, b: string): boolean {
  if (a === undefined) return false;
  const x = Buffer.from(a, 'utf8'), y = Buffer.from(b, 'utf8');
  return x.length === y.length && timingSafeEqual(x, y);
}

function wordsOf(m: z.infer<typeof messageSchema>): string {
  if (m.type === 'text') return m.text?.body ?? '';
  if (m.type === 'button') return m.button?.text ?? '';
  if (m.type === 'interactive') return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? '';
  return '(the customer sent a ' + m.type.replace(/[^a-z_]/gi, '') + ' message, which is not shown here)';
}

const unixToIst = (ts: string | undefined): string | undefined => (ts && /^\d{9,11}$/.test(ts) ? istIso(Number(ts) * 1000) : undefined);

async function inbound(ctx: OpsContext, m: z.infer<typeof messageSchema>): Promise<void> {
  const from = '+' + m.from.replace(/[^\d]/g, '');
  const policies = await ctx.vault.findPolicies(from);
  if (!policies.length) {
    ctx.unknownInbound.whatsapp++;
    ctx.log.info({ ignored: ctx.unknownInbound.whatsapp }, 'a WhatsApp reply came from a number that is not on the list; it was ignored');
    return;
  }
  // a reply may carry a number (the customer's own or someone else's); records keep it masked
  const words = maskPhoneNumbers(wordsOf(m)).slice(0, 2000);
  const at = unixToIst(m.timestamp);
  const stopped: string[] = [];
  // the marker and the replies commit together: a delivery Meta repeats is applied once
  await ctx.db.tx(async () => {
    if (!(await claimMarker(ctx.db, 'opsInbound', 'wa:' + m.id, { id: 'wa:' + m.id, at: istIso(ctx.now()) }))) return;
    for (const policyNo of policies) {
      try {
        const r = await ctx.runner.run('replies.record', { policyNo, kind: 'whatsapp', text: words, ...(at ? { at } : {}) }, SYSTEM) as { reply?: { stop?: boolean } };
        if (r?.reply?.stop) stopped.push(policyNo);
      } catch (err) {
        // a policy that left the list since the number was stored: nothing to record it on
        if (!(err instanceof CommandError && err.code === 'not_found')) throw err;
      }
    }
  });
  for (const policyNo of stopped) {
    // the core cancels planned calls; messages already queued are cancelled here
    const n = await ctx.jobs.cancelForPolicy(policyNo, ['send_message', 'start_call', 'schedule_call']);
    ctx.log.info({ policyNo, cancelled: n }, 'customer replied stop: pending calls and messages cancelled');
  }
}

async function status(ctx: OpsContext, s: z.infer<typeof statusSchema>): Promise<void> {
  const store = new PgStore(ctx.db);
  const found = await store.list('messageDelivery', { where: { providerId: s.id }, limit: 1 });
  const d = found[0];
  if (!d) return;
  const map: Record<string, MessageDelivery['status']> = { sent: 'sent', delivered: 'delivered', read: 'read', failed: 'failed' };
  const next = map[s.status];
  if (!next || d.status === next || (d.status === 'read' && next !== 'failed')) return;
  const why = next === 'failed' ? maskPhoneNumbers((s.errors?.[0]?.title ?? s.errors?.[0]?.message ?? 'no reason given') + (s.errors?.[0]?.code ? ' (code ' + s.errors[0].code + ')' : '')) : undefined;
  await putDelivery(ctx, d, next, why);
  if (next === 'failed') {
    const p = await ctx.runner.read((st) => st.get('policy', d.policyNo));
    const title = isMessageKey(d.template) ? MESSAGE_NAMES[d.template] : d.template;
    await ctx.ops.record(SYSTEM, 'message', 'WhatsApp could not deliver the message "' + title + '" to ' + (p?.name ?? d.policyNo) + ': ' + why + '. Send it another way if it is still needed.', d.policyNo);
  }
}

export function whatsappRoutes(ctx: OpsContext): RouteDef[] {
  const meta = ctx.config.messaging.whatsapp === 'meta' && !ctx.config.demo ? ctx.config.messaging.meta : undefined;
  const off = () => refuse(404, 'not_found', 'WhatsApp is not connected on this server.');
  return [
    {
      method: 'GET', path: '/hooks/whatsapp', auth: 'public',
      async handler(req) {
        if (!meta) return off();
        const q = req.query;
        const challenge = q['hub.challenge'] ?? '';
        if (q['hub.mode'] === 'subscribe' && sameText(q['hub.verify_token'], meta.verifyToken) && /^[\w-]{1,200}$/.test(challenge)) return text(200, challenge);
        return text(403, 'The verify token does not match.');
      },
    },
    {
      method: 'POST', path: '/hooks/whatsapp', auth: 'public',
      async handler(req) {
        if (!meta) return off();
        const raw = req.rawBody ?? '';
        if (!metaSignatureOk(raw, req.headers['x-hub-signature-256'], meta.appSecret)) {
          ctx.log.warn({ route: '/hooks/whatsapp' }, 'a WhatsApp webhook with a missing or wrong signature was refused');
          return text(401, 'The signature does not match.');
        }
        let parsed: z.infer<typeof payloadSchema>;
        try {
          const r = payloadSchema.safeParse(JSON.parse(raw));
          if (!r.success) return text(400, 'The body is not a WhatsApp webhook.');
          parsed = r.data;
        } catch { return text(400, 'The body is not JSON.'); }
        try {
          for (const e of parsed.entry) for (const c of e.changes) {
            for (const m of c.value.messages ?? []) await inbound(ctx, m);
            for (const s of c.value.statuses ?? []) await status(ctx, s);
          }
        } catch (err) {
          // not 200: Meta delivers it again later, and each message is applied once
          ctx.log.error({ route: '/hooks/whatsapp', err: errorLine(err) }, 'a WhatsApp webhook could not be applied; Meta will send it again');
          return text(500, 'Not applied; send again later.');
        }
        return text(200, 'ok');
      },
    },
  ];
}
