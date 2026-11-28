/* The providers, against fake HTTP: what is sent, what is read back, and what is refused. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NotConfiguredError } from '../../src/voice/contracts.js';
import type { FetchFn } from '../../src/server/providers/http.js';
import { ProviderError } from '../../src/server/providers/http.js';
import { httpSms, logMessaging, metaWhatsApp, smsSettingsSchema, templatesMarkdown, variablesInOrder } from '../../src/server/providers/messaging/index.js';
import { linkToken, linkTokenKey, manualPayments, razorpayPayments, razorpaySignatureOk } from '../../src/server/providers/payments/index.js';
import { verdict } from '../../src/server/scheduler/retry.js';
import { paidOn, rupees } from '../../src/server/webhooks/index.js';
import { TEST_KEY } from '../server/helpers.js';
import { hmacHex } from './helpers.js';

interface Seen { url: string; method: string; headers: Record<string, string>; body: any }
function fakeFetch(replies: { status: number; body: unknown }[]): { fetch: FetchFn; seen: Seen[] } {
  const seen: Seen[] = [];
  return {
    seen,
    fetch: async (url, init) => {
      seen.push({ url, method: init.method, headers: init.headers, body: init.body ? JSON.parse(init.body) : undefined });
      const r = replies.shift() ?? { status: 500, body: {} };
      return { status: r.status, text: async () => (typeof r.body === 'string' ? r.body : JSON.stringify(r.body)) };
    },
  };
}

const vars = { customer_name: 'Ms. Priya Devi', broker_name: 'SSG Insurance Brokers', vehicle: 'Sedan', registration_last4: '2291', insurer: 'Insurer B', premium: '16,600', payment_link: 'https://pay.example/r/abc' };
const msg = { channel: 'whatsapp' as const, to: '+919876543210', policyNo: 'HD-1', template: 'payment', lang: 'ta', vars, text: '...' };

describe('WhatsApp (Meta Cloud API)', () => {
  it('sends the template in the message\'s language with the variables in that language\'s order', async () => {
    const f = fakeFetch([{ status: 200, body: { messaging_product: 'whatsapp', messages: [{ id: 'wamid.ABC' }] } }]);
    const wa = metaWhatsApp({ token: 'tok', phoneNumberId: '1098', fetch: f.fetch });
    expect(await wa.send(msg)).toEqual({ providerId: 'wamid.ABC' });
    const s = f.seen[0]!;
    expect(s.url).toBe('https://graph.facebook.com/v23.0/1098/messages');
    expect(s.headers.authorization).toBe('Bearer tok');
    expect(s.body).toMatchObject({ messaging_product: 'whatsapp', recipient_type: 'individual', to: '919876543210', type: 'template', template: { name: 'renewal_payment_link', language: { code: 'ta' } } });
    const order = variablesInOrder('payment', 'ta');
    expect(s.body.template.components[0].parameters).toEqual(order.map((k) => ({ type: 'text', text: (vars as Record<string, string>)[k] })));
  });

  it('refuses what it cannot send, and says whether to try again', async () => {
    const f = fakeFetch([{ status: 400, body: { error: { message: 'Template name does not exist in the translation', code: 132001 } } }, { status: 503, body: 'busy' }]);
    const wa = metaWhatsApp({ token: 'tok', phoneNumberId: '1098', fetch: f.fetch });
    const e1 = await wa.send(msg).catch((e) => e);
    expect(e1).toBeInstanceOf(ProviderError);
    expect([e1.retryable, e1.message]).toEqual([false, 'WhatsApp: the message was refused with status 400: Template name does not exist in the translation (code 132001)']);
    expect((await wa.send(msg).catch((e) => e)).retryable).toBe(true);
    await expect(wa.send({ ...msg, lang: 'or' })).rejects.toBeInstanceOf(NotConfiguredError);
    await expect(wa.send({ ...msg, vars: { ...vars, payment_link: '' } })).rejects.toThrow(/no value for \{\{payment_link\}\}/);
    await expect(metaWhatsApp({ token: '', phoneNumberId: '', fetch: f.fetch }).send(msg)).rejects.toBeInstanceOf(NotConfiguredError);
  });
});

describe('SMS (HTTP gateway)', () => {
  const settings = smsSettingsSchema.parse({ fields: { to: 'mobile', text: 'message', sender: 'senderid', entityId: 'peid', templateId: 'tempid', unicode: 'unicode' }, idPath: 'data.0.id', authHeader: 'x-api-key', authScheme: '', templates: { 'payment:ta': '1107161234567890123', payment: '1107160000000000001' } });

  it('sends the DLT ids under the gateway\'s own field names', async () => {
    const f = fakeFetch([{ status: 200, body: { data: [{ id: 'SMS-77' }] } }]);
    const sms = httpSms({ url: 'https://sms.example/send', apiKey: 'key1', senderId: 'SSGINS', entityId: '1101000000000000001', settings, fetch: f.fetch });
    expect(await sms.send({ ...msg, channel: 'sms', text: 'வணக்கம்' })).toEqual({ providerId: 'SMS-77' });
    expect(f.seen[0]!.headers['x-api-key']).toBe('key1');
    expect(f.seen[0]!.body).toEqual({ mobile: '919876543210', message: 'வணக்கம்', senderid: 'SSGINS', peid: '1101000000000000001', tempid: '1107161234567890123', unicode: '1' });
  });

  it('says plainly which DLT id is missing', async () => {
    const f = fakeFetch([]);
    const noTemplate = httpSms({ url: 'https://sms.example/send', apiKey: 'k', senderId: 'SSGINS', entityId: '1', settings: smsSettingsSchema.parse({}), fetch: f.fetch });
    await expect(noTemplate.send({ ...msg, channel: 'sms', lang: 'en' })).rejects.toThrow('The DLT template id for the SMS "Payment link" in English (templates."payment:en" in sms-gateway.json) is not configured');
    const noEntity = httpSms({ url: 'https://sms.example/send', apiKey: 'k', senderId: 'SSGINS', settings, fetch: f.fetch });
    await expect(noEntity.send({ ...msg, channel: 'sms' })).rejects.toBeInstanceOf(NotConfiguredError);
    expect(f.seen).toEqual([]);
    expect(() => smsSettingsSchema.parse({ templates: { payment: 'abc' } })).toThrow();
  });
});

describe('the log provider', () => {
  it('writes the message with the number masked and sends nothing', async () => {
    const lines: { o: any; m?: string }[] = [];
    const p = logMessaging('whatsapp', { info: (o, m) => lines.push({ o, m }) });
    const r = await p.send({ ...msg, text: 'Call 9876543210 now' });
    expect(r.providerId).toMatch(/^log-/);
    expect(JSON.stringify(lines)).not.toContain('9876543210');
    expect(lines[0]!.o.to).toBe('98XXX XX210');
    expect(lines[0]!.m).toMatch(/not connected/);
  });
});

describe('payment links', () => {
  it('manual: the payment page followed by an HMAC token that does not show the sequential id', async () => {
    const p = manualPayments({ linkBase: 'https://pay.broker.in/r/', dataKey: TEST_KEY });
    const a = await p.createLink({ linkId: 'PL-000001', policyNo: 'P', amount: 100, insurer: 'A', customerName: 'X' });
    const b = await p.createLink({ linkId: 'PL-000002', policyNo: 'P', amount: 100, insurer: 'A', customerName: 'X' });
    expect(a.url).toMatch(/^https:\/\/pay\.broker\.in\/r\/[A-Za-z0-9_-]{22}$/);
    expect(a.url).not.toContain('000001');
    expect(a.url).not.toBe(b.url);
    expect((await p.createLink({ linkId: 'PL-000001', policyNo: 'P', amount: 100, insurer: 'A', customerName: 'X' })).url).toBe(a.url);
    expect(a.providerRef).toBe(linkToken(linkTokenKey(TEST_KEY), 'PL-000001'));
    await expect(manualPayments({ dataKey: TEST_KEY }).createLink({ linkId: 'PL-1', policyNo: 'P', amount: 1, insurer: 'A', customerName: 'X' })).rejects.toThrow('PAYMENT_LINK_BASE');
  });

  it('razorpay: creates the link in paise with the link id as reference, finds it again after a crash, and checks webhook signatures', async () => {
    const f = fakeFetch([
      { status: 200, body: { id: 'plink_1', short_url: 'https://rzp.io/i/abc', status: 'created', reference_id: 'PL-000007' } },
      { status: 400, body: { error: { code: 'BAD_REQUEST_ERROR', description: 'payment link with given reference_id already exists' } } },
      { status: 200, body: { payment_links: [{ id: 'plink_1', short_url: 'https://rzp.io/i/abc' }] } },
    ]);
    const rp = razorpayPayments({ keyId: 'rzp_test', keySecret: 'sec', fetch: f.fetch });
    const args = { linkId: 'PL-000007', policyNo: 'HD-1', amount: 16600, insurer: 'Insurer B', customerName: 'Priya Devi' };
    expect(await rp.createLink(args)).toEqual({ url: 'https://rzp.io/i/abc', providerRef: 'plink_1' });
    expect(f.seen[0]!.url).toBe('https://api.razorpay.com/v1/payment_links');
    expect(f.seen[0]!.headers.authorization).toBe('Basic ' + Buffer.from('rzp_test:sec').toString('base64'));
    expect(f.seen[0]!.body).toMatchObject({ amount: 1660000, currency: 'INR', accept_partial: false, reference_id: 'PL-000007', notify: { sms: false, email: false }, customer: { name: 'Priya Devi' } });
    expect(f.seen[0]!.body.customer.contact).toBeUndefined();
    expect(await rp.createLink(args)).toEqual({ url: 'https://rzp.io/i/abc', providerRef: 'plink_1' });
    expect(f.seen[2]!.url).toBe('https://api.razorpay.com/v1/payment_links?reference_id=PL-000007');
    const raw = '{"event":"payment_link.paid"}';
    expect(razorpaySignatureOk(raw, hmacHex('whsec', raw), 'whsec')).toBe(true);
    expect(razorpaySignatureOk(raw, hmacHex('other', raw), 'whsec')).toBe(false);
    expect(razorpaySignatureOk(raw, undefined, 'whsec')).toBe(false);
  });
});

describe('small parts', () => {
  it('retry verdicts', () => {
    expect(verdict(new Error('x'), 0)).toEqual({ retry: true, delaySec: 30 });
    expect(verdict(new Error('x'), 5)).toEqual({ retry: false, why: 'attempts' });
    expect(verdict(new NotConfiguredError('X'), 0)).toEqual({ retry: false, why: 'not_configured' });
    expect(verdict(new ProviderError('P', 'no', false), 0)).toEqual({ retry: false, why: 'refused' });
  });

  it('amounts and dates of the confirmations file', () => {
    expect([rupees('16600'), rupees('16,600'), rupees('Rs. 16,600.00'), rupees('16600.50'), rupees('-5'), rupees('abc')]).toEqual([16600, 16600, 16600, null, null, null]);
    expect([paidOn('2026-11-21'), paidOn('21/11/2026'), paidOn('31/02/2026'), paidOn('yesterday')]).toEqual(['2026-11-21T12:00:00+05:30', '2026-11-21T12:00:00+05:30', null, null]);
  });

  it('docs/whatsapp-templates.md is the one the packs make', () => {
    const file = readFileSync(new URL('../../docs/whatsapp-templates.md', import.meta.url), 'utf8');
    expect(file).toBe(templatesMarkdown() + '\n');
  });
});
