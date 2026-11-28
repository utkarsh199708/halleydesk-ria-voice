/* Manual payment links: the address is the broker's (or the insurer's) payment page followed by
   a token. The core's link ids run in sequence (PL-000001, PL-000002 ...), so the token is an
   HMAC of the id under a key derived from DATA_KEY: nobody can guess another customer's address
   from their own. The payment is then recorded by staff, or confirmed by the insurer's or the
   gateway's confirmations file. */
import { createHmac, hkdfSync } from 'node:crypto';
import { NotConfiguredError } from '../../../voice/contracts.js';
import { decodeDataKey } from '../../config.js';
import type { PaymentProvider } from '../../contracts.js';

export function linkTokenKey(dataKey: string): Buffer {
  const ikm = decodeDataKey(dataKey);
  if (!ikm) throw new Error('The data key must be 32 bytes written in base64');
  return Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), 'halleydesk payment link token v1', 32));
}

/** 22 characters (128 bits) of base64url */
export function linkToken(key: Buffer, linkId: string): string {
  return createHmac('sha256', key).update('payment-link:' + linkId, 'utf8').digest().subarray(0, 16).toString('base64url');
}

export function manualPayments(o: { linkBase?: string; dataKey?: string }): PaymentProvider {
  const key = o.dataKey ? linkTokenKey(o.dataKey) : undefined;
  return {
    name: 'manual',
    async createLink(a) {
      if (!o.linkBase) throw new NotConfiguredError('The payment page address for payment links (PAYMENT_LINK_BASE)');
      if (!key) throw new NotConfiguredError('The data key (DATA_KEY), from which payment link addresses are made');
      const token = linkToken(key, a.linkId);
      return { url: o.linkBase + token, providerRef: token };
    },
  };
}
