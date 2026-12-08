/* RR-222: a call that arrives (the schedule, another screen) waits on an incoming
   card until it is accepted or declined, and is never auto-opened.

   web-src/js/call.js is a plain browser script, so this test runs it in a vm sandbox
   with the globals it touches stubbed, then drives the same functions the live
   events and the card buttons call. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../web-src/js/call.js', import.meta.url), 'utf8');

function screen(opts: { tab?: string; stopFails?: boolean; simulator?: boolean } = {}) {
  const apiCalls: { method: string; url: string; body?: unknown }[] = [];
  const toasts: string[] = [];
  const invite: { innerHTML: string; lcDrawn?: string } = { innerHTML: '' }; // stands in for #lcInvite
  const live = { inflight: {} as Record<string, boolean> };
  const sandbox: Record<string, unknown> = {
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    $: (sel: string) => (sel === '#lcInvite' ? invite : null),
    renderLiveDot() {},
    LIVE: live,
    toast: (t: string) => { toasts.push(t); },
    $$: () => [],
    getPolicy: () => null,
    esc: (s: unknown) => String(s ?? ''),
    S: { ui: { tab: opts.tab ?? 'log' }, live: { simulator: opts.simulator ?? true, calls: [] } },
    RV: { stop() {}, sync() {}, setOn() {}, state: { on: true }, available: () => false },
    CONFIG: { agentVoiceName: 'Ria' },
    liveSyncSoon() {},
    api: async (method: string, url: string, body?: unknown) => {
      apiCalls.push({ method, url, body });
      if (opts.stopFails) throw new Error('offline');
      return {};
    },
    liveShowError() {},
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(source, ctx, { filename: 'call.js' });
  const run = (code: string): unknown => vm.runInContext(code, ctx);
  return { run, apiCalls, toasts, invite, live };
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

  it('draws the card as the call arrives on the open screen, and removes it when the call ends', () => {
    const { run, invite } = screen({ tab: 'call' });
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ringing",data:{}})');
    expect(invite.innerHTML).toContain('data-invite-accept="C1"');
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ended",data:{}})');
    expect(invite.innerHTML).toBe('');
  });

  it('a call reported while this screen is still asking for it is not incoming', () => {
    const { run, live } = screen();
    live.inflight['calls.start:{"policyNo":"P1","lang":"en"}'] = true;
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ringing",data:{}})');
    expect(run('lcInvited()')).toEqual([]);
  });

  it('brings the card back when a declined call could not be stopped', async () => {
    const { run, toasts } = screen({ stopFails: true });
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ringing",data:{}})');
    await run('lcDecline("C1")');
    expect(run('lcInvited().map(c=>c.id)')).toEqual(['C1']);
    expect(toasts).toHaveLength(1);
  });

  it('a real carrier call gets no card, opens as before, and cannot be declined', async () => {
    const { run, apiCalls } = screen({ simulator: false });
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ringing",data:{}})');
    expect(run('lcInvited()')).toEqual([]);
    expect(run('lcInviteHtml()')).toBe('');
    expect(run('LC.sel')).toBe('C1');
    await run('lcDecline("C1")');
    expect(apiCalls).toEqual([]);
  });

  it('counts a server that does not say it simulates as real', async () => {
    const { run, apiCalls } = screen();
    run('delete S.live');
    run('liveCallEvent({callId:"C1",policyNo:"P1",event:"ringing",data:{}})');
    expect(run('lcInvited()')).toEqual([]);
    await run('lcDecline("C1")');
    expect(apiCalls).toEqual([]);
  });

  it('accepting an unknown or ended call does nothing', () => {
    const { run } = screen();
    run('lcAccept("NOPE")');
    expect(run('LC.sel')).toBeNull();
  });
});
