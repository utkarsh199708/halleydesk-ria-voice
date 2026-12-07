/* RR-227 recording notice/replay and RR-229 text test mode on the Live call screen.

   web-src/js/call.js is a plain browser script, so this test runs it in a vm sandbox
   with the globals it touches stubbed, then drives the same functions the live
   events, the recording buttons and the typed-customer box use. */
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
  it('shows "may be recorded" on a live call and REC once Ria disclosed it', () => {
    const { run } = screen();
    expect(run('lcRecBadge(null)')).toBe('');
    expect(run('lcRecBadge({status:"ended",flags:{}})')).toBe('');
    const maybe = run('lcRecBadge({status:"connected",flags:{}})') as string;
    expect(maybe).toContain('Calls may be recorded');
    expect(maybe).not.toContain('REC</span>');
    const rec = run('lcRecBadge({status:"connected",flags:{rec:true}})') as string;
    expect(rec).toContain('REC');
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
});
