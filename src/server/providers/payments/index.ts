/* The payment link provider as configured. */
import type { AppConfig, PaymentProvider } from '../../contracts.js';
import type { FetchFn } from '../http.js';
import { manualPayments } from './manual.js';
import { razorpayPayments } from './razorpay.js';

/** used only in demo mode when no payment page is set: an address that reaches nobody */
export const DEMO_LINK_BASE = 'https://payment-page.invalid/demo/';

export function buildPayments(config: AppConfig, o: { fetch?: FetchFn } = {}): PaymentProvider {
  const p = config.payments;
  if (!config.demo && p.provider === 'razorpay' && p.razorpay) {
    return razorpayPayments({ keyId: p.razorpay.keyId, keySecret: p.razorpay.keySecret, ...(o.fetch ? { fetch: o.fetch } : {}) });
  }
  return manualPayments({ linkBase: p.linkBase ?? (config.demo ? DEMO_LINK_BASE : undefined), dataKey: config.dataKey });
}

export { manualPayments, linkToken, linkTokenKey } from './manual.js';
export { razorpayPayments, razorpaySignatureOk } from './razorpay.js';
