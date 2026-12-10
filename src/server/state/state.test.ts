import { describe, expect, it, vi } from 'vitest';

/* a language pack being edited can make its script listing throw; the switch below makes Tamil's do that */
const breakTamil = { on: false };
vi.mock('../../core/compliance/script.js', async (orig) => {
  const m = await orig<typeof import('../../core/compliance/script.js')>();
  return { ...m, scriptFor: (...a: Parameters<typeof m.scriptFor>) => { if (breakTamil.on && a[0] === 'ta') throw new Error('pack being edited'); return m.scriptFor(...a); } };
});
import { RIA } from '../../core/kernel.js';
import { ADMIN, DEEPA, VASANTH, ARUN, NOW, world, exec } from '../../core/people/fixtures.js';
import { applyReport } from '../../core/calls/outcomes.js';
import { report, result } from '../../core/calls/testkit.js';
import { addNote, pause as pauseLead } from '../../core/people/leads.js';
import { clientState, type ClientState } from './index.js';
import { istIso } from '../../core/time.js';

const STATUS_NONE = [{ part: 'Calls and messages', ok: false, detail: 'not connected: the operations module is not in this build' }];

/** the sample book with two finished calls: Priya (Vasanth's customer) agreed to renew, Suresh (Deepa's) asked for a callback */
async function bookWithCalls() {
  const w = world();
  const at = istIso(NOW.getTime() - 30 * 60_000);
  const ria = () => w.ctx(RIA);
  await applyReport(ria().ctx, report('HD-MOT-2026-00102', at, {
    callId: 'C-261122-1030-00102', result: result('renewal_agreed', { channel: 'whatsapp', agreedPremium: 16600, agreedInsurer: 'B' }),
    flags: { dnc: true, window: true, ai: true, rec: true, id: true, nopay: true },
  }));
  await applyReport(ria().ctx, report('HD-MOT-2026-00101', at, {
    callId: 'C-261122-1030-00101', result: result('callback_requested', { slot: null }),
    flags: { dnc: true, window: true, ai: true, rec: true, id: true, nopay: true },
  }));
  return w;
}

const build = async (w: Awaited<ReturnType<typeof bookWithCalls>>, actor = ADMIN, demo = false, status = STATUS_NONE): Promise<ClientState> =>
  clientState(w.store, await w.store.rules(), actor, NOW, { demo, status });

describe('buildClientState', () => {
  it('drops the speed-to-lead bonus once the lead is five minutes old, although estimates are kept (RR-221)', async () => {
    const w = await bookWithCalls();
    const no = 'HD-MOT-2026-00107';
    const p = (await w.store.get('policy', no))!;
    await w.store.put('policy', no, { ...p, addedAt: istIso(NOW.getTime() - 2 * 60_000) });
    const rules = await w.store.rules();
    const factorsAt = async (min: number): Promise<string[]> => {
      const s = await clientState(w.store, rules, ADMIN, new Date(NOW.getTime() + min * 60_000), { demo: false, status: STATUS_NONE });
      const score = s.policies.find(x => x.no === no)!.score;
      return score.scored ? score.factors.map(f => f[0]) : [];
    };
    expect(await factorsAt(0)).toContain('speed_to_lead');
    expect(await factorsAt(10)).not.toContain('speed_to_lead');
  });

  it('gives the administrator the whole cycle in the shape the screens read', async () => {
    const w = await bookWithCalls();
    const s = await build(w);
    expect(s.user).toMatchObject({ id: ADMIN.id, name: 'Lalitha Sekar', role: 'admin' });
    expect(s.user.can.rules).toBe(true);
    expect(s.user.can.seeAll).toBe(true);
    expect(s.policies).toHaveLength(12);
    expect(s.leads.map(l => l.policyNo).sort()).toEqual(['HD-MOT-2026-00101', 'HD-MOT-2026-00102']);
    expect(s.calls).toHaveLength(2);
    expect(s.config.brokerName).toBe('SSG Insurance Brokers');
    expect(s.config.callingWindow).toEqual({ start: '10:00', end: '19:00', tzLabel: 'IST', utcOffsetMin: 330 });
    expect(s.config.languages.enabled).toEqual(['en', 'hi', 'hg', 'ta']);
    expect(s.team.map(m => m.name)).toContain('Vasanth Raj');
    expect(s.today).toBe('2026-11-22');
  });

  it('uses the core for why a customer is not called, the estimate, the reminder line and the dashboard', async () => {
    const w = await bookWithCalls();
    const s = await build(w);
    const priya = s.policies.find(p => p.no === 'HD-MOT-2026-00102')!;
    expect(priya.noCall?.word).toBe('Payment link out');
    expect(priya.payable).toBe(16600);
    const gopi = s.policies.find(p => p.no === 'HD-MOT-2026-00117')!;
    expect(gopi.dnc).toBe(true);
    expect(gopi.noCall?.code).toBe('dnc');
    const fresh = s.policies.find(p => p.no === 'HD-MOT-2026-00107')!;
    expect(fresh.noCall).toBeNull();
    expect(fresh.score.scored).toBe(true);
    expect(fresh.timeline.some(t => t.kind === 'end')).toBe(true);
    expect(s.dashboard.agreed.n).toBe(1);
    expect(s.dashboard.awaiting.prem).toBe(16600);
    expect(s.dashboard.calls.made).toBe(2);
    expect(s.dashboard.money.cost.basis).toBe('measured');
    expect(s.score.order).toHaveLength(12);
    expect(s.calls.every(c => !!c.checks)).toBe(true);
  });

  it('gives a POSP only their own customers, leads, calls, tasks and Activity entries', async () => {
    const w = await bookWithCalls();
    const td = w.ctx(DEEPA);
    await exec(addNote, td, { leadId: (await w.store.list('lead', { where: { policyNo: 'HD-MOT-2026-00101' } }))[0].id, text: 'Deepa wrote this' });
    await td.flush();
    const lead102 = (await w.store.list('lead', { where: { policyNo: 'HD-MOT-2026-00102' } }))[0];
    const tc = w.ctx(VASANTH);
    await exec(pauseLead, tc, { leadId: lead102.id });
    await tc.flush();
    const s = await build(w, VASANTH);
    expect(s.user.can.seeAll).toBe(false);
    expect(s.user.can.rules).toBe(false);
    expect(s.policies.length).toBeGreaterThan(0);
    expect(s.policies.every(p => p.agent === 'Vasanth Raj')).toBe(true);
    expect(s.leads.every(l => l.agent === 'Vasanth Raj')).toBe(true);
    expect(s.leads.map(l => l.policyNo)).toEqual(['HD-MOT-2026-00102']);
    expect(s.calls.map(c => c.policyNo)).toEqual(['HD-MOT-2026-00102']);
    expect(s.tasks.list.every(t => t.owner === 'Vasanth Raj' || s.policies.some(p => p.no === t.policyNo))).toBe(true);
    expect(s.audit.length).toBeGreaterThan(0);
    expect(s.audit.every(e => e.who === 'Vasanth Raj' || (e.policyNo && s.policies.some(p => p.no === e.policyNo)))).toBe(true);
    expect(s.audit.some(e => /Deepa wrote this/.test(e.text))).toBe(false);
    expect(s.dashboard.mine).toBe(true);
    expect(s.dashboard.calls.made).toBe(1);
    // Arun has no calls yet
    const a = await build(w, ARUN);
    expect(a.calls).toHaveLength(0);
    expect(a.policies.every(p => p.agent === 'Arun Kumar Pandian')).toBe(true);
  });

  it('never contains a full phone number', async () => {
    const w = await bookWithCalls();
    for (const actor of [ADMIN, DEEPA, VASANTH]) {
      const text = JSON.stringify(await build(w, actor));
      expect(text).not.toMatch(/(?<!\d)(\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}(?!\d)/);
      expect(text).not.toMatch(/"secrets"/);
    }
  });

  it('says when calls, messages and payment links are not connected, and when the simulator runs', async () => {
    const w = await bookWithCalls();
    const s = await build(w);
    expect(s.connections.calls.ok).toBe(false);
    expect(s.connections.whatsapp.ok).toBe(false);
    expect(s.connections.payments.detail).toMatch(/not connected/);
    expect(s.live.simulator).toBe(false);
    const d = await build(w, ADMIN, true, [
      { part: 'Voice and carrier', ok: true, detail: 'Demo mode: calls are simulated; nobody is dialled.' },
      { part: 'WhatsApp', ok: true, detail: 'Demo mode: messages are written to the server log, never sent.' },
      { part: 'SMS', ok: false, detail: 'Not connected: messages are written to the server log only.' },
      { part: 'Payment links', ok: true, detail: 'Manual: links go to pay.example.in.' },
    ]);
    expect(d.live.simulator).toBe(true);
    expect(d.connections.calls).toMatchObject({ ok: true, real: false });
    expect(d.connections.whatsapp).toMatchObject({ ok: true, real: false });
    expect(d.connections.sms.ok).toBe(false);
    expect(d.connections.payments).toMatchObject({ ok: true, real: true });
  });

  it('lists every language with a pack and the script of each enabled one, worded for one visible customer', async () => {
    const w = await bookWithCalls();
    await w.store.saveRules({ ...(await w.store.rules()), languages: { enabled: ['en', 'ta', 'hi'], default: 'en' } });
    const s = await build(w, VASANTH);
    expect(s.langs.length).toBeGreaterThanOrEqual(12);
    expect(s.langs.filter(l => l.enabled).map(l => l.code)).toEqual(['en', 'ta', 'hi']);
    expect(s.script.states.map(x => x.lang)).toEqual(['en', 'ta', 'hi']);
    expect(s.policies.some(p => p.no === s.script.sample)).toBe(true);
    expect(s.script.lines.hi.lines.length).toBeGreaterThan(20);
    expect(Object.keys(s.messages.byLang)).toEqual(['en', 'ta', 'hi']);
  });

  it('sends Stop all calling with its reason, and whether scripts must be approved', async () => {
    const w = await bookWithCalls();
    const rules = await w.store.rules();
    expect((await build(w)).config.callingPaused).toEqual({ on: false, reason: '', by: '', at: null });
    await w.store.saveRules({ ...rules, callingPaused: true, callingPausedReason: 'Prices change today', callingPausedBy: 'Lalitha Sekar', callingPausedAt: istIso(NOW) });
    const s = await build(w, DEEPA);
    expect(s.config.callingPaused).toEqual({ on: true, reason: 'Prices change today', by: 'Lalitha Sekar', at: istIso(NOW) });
    await w.store.saveRules({ ...rules, languages: { enabled: ['en', 'ta'], default: 'en' } });
    expect((await build(w)).config.languages.requireApproval).toBe(true);
    await w.store.saveRules({ ...rules, languages: { enabled: ['en', 'ta'], default: 'en', requireApproval: false } });
    expect((await build(w)).config.languages.requireApproval).toBe(false);
  });

  it('still sends every screen when one language\'s script cannot be listed', async () => {
    const w = await bookWithCalls();
    breakTamil.on = true;
    try {
      const s = await build(w);
      expect(s.policies).toHaveLength(12);
      expect(s.script.unlisted).toEqual(['ta']);
      expect(s.script.lines.en).toBeTruthy();
      expect(s.script.lines.ta).toBeUndefined();
    } finally { breakTamil.on = false; }
  });
});
