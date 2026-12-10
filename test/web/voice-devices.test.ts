/* RR-228 microphone and speaker picker and RR-230 capture settings.

   web-src/js/live/voice.js is a plain browser script, so this test runs it in a vm
   sandbox with the globals it touches stubbed, then drives the picker, the capture
   settings and the microphone check. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../web-src/js/live/voice.js', import.meta.url), 'utf8');

interface FakeTrack { stopped: boolean; stop(): void }
function fakeStream(settings: Record<string, boolean>): { tracks: FakeTrack[]; getAudioTracks(): { getSettings(): Record<string, boolean> }[]; getTracks(): FakeTrack[] } {
  const tracks: FakeTrack[] = [{ stopped: false, stop() { this.stopped = true; } }];
  return { tracks, getAudioTracks: () => [{ getSettings: () => settings }], getTracks: () => tracks };
}

function screen(o: { devices?: { deviceId: string; kind: string; label: string }[]; settings?: Record<string, boolean>; noMedia?: boolean } = {}) {
  const listeners: Record<string, ((e: never) => void)[]> = {};
  const store = new Map<string, string>();
  let devs = o.devices ?? [];
  let onDeviceChange: (() => void) | null = null;
  const mediaDevices: Record<string, unknown> = {
    enumerateDevices: async () => devs,
    addEventListener: (t: string, fn: () => void) => { if (t === 'devicechange') onDeviceChange = fn; },
  };
  let lastConstraints: unknown = null;
  let lastStream: { tracks: FakeTrack[] } | null = null;
  if (o.settings) {
    mediaDevices.getUserMedia = async (constraints: unknown) => {
      lastConstraints = constraints;
      lastStream = fakeStream(o.settings!);
      return lastStream;
    };
  }
  const sandbox: Record<string, unknown> = {
    document: { addEventListener(t: string, fn: (e: never) => void) { (listeners[t] ??= []).push(fn); } },
    fetch: async () => { throw new Error('no voice pack'); },
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => { store.set(k, v); },
      removeItem: (k: string) => { store.delete(k); },
    },
    navigator: o.noMedia ? {} : { mediaDevices },
    Audio: function () { return {}; },
    S: { ui: { tab: 'call' } },
    LC: { calls: {}, sel: null },
    CONFIG: { agentVoiceName: 'Ria' },
    esc: (s: unknown) => String(s ?? ''),
    langName: (s: unknown) => String(s ?? ''),
    lcPaint() {},
  };
  const ctx = vm.createContext(sandbox);
  vm.runInContext(source, ctx, { filename: 'voice.js' });
  const run = (code: string): unknown => vm.runInContext(code, ctx);
  const fire = (type: string, e: unknown) => { for (const fn of listeners[type] ?? []) fn(e as never); };
  const tick = () => new Promise((r) => setTimeout(r, 10));
  return {
    run, fire, tick, store,
    last: () => ({ constraints: lastConstraints, stream: lastStream }),
    reveal: (next: typeof devs) => { devs = next; },
    replug: async (next: typeof devs) => { devs = next; onDeviceChange?.(); await tick(); await tick(); },
  };
}

const DEVS = [
  { deviceId: 'm1', kind: 'audioinput', label: 'Desk microphone' },
  { deviceId: 's1', kind: 'audiooutput', label: 'Laptop speakers' },
];

describe('RR-228 microphone and speaker picker', () => {
  it('offers microphone and speaker choices with a microphone check', async () => {
    const { run, tick } = screen({ devices: DEVS });
    const first = run('RV.devicesHtml()') as string;
    expect(first).toContain('id="dvMic"');
    expect(first).toContain('id="dvSpk"');
    expect(first).toContain('data-dvtest');
    await tick();
    const html = run('RV.devicesHtml()') as string;
    expect(html).toContain('Desk microphone');
    expect(html).toContain('Laptop speakers');
  });

  it('keeps the chosen speaker and falls back when it is unplugged', async () => {
    const s = screen({ devices: DEVS });
    s.run('RV.devicesHtml()');
    await s.tick();
    s.fire('change', { target: { id: 'dvSpk', value: 's1' } });
    expect(s.store.get('hd.spk')).toBe('s1');
    expect(s.run('RV.devicesHtml()') as string).toContain('value="s1" selected');
    await s.replug([{ deviceId: 'm1', kind: 'audioinput', label: 'Desk microphone' }]);
    const html = s.run('RV.devicesHtml()') as string;
    expect(html).not.toContain('value="s1" selected');
    expect(html).toContain('unplugged');
    expect(s.store.get('hd.spk')).toBeUndefined();
  });

  it('keeps the saved choices while the browser still hides the device ids', async () => {
    const s = screen({ devices: [{ deviceId: '', kind: 'audioinput', label: '' }, { deviceId: '', kind: 'audiooutput', label: '' }] });
    s.store.set('hd.mic', 'm1');
    s.run('RV.devicesHtml()');
    s.fire('change', { target: { id: 'dvSpk', value: 's1' } });
    await s.tick();
    const html = s.run('RV.devicesHtml()') as string;
    expect(html).not.toContain('unplugged');
    expect(html).not.toContain('Microphone 1');
    expect(s.store.get('hd.spk')).toBe('s1');
  });

  it('lists the device names after the microphone check was allowed', async () => {
    const s = screen({ devices: [{ deviceId: '', kind: 'audioinput', label: '' }], settings: { echoCancellation: true } });
    s.run('RV.devicesHtml()');
    await s.tick();
    // allowing the microphone makes the browser reveal ids and names
    s.reveal(DEVS);
    const button = { disabled: false, isConnected: true };
    s.fire('click', { target: { closest: () => button } });
    await s.tick();
    expect(s.run('RV.devicesHtml()') as string).toContain('Desk microphone');
  });

  it('is on the Live call screen', () => {
    expect(readFileSync(new URL('../../web-src/js/call.js', import.meta.url), 'utf8')).toContain('RV.devicesHtml()');
  });

  it('gives the choices to a call taken in this browser: its voice follows the speaker, the call opens the microphone', async () => {
    const s = screen({ devices: DEVS });
    s.run('RV.devicesHtml()');
    await s.tick();
    expect(s.run('RV.chosenMic()')).toBeNull();
    s.run('var sinks = []; var callVoice = { setSinkId(id) { sinks.push(id); return Promise.resolve(); } }; RV.useSpeaker(callVoice); RV.useSpeaker(callVoice);');
    s.fire('change', { target: { id: 'dvSpk', value: 's1' } });
    s.fire('change', { target: { id: 'dvMic', value: 'm1' } });
    expect(s.run('RV.chosenMic()')).toBe('m1');
    // the speaker unplugged during the call: her voice goes back to the default speaker
    await s.replug([{ deviceId: 'm1', kind: 'audioinput', label: 'Desk microphone' }]);
    expect(JSON.parse(s.run('JSON.stringify(sinks)') as string)).toEqual(['', '', 's1', '']);
  });

  it('is what a call taken in this browser over LiveKit uses', () => {
    const lk = readFileSync(new URL('../../web-src/js/live/livekit.js', import.meta.url), 'utf8');
    expect(lk).toContain('RV.useSpeaker(audio)');
    expect(lk).toContain('RV.chosenMic()');
  });

  it('is absent where the browser has no device list', () => {
    const { run } = screen({ noMedia: true });
    expect(run('RV.devicesHtml()')).toBe('');
  });
});

describe('RR-230 capture settings', () => {
  it('asks for echo cancellation, noise suppression and auto gain on one channel', () => {
    const { run } = screen();
    expect(run('RV.captureConstraints()')).toEqual({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    });
    expect(run('RV.captureConstraints("m1")')).toEqual({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1, deviceId: { exact: 'm1' } },
    });
  });

  it('the microphone check reports which settings the browser applied and lets go', async () => {
    const s = screen({ settings: { echoCancellation: true, noiseSuppression: false, autoGainControl: true } });
    const r = (await s.run('RV.probeMic("m1")')) as { ok: boolean; applied: Record<string, boolean> };
    expect(r).toEqual({ ok: true, applied: { echoCancellation: true, noiseSuppression: false, autoGainControl: true } });
    expect(s.last().constraints).toMatchObject({ audio: { echoCancellation: true, deviceId: { exact: 'm1' } } });
    expect(s.last().stream!.tracks.every((t) => t.stopped)).toBe(true);
  });

  it('releases the microphone even when reading the settings fails', async () => {
    const s = screen({ settings: {} });
    s.run('var gum = navigator.mediaDevices.getUserMedia; var held; navigator.mediaDevices.getUserMedia = async (c) => { held = await gum(c); held.getAudioTracks = () => { throw new Error("gone"); }; return held; }');
    await expect(s.run('RV.probeMic()') as Promise<unknown>).rejects.toThrow('gone');
    expect(s.last().stream!.tracks.every((t) => t.stopped)).toBe(true);
  });
});
