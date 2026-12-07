/* Per-turn metrics and crash-safe transcript progress. */
import { describe, expect, it } from 'vitest';
import { MemoryStore } from '../testing/memory-store.js';
import { appendTurn, clearProgress, readProgress, turnStats } from './turns.js';
import type { TranscriptItem } from '../types.js';

const line = (text: string, extra: Partial<TranscriptItem> = {}): TranscriptItem => ({ t: 'line', who: 'cust', text, ...extra });

describe('call turn metrics', () => {
  it('writes the transcript after every turn and reads it back mid-call', async () => {
    const store = new MemoryStore();
    const call = { callId: 'C1', policyNo: 'P1', startedAt: '2026-11-20T04:30:00.000+05:30' };
    await appendTurn(store, call, line('hello', { confidence: 0.9, latencyMs: 800 }), '2026-11-20T04:31:00.000+05:30');
    const mid = await readProgress(store, 'C1');
    expect(mid?.transcript).toHaveLength(1);
    expect(mid?.updatedAt).toBe('2026-11-20T04:31:00.000+05:30');
    await appendTurn(store, call, line('yes renew', { confidence: 0.7, latencyMs: 1200, interrupted: true }), '2026-11-20T04:32:00.000+05:30');
    // a crash after the second turn still leaves both turns on record
    expect((await readProgress(store, 'C1'))?.transcript).toHaveLength(2);
    // the finished report replaces the progress record
    await clearProgress(store, 'C1');
    expect(await readProgress(store, 'C1')).toBeUndefined();
  });

  it('keeps every turn when two are appended at once', async () => {
    const store = new MemoryStore();
    const call = { callId: 'C2', policyNo: 'P1', startedAt: '2026-11-20T04:30:00.000+05:30' };
    await Promise.all(['one', 'two', 'three'].map((t) => appendTurn(store, call, line(t), '2026-11-20T04:31:00.000+05:30')));
    expect((await readProgress(store, 'C2'))?.transcript.map((t) => t.text)).toEqual(['one', 'two', 'three']);
  });

  it('a failed write does not block the turns after it', async () => {
    const store = new MemoryStore();
    const call = { callId: 'C3', policyNo: 'P1', startedAt: '2026-11-20T04:30:00.000+05:30' };
    const put = store.put.bind(store);
    store.put = async () => { throw new Error('disk full'); };
    await expect(appendTurn(store, call, line('lost'), call.startedAt)).rejects.toThrow('disk full');
    store.put = put;
    await appendTurn(store, call, line('kept'), call.startedAt);
    expect((await readProgress(store, 'C3'))?.transcript.map((t) => t.text)).toEqual(['kept']);
  });

  it('counts turns and interruptions with avg and p95 latency', () => {
    const stats = turnStats([
      line('a', { latencyMs: 800 }),
      line('b', { latencyMs: 1200, interrupted: true }),
      { t: 'note', text: 'called' },
      line('c', { latencyMs: 1000 }),
      line('d'),
    ]);
    expect(stats).toEqual({ turns: 4, interrupted: 1, avgLatencyMs: 1000, p95LatencyMs: 1200 });
  });

  it('reports null latencies when no turn measured any', () => {
    expect(turnStats([line('a'), { t: 'note', text: 'x' }])).toEqual({ turns: 1, interrupted: 0, avgLatencyMs: null, p95LatencyMs: null });
    expect(turnStats([])).toEqual({ turns: 0, interrupted: 0, avgLatencyMs: null, p95LatencyMs: null });
  });

  it('old transcripts without the new fields still read', () => {
    const stats = turnStats([{ t: 'line', who: 'agent', text: 'Namaste' }]);
    expect(stats.turns).toBe(1);
    expect(stats.interrupted).toBe(0);
  });
});
