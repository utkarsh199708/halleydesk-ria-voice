/* Razorpay Payment Links: one link per core link id, made with
     POST https://api.razorpay.com/v1/payment_links  (Basic auth: key id, key secret)
   with the amount in paise and the core's link id as reference_id (unique per link at
   Razorpay). Razorpay is told not to send its own SMS or email: the customer gets the link
   from Ria's WhatsApp or SMS message. The payment is confirmed by the payment_link.paid
   webhook (src/server/webhooks/razorpay.ts). */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { NotConfiguredError } from '../../../voice/contracts.js';
import type { PaymentProvider } from '../../contracts.js';
import { defaultFetch, errorWords, ProviderError, request, retryableStatus, type FetchFn } from '../http.js';

export interface RazorpayOptions { keyId: string; keySecret: string; fetch?: FetchFn; apiBase?: string; timeoutMs?: number }

interface LinkReply { id?: unknown; short_url?: unknown }

export function razorpayPayments(o: RazorpayOptions): PaymentProvider {
  const fetchFn = o.fetch ?? defaultFetch;
  const base = o.apiBase ?? 'https://api.razorpay.com';
  const auth = 'Basic ' + Buffer.from(o.keyId + ':' + o.keySecret).toString('base64');
  const read = (j: unknown): { url: string; providerRef: string } | undefined => {
    const r = j as LinkReply | undefined;
    return typeof r?.short_url === 'string' && typeof r.id === 'string' ? { url: r.short_url, providerRef: r.id } : undefined;
  };
  /* a link made before a crash, found again by its reference id */
  async function existing(linkId: string): Promise<{ url: string; providerRef: string } | undefined> {
    const res = await request('Razorpay', fetchFn, base + '/v1/payment_links?reference_id=' + encodeURIComponent(linkId), { method: 'GET', headers: { authorization: auth } }, o.timeoutMs);
    if (res.status !== 200) return undefined;
    const list = (res.json as { payment_links?: unknown[] } | undefined)?.payment_links ?? [];
    return list.map(read).find(Boolean);
  }
  return {
    name: 'razorpay',
    async createLink(a) {
      if (!o.keyId || !o.keySecret) throw new NotConfiguredError('Razorpay (RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET)');
      if (!Number.isInteger(a.amount) || a.amount <= 0) throw new ProviderError('Razorpay', 'the amount must be whole rupees above zero', false);
      const body = {
        amount: a.amount * 100,
        currency: 'INR',
        accept_partial: false,
        reference_id: a.linkId,
        description: ('Motor insurance renewal premium, policy ' + a.policyNo + ', ' + a.insurer).slice(0, 2048),
        customer: { name: a.customerName.slice(0, 100) },
        notify: { sms: false, email: false },
        reminder_enable: false,
        notes: { policy_no: a.policyNo.slice(0, 256), link_id: a.linkId },
      };
      const res = await request('Razorpay', fetchFn, base + '/v1/payment_links', {
        method: 'POST', headers: { authorization: auth, 'content-type': 'application/json' }, body: JSON.stringify(body),
      }, o.timeoutMs);
      if (res.status >= 200 && res.status < 300) {
        const got = read(res.json);
        if (!got) throw new ProviderError('Razorpay', 'the reply did not contain the link address', false, res.status);
        return got;
      }
      if (res.status === 400 && /reference/i.test(res.text)) {
        const found = await existing(a.linkId);
        if (found) return found;
      }
      throw new ProviderError('Razorpay', 'the payment link was refused with status ' + res.status + ': ' + errorWords(res.json, res.text), retryableStatus(res.status), res.status);
    },
  };
}

/** X-Razorpay-Signature: hex HMAC-SHA256 of the raw body under the webhook secret */
export function razorpaySignatureOk(rawBody: string, signature: string | undefined, secret: string): boolean {
  if (!signature || !secret) return false;
  const want = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  const a = Buffer.from(want, 'utf8');
  const b = Buffer.from(signature.trim(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}
