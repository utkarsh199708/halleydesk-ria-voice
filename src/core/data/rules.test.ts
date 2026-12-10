import { describe, expect, it } from 'vitest';
import { defaultRules, type Rules } from '../types.js';
import { makeCtx } from '../testing/ctx.js';
import { MemoryStore } from '../testing/memory-store.js';
import { CommandError } from '../kernel.js';
import { applyRulesPatch, ruleDiff, rulesChanged, rulesRestoreDefaults, rulesUpdate, type RulesPatch } from './rules.js';
import { NOW } from './test/fixtures.js';

const env = { team: Object.keys(defaultRules().team), hasPack: (l: string) => l === 'en' || l === 'ta' };
const tryPatch = (patch: RulesPatch, cur: Rules = defaultRules()): Rules => applyRulesPatch(cur, patch, env);
const refused = (patch: RulesPatch, msg: RegExp): void => {
  let err: unknown;
  try { tryPatch(patch); } catch (e) { err = e; }
  expect(err).toBeInstanceOf(CommandError);
  expect((err as CommandError).code).toBe('bad_request');
  expect((err as Error).message).toMatch(msg);
};

describe('rules validation', () => {
  it('refuses calling hours outside 9 AM to 9 PM India time, or ending before they start', () => {
    refused({ callingWindow: { start: '08:30', end: '18:00' } }, /between 9 AM and 9 PM/);
    refused({ callingWindow: { start: '10:00', end: '21:30' } }, /between 9 AM and 9 PM/);
    refused({ callingWindow: { start: '18:00', end: '10:00' } }, /end after they start/);
    expect(tryPatch({ callingWindow: { start: '09:00', end: '21:00' } }).callingWindow).toEqual({ start: '09:00', end: '21:00', utcOffsetMin: 330 });
  });
  it('checks reminder days, limits, gaps and waits against the choices', () => {
    refused({ cadenceDays: [] }, /at least one reminder day/);
    refused({ cadenceDays: [30, 12] }, /Reminder days can be/);
    expect(tryPatch({ cadenceDays: [7, 30, 15, 30] }).cadenceDays).toEqual([30, 15, 7]);
    refused({ maxAttempts: 0 }, /1 to 5/);
    refused({ maxAttempts: 6 }, /1 to 5/);
    refused({ maxCallsPerCycle: 16 }, /1 to 15/);
    refused({ retryGapHours: 5 }, /2, 3, 4, 6/);
    refused({ handoverWaitSecs: 50 }, /20, 30, 45, 60, 90, 120, 180 seconds/);
  });
  it('the handover desk and backup must be on the team', () => {
    refused({ transferDesk: 'Somebody Else' }, /someone on your team/);
    refused({ transferBackup: 'Somebody Else' }, /someone on your team, or no backup/);
    expect(tryPatch({ transferBackup: '' }).transferBackup).toBe('');
    expect(tryPatch({ transferDesk: 'Kowsalya Ravi' }).transferDesk).toBe('Kowsalya Ravi');
  });
  it('names: broker name required, insurer names unique, no new insurer keys', () => {
    refused({ brokerName: '   ' }, /broker name/);
    refused({ insurers: { A: 'Insurer B' } }, /already called Insurer B/);
    refused({ insurers: { Z: 'Zed' } }, /no insurer Z/);
    expect(tryPatch({ brokerName: '  Acme   Brokers ' }).brokerName).toBe('Acme Brokers');
  });
  it('enabled languages must have a pack', () => {
    refused({ languages: { enabled: ['en', 'hi'], default: 'en' } }, /no language pack for Hindi/);
    refused({ languages: { enabled: ['en'], default: 'ta' } }, /default language/);
    expect(tryPatch({ languages: { enabled: ['ta', 'EN'], default: 'ta' } }).languages).toEqual({ enabled: ['ta', 'en'], default: 'ta', requireApproval: false });
  });
  it('your figures may be empty and are never defaulted', () => {
    const r = tryPatch({ money: { brokeragePct: '17.5%', costPerMinute: '₹7.50', pilotFee: '' } });
    expect(r.money).toEqual({ brokeragePct: 17.5, costPerMinute: 7.5, pilotFee: null });
    refused({ money: { brokeragePct: 101 } }, /between 0 and 100/);
    refused({ money: { costPerMinute: 'lots' } }, /cost per minute in rupees/);
    expect(defaultRules().money).toEqual({});
    expect(tryPatch({ brokerName: 'X' }).money).toEqual({});
  });
});

describe('rules commands', () => {
  it('rules.update saves, writes one Activity line per change and returns them', async () => {
    const store = new MemoryStore();
    const t = makeCtx({ now: NOW, store });
    const r = await rulesUpdate.run(t.ctx, { callingWindow: { start: '09:30', end: '20:00' }, maxAttempts: 2 });
    expect(r.changed).toEqual(['Calling hours changed from 10 AM to 7 PM IST to 9:30 AM to 8 PM IST', 'Attempts per reminder changed from 3 to 2']);
    expect(t.audits.map((a) => a.text)).toEqual(r.changed);
    expect((await store.rules()).maxAttempts).toBe(2);
    expect(rulesUpdate.allow).toEqual(['admin']);
  });
  it('rules.update refuses and stores nothing when one field is wrong', async () => {
    const store = new MemoryStore();
    const t = makeCtx({ now: NOW, store });
    await expect(rulesUpdate.run(t.ctx, { maxAttempts: 2, callingWindow: { start: '07:00', end: '19:00' } })).rejects.toThrow(/between 9 AM and 9 PM/);
    expect((await store.rules()).maxAttempts).toBe(3);
    expect(t.audits).toEqual([]);
  });
  it('restore defaults keeps the broker\'s figures', async () => {
    const rules = { ...defaultRules(), maxAttempts: 5, brokerName: 'Acme', money: { brokeragePct: 15, costPerMinute: 6, pilotFee: null } };
    const store = new MemoryStore({ rules });
    const t = makeCtx({ now: NOW, store, rules });
    expect(rulesChanged(rules)).toBe(true);
    const r = await rulesRestoreDefaults.run(t.ctx, {});
    expect(r.rules.maxAttempts).toBe(3);
    expect(r.rules.brokerName).toBe(defaultRules().brokerName);
    expect(r.rules.money).toEqual({ brokeragePct: 15, costPerMinute: 6, pilotFee: null });
    expect(rulesChanged(r.rules)).toBe(false);
    expect(t.audits.at(-1)!.text).toBe('Rules restored to their defaults. Your figures are kept.');
  });
  it('words the change summary as the demo does', () => {
    const a = defaultRules(), b = { ...defaultRules(), transferBackup: '', money: { costPerMinute: 7.5 } };
    expect(ruleDiff(a, b)).toEqual(['Handover backup changed from Kowsalya Ravi to no backup', 'Cost per connected minute changed from not set to ₹7.50']);
  });
});

describe('fact sheet (RR-217)', () => {
  it('edits each field and trims spacing', () => {
    const r = tryPatch({ facts: { company: '  Acme Brokers,\nIRDAI 123  ', plans: 'Motor renewals', offerTerms: '', neverPromise: 'Same-day issue' } });
    expect(r.facts).toEqual({ company: 'Acme Brokers, IRDAI 123', plans: 'Motor renewals', offerTerms: '', neverPromise: 'Same-day issue' });
    /* "Restore defaults" keeps the fact sheet, so filling it in is not a change from the defaults */
    expect(rulesChanged(r)).toBe(false);
  });
  it('saves and logs an edit past the part of a long fact the log shows', async () => {
    const store = new MemoryStore();
    const t = makeCtx({ now: NOW, store });
    const long = 'Acme '.repeat(30);
    await rulesUpdate.run(t.ctx, { facts: { company: long + 'licence 123' } });
    const r = await rulesUpdate.run(t.ctx, { facts: { company: long + 'licence 456' } });
    expect(r.changed).toHaveLength(1);
    expect(r.changed[0]).toMatch(/^Company facts changed further on/);
    expect((await store.rules()).facts.company).toBe(long + 'licence 456');
  });
  it('refuses over-long fields and unknown fact keys', () => {
    refused({ facts: { company: 'x'.repeat(2001) } }, /under 2000 characters/);
    let err: unknown;
    try { applyRulesPatch(defaultRules(), { facts: { slogan: 'hi' } } as unknown as RulesPatch, env); } catch (e) { err = e; }
    expect(err).toBeDefined();
  });
  it('words fact changes for the Activity log and keeps them on restore', async () => {
    const a = defaultRules();
    const b = { ...defaultRules(), facts: { company: 'Acme', plans: '', offerTerms: '', neverPromise: '' } };
    expect(ruleDiff(a, b)).toEqual(['Company facts changed from not set to Acme']);
    const store = new MemoryStore();
    const t = makeCtx({ now: NOW, store });
    const r = await rulesUpdate.run(t.ctx, { facts: { company: 'Acme Brokers' } });
    expect(r.changed).toEqual(['Company facts changed from not set to Acme Brokers']);
    expect((await store.rules()).facts.company).toBe('Acme Brokers');
    const r2 = await rulesRestoreDefaults.run(t.ctx, {});
    expect(r2.rules.facts.company).toBe('Acme Brokers');
  });
  it('reads rules stored before the fact sheet as empty', () => {
    const { facts: _dropped, ...old } = defaultRules();
    expect(ruleDiff(old as Rules, defaultRules())).toEqual([]);
  });
});
