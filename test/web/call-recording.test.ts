/* RR-227 recording notice/replay and RR-229 text test mode on the Live call screen.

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
  const keydown = (e: unknown) => { for (const fn of listeners.keydown ?? []) fn(e as never); };
  return { run, click, button, keydown, apiCalls, input };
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

describe('RR-229 text test mode', () => {
  it('offers a typed-customer box beside the other customer replies', () => {
    const { run } = screen();
    const html = run('lcOtherReplies({expect:[]},"Ravi")') as string;
    expect(html).toContain('id="clSayText"');
    expect(html).toContain('data-qunclear');
    expect(html).toContain('type what Ravi says, instead of speaking');
  });

  it('sends the typed words as an unclear reply the server reads like speech', async () => {
    const { run, click, button, apiCalls, input } = screen();
    run('LC.sel = "C9"; LC.calls["C9"] = {id:"C9"};');
    input.value = 'tomorrow after six';
    click(button({ qunclear: '' }));
    await new Promise((r) => setTimeout(r, 10));
    const posts = apiCalls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({
      method: 'POST', url: '/api/live/reply',
      body: { callId: 'C9', action: 'unclear', text: 'tomorrow after six' },
    });
  });

  it('sends a bare unclear when the box is empty', async () => {
    const { run, click, button, apiCalls } = screen();
    run('LC.sel = "C9"; LC.calls["C9"] = {id:"C9"};');
    click(button({ qunclear: '' }));
    await new Promise((r) => setTimeout(r, 10));
    const posts = apiCalls.filter((c) => c.method === 'POST');
    expect(posts).toHaveLength(1);
    expect(posts[0]?.body).toEqual({ callId: 'C9', action: 'unclear' });
  });

  it('sends on Enter, but not on the Enter that finishes an input-method composition', () => {
    const { run, keydown } = screen();
    let clicks = 0;
    const target = { id: 'clSayText', tagName: 'INPUT' };
    const send = { disabled: false, click() { clicks++; } };
    (run('document') as { querySelector: () => unknown }).querySelector = () => send;
    keydown({ key: 'Enter', isComposing: true, target, preventDefault() {} });
    expect(clicks).toBe(0);
    keydown({ key: 'Enter', isComposing: false, target, preventDefault() {} });
    expect(clicks).toBe(1);
  });
});
