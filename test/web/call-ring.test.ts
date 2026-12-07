/* RR-222: a call that arrives (the schedule, another screen) waits on an incoming
   card until it is accepted or declined, and is never auto-opened.

   web-src/js/call.js is a plain browser script, so this test runs it in a vm sandbox
   with the globals it touches stubbed, then drives the same functions the live
   events and the card buttons call. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../web-src/js/call.js', import.meta.url), 'utf8');

function screen() {
  const apiCalls: { method: string; url: string; body?: unknown }[] = [];
  const sandbox: Record<string, unknown> = {
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    $: () => null,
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
  return { run, apiCalls };
}

describe('RR-222 incoming calls', () => {
  it('a call that arrives ringing waits on the card instead of opening', () => {
    const { run } = screen();
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ringing",data:{}})');
    expect(run('lcInvited().map(c=>c.id)')).toEqual(['C1']);
    expect(run('LC.sel')).toBeNull();
    const html = run('lcInviteHtml()') as string;
    expect(html).toContain('Incoming call');
    expect(html).toContain('Accept');
    expect(html).toContain('Decline');
    expect(html).toContain('data-invite-accept="C1"');
  });

  it('accept watches the call; it is no longer incoming', () => {
    const { run } = screen();
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ringing",data:{}})');
    run('lcAccept("C1")');
    expect(run('lcInvited()')).toEqual([]);
    expect(run('LC.sel')).toBe('C1');
  });

  it('decline drops it from the screen and stops it while it still rings', async () => {
    const { run, apiCalls } = screen();
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ringing",data:{}})');
    run('lcDecline("C1")');
    await new Promise((r) => setTimeout(r, 10));
    expect(run('lcInvited()')).toEqual([]);
    expect(run('LC.calls.C1.declined')).toBe(true);
    expect(apiCalls.some((c) => c.url === '/api/live/stop')).toBe(true);
  });

  it('a call this screen started is watched at once, never incoming', () => {
    const { run } = screen();
    run('liveCallEvent({callId:"C2",policyNo:"P2",event:"ringing",data:{}})');
    run('LC.calls.C2.mine = true; LC.calls.C2.accepted = true;');
    // the next ring update auto-opens it, like lcStart's own call
    run('liveCallEvent({callId:"C2",policyNo:"P2",event:"ringing",data:{}})');
    expect(run('lcInvited()')).toEqual([]);
    expect(run('LC.sel')).toBe('C2');
  });

  it('accepting an unknown or ended call does nothing', () => {
    const { run } = screen();
    run('lcAccept("NOPE")');
    expect(run('LC.sel')).toBeNull();
  });
});
