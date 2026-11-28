import { describe, expect, it, vi } from 'vitest';
import { RIA, SYSTEM, type Actor } from '../kernel.js';
import { makeCtx } from '../testing/ctx.js';
import { MemoryStore } from '../testing/memory-store.js';
import { applyReport } from './outcomes.js';
import { confirmPayment, payable, paymentState, recordPayment } from './payments.js';
import { moneyBook } from './book.js';
import { policy, QUOTES, report, result } from './testkit.js';

vi.mock('../people/handover.js', () => ({ raiseHandover: vi.fn(async () => ({ id: 'H1', target: 'Deepa Rani' })) }));
vi.mock('../people/routing.js', () => ({ transferTarget: vi.fn(async () => 'Vasanth Raj') }));

const NO = 'HD-MOT-2026-00102';
const now = new Date('2026-11-02T11:00:05+05:30');
const later = new Date('2026-11-02T16:00:00+05:30');
const DESK: Actor = { id: 'u2', name: 'Kowsalya Ravi', role: 'desk' };

async function agreed() {
  const store = new MemoryStore({ docs: { policy: { [NO]: policy() } } });
  await applyReport(makeCtx({ now, store, actor: RIA }).ctx, report(NO, '2026-11-02T11:00:00+05:30', { result: result('renewal_agreed', { channel: 'whatsapp' }) }));
  return store;
}

describe('payments.record (staff)', () => {
  it('counts as recorded by your staff, to be confirmed, and sends no renewal confirmation yet', async () => {
    const store = await agreed();
    const t = makeCtx({ now: later, store, actor: DESK });
    await recordPayment.run(t.ctx, { leadId: 'L1', ref: 'UTR 4412', method: 'UPI' });
    const l = (await store.get('lead', 'L1'))!;
    expect(l).toMatchObject({ paid: true, temp: 'closed', outcome: 'paid', premium: 16600, badge: 'Paid today, 4:00 PM, to be confirmed',
      next: 'Recorded by Kowsalya Ravi, reference UTR 4412. To be confirmed against the gateway or the insurer\'s record; the renewal confirmation goes to the customer then.' });
    expect(l.payment).toMatchObject({ source: 'staff', ref: 'UTR 4412', method: 'UPI', by: 'Kowsalya Ravi', amount: 16600, linkId: 'PL-000001', confirmedAt: null });
    expect(paymentState(l)).toBe('staff');
    const p = (await store.get('policy', NO))!;
    expect(p.status).toBe('Renewed');
    expect(p.link?.status).toBe('paid');
    expect(t.effects.some(e => e.type === 'send_message')).toBe(false);
    expect(t.audits.map(a => a.text)).toEqual(['Payment recorded for Priya Devi, ₹16,600, reference UTR 4412, UPI, link PL-000001']);
    expect((await store.list('call'))[0]).toMatchObject({ temp: 'closed', paid: true, payStatus: 'paid' });
  });

  it('refuses a short reference, a second payment, no open link, and roles that may not record payments', async () => {
    const store = await agreed();
    const t = makeCtx({ now: later, store, actor: DESK });
    await expect(recordPayment.run(t.ctx, { leadId: 'L1', ref: 'a-1', method: 'UPI' })).rejects.toThrow('at least 4 letters or digits');
    await recordPayment.run(t.ctx, { leadId: 'L1', ref: 'R1234', method: 'Cheque' });
    await expect(recordPayment.run(t.ctx, { leadId: 'L1', ref: 'R5678', method: 'Cheque' })).rejects.toThrow('already recorded');
    expect(recordPayment.allow).toEqual(['admin', 'desk']);
    const s2 = new MemoryStore({ docs: { policy: { [NO]: policy() } } });
    await applyReport(makeCtx({ now, store: s2, actor: RIA }).ctx, report(NO, '2026-11-02T11:00:00+05:30', { result: result('callback_requested') }));
    await expect(recordPayment.run(makeCtx({ now: later, store: s2, actor: DESK }).ctx, { leadId: 'L1', ref: 'R1234', method: 'UPI' })).rejects.toThrow('No open payment link');
  });
});

describe('payments.confirm (gateway or insurer)', () => {
  it('confirms a staff-recorded payment and sends the renewal confirmation', async () => {
    const store = await agreed();
    await recordPayment.run(makeCtx({ now: later, store, actor: DESK }).ctx, { leadId: 'L1', ref: 'UTR 4412', method: 'UPI' });
    const t = makeCtx({ now: new Date('2026-11-02T17:00:00+05:30'), store, actor: SYSTEM });
    const r = await confirmPayment.run(t.ctx, { linkId: 'PL-000001', source: 'gateway', ref: 'pay_77', amount: 16600 });
    expect(r.status).toBe('confirmed');
    const l = (await store.get('lead', 'L1'))!;
    expect(paymentState(l)).toBe('confirmed');
    expect(l.payment).toMatchObject({ source: 'staff', confirmedBy: 'Payment gateway' });
    expect(t.effects.filter(e => e.type === 'send_message').map(e => (e as { template: string }).template)).toEqual(['renewed']);
    /* a second confirmation of the same payment changes nothing */
    const again = await confirmPayment.run(t.ctx, { linkId: 'PL-000001', source: 'gateway', ref: 'pay_77', amount: 16600 });
    expect(again.status).toBe('already');
  });

  it('records a gateway payment directly as confirmed', async () => {
    const store = await agreed();
    const t = makeCtx({ now: later, store, actor: SYSTEM });
    await confirmPayment.run(t.ctx, { linkId: 'PL-000001', source: 'gateway', ref: 'pay_1', amount: 16600 });
    const l = (await store.get('lead', 'L1'))!;
    expect(l).toMatchObject({ paid: true, badge: 'Paid today, 4:00 PM' });
    expect(l.payment).toMatchObject({ source: 'gateway', by: 'Payment gateway' });
  });

  it('a policy that agreed twice still counts once; a payment on the replaced link goes to a person', async () => {
    const store = await agreed();
    await applyReport(makeCtx({ now: later, store, actor: RIA }).ctx, report(NO, '2026-11-02T15:59:00+05:30', { result: result('alternative_quote_chosen', { quote: QUOTES[0], channel: 'whatsapp' }) }));
    const t = makeCtx({ now: later, store, actor: SYSTEM });
    const old = await confirmPayment.run(t.ctx, { linkId: 'PL-000001', source: 'gateway', ref: 'pay_1', amount: 16600 });
    expect(old.status).toBe('needs_check');
    expect(t.effects).toContainEqual(expect.objectContaining({ type: 'notify', kind: 'task', to: 'Vasanth Raj' }));
    await confirmPayment.run(t.ctx, { linkId: 'PL-000002', source: 'gateway', ref: 'pay_2', amount: 15770 });
    const p = (await store.get('policy', NO))!;
    expect(payable(p)).toBe(15770);
    const book = moneyBook([p], await store.list('lead'));
    expect(book.paid).toEqual({ n: 1, prem: 15770 });
    expect(book.agreed).toEqual({ n: 1, prem: 15770 });
    expect(book.replaced).toBe(1);
  });
});

describe('payable', () => {
  it('is the open link, else the chosen quote, else the renewal premium', () => {
    expect(payable(policy())).toBe(16600);
    expect(payable(policy({ agreed: QUOTES[1] }))).toBe(14770);
    expect(payable(policy({ link: { id: 'x', amount: 15000, ins: 'B', sentAt: '', status: 'open', channel: 'sms', by: 'Ria' } }))).toBe(15000);
  });
});
