import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadConfigWithNotes } from '../../src/server/config.js';

const KEY = Buffer.alloc(32, 7).toString('base64');
const LK = { LIVEKIT_URL: 'ws://127.0.0.1:7880', LIVEKIT_API_KEY: 'devkey', LIVEKIT_API_SECRET: 'secret' };
const problems = (env: Record<string, string>) => {
  try { loadConfig(env); return []; } catch (e) { if (e instanceof ConfigError) return e.problems; throw e; }
};

describe('configuration for calls over LiveKit', () => {
  it('runs a browser demo with no key and no caller id, in demo mode', () => {
    const { config, notes } = loadConfigWithNotes({ DATA_KEY: KEY, DEMO: 'true', VOICE_MODE: 'native', CARRIER: 'livekit', SPEECH: 'offline', ...LK });
    expect(config.voice).toMatchObject({ mode: 'native', carrier: 'livekit', speech: 'offline',
      livekit: { url: 'ws://127.0.0.1:7880', publicUrl: 'ws://127.0.0.1:7880', mode: 'browser', apiKey: 'devkey', apiSecret: 'secret' } });
    expect(notes.some((n) => n.includes('nobody is dialled'))).toBe(true);
    expect(notes.some((n) => n.startsWith('Speech is offline'))).toBe(true);
  });

  it('refuses browser calls outside demo mode, where a staff browser would answer as a real customer', () => {
    for (const mode of [{}, { LIVEKIT_MODE: 'browser' }] as Record<string, string>[]) {
      const p = problems({ DATA_KEY: KEY, VOICE_MODE: 'native', CARRIER: 'livekit', SPEECH: 'offline', ...LK, ...mode });
      expect(p).toHaveLength(1);
      expect(p[0]).toMatch(/^LIVEKIT_MODE=browser \(the default with CARRIER=livekit\) needs DEMO=true: .*real call outcome.*Set DEMO=true for a browser demo, or LIVEKIT_MODE=sip for phone calls\.$/);
    }
    // phone calls over LiveKit are real calls and need no demo mode
    expect(problems({ DATA_KEY: KEY, VOICE_MODE: 'native', CARRIER: 'livekit', LIVEKIT_MODE: 'sip', SARVAM_API_KEY: 'k', CALLER_ID: '+911600123456', LIVEKIT_SIP_TRUNK_ID: 'ST_1', ...LK })).toEqual([]);
    // and the simulator never reads the LiveKit mode
    expect(problems({ DATA_KEY: KEY, CARRIER: 'livekit', ...LK })).toEqual([]);
  });

  it('uses a separate public address for browsers when given', () => {
    const c = loadConfig({ DATA_KEY: KEY, DEMO: 'true', VOICE_MODE: 'native', CARRIER: 'livekit', SARVAM_API_KEY: 'k', ...LK, LIVEKIT_PUBLIC_URL: 'wss://lk.example.in' });
    expect(c.voice.livekit?.publicUrl).toBe('wss://lk.example.in');
    expect(c.voice.speech).toBe('sarvam');
  });

  it('names every missing LiveKit setting', () => {
    const p = problems({ DATA_KEY: KEY, DEMO: 'true', VOICE_MODE: 'native', CARRIER: 'livekit', SARVAM_API_KEY: 'k' });
    expect(p.filter((x) => x.startsWith('LIVEKIT_'))).toHaveLength(3);
  });

  it('needs a caller id and a trunk for phone calls, and refuses demo mode for them', () => {
    const p = problems({ DATA_KEY: KEY, DEMO: 'true', VOICE_MODE: 'native', CARRIER: 'livekit', LIVEKIT_MODE: 'sip', SARVAM_API_KEY: 'k', ...LK });
    expect(p.some((x) => x.startsWith('VOICE_MODE=native cannot be used with DEMO=true'))).toBe(true);
    expect(p.some((x) => x.startsWith('CALLER_ID is required'))).toBe(true);
    expect(p.some((x) => x.startsWith('LIVEKIT_SIP_TRUNK_ID is required'))).toBe(true);
  });

  it('refuses offline speech on the phone, and a speech key is needed otherwise', () => {
    expect(problems({ DATA_KEY: KEY, VOICE_MODE: 'native', CARRIER: 'livekit', LIVEKIT_MODE: 'sip', SPEECH: 'offline', CALLER_ID: '+911600123456', LIVEKIT_SIP_TRUNK_ID: 'ST_1', ...LK })
      .some((x) => x.startsWith('SPEECH=offline works only with'))).toBe(true);
    expect(problems({ DATA_KEY: KEY, DEMO: 'true', VOICE_MODE: 'native', CARRIER: 'livekit', ...LK }).some((x) => x.startsWith('SARVAM_API_KEY is required'))).toBe(true);
  });

  it('checks the address form', () => {
    expect(problems({ DATA_KEY: KEY, DEMO: 'true', VOICE_MODE: 'native', CARRIER: 'livekit', SPEECH: 'offline', ...LK, LIVEKIT_URL: 'localhost:7880' }))
      .toContain('LIVEKIT_URL must start with ws://, wss://, http:// or https://');
  });

  it('reaches Sarvam at its own address unless SARVAM_BASE_URL says otherwise (https, or http on this computer only)', () => {
    const base = { DATA_KEY: KEY, DEMO: 'true', VOICE_MODE: 'native', CARRIER: 'livekit', SARVAM_API_KEY: 'k', ...LK };
    const plain = loadConfigWithNotes(base);
    expect(plain.config.voice.sarvamBaseUrl).toBeUndefined();
    expect(plain.notes.some((n) => n.includes('SARVAM_BASE_URL'))).toBe(false);
    const local = loadConfigWithNotes({ ...base, SARVAM_BASE_URL: 'http://127.0.0.1:9911/' });
    expect(local.config.voice.sarvamBaseUrl).toBe('http://127.0.0.1:9911');
    expect(local.notes).toContain('Sarvam speech and voice requests go to http://127.0.0.1:9911/ instead of Sarvam\'s own address (SARVAM_BASE_URL).');
    expect(loadConfig({ ...base, SARVAM_BASE_URL: 'https://sarvam-proxy.example.in' }).voice.sarvamBaseUrl).toBe('https://sarvam-proxy.example.in');
    expect(problems({ ...base, SARVAM_BASE_URL: 'http://sarvam-proxy.example.in' })).toEqual([expect.stringMatching(/^SARVAM_BASE_URL must start with https:\/\/ .*only for localhost$/)]);
    for (const bad of ['api.sarvam.ai', 'ftp://x.example.in', 'https://u:p@x.example.in', 'https://x.example.in/?key=1']) {
      expect(problems({ ...base, SARVAM_BASE_URL: bad })).toEqual([expect.stringMatching(/^SARVAM_BASE_URL must be a web address/)]);
    }
  });
});
