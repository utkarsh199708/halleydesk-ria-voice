import { describe, expect, it } from 'vitest';
import { VirtualClock } from './clock.js';
import { formatReport, parseRecords, percentile, summarize } from './latency-report.js';
import { redactText, TURN_STAGES, TurnLatencyLog, type TurnLatencyRecord } from './turn-log.js';
import type { VoiceEvent } from './native.js';
import { loopbackRig } from '../sim/harness.js';

function rig() {
  const clock = new VirtualClock();
  const out: TurnLatencyRecord[] = [];
  const log = new TurnLatencyLog({ clock, sink: { write: (r) => out.push(r) }, secrets: ['sk-test-secret-123'] });
  const ev = async (type: VoiceEvent['type'], data: unknown = {}, afterMs = 0, callId = 'C1') => {
    await clock.advance(afterMs);
    log.handle({ callId, type, data });
  };
  return { clock, out, log, ev };
}

describe('turn latency log', () => {
  it('stamps every stage of a turn in increasing order', async () => {
    const { out, ev } = rig();
    await ev('line', { key: 'greet' });
    await ev('state', { state: 'listening' }, 300);
    await ev('speech_end', {}, 900);
    await ev('stt_final', { text: 'yes' }, 150);
    await ev('heard', { text: 'yes', intent: 'yes', source: 'model', nluMs: 120 }, 130);
    await ev('line', { key: 'next' }, 80);
    await ev('audio_played', {}, 2000);
    await ev('state', { state: 'listening' }, 10);
    await ev('ended', {}, 0);
    expect(out.map((r) => r.turn)).toEqual([0, 1]);
    const r = out[1]!;
    const stamps = TURN_STAGES.map((s) => r.t[s]);
    expect(stamps.every((n) => typeof n === 'number')).toBe(true);
    for (let i = 1; i < stamps.length; i++) expect(stamps[i]!).toBeGreaterThanOrEqual(stamps[i - 1]!);
    expect(r.t.tts_first_audio! - r.t.speech_end!).toBe(360);
    expect(r.intent).toBe('yes');
    expect(r.understood_by).toBe('model');
    expect(r.at).toMatch(/\+05:30$/);
  });

  it('records a barge-in on the interrupted turn', async () => {
    const { out, ev } = rig();
    await ev('speech_end'); await ev('stt_final', {}, 100);
    await ev('heard', { text: 'ok', source: 'rules' }, 50);
    await ev('line', { key: 'long' }, 60);
    await ev('barge_in', { key: 'long' }, 700);
    await ev('ended');
    expect(out).toHaveLength(1);
    expect(out[0]!.barge_in?.line).toBe('long');
    expect(out[0]!.t.llm_first_token).toBeUndefined();
  });

  it('keeps calls apart and notes tool calls and errors', async () => {
    const { out, ev, log } = rig();
    await ev('speech_end', {}, 0, 'A');
    await ev('speech_end', {}, 5, 'B');
    log.toolCall('A', 'update_slots', true);
    log.error('B', 'provider said Bearer abcdefgh12345678 and sk-test-secret-123');
    await ev('ended', {}, 0, 'A'); await ev('ended', {}, 0, 'B');
    const a = out.find((r) => r.callId === 'A')!; const b = out.find((r) => r.callId === 'B')!;
    expect(a.tool_calls).toEqual([{ name: 'update_slots', ok: true }]);
    expect(b.errors[0]).not.toMatch(/abcdefgh|sk-test/);
  });

  it('keeps phone numbers and keys out of the record', async () => {
    const { out, ev } = rig();
    await ev('speech_end'); await ev('stt_final');
    await ev('heard', { text: 'call me on 98765 43210 key sk-test-secret-123', source: 'rules' });
    await ev('ended');
    const all = JSON.stringify(out);
    expect(all).not.toMatch(/98765|43210|sk-test/);
    expect(redactText('sarvam_abcdefghij and 4111 1111 1111 1111')).toBe('[key] and [number]');
  });

  it('does not let a failing sink touch the call', async () => {
    const clock = new VirtualClock();
    const log = new TurnLatencyLog({ clock, sink: { write: () => { throw new Error('disk full'); } } });
    log.handle({ callId: 'X', type: 'speech_end', data: {} });
    expect(() => log.handle({ callId: 'X', type: 'ended', data: {} })).not.toThrow();
  });

  it('records the turns of a real session on the loopback carrier', async () => {
    const r = loopbackRig({ script: { steps: [{ say: 800 }, { say: 900 }] }, heard: [{ text: 'yes' }, { text: 'renew' }] });
    const out: TurnLatencyRecord[] = [];
    const log = new TurnLatencyLog({ clock: r.clock, sink: { write: (x) => out.push(x) } });
    r.runtime.onEvent((e) => log.handle(e));
    await r.call();
    expect(out.length).toBeGreaterThan(0);
    for (const rec of out) {
      const present = TURN_STAGES.map((s) => rec.t[s]).filter((n): n is number => typeof n === 'number');
      expect([...present].sort((a, b) => a - b)).toEqual(present);
      expect(rec.t.tts_first_audio).toBeDefined();
    }
  });
});

describe('latency report', () => {
  const rec = (t: TurnLatencyRecord['t'], barge = false): TurnLatencyRecord => ({
    kind: 'turn_latency', callId: 'C', turn: 1, at: 'x', t, barge_in: barge ? { at: 1, line: 'l' } : null,
    text: null, intent: null, understood_by: null, tool_calls: [], errors: [],
  });

  it('prints p50 and p95 per stage and voice to voice, and marks a stage over budget', () => {
    const recs = [100, 200, 300, 400, 2000].map((v) => rec({ speech_end: 0, stt_final: v / 2, turn_decided: v / 2, tts_first_audio: v }));
    const s = summarize(recs);
    const v2v = s.stages.find((x) => x.id === 'voice_to_voice')!;
    expect(v2v.p50).toBe(300);
    expect(v2v.p95).toBe(2000);
    expect(s.voiceToVoiceP95OverBudget).toBe(true);
    expect(s.stages.find((x) => x.id === 'llm_first_token')!.samples).toBe(0);
    const text = formatReport(recs);
    expect(text).toContain('Speech end to first audio out');
    expect(text).toMatch(/p95 budget 1100 ms: OVER/);
    expect(summarize([rec({ speech_end: 0, stt_final: 100, turn_decided: 100, tts_first_audio: 900 })]).stages.find((x) => x.id === 'voice_to_voice')!.overBudget).toBe(true);
  });

  it('reads records out of a mixed log and counts interruptions', () => {
    const line = JSON.stringify(rec({ speech_end: 1 }, true));
    const recs = parseRecords('{"level":30,"msg":"other"}\nnot json\n' + line + '\n');
    expect(recs).toHaveLength(1);
    expect(summarize(recs).bargeIns).toBe(1);
    expect(percentile([], 50)).toBeNull();
  });
});
