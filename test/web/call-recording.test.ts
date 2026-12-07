/* RR-227 recording notice and replay on the Live call screen.

   web-src/js/call.js is a plain browser script, so this test runs it in a vm sandbox
   with the globals it touches stubbed, then drives the functions the live events
   and the recording buttons use. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../web-src/js/call.js', import.meta.url), 'utf8');

function screen() {
  const apiCalls: { method: string; url: string; body?: unknown }[] = [];
  const listeners: Record<string, ((e: never) => void)[]> = {};
  const input = { value: '' }; // stands in for the #clSayText box
  const sandbox: Record<string, unknown> = {
    document: {
      addEventListener(t: string, fn: (e: never) => void) { (listeners[t] ??= []).push(fn); },
      querySelector: () => null,
    },
    window: { addEventListener() {} },
    $: (sel: string) => (sel === '#clSayText' ? input : null),
    $$: () => [],
    getPolicy: () => null,
    esc: (s: unknown) => String(s ?? ''),
    S: { ui: { tab: 'log' } },
    RV: { stop() {}, sync() {}, setOn() {}, state: { on: true }, available: () => false },
    CONFIG: { agentVoiceName: 'Ria' },
    liveSyncSoon() {},
    api: async (method: string, url: string, body?: unknown) => { apiCalls.push({ method, url, body }); return {}; },
    liveShowError() {},
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(source, ctx, { filename: 'call.js' });
  const run = (code: string): unknown => vm.runInContext(code, ctx);
  const click = (e: unknown) => { for (const fn of listeners.click ?? []) fn(e as never); };
  const button = (dataset: Record<string, string>) => {
    const btn: Record<string, unknown> = { dataset, disabled: false };
    btn.closest = () => btn;
    return { target: btn };
  };
  return { run, click, button, apiCalls, input };
}

describe('RR-227 recording notice and replay', () => {
  it('shows the notice from dialling to the end of the call, only when the server records', () => {
    const { run } = screen();
    run('S.live = {recording: true}');
    for (const status of ['dialling', 'ringing', 'connected']) {
      expect(run(`lcRecBadge({status:"${status}",flags:{}})`)).toContain('This demo call is recorded');
    }
    expect(run('lcRecBadge(null)')).toBe('');
    expect(run('lcRecBadge({status:"ended",flags:{}})')).toBe('');
    run('S.live = {recording: false}');
    expect(run('lcRecBadge({status:"connected",flags:{rec:true}})')).toBe('');
  });

  it('offers Listen and Download only when the record kept a recording', () => {
    const { run } = screen();
    expect(run('lcRecSection(null)')).toBe('');
    expect(run('lcRecSection({id:"C1"})')).toBe('');
    const html = run('lcRecSection({id:"C1",recordingRef:"recordings/C1.wav"})') as string;
    expect(html).toContain('Call recording');
    expect(html).toContain('data-replay="C1"');
    expect(html).toContain('data-dlrec="C1"');
  });

  it('keeps the same player across a re-draw and releases it when another call is shown', () => {
    const { run } = screen();
    expect(run(`
      const log = [];
      var host = { dataset: { rec: 'C1' }, appendChild(el) { log.push(el.name); } };
      $ = () => host;
      URL = { revokeObjectURL(u) { log.push('revoked ' + u); } };
      lcRecAudio = { id: 'C1', url: 'blob:1', el: { name: 'player', pause() { log.push('paused'); } } };
      lcRecMount();
      host.dataset.rec = 'C2';
      lcRecMount();
      lcRecMount();
      log.join()
    `)).toBe('player,paused,revoked blob:1');
  });
});

describe('RR-227 recording header', () => {
  it('is wired into the call screen', () => {
    expect(source).toContain('+ lcRecBadge(c) +');
    expect(source).toContain('lcRecSection(rec) +');
    expect(source).toContain('lcRecMount();');
  });
});
