/* The microphone the page asks for on a LiveKit call (web-src/js/live/livekit.js, lkMicOptions): echo cancellation,
   noise suppression and level control always, the browser's voice isolation only where the browser says it knows
   it (navigator.mediaDevices.getSupportedConstraints().voiceIsolation), and the microphone chosen on the call screen
   (voice.js) when there is one. The page script runs in a vm context, no browser. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const dir = join(__dirname, '..', '..', 'web-src', 'js', 'live');
const VH_SRC = readFileSync(join(dir, 'voice-human.js'), 'utf8');
const LK_SRC = readFileSync(join(dir, 'livekit.js'), 'utf8');

type MicOptions = Record<string, unknown>;

function micOptions(navigator: Record<string, unknown>, extra: Record<string, unknown> = {}): MicOptions {
  const noop = function () { return ''; };
  const ctx = createContext({
    window: { addEventListener() { /* pagehide */ } }, navigator,
    document: { addEventListener() { /* clicks */ }, createElement() { return {}; } },
    localStorage: { getItem: () => null, setItem() { /* kept */ }, removeItem() { /* gone */ } },
    setTimeout, clearTimeout, setInterval, clearInterval, Date, TextEncoder, TextDecoder,
    liveStart: noop, liveHydrate: noop, liveMerge: noop, lcStart: noop, lcSummary: noop, liveCallEvent: noop,
    renderConnChip: noop, renderWindowChip: noop, lcIdle: noop, lcPaint: noop,
    displayText: (t: string) => t, langName: (c: string) => c, esc: (t: string) => t,
    LC: { calls: {}, sel: null, views: {} }, lcWave: noop,
    ...extra,
  });
  runInContext(VH_SRC + '\n' + LK_SRC + '\n;this.__mic = lkMicOptions;', ctx);
  // copied out of the vm context so toEqual compares plain objects
  return JSON.parse(JSON.stringify((ctx as unknown as { __mic: () => MicOptions }).__mic())) as MicOptions;
}

const BASE = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

describe('the microphone asked for on a LiveKit call', () => {
  it('voice isolation is asked for where the browser knows it, with the other three kept', () => {
    const o = micOptions({ userAgent: 'Chrome/131', mediaDevices: {
      getSupportedConstraints: () => ({ echoCancellation: true, noiseSuppression: true, autoGainControl: true, voiceIsolation: true }),
    } });
    expect(o).toEqual({ ...BASE, voiceIsolation: true });
  });

  it('a browser that does not list voice isolation is not asked for it', () => {
    const o = micOptions({ userAgent: 'Firefox/130', mediaDevices: {
      getSupportedConstraints: () => ({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }),
    } });
    expect(o).toEqual(BASE);
  });

  it('no getSupportedConstraints, no mediaDevices, or a throwing one: the usual three only', () => {
    expect(micOptions({ userAgent: 'Old', mediaDevices: {} })).toEqual(BASE);
    expect(micOptions({ userAgent: 'Old' })).toEqual(BASE);
    expect(micOptions({ userAgent: 'Odd', mediaDevices: { getSupportedConstraints: () => { throw new Error('no'); } } })).toEqual(BASE);
    expect(micOptions({ userAgent: 'Odd', mediaDevices: { getSupportedConstraints: () => ({ voiceIsolation: false }) } })).toEqual(BASE);
  });

  it('asks for the microphone chosen on the call screen as LiveKit asks for its default, so one unplugged since is not an error', () => {
    const chrome = { userAgent: 'Chrome/131', mediaDevices: { getSupportedConstraints: () => ({ echoCancellation: true }) } };
    expect(micOptions(chrome, { RV: { chosenMic: () => 'm1' } })).toEqual({ ...BASE, deviceId: { ideal: 'm1' } });
    expect(micOptions(chrome, { RV: { chosenMic: () => null } })).toEqual(BASE);
    expect(micOptions(chrome, { RV: {} })).toEqual(BASE);
  });

  it('the call start asks LiveKit for the microphone with these options', () => {
    expect(LK_SRC).toMatch(/createLocalAudioTrack\(lkMicOptions\(\)\)/);
  });
});
