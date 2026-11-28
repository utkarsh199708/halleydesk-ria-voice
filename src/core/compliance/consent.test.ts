import { describe, expect, it } from 'vitest';
import { consentCsv, consentOf, consentRegister, exportConsent } from './consent.js';
import { defaultStatus } from './status.js';
import { DEEPA, VASANTH, exec, world } from '../people/fixtures.js';

describe('consent register', () => {
  it('reads each channel from the policy and assumes nothing', () => {
    const w = world();
    const p = w.policy('00102');
    p.consent = { call: { state: 'y', source: 'Renewal list, consent_call column', at: '2026-10-01' } };
    const r = consentOf(p, defaultStatus());
    expect(r.channels.call).toEqual({ state: 'y', source: 'Renewal list, consent_call column', date: '1 Oct 2026' });
    expect(r.channels.whatsapp).toMatchObject({ state: 'y', source: 'Renewal list, WhatsApp consent flag' });
    expect(r.channels.sms).toMatchObject({ state: '', source: 'Not in the renewal list' });
    expect(r.dnc.on).toBe(false);
    expect(r.registry).toBe('Not connected');
    expect(r.phone).toMatch(/XXX XX\d{3}$/);
  });

  it('shows a do-not-call customer as not to be contacted on every channel', () => {
    const w = world();
    const r = consentOf(w.policy('00117'), defaultStatus());
    for (const ch of ['call', 'whatsapp', 'sms'] as const) expect(r.channels[ch].state).toBe('n');
    expect(r.dnc).toMatchObject({ on: true, reason: 'Customer asked not to be contacted' });
  });

  it('counts everyone, do not call and consent not supplied, per person', () => {
    const w = world();
    const all = consentRegister(w.policies, DEEPA, defaultStatus());
    expect(all.counts).toEqual({ all: 12, dnc: 1, gap: 11 });
    expect(consentRegister(w.policies, DEEPA, defaultStatus(), 'dnc').rows.map(r => r.policyNo)).toEqual(['HD-MOT-2026-00117']);
    const mine = consentRegister(w.policies, VASANTH, defaultStatus());
    expect(mine.counts).toEqual({ all: 5, dnc: 1, gap: 4 });
    expect(mine.notes[0]).toBe('National do-not-call registry: not connected. Only your own do-not-call list is checked before dialling.');
    const full = w.policies.map(p => ({ ...p, consent: { call: { state: 'y' as const, source: 'Form', at: null }, whatsapp: { state: 'n' as const, source: 'Form', at: null }, sms: { state: 'y' as const, source: 'Form', at: null } } }));
    expect(consentRegister(full, DEEPA, defaultStatus()).counts.gap).toBe(0);
  });

  it('exports what the person may see, with the registry status', async () => {
    const w = world();
    const tc = w.ctx(VASANTH);
    const r = await exec(exportConsent, tc, {});
    expect(r.rows).toBe(5);
    expect(r.csv.startsWith('﻿"Customer"')).toBe(true);
    expect(r.csv).not.toContain('Karthik');
    expect(r.csv).toContain('"Not connected"');
    expect(tc.audits[0]).toMatchObject({ action: 'export', text: 'Exported the consent register, 5 customers.' });
    expect(consentCsv([], new Date('2026-11-22T11:00:00+05:30')).split('\r\n')).toHaveLength(1);
  });
});
