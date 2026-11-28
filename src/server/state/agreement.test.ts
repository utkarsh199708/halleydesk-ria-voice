/* Why a customer is not being called: the reason the screens show (state noCall) and the refusal of calls.start are
   the same for every case, and the one shown is the most specific true one. Walked case by case. */
import { describe, expect, it } from 'vitest';
import { CommandError } from '../../core/kernel.js';
import { ADMIN, NOW, exec, world } from '../../core/people/fixtures.js';
import { startCallCommand } from '../../core/calls/start.js';
import { inComparisonGroup } from '../../core/calls/holdout.js';
import type { Policy, Rules } from '../../core/types.js';
import { clientState } from './index.js';

type Case = { name: string; policy?: (p: Policy) => Partial<Policy>; rules?: Partial<Rules>; live?: boolean; calls?: number; expect: string | null };
const PAUSE_ALL: Partial<Rules> = { callingPaused: true, callingPausedReason: 'Audit', callingPausedBy: 'Lalitha Sekar' };
const NO_APPROVED: Partial<Rules> = { languages: { enabled: ['en', 'ta'], default: 'en', requireApproval: true } };

const CASES: Case[] = [
  { name: 'nothing in the way', expect: null },
  { name: 'do not call', policy: () => ({ dnc: true }), expect: 'dnc' },
  { name: 'on the national registry', policy: () => ({ registryCheck: { listed: true } as Policy['registryCheck'] }), expect: 'dnc' },
  { name: 'renewed', policy: () => ({ status: 'Renewed' }), expect: 'renewed' },
  { name: 'a call already in progress', live: true, expect: 'call_in_progress' },
  { name: 'paused for this customer', policy: () => ({ paused: { by: 'Deepa Rani', at: '2026-11-22T10:00:00+05:30' } }), expect: 'paused' },
  { name: 'payment link out', policy: (p) => ({ link: { id: 'PL1', amount: p.renewal, ins: p.ins, status: 'open', channel: 'whatsapp', sentAt: '2026-11-22T09:00:00+05:30', by: 'Ria' } as unknown as Policy['link'] }), expect: 'link_open' },
  { name: 'with the team after a handover', policy: () => ({ status: 'Transferred to a person' }), expect: 'with_team' },
  { name: 'not interested', policy: () => ({ status: 'Not interested' }), expect: 'no_more_calls' },
  { name: 'no valid number', policy: () => ({ phoneIssue: 'the number has 9 digits' }), expect: 'no_valid_number' },
  { name: 'call limit reached', calls: 2, rules: { maxCallsPerCycle: 2 }, expect: 'call_limit' },
  { name: 'all calling paused', rules: PAUSE_ALL, expect: 'calling_paused' },
  { name: 'no approved language', rules: NO_APPROVED, expect: 'no_language' },
  // the most specific true reason wins
  { name: 'renewed while all calling is paused', policy: () => ({ status: 'Renewed' }), rules: PAUSE_ALL, expect: 'renewed' },
  { name: 'do not call while all calling is paused', policy: () => ({ dnc: true }), rules: PAUSE_ALL, expect: 'dnc' },
  { name: 'a call in progress while all calling is paused', live: true, rules: PAUSE_ALL, expect: 'call_in_progress' },
  { name: 'renewed with a call in progress', policy: () => ({ status: 'Renewed' }), live: true, expect: 'renewed' },
  { name: 'paused for the customer with no approved language', policy: () => ({ paused: { by: 'Deepa Rani', at: '2026-11-22T10:00:00+05:30' } }), rules: NO_APPROVED, expect: 'paused' },
  { name: 'all calling paused with no approved language', rules: { ...PAUSE_ALL, ...NO_APPROVED }, expect: 'calling_paused' },
];

describe('why a customer is not being called', () => {
  for (const c of CASES) {
    it(c.name + ': the screens and calls.start say the same' + (c.expect ? ' (' + c.expect + ')' : ' (the call starts)'), async () => {
      const base = world().policies.find(p => !p.dnc && p.status === 'Not contacted' && !inComparisonGroup(p.no, 0))!;
      const p: Policy = { ...structuredClone(base), ...(c.policy ? c.policy(base) : {}) };
      const w = world({ policies: [p], rules: c.rules });
      if (c.live) await w.store.put('callStart', 'C-LIVE', { id: 'C-LIVE', policyNo: p.no, at: '2026-11-22T10:59:00+05:30', by: 'Deepa Rani', byRole: 'desk', reason: 'manual', lang: 'en', attempt: 1, state: 'dialling', stoppedBy: null });
      if (c.calls) {
        for (let i = 0; i < c.calls; i++) await w.store.put('call', 'C-OLD' + i, { id: 'C-OLD' + i, policyNo: p.no, at: '2026-11-20T10:00:00+05:30', attempts: 1, outcome: 'no_answer_voicemail', connected: false } as never);
      }
      const rules = await w.store.rules();
      const st = await clientState(w.store, rules, ADMIN, NOW, { demo: false, status: [] });
      const shown = st.policies.find(x => x.no === p.no)!.noCall;
      let refused: CommandError | null = null;
      try { await exec(startCallCommand, w.ctx(ADMIN), { policyNo: p.no }); } catch (e) { if (e instanceof CommandError) refused = e; else throw e; }
      expect(shown?.code ?? null).toBe(c.expect);
      expect(refused ? (refused.details as { code: string }).code : null).toBe(c.expect);
      if (shown && refused) expect(refused.message).toBe(shown.explain);
    });
  }
});
