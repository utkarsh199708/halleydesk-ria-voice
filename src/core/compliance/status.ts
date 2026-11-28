/* What is connected for compliance: the national do-not-call registry, call recordings,
   consent by WhatsApp reply and complaint routing. Each starts as not connected; the server
   sets one to connected when the account behind it is set up. The screens say "not
   connected" plainly until then. */
import { z } from 'zod';
import { defineCommand, type Store } from '../kernel.js';
import type { ComplianceStatus, ConnStatus } from '../types.people.js';

export const STATUS_WORDS: Record<Exclude<keyof ComplianceStatus, 'id'>, string> = {
  dncRegistry: 'National do-not-call registry check',
  recordings: 'Call audio',
  whatsappConsent: 'Consent given by WhatsApp reply',
  grievanceRouting: 'Routing to your grievance officer',
};

export function defaultStatus(): ComplianceStatus {
  return { id: 'status', dncRegistry: 'not_connected', recordings: 'not_connected', whatsappConsent: 'not_connected', grievanceRouting: 'not_connected' };
}

export async function complianceStatus(store: Pick<Store, 'get'>): Promise<ComplianceStatus> {
  return { ...defaultStatus(), ...(await store.get('complianceStatus', 'status')) };
}

export function connWord(s: ConnStatus): string { return s === 'connected' ? 'Connected' : 'Not connected'; }

const conn = z.enum(['not_connected', 'connected']).optional();

export const setComplianceStatus = defineCommand({
  name: 'compliance.setStatus',
  summary: 'The server records that a compliance connection was set up or removed',
  allow: [],
  schema: z.object({ dncRegistry: conn, recordings: conn, whatsappConsent: conn, grievanceRouting: conn }),
  async run(ctx, a) {
    const s = await complianceStatus(ctx.store);
    for (const k of Object.keys(STATUS_WORDS) as Array<keyof typeof STATUS_WORDS>) {
      const v = a[k];
      if (v && v !== s[k]) {
        s[k] = v;
        ctx.audit('compliance', STATUS_WORDS[k] + (v === 'connected' ? ' is now connected.' : ' is no longer connected.'));
      }
    }
    await ctx.store.put('complianceStatus', 'status', s);
    return { status: s };
  },
});
