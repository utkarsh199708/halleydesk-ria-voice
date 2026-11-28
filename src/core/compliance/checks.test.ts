import { describe, expect, it } from 'vitest';
import { callChecks, checksView } from './checks.js';
import { ARUN, DEEPA, OK_FLAGS, VASANTH, callFor, world } from '../people/fixtures.js';

describe('checks on every call', () => {
  const w = world();
  const p = w.policy('00102');

  it('passes a correct call', () => {
    const k = callChecks(callFor(p))!;
    expect(k).toEqual({
      dnc: { s: 'ok', w: 'Checked' }, hours: { s: 'ok', w: 'Inside hours' }, ai: { s: 'ok', w: 'First sentence' },
      rec: { s: 'ok', w: 'Said' }, id: { s: 'ok', w: 'Confirmed first' }, card: { s: 'ok', w: 'None taken' },
    });
  });

  it('reads each exception from the call record', () => {
    const k = callChecks(callFor(p, {
      flags: { ...OK_FLAGS, dnc: false, window: false, rec: false, id: false, nopay: false },
      log: [
        { t: 'line', who: 'agent', key: 'confirmed', text: 'Hello, calling about your renewal.' },
        { t: 'line', who: 'agent', key: 'offer1', text: 'Your sedan insurance ends in 3 days. That\'s the registration ending 2291.' },
      ],
    }))!;
    expect(k.dnc).toEqual({ s: 'bad', w: 'Not checked' });
    expect(k.hours).toEqual({ s: 'bad', w: 'Outside hours' });
    expect(k.ai).toEqual({ s: 'bad', w: 'Not in the first sentence' });
    expect(k.rec).toEqual({ s: 'bad', w: 'Not said' });
    expect(k.id).toEqual({ s: 'bad', w: 'Details before identity' });
    expect(k.card).toEqual({ s: 'bad', w: 'Taken' });
  });

  it('marks checks that were not needed', () => {
    const vm = callChecks(callFor(p, { outcome: 'no_answer_voicemail', flags: { ...OK_FLAGS, rec: false, id: false, voicemail: true },
      log: [{ t: 'line', who: 'agent', key: 'voicemail', text: 'Hello, this is Ria, an AI assistant from SSG Insurance Brokers.' }] }))!;
    expect(vm.ai).toEqual({ s: 'ok', w: 'In the voicemail' });
    expect(vm.rec).toEqual({ s: 'na', w: 'No one answered' });
    expect(vm.id).toEqual({ s: 'na', w: 'No details given' });
    const refused = callChecks(callFor(p, { flags: { ...OK_FLAGS, cardRefused: true } }))!;
    expect(refused.card).toEqual({ s: 'ok', w: 'Offered, refused' });
    expect(callChecks(callFor(p, { flags: null }))).toBeNull();
  });

  it('counts calls with an exception, for the calls a person may see', () => {
    const q = w.policy('00105');
    const calls = [
      callFor(p, { id: 'C1' }),
      callFor(p, { id: 'C2', flags: { ...OK_FLAGS, window: false } }),
      callFor(q, { id: 'C3', flags: { ...OK_FLAGS, rec: false } }),
      callFor(q, { id: 'C4', flags: { ...OK_FLAGS, breaches: ['said a figure not in the call data'] } }),
      callFor(q, { id: 'C5', flags: null, connected: false }),
    ];
    const all = checksView(calls, w.policies, DEEPA);
    expect(all.total).toBe(5);
    expect(all.exceptions.map(r => r.call.id).sort()).toEqual(['C2', 'C3', 'C4']);
    expect(all.byCheck).toEqual([{ id: 'hours', label: 'Calling hours', calls: 1 }, { id: 'rec', label: 'Recording notice', calls: 1 }]);
    expect(all.unchecked).toBe(1);
    expect(all.words).toBe('3 calls with an exception out of 5');
    expect(checksView(calls, w.policies, VASANTH).words).toBe('1 call with an exception out of 2');
    expect(checksView(calls, w.policies, ARUN).rows.map(r => r.call.id).sort()).toEqual(['C3', 'C4', 'C5']);
  });
});
