/* The routes: WhatsApp and Razorpay webhooks, the confirmations file, and the Live call routes. */
import { afterEach, describe, expect, it } from 'vitest';
import { SYSTEM, type Actor } from '../../src/core/kernel.js';
import type { AppConfig, RouteDef } from '../../src/server/contracts.js';
import type { HttpIn, HttpOut } from '../../src/voice/contracts.js';
import { ADMIN, DESK, FakePayments, hmacHex, importList, jobRows, POSP, world, type World } from './helpers.js';

const open: World[] = [];
afterEach(async () => { while (open.length) await open.pop()!.close(); });
async function make(...a: Parameters<typeof world>): Promise<World> { const w = await world(...a); open.push(w); return w; }

function route(w: World, method: 'GET' | 'POST', path: string): RouteDef {
  const r = w.ops.routes.find((x) => x.method === method && x.path === path);
  if (!r) throw new Error('no route ' + method + ' ' + path);
  return r;
}
async function call(w: World, method: 'GET' | 'POST', path: string, o: { body?: unknown; raw?: string; headers?: Record<string, string>; query?: Record<string, string>; actor?: Actor; url?: string } = {}): Promise<HttpOut & { json: any }> {
  const raw = o.raw ?? (o.body === undefined ? '' : typeof o.body === 'string' ? o.body : JSON.stringify(o.body));
  const req: HttpIn & { actor?: Actor } = { method, path: o.url ?? path, query: o.query ?? {}, headers: o.headers ?? {}, body: o.body, rawBody: raw, ...(o.actor ? { actor: o.actor } : {}) };
  const out = await route(w, method, path).handler(req);
  let json: unknown;
  try { json = out.body ? JSON.parse(out.body) : undefined; } catch { json = undefined; }
  return { ...out, json };
}

const META = { token: 'meta-token', phoneNumberId: '1234567890', verifyToken: 'verify-me', appSecret: 'app-secret' };
const metaConfig: Partial<AppConfig> = { messaging: { whatsapp: 'meta', sms: 'log', meta: META } };

function waPayload(from: string, text: string, id = 'wamid.IN1') {
  return { object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { messaging_product: 'whatsapp', metadata: { phone_number_id: META.phoneNumberId }, contacts: [{ wa_id: from }], messages: [{ from, id, timestamp: '1763613000', type: 'text', text: { body: text } }] } }] }] };
}

describe('POST and GET /hooks/whatsapp', () => {
  it('answers the verification handshake only with the right token', async () => {
    const w = await make({ config: metaConfig });
    const ok = await call(w, 'GET', '/hooks/whatsapp', { query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-me', 'hub.challenge': '1158201444' } });
    expect([ok.status, ok.body]).toEqual([200, '1158201444']);
    const bad = await call(w, 'GET', '/hooks/whatsapp', { query: { 'hub.mode': 'subscribe', 'hub.verify_token': 'guess', 'hub.challenge': '1' } });
    expect(bad.status).toBe(403);
  });

  it('refuses a body without the app secret\'s signature, and is not there when WhatsApp is not connected', async () => {
    const w = await make({ config: metaConfig });
    await importList(w, [{ no: 'HD-W-0001', name: 'Sig Check', phone: '9876500061', expiresInDays: 25 }]);
    const raw = JSON.stringify(waPayload('919876500061', 'STOP'));
    expect((await call(w, 'POST', '/hooks/whatsapp', { raw, headers: { 'x-hub-signature-256': 'sha256=' + hmacHex('wrong', raw) } })).status).toBe(401);
    expect((await call(w, 'POST', '/hooks/whatsapp', { raw })).status).toBe(401);
    expect((await w.store.get('policy', 'HD-W-0001'))!.dnc).toBe(false);
    const off = await make();
    expect((await call(off, 'POST', '/hooks/whatsapp', { raw })).status).toBe(404);
  });

  it('a STOP reply puts the customer on the do-not-call list and cancels their pending calls and messages, once', async () => {
    const w = await make({ config: metaConfig });
    await importList(w, [{ no: 'HD-W-0002', name: 'Stop Me', phone: '9876500062', expiresInDays: 25 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-W-0002' }, DESK);
    await w.jobs.enqueue({ kind: 'effect', effect: { type: 'send_message', channel: 'whatsapp', policyNo: 'HD-W-0002', template: 'missed', lang: 'en', vars: { customer_name: 'Stop Me', broker_name: 'SSG', expiry_date: '15 December' }, reason: 'test' }, by: SYSTEM }, { runAt: w.clock.now() });
    const raw = JSON.stringify(waPayload('919876500062', 'STOP'));
    const sig = { 'x-hub-signature-256': 'sha256=' + hmacHex(META.appSecret, raw) };
    const r = await call(w, 'POST', '/hooks/whatsapp', { raw, headers: sig });
    expect(r.status).toBe(200);
    const p = await w.store.get('policy', 'HD-W-0002');
    expect(p!.dnc).toBe(true);
    expect(p!.status).toBe('Do not call');
    const jobs = (await jobRows(w.db)).filter((j) => j.policy_no === 'HD-W-0002');
    expect(jobs.map((j) => [j.effect_type, j.status])).toEqual([['start_call', 'cancelled'], ['send_message', 'cancelled']]);
    // Meta delivers the same message again: it is applied once
    expect((await call(w, 'POST', '/hooks/whatsapp', { raw, headers: sig })).status).toBe(200);
    expect(await w.store.list('inboundReply', { where: { policyNo: 'HD-W-0002' } })).toHaveLength(1);
    await w.ops.scheduler.runOnce();
    expect(w.customers).toEqual([]);
    expect(w.wa.sent).toEqual([]);
  });

  it('records an ordinary reply as a task, ignores and counts unknown numbers, and updates delivery statuses', async () => {
    const w = await make({ config: metaConfig });
    await importList(w, [{ no: 'HD-W-0003', name: 'Reply Here', phone: '9876500063', expiresInDays: 25 }]);
    const reply = JSON.stringify(waPayload('919876500063', 'Call me after 6 pm', 'wamid.IN2'));
    expect((await call(w, 'POST', '/hooks/whatsapp', { raw: reply, headers: { 'x-hub-signature-256': 'sha256=' + hmacHex(META.appSecret, reply) } })).status).toBe(200);
    const inbound = await w.store.list('inboundReply', { where: { policyNo: 'HD-W-0003' } });
    expect(inbound.map((m) => [m.kind, m.text, m.stop, m.wantMins])).toEqual([['whatsapp', 'Call me after 6 pm', false, 1080]]);

    const stranger = JSON.stringify(waPayload('919000000001', 'hello', 'wamid.IN3'));
    expect((await call(w, 'POST', '/hooks/whatsapp', { raw: stranger, headers: { 'x-hub-signature-256': 'sha256=' + hmacHex(META.appSecret, stranger) } })).status).toBe(200);
    expect(w.ops.ctx.unknownInbound.whatsapp).toBe(1);
    expect(JSON.stringify(w.logs)).not.toContain('9000000001');

    // a message sent, then reported failed by WhatsApp
    await w.jobs.enqueue({ kind: 'effect', effect: { type: 'send_message', channel: 'whatsapp', policyNo: 'HD-W-0003', template: 'missed', lang: 'en', vars: { customer_name: 'Reply Here', broker_name: 'SSG', expiry_date: '15 December' }, reason: 'test' }, by: SYSTEM }, { runAt: w.clock.now() });
    await w.ops.scheduler.runOnce();
    const [d] = await w.store.list('messageDelivery', { where: { policyNo: 'HD-W-0003' } });
    expect(d!.status).toBe('sent');
    const st = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '1', changes: [{ field: 'messages', value: { statuses: [{ id: d!.providerId, status: 'failed', timestamp: '1763613100', recipient_id: '919876500063', errors: [{ code: 131049, title: 'This message was not delivered to maintain healthy ecosystem engagement.' }] }] } }] }] });
    expect((await call(w, 'POST', '/hooks/whatsapp', { raw: st, headers: { 'x-hub-signature-256': 'sha256=' + hmacHex(META.appSecret, st) } })).status).toBe(200);
    expect((await w.store.get('messageDelivery', d!.id))!.status).toBe('failed');
    const act = (await w.store.listAudit({ policyNo: 'HD-W-0003' })).map((a) => a.text);
    expect(act.some((t) => /^WhatsApp could not deliver the message "Missed call" to Reply Here: This message was not delivered/.test(t))).toBe(true);
  });
});

const RZP = { keyId: 'rzp_test_1', keySecret: 'key-secret', webhookSecret: 'hook-secret' };

async function agreedWithLink(w: World, no: string, phone: string): Promise<{ linkId: string; amount: number }> {
  await importList(w, [{ no, name: 'Pay ' + no.slice(-4), phone, expiresInDays: 5 }]);
  await w.ops.scheduler.runOnce();
  const p = await w.store.get('policy', no);
  if (!p?.link) throw new Error('no link was opened');
  return { linkId: p.link.id, amount: p.link.amount };
}

describe('POST /hooks/razorpay', () => {
  it('confirms a payment from a signed payment_link.paid event and refuses a badly signed one', async () => {
    const pay = new FakePayments();
    const w = await make({ config: { payments: { provider: 'razorpay', razorpay: RZP } }, overrides: { payments: pay } });
    const { linkId, amount } = await agreedWithLink(w, 'HD-P-0001', '9876500071');
    expect(pay.made).toEqual([linkId]);
    expect(w.wa.sent[0]!.text).toContain('https://rzp.example/i/');
    const event = { entity: 'event', event: 'payment_link.paid', contains: ['payment_link', 'payment'], payload: {
      payment_link: { entity: { id: 'plink_1', reference_id: linkId, amount: amount * 100, amount_paid: amount * 100, status: 'paid' } },
      payment: { entity: { id: 'pay_ABC123', amount: amount * 100, method: 'upi', status: 'captured', created_at: 1763613600 } },
    }, created_at: 1763613600 };
    const raw = JSON.stringify(event);
    const bad = await call(w, 'POST', '/hooks/razorpay', { raw, headers: { 'x-razorpay-signature': hmacHex('not-the-secret', raw) } });
    expect(bad.status).toBe(401);
    expect((await w.store.list('lead', { where: { policyNo: 'HD-P-0001' } }))[0]!.paid).toBe(false);

    const ok = await call(w, 'POST', '/hooks/razorpay', { raw, headers: { 'x-razorpay-signature': hmacHex(RZP.webhookSecret, raw), 'x-razorpay-event-id': 'evt_1' } });
    expect(ok.status).toBe(200);
    const lead = (await w.store.list('lead', { where: { policyNo: 'HD-P-0001' } }))[0]!;
    expect([lead.paid, lead.payment?.source, lead.payment?.ref, lead.payment?.method]).toEqual([true, 'gateway', 'pay_ABC123', 'UPI']);
    expect((await w.store.get('policy', 'HD-P-0001'))!.status).toBe('Renewed');
    // the same event again changes nothing
    expect((await call(w, 'POST', '/hooks/razorpay', { raw, headers: { 'x-razorpay-signature': hmacHex(RZP.webhookSecret, raw), 'x-razorpay-event-id': 'evt_1' } })).status).toBe(200);
    expect((await w.store.listAudit({ policyNo: 'HD-P-0001' })).filter((a) => /confirmed by the payment gateway/.test(a.text))).toHaveLength(1);
  });
});

describe('POST /hooks/razorpay, replayed', () => {
  it('applies a signed payment once even when it is sent again under a new event id', async () => {
    const pay = new FakePayments();
    let confirms = 0;
    const w = await make({
      config: { payments: { provider: 'razorpay', razorpay: RZP } }, overrides: { payments: pay },
      // the event id header is not signed: only the payment inside the signed body may decide
      wrapRunner: (r) => ({ ...r, run: async (name, args, actor) => { if (name === 'payments.confirm') confirms++; return r.run(name, args, actor); } }),
    });
    const { linkId, amount } = await agreedWithLink(w, 'HD-P-0009', '9876500079');
    const raw = JSON.stringify({ entity: 'event', event: 'payment_link.paid', payload: {
      payment_link: { entity: { id: 'plink_9', reference_id: linkId, amount: amount * 100, amount_paid: amount * 100, status: 'paid' } },
      payment: { entity: { id: 'pay_REPLAY1', amount: amount * 100, method: 'upi', status: 'captured', created_at: 1763613600 } },
    } });
    const sig = hmacHex(RZP.webhookSecret, raw);
    for (const id of ['evt_A', 'evt_B', 'evt_C', '']) {
      const r = await call(w, 'POST', '/hooks/razorpay', { raw, headers: { 'x-razorpay-signature': sig, ...(id ? { 'x-razorpay-event-id': id } : {}) } });
      expect(r.status).toBe(200);
    }
    expect(confirms).toBe(1);
  });

  it('refuses an unsigned body, a body signed with another secret, and a signature without its body', async () => {
    const w = await make({ config: { payments: { provider: 'razorpay', razorpay: RZP } }, overrides: { payments: new FakePayments() } });
    const raw = JSON.stringify({ event: 'payment_link.paid', payload: {} });
    expect((await call(w, 'POST', '/hooks/razorpay', { raw })).status).toBe(401);
    expect((await call(w, 'POST', '/hooks/razorpay', { raw, headers: { 'x-razorpay-signature': hmacHex('other', raw) } })).status).toBe(401);
    expect((await call(w, 'POST', '/hooks/razorpay', { raw: raw + ' ', headers: { 'x-razorpay-signature': hmacHex(RZP.webhookSecret, raw) } })).status).toBe(401);
  });

  it('is not there when Razorpay is not connected, whatever is sent', async () => {
    const w = await make();
    const raw = JSON.stringify({ event: 'payment_link.paid' });
    expect((await call(w, 'POST', '/hooks/razorpay', { raw, headers: { 'x-razorpay-signature': hmacHex('', raw) } })).status).toBe(404);
  });
});

describe('POST /api/payments/confirmations', () => {
  it('confirms valid rows and returns the others in a reject file', async () => {
    const w = await make();
    const a = await agreedWithLink(w, 'HD-P-0002', '9876500072');
    await importList(w, [{ no: 'HD-P-0003', name: 'No Link', phone: '9876500073', expiresInDays: 25 }]);
    const csv = [
      'policy_no,amount,reference,paid_on',
      `HD-P-0002,"${a.amount.toLocaleString('en-IN')}",UTR778812,21/11/2026`,
      'HD-P-9999,16000,UTR1,2026-11-21',
      'HD-P-0003,16000,UTR9988,2026-11-21',
      `HD-P-0002,${a.amount + 10},UTR5544,2026-11-21`,
      'HD-P-0002,16000.50,UTR5545,2026-11-21',
    ].join('\n');
    const desk = await call(w, 'POST', '/api/payments/confirmations', { body: csv, actor: DESK });
    expect(desk.status).toBe(403);
    const r = await call(w, 'POST', '/api/payments/confirmations', { body: csv, actor: ADMIN });
    expect(r.status).toBe(200);
    expect(r.json.result).toMatchObject({ rows: 5, confirmed: 1, already: 0, rejected: 4 });
    const rejects: string = r.json.result.rejectsCsv;
    expect(rejects).toContain('no policy with this number is on the list');
    expect(rejects).toContain('no payment link was sent for this policy');
    expect(rejects).toContain('the amount does not match the payment link (₹16,000)');
    expect(rejects).toContain('the amount is not whole rupees');
    const lead = (await w.store.list('lead', { where: { policyNo: 'HD-P-0002' } }))[0]!;
    expect([lead.paid, lead.payment?.source, lead.payment?.ref, lead.payment?.at]).toEqual([true, 'insurer', 'UTR778812', '2026-11-21T12:00:00+05:30']);
    const again = await call(w, 'POST', '/api/payments/confirmations', { body: { csv: csv.split('\n').slice(0, 2).join('\n') }, actor: ADMIN });
    expect(again.json.result).toMatchObject({ confirmed: 0, already: 1, rejected: 0 });
    const missing = await call(w, 'POST', '/api/payments/confirmations', { body: 'policy,amount\nX,1', actor: ADMIN });
    expect([missing.status, missing.json.error.message]).toEqual([400, expect.stringContaining('Missing: reference')]);
  });
});

describe('the Live call routes', () => {
  it('let a person play a simulated call step by step, and keep other people\'s customers to their owners', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-L-0001', name: 'Play Me', phone: '9876500081', expiresInDays: 25, agent: 'Vasanth Raj' }]);
    const { callId } = await w.runner.run('calls.start', { policyNo: 'HD-L-0001', interactive: true }, DESK) as { callId: string };
    await w.ops.scheduler.runOnce();
    const url = '/api/live/' + callId;
    const first = await call(w, 'GET', '/api/live/:callId', { url, actor: DESK });
    expect(first.status).toBe(200);
    expect(first.json.view.say.map((l: { key: string }) => l.key)).toEqual(['open1', 'open2']);
    expect(first.json.view.expect.map((x: { id: string }) => x.id)).toContain('me');
    const other = await call(w, 'GET', '/api/live/:callId', { url, actor: POSP });
    expect(other.status).toBe(403);
    expect((await call(w, 'POST', '/api/live/reply', { body: { callId, reply: 'renew' }, actor: DESK })).status).toBe(400);
    for (const reply of ['me', 'go', 'renew']) {
      const r = await call(w, 'POST', '/api/live/reply', { body: { callId, reply }, actor: DESK });
      expect(r.status).toBe(200);
      expect(r.json.view.ended).toBe(false);
    }
    const last = await call(w, 'POST', '/api/live/reply', { body: { callId, reply: 'wa' }, actor: DESK });
    expect([last.json.view.ended, last.json.view.outcome]).toEqual([true, 'renewal_agreed']);
    for (let i = 0; i < 50 && !(await w.store.get('call', callId)); i++) await new Promise((r) => setTimeout(r, 20));
    expect((await w.store.get('call', callId))!.outcome).toBe('renewal_agreed');
    expect(w.events.some((e) => e.type === 'call' && e.callId === callId && e.event === 'line' && e.policyNo === 'HD-L-0001')).toBe(true);
    expect((await call(w, 'GET', '/api/live/:callId', { url, actor: DESK })).status).toBe(404);
  });

  it('answers a call address with a broken escape as a bad request, not a fault', async () => {
    const w = await make();
    const r = await call(w, 'GET', '/api/live/:callId', { url: '/api/live/%E0%A4%A', actor: DESK });
    expect([r.status, r.json.error.code]).toEqual([400, 'bad_request']);
  });

  it('mute answers 409 for a simulated call, which has no live audio, and 404 for an unknown call (RR-225)', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-L-0003', name: 'Mute Live', phone: '9876500083', expiresInDays: 25 }]);
    const { callId } = await w.runner.run('calls.start', { policyNo: 'HD-L-0003', interactive: true }, DESK) as { callId: string };
    const r = await call(w, 'POST', '/api/live/mute', { body: { callId, muted: true }, actor: DESK });
    expect([r.status, r.json.error.code]).toEqual([409, 'no_live_audio']);
    const u = await call(w, 'POST', '/api/live/mute', { body: { callId: 'nope', muted: true }, actor: DESK });
    expect(u.status).toBe(404);
    const bad = await call(w, 'POST', '/api/live/mute', { body: { callId }, actor: DESK });
    expect(bad.status).toBe(400);
  });

  it('stop runs calls.stop as the person and ends the call', async () => {
    const w = await make();
    await importList(w, [{ no: 'HD-L-0002', name: 'Stop Live', phone: '9876500082', expiresInDays: 25 }]);
    const { callId } = await w.runner.run('calls.start', { policyNo: 'HD-L-0002', interactive: true }, DESK) as { callId: string };
    await w.ops.scheduler.runOnce();
    const r = await call(w, 'POST', '/api/live/stop', { body: { callId }, actor: DESK });
    expect([r.status, r.json.result]).toEqual([200, { callId, stop: true }]);
    for (let i = 0; i < 50 && !(await w.store.get('call', callId)); i++) await new Promise((res) => setTimeout(res, 20));
    const rec = (await w.store.get('call', callId))!;
    expect(rec).toBeTruthy();
    expect((await w.store.listAudit({ policyNo: 'HD-L-0002' })).some((a) => a.who === 'Deepa Rani' && /Asked the AI call to Stop Live to end/.test(a.text))).toBe(true);
    // stopped by the person, in its own words: not "the customer ended the call"
    expect(rec.outcome).toBe('stopped_by_team');
    expect(rec.stoppedBy).toBe('Deepa Rani');
    expect(rec.summary).toMatch(/^Deepa Rani stopped the call from the Live call screen/);
    expect(rec.summary).not.toMatch(/customer ended/i);
    expect(JSON.stringify(rec.log)).not.toMatch(/Customer hung up/);
    expect(rec.result?.hungUp ?? false).toBe(false);
    const p = (await w.store.get('policy', 'HD-L-0002'))!;
    expect(p.status).toBe('Call stopped');
    const audit = await w.store.listAudit({ policyNo: 'HD-L-0002' });
    expect(audit.some((a) => /Deepa Rani stopped the AI call to Stop Live from the Live call screen/.test(a.text))).toBe(true);
    expect(audit.some((a) => /Call dropped/.test(a.text))).toBe(false);
    // and it is not counted with dropped calls on the dashboard
    const book = await w.runner.read(async (store, rules) => (await import('../../src/core/dashboard/index.js')).computeBook({
      now: w.clock.now(), rules, actor: DESK, policies: await store.list('policy'), leads: await store.list('lead'), calls: await store.list('call'), prices: null as never, chartDays: 7 }));
    expect(book.calls.outcomes.other).toBe(0);
    expect(book.calls.outcomes.stopped_by_team).toBe(1);
  });
});
