/* RR-311 call controls and RR-312 agent state, RR-225 mute button: web-src/js/live/controls.js with call.js,
   run in a vm sandbox with the browser globals stubbed. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (p: string) => readFileSync(new URL('../../web-src/js/' + p, import.meta.url), 'utf8');

function screen() {
  const posts: { method: string; path: string; body: unknown }[] = [];
  let apiFails: Error | null = null;
  const sandbox: Record<string, unknown> = {
    document: { addEventListener() {} },
    window: { addEventListener() {} },
    navigator: {},
    $$: () => [],
    $: () => null,
    esc: (s: unknown) => String(s),
    mmss: (n: number) => Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0'),
    CONFIG: {},
    S: { ui: { tab: 'log' } },
    getPolicy: (no: string) => ({ no, name: no, lang: 'en' }),
    api: async (method: string, path: string, body: unknown) => { posts.push({ method, path, body }); if (apiFails) throw apiFails; return { ok: true }; },
    liveShowError() {},
    renderLiveDot() {}, liveSyncSoon() {}, displayText: (t: string) => t, RV: { sync() {}, stop() {} },
    lcPaint() {},
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(read('call.js'), ctx, { filename: 'call.js' });
  vm.runInContext(read('live/controls.js'), ctx, { filename: 'controls.js' });
  const run = <T>(code: string) => vm.runInContext(code, ctx) as T;
  return { run, posts, failWith: (e: Error | null) => { apiFails = e; } };
}

const bar = (s: ReturnType<typeof screen>, status: string, o: Record<string, unknown> = {}) => {
  s.run(`LC.calls.A = Object.assign(lcCall('A', 'P1'), ${JSON.stringify({ status, answered: status === 'connected' ? Date.now() : 0, ...o })}); LC.sel = 'A'`);
  const active = status !== 'ended';
  return s.run<string>(`CC.barHtml(LC.calls.A, ${JSON.stringify({ active, connected: status === 'connected', simulated: !!o.sim, startOff: false })})`);
};
const disabled = (html: string, attr: string) => new RegExp('<button[^>]*' + attr + '[^>]*disabled').test(html);

describe('RR-311 call controls', () => {
  it('Start, Mute and End enable and disable before, during and after a call', () => {
    const s = screen();
    // before: nothing in progress
    const idle = s.run<string>(`CC.barHtml(null, { active: false, connected: false, simulated: false, startOff: false })`);
    expect(disabled(idle, 'data-clstart')).toBe(false);
    expect(disabled(idle, 'data-clmute')).toBe(true);
    expect(disabled(idle, 'data-clend')).toBe(true);
    // ringing: End works, Mute waits for the connection
    const ringing = bar(s, 'ringing');
    expect([disabled(ringing, 'data-clstart'), disabled(ringing, 'data-clmute'), disabled(ringing, 'data-clend')]).toEqual([true, true, false]);
    // connected
    const on = bar(s, 'connected');
    expect([disabled(on, 'data-clstart'), disabled(on, 'data-clmute'), disabled(on, 'data-clend')]).toEqual([true, false, false]);
    // after
    const done = bar(s, 'ended');
    expect([disabled(done, 'data-clstart'), disabled(done, 'data-clmute'), disabled(done, 'data-clend')]).toEqual([false, true, true]);
  });

  it('Start stays off when calling is blocked, and Mute is off in the simulator', () => {
    const s = screen();
    expect(disabled(s.run<string>(`CC.barHtml(null, { active: false, startOff: true })`), 'data-clstart')).toBe(true);
    expect(disabled(bar(s, 'connected', { sim: true }), 'data-clmute')).toBe(true);
  });

  it('the timer starts when the call connects and stops when it ends', () => {
    const s = screen();
    expect(s.run<string>(`lcTimer(lcCall('T', 'P1'))`)).toBe('0:00');
    s.run(`Object.assign(LC.calls.T, { status: 'connected', answered: Date.now() - 65000 })`);
    expect(s.run<string>(`lcTimer(LC.calls.T)`)).toBe('1:05');
    s.run(`Object.assign(LC.calls.T, { status: 'ended', endedAt: LC.calls.T.answered + 70000 })`);
    expect(s.run<string>(`lcTimer(LC.calls.T)`)).toBe('1:10');
  });

  it('the meter is flat when muted', () => {
    const s = screen();
    const html = bar(s, 'connected', { muted: true });
    expect(html).toContain('role="meter"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('>Unmute<');
  });

  it('Mute asks the server and flips; a refused mute leaves the button as it was', async () => {
    const s = screen();
    bar(s, 'connected');
    await s.run<Promise<void>>(`CC.toggleMute('A', null)`);
    expect(s.posts.at(-1)).toEqual({ method: 'POST', path: '/api/live/mute', body: { callId: 'A', muted: true } });
    expect(s.run<boolean>(`LC.calls.A.muted`)).toBe(true);
    await s.run<Promise<void>>(`CC.toggleMute('A', null)`);
    expect(s.run<boolean>(`LC.calls.A.muted`)).toBe(false);
    s.failWith(new Error('no live audio'));
    await s.run<Promise<void>>(`CC.toggleMute('A', null)`);
    expect(s.run<boolean>(`LC.calls.A.muted`)).toBe(false);
  });
});

describe('RR-312 agent state', () => {
  const ev = (s: ReturnType<typeof screen>, event: string, data: unknown = {}) => s.run(`liveCallEvent({ callId: 'A', policyNo: 'P1', event: ${JSON.stringify(event)}, data: ${JSON.stringify(data)} })`);
  const agent = (s: ReturnType<typeof screen>) => s.run<string>(`CC.agentOf(LC.calls.A)`);

  it('shows Listening, Thinking and Speaking as the server reports them', () => {
    const s = screen();
    ev(s, 'answered');
    ev(s, 'state', { state: 'speaking' }); expect(agent(s)).toBe('speaking');
    ev(s, 'state', { state: 'listening' }); expect(agent(s)).toBe('listening');
    ev(s, 'state', { state: 'thinking' }); expect(agent(s)).toBe('thinking');
    expect(s.run<string>(`CC.agentLabel('thinking')`)).toBe('Thinking');
  });

  it('a barge-in (the server goes from speaking to listening) shows Listening', () => {
    const s = screen();
    ev(s, 'answered'); ev(s, 'state', { state: 'speaking' }); ev(s, 'state', { state: 'listening' });
    expect(agent(s)).toBe('listening');
  });

  it('is never left on Thinking when the call ends or the session fails', () => {
    const s = screen();
    ev(s, 'answered'); ev(s, 'state', { state: 'thinking' });
    ev(s, 'state', { state: 'ending' });
    expect(agent(s)).toBe('');
    ev(s, 'state', { state: 'thinking' });
    ev(s, 'ended', { outcome: null });
    expect(agent(s)).toBe('');
  });

  it('shows Reconnecting while the link is down and the state again once it is back', () => {
    const s = screen();
    ev(s, 'answered'); ev(s, 'state', { state: 'listening' });
    ev(s, 'state', { state: 'reconnecting' }); expect(agent(s)).toBe('reconnecting');
    ev(s, 'state', { state: 'reconnected' }); expect(agent(s)).toBe('listening');
  });

  it('mute reported by the server shows on the button', () => {
    const s = screen();
    ev(s, 'answered'); ev(s, 'state', { state: 'mute', muted: true });
    expect(s.run<boolean>(`LC.calls.A.muted`)).toBe(true);
  });
});

describe('RR-224 End pressed twice', () => {
  it('asks the server once', async () => {
    const s = screen();
    bar(s, 'connected');
    await s.run<Promise<boolean>>(`lcStop('A', null)`);
    await s.run<Promise<boolean>>(`lcStop('A', null)`);
    expect(s.posts.filter((p) => p.path === '/api/live/stop')).toHaveLength(1);
  });
});
