/* From a renewal list to a result with nobody touching anything, and the refusals around it. */
import { afterEach, describe, expect, it } from 'vitest';
import { SYSTEM } from '../../src/core/kernel.js';
import { ADMIN, DESK, FakeClock, FIXED_NOW, HoldingVoice, importList, ist, jobRows, LINK_BASE, world, type World } from './helpers.js';

let w: World | undefined;
afterEach(async () => { await w?.close(); w = undefined; });

describe('the loop, end to end', () => {
  it('imports a list, calls inside calling hours, applies the report and sends the payment link with its address', async () => {
    w = await world();
    await importList(w, [{ no: 'HD-T-0001', name: 'Ravi Kumar', phone: '9876543210', expiresInDays: 5 }]);
    await w.ops.scheduler.runOnce();

    expect(w.customers.map((c) => c.policyNo)).toEqual(['HD-T-0001']);
    const calls = await w.store.list('call', { where: { policyNo: 'HD-T-0001' } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.outcome).toBe('renewal_agreed');
    const start = await w.store.get('callStart', calls[0]!.id);
    expect(start?.state).toBe('finished');
    expect(start?.by).toBe('Automatic');

    const leads = await w.store.list('lead', { where: { policyNo: 'HD-T-0001' } });
    expect(leads).toHaveLength(1);
    expect(leads[0]!.temp).toBe('hot');

    expect(w.wa.sent).toHaveLength(1);
    const msg = w.wa.sent[0]!;
    expect(msg.template).toBe('payment');
    expect(msg.to).toBe('+919876543210');
    expect(msg.text).toContain(LINK_BASE);
    // the public address carries an unguessable token, never the sequential link id
    const url = /https:\/\/\S+?(?=\.?\s)/.exec(msg.text)![0];
    expect(url).not.toContain('PL-');
    expect(url.slice(LINK_BASE.length)).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(msg.vars.payment_link).toBe(url);

    const activity = await w.store.listAudit({ policyNo: 'HD-T-0001' });
    expect(activity.some((a) => a.action === 'call' && a.text.startsWith('Called Ravi Kumar in English'))).toBe(true);
    expect(activity.some((a) => a.text.startsWith('Started an AI call to Ravi Kumar'))).toBe(true);

    const delivery = await w.store.list('messageDelivery', { where: { policyNo: 'HD-T-0001' } });
    expect(delivery.map((d) => d.status)).toEqual(['sent']);
    expect(delivery[0]!.to).toBe('98XXX XX210');
    // nothing is left half done
    expect((await jobRows(w.db)).filter((j) => j.kind === 'effect' && !['done', 'cancelled'].includes(j.status))).toEqual([]);
  });

  it('dials nothing outside calling hours, from the planner or from a person', async () => {
    w = await world({ now: ist('20:30') });
    await importList(w, [{ no: 'HD-T-0002', name: 'Meena S', phone: '9876543211', expiresInDays: 5 }]);
    await w.ops.scheduler.runOnce();
    await expect(w.runner.run('calls.start', { policyNo: 'HD-T-0002' }, DESK)).rejects.toThrow(/Outside calling hours/);
    expect(w.customers).toEqual([]);

    // a call asked for at 6:59 PM whose job runs at 7:01 PM is not dialled either
    w.clock.set(ist('18:59'));
    await w.runner.run('calls.start', { policyNo: 'HD-T-0002' }, DESK);
    w.clock.set(ist('19:01'));
    await w.ops.scheduler.runOnce();
    expect(w.customers).toEqual([]);
    const starts = await w.store.list('callStart', { where: { policyNo: 'HD-T-0002' } });
    expect(starts.map((s) => s.state)).toEqual(['finished']);
    const activity = await w.store.listAudit({ policyNo: 'HD-T-0002' });
    expect(activity.some((a) => /was not made: Outside calling hours/.test(a.text))).toBe(true);
    expect(await w.store.list('call')).toEqual([]);
  });

  it('never starts a queued call or sends a queued message once the customer is on the do-not-call list', async () => {
    w = await world();
    await importList(w, [{ no: 'HD-T-0003', name: 'Kumar P', phone: '9876543212', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-T-0003' }, DESK);
    await w.jobs.enqueue({ kind: 'effect', effect: { type: 'send_message', channel: 'whatsapp', policyNo: 'HD-T-0003', template: 'missed', lang: 'en', vars: { customer_name: 'Kumar P', broker_name: 'B', expiry_date: '25 November' }, reason: 'test' }, by: SYSTEM }, { runAt: w.clock.now() });
    await w.runner.run('dnc.add', { policyNo: 'HD-T-0003' }, DESK);
    await w.ops.scheduler.runOnce();

    expect(w.customers).toEqual([]);
    expect(w.wa.sent).toEqual([]);
    const jobs = await jobRows(w.db);
    expect(jobs.find((j) => j.effect_type === 'start_call')?.status).toBe('cancelled');
    const d = await w.store.list('messageDelivery', { where: { policyNo: 'HD-T-0003' } });
    expect(d.map((x) => [x.status, x.reason])).toEqual([['skipped', 'Kumar P is on the do-not-call list']]);
    // the call that was asked for is closed with the reason, so the policy is not left "in progress"
    const starts = await w.store.list('callStart', { where: { policyNo: 'HD-T-0003' } });
    expect(starts.map((s) => s.state)).toEqual(['finished']);
    const activity = (await w.store.listAudit({ policyNo: 'HD-T-0003' })).map((a) => a.text);
    expect(activity.some((t) => /was not made: it was cancelled before it was dialled/.test(t))).toBe(true);
    expect(activity.some((t) => /message "Missed call" to Kumar P was not sent: Kumar P is on the do-not-call list/.test(t))).toBe(true);
  });

  it('ends a call for a policy without a stored number as a failed call with a plain reason (real calls)', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    w = await world({ overrides: { voice: { runtime: voice, native: true } } });
    await importList(w, [{ no: 'HD-T-0004', name: 'Nisha R', phone: '9876543213', expiresInDays: 5 }]);
    await w.runner.run('script.approve', { lang: 'en', version: await englishVersion(w) }, ADMIN);
    await w.db.query('DELETE FROM phone_vault');
    await w.runner.run('calls.start', { policyNo: 'HD-T-0004' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started).toEqual([]);
    const calls = await w.store.list('call', { where: { policyNo: 'HD-T-0004' } });
    expect(calls.map((c) => [c.outcome, c.status])).toEqual([['call_failed', 'failed']]);
    expect(calls[0]!.failure).toMatch(/^No phone number is stored for Nisha R\. Load the renewal list again/);
  });

  it('makes no real call in a language whose script is not approved', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    w = await world({ overrides: { voice: { runtime: voice, native: true } } });
    await importList(w, [{ no: 'HD-T-0005', name: 'Arjun V', phone: '9876543214', expiresInDays: 5 }]);
    await w.runner.run('calls.start', { policyNo: 'HD-T-0005' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started).toEqual([]);
    const activity = (await w.store.listAudit({ policyNo: 'HD-T-0005' })).map((a) => a.text);
    expect(activity.some((t) => /was not made: the English script is not approved/.test(t))).toBe(true);

    await w.runner.run('script.approve', { lang: 'en', version: await englishVersion(w) }, ADMIN);
    await w.runner.run('calls.start', { policyNo: 'HD-T-0005' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => [r.policyNo, r.to, r.input.lang, r.input.langs])).toEqual([['HD-T-0005', '+919876543214', 'en', ['en']]]);
  });
});

async function englishVersion(w: World): Promise<string> {
  const { scriptStates } = await import('../../src/core/compliance/script.js');
  const states = await w.runner.read((store, rules) => scriptStates({ store, rules }));
  return states.find((s) => s.lang === 'en')!.version;
}
