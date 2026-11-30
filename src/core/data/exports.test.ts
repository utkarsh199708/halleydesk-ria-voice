import { describe, expect, it } from 'vitest';
import type { Actor } from '../kernel.js';
import { defaultRules } from '../types.js';
import { makeCtx } from '../testing/ctx.js';
import { MemoryStore } from '../testing/memory-store.js';
import { parseCsv } from './csv.js';
import {
  ACTIVITY_HEAD, activityCsv, CALL_LOG_HEAD, callLogCsv, exportDownload, LEADS_HEAD, leadsCsv, OUTCOME_HEAD, outcomeCsv, RENEWALS_HEAD, renewalsCsv, type ExportData,
} from './exports.js';
import { call, lead, link, NOW, policy } from './test/fixtures.js';

const ADMIN: Actor = { id: 'u1', name: 'Deepa Rani', role: 'admin' };
const POSP: Actor = { id: 'u2', name: 'Vasanth Raj', role: 'posp' };

function data(actor: Actor): ExportData {
  const p1 = policy('P-0001', { status: 'Link sent', link: link('LNK001', 16000, 'open'), links: [link('LNK001', 16000, 'open')], leadId: 'L-P-0001', name: '=Evil Name' });
  const p2 = policy('P-0002', { agent: 'Arun Kumar Pandian', dnc: true, dncReason: 'Customer asked', status: 'Do not call' });
  const p3 = policy('P-0003', { callbackAt: { at: '2026-11-22T16:00:00+05:30', date: '2026-11-22', day: 1, h: 16, m: 0, en: 'Tomorrow, 4:00 PM' }, status: 'Callback booked' });
  return {
    actor, rules: defaultRules(), now: NOW, policies: [p1, p2, p3],
    leads: [lead('P-0001', { notes: [{ by: 'Deepa Rani', at: '2026-11-21T10:40:00+05:30', text: '+cmd note' }] }), lead('P-0002', { agent: 'Arun Kumar Pandian', outcome: 'do_not_call_requested', temp: 'closed' })],
    calls: [
      call('C-1', 'P-0001', { pay: { id: 'LNK001', amount: 16000, status: 'open' }, at: '2026-11-21T04:30:00.000Z', messages: [{ kind: 'payment', channel: 'whatsapp', text: 'x', at: '', link: null, policy: 'P-0001' }] }),
      call('C-2', 'P-0002', { agent: 'Arun Kumar Pandian', outcome: 'do_not_call_requested' }),
      call('C-3', 'P-0003', { outcome: 'no_answer_voicemail', connected: false, flags: null }),
    ],
  };
}
const rowsOf = (text: string): string[][] => parseCsv(text).rows;

describe('files out', () => {
  it('have the demo columns, a byte-order mark and CRLF lines', () => {
    const d = data(ADMIN);
    for (const [fn, head] of [[outcomeCsv, OUTCOME_HEAD], [leadsCsv, LEADS_HEAD], [renewalsCsv, RENEWALS_HEAD], [callLogCsv, CALL_LOG_HEAD]] as const) {
      const out = fn(d);
      expect(out.text.charCodeAt(0)).toBe(0xfeff);
      expect(out.text).toContain('\r\n');
      expect(rowsOf(out.text)[0]).toEqual([...head]);
    }
  });
  it('write times in India time with the +05:30 offset', () => {
    const rows = rowsOf(outcomeCsv(data(ADMIN)).text);
    const c1 = rows.find((r) => r[0] === 'C-1')!;
    expect(c1[1]).toBe('2026-11-21T10:00:00+05:30');
    expect(rows.slice(1).every((r) => /\+05:30$/.test(r[1]))).toBe(true);
    const ren = rowsOf(renewalsCsv(data(ADMIN)).text);
    expect(ren.find((r) => r[0] === 'P-0003')![RENEWALS_HEAD.indexOf('callback_at')]).toBe('2026-11-22T16:00:00+05:30');
  });
  it('switch off spreadsheet formulas', () => {
    const d = data(ADMIN);
    for (const t of [outcomeCsv(d).text, leadsCsv(d).text, renewalsCsv(d).text, callLogCsv(d).text]) {
      expect(rowsOf(t).flat().some((c) => /^[=+\-@]/.test(c))).toBe(false);
    }
    expect(rowsOf(renewalsCsv(d).text).flat()).toContain("'=Evil Name");
    expect(rowsOf(leadsCsv(d).text).flat()).toContain("'+cmd note");
  });
  it('fill the outcome file as the demo does', () => {
    const rows = rowsOf(outcomeCsv(data(ADMIN)).text);
    const c1 = rows.find((r) => r[0] === 'C-1')!;
    const at = (k: (typeof OUTCOME_HEAD)[number]): string => c1[OUTCOME_HEAD.indexOf(k)];
    expect(at('payment_link_id')).toBe('LNK001');
    expect(at('payment_status')).toBe('open');
    expect(at('messages_sent')).toBe('Payment link by WhatsApp');
    expect(at('check_ai_disclosure')).toBe('passed');
    const c3 = rows.find((r) => r[0] === 'C-3')!;
    expect(c3[OUTCOME_HEAD.indexOf('check_ai_disclosure')]).toBe('voicemail, no policy detail');
    expect(c3[OUTCOME_HEAD.indexOf('check_do_not_call')]).toBe('not checked');
  });
  it('give a POSP only their own customers', () => {
    const d = data(POSP);
    expect(rowsOf(renewalsCsv(d).text).slice(1).map((r) => r[0])).toEqual(['P-0001', 'P-0003']);
    expect(rowsOf(outcomeCsv(d).text).slice(1).map((r) => r[2])).toEqual(['P-0001', 'P-0003']);
    expect(rowsOf(leadsCsv(d).text).slice(1).map((r) => r[1])).toEqual(['P-0001']);
    const act = activityCsv([
      { id: 'A1', at: '2026-11-21T10:00:00+05:30', who: 'Ria', role: 'ai', action: 'call', text: 'Called', policyNo: 'P-0001' },
      { id: 'A2', at: '2026-11-21T10:01:00+05:30', who: 'Ria', role: 'ai', action: 'call', text: 'Called', policyNo: 'P-0002' },
      { id: 'A3', at: '2026-11-21T10:02:00+05:30', who: 'Deepa Rani', role: 'admin', action: 'rule', text: 'Rule changed' },
    ], d);
    expect(rowsOf(act.text)[0]).toEqual([...ACTIVITY_HEAD]);
    expect(act.n).toBe(1);
  });
  it('the download command records the download and refuses a POSP', async () => {
    const store = new MemoryStore();
    const d = data(ADMIN);
    for (const p of d.policies) await store.put('policy', p.no, p);
    for (const c of d.calls) await store.put('call', c.id, c);
    const t = makeCtx({ now: NOW, store });
    const r = await exportDownload.run(t.ctx, { kind: 'outcomes' });
    expect(r.fileName).toBe('renewal-voice-outcomes-20261121-1100.csv');
    expect(r.n).toBe(3);
    expect(t.audits[0].text).toBe('Outcome file downloaded: 3 calls, file renewal-voice-outcomes-20261121-1100.csv');
    expect(exportDownload.allow).not.toContain('posp');
    const p = makeCtx({ now: NOW, store, actor: POSP });
    await expect(exportDownload.run(p.ctx, { kind: 'renewals' })).rejects.toThrow(/cannot download/);
  });
});
