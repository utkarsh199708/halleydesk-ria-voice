/* The recorded voice pack: the simulator paces a played-out call by the length of each recording, and the demo
   settings that keep the sample accounts' passwords the same across a fresh start. */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { SpokenLine } from '../../src/core/kernel.js';
import { ConfigError, loadConfig } from '../../src/server/config.js';
import { recordedLineSeconds } from '../../src/server/wiring/recorded.js';
import { speakSec } from '../../src/voice/sim/simulated.js';

const line = (text: string, lang = 'en'): SpokenLine => ({ key: 'k', lang: lang as SpokenLine['lang'], text, speak: text, personal: false });
const problems = (env: Record<string, string>): string[] => {
  try { loadConfig(env); return []; } catch (e) { if (e instanceof ConfigError) return e.problems; throw e; }
};

describe('recorded voice pack', () => {
  it('gives the length of a recorded line, with a breath after it, and nothing for a line without a recording', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hd-voice-'));
    const index = join(dir, 'index.json');
    writeFileSync(index, JSON.stringify({ v: 1, langs: {
      en: { mime: 'audio/ogg', clips: { 'That is the registration ending 2291.': ['aa.ogg', 3200] } },
      ta: { mime: 'audio/ogg', clips: { 'வணக்கம்.': ['bb.ogg', 900] } },
    } }));
    const secs = recordedLineSeconds(index)!;
    expect(secs(line('That is the registration ending 2291.'))).toBe(3.6);
    expect(secs(line('வணக்கம்.', 'ta'))).toBe(1.3);
    expect(secs(line('That is the registration ending 2291.', 'ta'))).toBeUndefined(); // a recording belongs to its language
    expect(secs(line('A line nobody recorded.'))).toBeUndefined();
    expect(speakSec('A line nobody recorded.')).toBeGreaterThan(1); // the simulator's estimate still stands for it
  });

  it('is absent when there is no pack or the pack cannot be read', () => {
    const dir = mkdtempSync(join(tmpdir(), 'hd-voice-'));
    expect(recordedLineSeconds(join(dir, 'missing.json'))).toBeUndefined();
    writeFileSync(join(dir, 'bad.json'), '{ not json');
    expect(recordedLineSeconds(join(dir, 'bad.json'))).toBeUndefined();
    writeFileSync(join(dir, 'empty.json'), JSON.stringify({ v: 1, langs: {} }));
    expect(recordedLineSeconds(join(dir, 'empty.json'))).toBeUndefined();
  });
});

describe('demo passwords that stay', () => {
  it('are taken in demo mode only', () => {
    const c = loadConfig({ DEMO: 'true', DEMO_TEAM_PASSWORD: 'a long enough password', DEMO_KEEP_PASSWORDS: 'true' });
    expect(c.demoTeamPassword).toBe('a long enough password');
    expect(c.demoKeepPasswords).toBe(true);
    expect(loadConfig({ DEMO: 'true' }).demoTeamPassword).toBeUndefined();
    expect(problems({ DEMO: 'true', DEMO_TEAM_PASSWORD: 'short' }).join(' ')).toMatch(/DEMO_TEAM_PASSWORD must be at least 10/);
    const key = Buffer.alloc(32, 7).toString('base64');
    const off = problems({ DATA_KEY: key, DEMO_TEAM_PASSWORD: 'a long enough password', DEMO_KEEP_PASSWORDS: 'true' }).join(' ');
    expect(off).toMatch(/DEMO_TEAM_PASSWORD is only used with DEMO=true/);
    expect(off).toMatch(/DEMO_KEEP_PASSWORDS is only used with DEMO=true/);
  });
});
