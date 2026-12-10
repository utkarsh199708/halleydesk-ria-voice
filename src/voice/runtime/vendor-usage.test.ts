import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loopbackRig } from '../sim/harness.js';
import { monthOf, parseVendorLimits, suggestedLimits, VendorUsageTracker, type LimitStatus } from './vendor-usage.js';

const V = { carrier: 'twilio', stt: 'sarvam', voice: 'sarvam', llm: 'sarvam-chat' };
const use = (telephonySec: number, sttSec = 0, ttsChars = 0, llmCalls = 0) => ({ telephonySec, sttSec, ttsChars, ttsCachedChars: 500, llmCalls });

describe('vendor usage (RR-331)', () => {
  it('adds up minutes, billed characters and model calls per vendor, per month in India', async () => {
    const t = new VendorUsageTracker();
    await t.record(use(120, 30, 1000, 2), V, new Date('2026-11-20T10:00:00Z'));
    await t.record(use(60, 15, 200, 0), V, new Date('2026-11-21T10:00:00Z'));
    // 20:00 UTC on 30 Nov is already 1 Dec in India
    await t.record(use(600), V, new Date('2026-11-30T20:00:00Z'));
    expect(t.totals('2026-11')).toEqual({
      'carrier:twilio': { minutes: 3 }, 'stt:sarvam': { minutes: 0.75 }, 'voice:sarvam': { chars: 1200 }, 'llm:sarvam-chat': { calls: 2 },
    });
    expect(t.totals('2026-12')['carrier:twilio']).toEqual({ minutes: 10 });
    expect(monthOf(new Date('2026-11-30T20:00:00Z'))).toBe('2026-12');
  });

  it('recorded during rehearsals: whole calls over the loopback runtime add up from their reports', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] }, heard: [{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }] });
    const t = new VendorUsageTracker();
    const r = await rig.call();
    await t.record(r.usage, V);
    const got = t.totals()['carrier:twilio']!.minutes!;
    expect(got).toBeCloseTo(r.usage.telephonySec / 60, 2);
    expect(got).toBeGreaterThan(0);
  });

  it('warns once when a limit is near and once when it is passed, and keeps the totals across a restart', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'vendor-usage-'));
    try {
      const file = join(dir, 'sub', 'vendor-usage.json');
      const { limits, problems } = parseVendorLimits('carrier:twilio.minutes=10, voice:sarvam.chars=100000');
      expect(problems).toEqual([]);
      const seen: LimitStatus[] = [];
      const t = new VendorUsageTracker({ file, limits, onLimit: (s) => seen.push(s) });
      const at = new Date('2026-11-20T10:00:00Z');
      await t.record(use(480), V, at); // 8 of 10 minutes
      await t.record(use(60), V, at);  // 9
      await t.record(use(120), V, at); // 11
      expect(seen.map((s) => [s.vendor, s.state])).toEqual([['carrier:twilio', 'near'], ['carrier:twilio', 'over']]);
      const again = new VendorUsageTracker({ file, limits });
      await again.record(use(0), V, at);
      expect(again.status('2026-11').find((s) => s.vendor === 'carrier:twilio')).toMatchObject({ used: 11, state: 'over' });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it('refuses a malformed limit in plain words', () => {
    expect(parseVendorLimits('twilio=600').problems[0]).toContain('is not vendor.unit=number');
    expect(parseVendorLimits('').limits).toEqual([]);
  });

  it('the suggested monthly limit covers 20 rehearsals, the meeting and spare runs with a margin', () => {
    const s = suggestedLimits();
    expect(s.calls).toBe(140);
    expect(s.carrierMinutes).toBe(140 * 4 * 2);
    // a limit below the plan's own need would cut a rehearsal off
    expect(suggestedLimits({ margin: 1 }).carrierMinutes).toBe(560);
    expect(s.voiceChars).toBeGreaterThan(suggestedLimits({ margin: 1 }).voiceChars);
  });
});
