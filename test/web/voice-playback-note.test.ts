/* RR-226: a browser that cannot play the recorded voice says so instead of hiding the switch.
   web-src/js/live/voice.js is a plain browser script, so it runs here in a vm sandbox. */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const source = readFileSync(new URL('../../web-src/js/live/voice.js', import.meta.url), 'utf8');

async function toggle(o: { canPlay: string; simulator?: boolean; langs?: Record<string, unknown> }): Promise<string> {
  const langs = o.langs ?? { en: { mime: 'audio/ogg', clips: {} } };
  const ctx = vm.createContext({
    document: { addEventListener() {}, createElement: () => ({ canPlayType: () => o.canPlay }) },
    fetch: async () => ({ ok: true, json: async () => ({ langs }) }),
    localStorage: { getItem: () => null, setItem() {} },
    S: { ui: { tab: 'log' }, live: { simulator: o.simulator ?? true } },
    CONFIG: { agentVoiceName: 'Ria' },
    esc: (s: unknown) => String(s ?? ''),
    langName: (s: unknown) => String(s ?? ''),
  });
  vm.runInContext(source, ctx, { filename: 'voice.js' });
  await (vm.runInContext('RV.load()', ctx) as Promise<void>);
  return vm.runInContext('RV.toggleHtml("en")', ctx) as string;
}

describe('RR-226 playback note', () => {
  it('says plainly when this browser cannot play the recordings', async () => {
    const html = await toggle({ canPlay: '' });
    expect(html).toContain('This browser cannot play Ria\u2019s voice');
    expect(html).not.toContain('id="clSound"');
  });

  it('keeps the switch where the browser can play them', async () => {
    const html = await toggle({ canPlay: 'probably' });
    expect(html).toContain('id="clSound"');
    expect(html).not.toContain('cannot play');
  });

  it('says nothing on real calls or without a voice pack', async () => {
    expect(await toggle({ canPlay: '', simulator: false })).toBe('');
    expect(await toggle({ canPlay: '', langs: {} })).toBe('');
  });
});
