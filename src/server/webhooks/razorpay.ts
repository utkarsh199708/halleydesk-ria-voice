/* POST /hooks/razorpay: Razorpay's webhook. The signature (X-Razorpay-Signature, hex
   HMAC-SHA256 of the raw body under RAZORPAY_WEBHOOK_SECRET) is checked first; a
   payment_link.paid event becomes payments.confirm for the link whose reference_id is the
   core's link id. Each event (x-razorpay-event-id) is applied once. Other events are
   acknowledged and ignored. */
import { z } from 'zod';
import { CommandError, SYSTEM } from '../../core/kernel.js';
import { istIso } from '../../core/time.js';
import type { RouteDef } from '../contracts.js';
import { razorpaySignatureOk } from '../providers/payments/razorpay.js';
import type { OpsContext } from '../scheduler/context.js';
import { claimMarker } from '../scheduler/records.js';
import { errorLine } from '../scheduler/retry.js';
import { refuse, text } from './reply.js';

const paidSchema = z.object({
  event: z.literal('payment_link.paid'),
  payload: z.object({
    payment_link: z.object({ entity: z.object({ id: z.string().max(64), reference_id: z.string().min(1).max(40), amount_paid: z.number().int().nonnegative(), status: z.string().max(32) }).passthrough() }),
    payment: z.object({ entity: z.object({ id: z.string().min(1).max(64), amount: z.number().int().nonnegative().optional(), method: z.string().max(32).optional(), created_at: z.number().int().optional() }).passthrough() }).optional(),
  }).passthrough(),
}).passthrough();

const METHOD: Record<string, string> = { upi: 'UPI', card: 'Card', netbanking: 'Net banking', wallet: 'Wallet', emi: 'EMI' };

export function razorpayRoutes(ctx: OpsContext): RouteDef[] {
  const rp = ctx.config.payments.provider === 'razorpay' && !ctx.config.demo ? ctx.config.payments.razorpay : undefined;
  return [{
    method: 'POST', path: '/hooks/razorpay', auth: 'public',
    async handler(req) {
      if (!rp) return refuse(404, 'not_found', 'Razorpay is not connected on this server.');
      const raw = req.rawBody ?? '';
      if (!razorpaySignatureOk(raw, req.headers['x-razorpay-signature'], rp.webhookSecret)) {
        ctx.log.warn({ route: '/hooks/razorpay' }, 'a Razorpay webhook with a missing or wrong signature was refused');
        return text(401, 'The signature does not match.');
      }
      let body: unknown;
      try { body = JSON.parse(raw); } catch { return text(400, 'The body is not JSON.'); }
      if ((body as { event?: unknown })?.event !== 'payment_link.paid') return text(200, 'ignored');
      const r = paidSchema.safeParse(body);
      if (!r.success) return text(400, 'The payment_link.paid event is not in the expected shape.');
      const link = r.data.payload.payment_link.entity;
      const pay = r.data.payload.payment?.entity;
      /* The event id header is not covered by the signature, so a captured body sent again
         with a new header must still be applied once: the payment named inside the signed body
         is the key that counts. */
      const eventId = (req.headers['x-razorpay-event-id'] ?? '').slice(0, 100);
      const paidKey = 'rzp:paid:' + link.id + ':' + (pay?.id ?? '');
      try {
        await ctx.db.tx(async () => {
          const at = istIso(ctx.now());
          if (!(await claimMarker(ctx.db, 'opsInbound', paidKey, { id: paidKey, at }))) return;
          if (eventId && !(await claimMarker(ctx.db, 'opsInbound', 'rzp:' + eventId, { id: 'rzp:' + eventId, at }))) return;
          await ctx.runner.run('payments.confirm', {
            linkId: link.reference_id, source: 'gateway', ref: pay?.id ?? link.id, amount: Math.round(link.amount_paid / 100),
            ...(pay?.method ? { method: METHOD[pay.method] ?? pay.method } : {}),
            ...(pay?.created_at ? { paidAt: istIso(pay.created_at * 1000) } : {}),
          }, SYSTEM);
        });
      } catch (err) {
        if (err instanceof CommandError) {
          // a link this server does not know: retrying will not help, so it is acknowledged and logged
          ctx.log.warn({ route: '/hooks/razorpay', code: err.code }, 'a Razorpay payment could not be matched: ' + errorLine(err));
          return text(200, 'not matched');
        }
        ctx.log.error({ route: '/hooks/razorpay', err: errorLine(err) }, 'a Razorpay payment could not be applied; Razorpay will send it again');
        return text(500, 'Not applied; send again later.');
      }
      return text(200, 'ok');
    },
  }];
}
