/* Every route the operations part contributes; the platform mounts them as declared. */
import type { RouteDef } from '../contracts.js';
import type { OpsContext } from '../scheduler/context.js';
import { confirmationRoutes } from './confirmations.js';
import { liveRoutes } from './live.js';
import { razorpayRoutes } from './razorpay.js';
import { whatsappRoutes } from './whatsapp.js';

export function operationRoutes(ctx: OpsContext): { routes: RouteDef[]; close(): void } {
  const live = liveRoutes(ctx);
  return {
    routes: [...whatsappRoutes(ctx), ...razorpayRoutes(ctx), ...confirmationRoutes(ctx), ...live.routes],
    close: live.close,
  };
}

export { loadConfirmations, rupees, paidOn } from './confirmations.js';
export { metaSignatureOk } from './whatsapp.js';
