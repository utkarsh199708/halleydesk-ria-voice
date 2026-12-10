/* The five HD_EVENTS settings, read by src/server/config.ts. Every value here is throwaway. */
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadConfigWithNotes } from '../../src/server/config.js';

const DATA_KEY = Buffer.alloc(32, 7).toString('base64');
const ON = {
  DATA_KEY,
  HD_EVENTS: 'on',
  HD_EVENTS_URL: 'https://collector.halleydesk.example',
  HD_EVENTS_KEY: 'throwaway-collector-credential-for-tests-0001',
  HD_EVENTS_TENANT: 'demo-motors',
  HD_EVENTS_HASH_SECRET: 'throwaway-hash-secret-for-tests-only-0002',
};
const problems = (env: Record<string, string>): string[] => {
  try { loadConfig(env); return []; } catch (e) { if (e instanceof ConfigError) return e.problems; throw e; }
};
const without = (name: keyof typeof ON): Record<string, string> => { const e: Record<string, string> = { ...ON }; delete e[name]; return e; };

describe('HD_EVENTS', () => {
  it('is off by default, and off does not look at the other four settings', () => {
    expect(loadConfig({ DATA_KEY }).hdEvents).toBeUndefined();
    expect(loadConfig({ DATA_KEY, HD_EVENTS: 'off' }).hdEvents).toBeUndefined();
    // leftovers of another deployment do not stop the start and are not used
    const c = loadConfigWithNotes({ DATA_KEY, HD_EVENTS: 'off', HD_EVENTS_URL: 'not a url', HD_EVENTS_KEY: 'short', HD_EVENTS_TENANT: 'Not A Tenant', HD_EVENTS_HASH_SECRET: 'x' });
    expect(c.config.hdEvents).toBeUndefined();
    expect(c.notes.join(' ')).not.toMatch(/Outcome events/);
    expect('hdEvents' in loadConfig({ DATA_KEY })).toBe(false);
  });

  it('accepts only off and on', () => {
    expect(problems({ ...ON, HD_EVENTS: 'yes' })).toEqual(['HD_EVENTS must be one of: off, on']);
  });

  it('on with every setting right gives the settings and says so at start-up', () => {
    const { config, notes } = loadConfigWithNotes(ON);
    expect(config.hdEvents).toEqual({ url: 'https://collector.halleydesk.example', key: ON.HD_EVENTS_KEY, tenant: 'demo-motors', hashSecret: ON.HD_EVENTS_HASH_SECRET });
    expect(notes.some((n) => n.startsWith('Outcome events are on (HD_EVENTS=on)'))).toBe(true);
    for (const n of notes) { expect(n).not.toContain(ON.HD_EVENTS_KEY); expect(n).not.toContain(ON.HD_EVENTS_HASH_SECRET); }
    // a trailing slash and a path are kept tidy: events go to <address>/v1/events
    expect(loadConfig({ ...ON, HD_EVENTS_URL: 'https://collector.halleydesk.example/in/' }).hdEvents!.url).toBe('https://collector.halleydesk.example/in');
  });

  it('on refuses to start without each setting, naming it', () => {
    expect(problems({ DATA_KEY, HD_EVENTS: 'on' }).map((p) => p.split(' ')[0])).toEqual(['HD_EVENTS_URL', 'HD_EVENTS_KEY', 'HD_EVENTS_TENANT', 'HD_EVENTS_HASH_SECRET']);
    for (const name of ['HD_EVENTS_URL', 'HD_EVENTS_KEY', 'HD_EVENTS_TENANT', 'HD_EVENTS_HASH_SECRET'] as const) {
      const p = problems(without(name));
      expect(p).toHaveLength(1);
      expect(p[0]).toMatch(new RegExp('^' + name + ' is required when HD_EVENTS=on'));
    }
  });

  it('on refuses a wrong setting, naming it and never printing its value', () => {
    const wrong: [keyof typeof ON, string, RegExp][] = [
      ['HD_EVENTS_URL', 'collector.halleydesk.example', /^HD_EVENTS_URL must be a full web address starting with https:\/\/$/],
      ['HD_EVENTS_URL', 'ftp://collector.halleydesk.example', /^HD_EVENTS_URL must be a full web address/],
      ['HD_EVENTS_URL', 'http://collector.halleydesk.example', /^HD_EVENTS_URL must start with https:\/\/ \(http is accepted only for localhost\)$/],
      ['HD_EVENTS_URL', 'https://someone:throwaway-word@collector.halleydesk.example', /^HD_EVENTS_URL must not carry a user name or password/],
      ['HD_EVENTS_URL', 'https://collector.halleydesk.example/?token=throwaway-word', /^HD_EVENTS_URL must be the address of the collector only/],
      ['HD_EVENTS_KEY', 'only-twenty-nine-characters-x', /^HD_EVENTS_KEY must be at least 32 characters$/],
      ['HD_EVENTS_TENANT', 'Demo Motors', /^HD_EVENTS_TENANT must be 2 to 63 lower-case letters, digits or hyphens/],
      ['HD_EVENTS_TENANT', '-demo-motors', /^HD_EVENTS_TENANT must be/],
      ['HD_EVENTS_TENANT', '7', /^HD_EVENTS_TENANT must be/],
      ['HD_EVENTS_HASH_SECRET', 'too-short-to-hide-anything', /^HD_EVENTS_HASH_SECRET must be at least 32 characters$/],
      ['HD_EVENTS_HASH_SECRET', ON.HD_EVENTS_KEY, /^HD_EVENTS_HASH_SECRET must not be the same as HD_EVENTS_KEY$/],
    ];
    for (const [name, value, message] of wrong) {
      const p = problems({ ...ON, [name]: value });
      expect(p).toHaveLength(1);
      expect(p[0]).toMatch(message);
      expect(p[0]).not.toContain(value);
      expect(p[0]).not.toContain('throwaway');
    }
    // the error a person reads at start-up carries the same lines and no value either
    try { loadConfig({ ...ON, HD_EVENTS_KEY: 'only-twenty-nine-characters-x', HD_EVENTS_HASH_SECRET: 'too-short-to-hide-anything' }); expect.unreachable(); } catch (e) {
      const text = (e as Error).message + ' ' + (e as ConfigError).problems.join(' ');
      expect(text).toContain('HD_EVENTS_KEY');
      expect(text).toContain('HD_EVENTS_HASH_SECRET');
      expect(text).not.toContain('only-twenty-nine');
      expect(text).not.toContain('too-short-to-hide');
    }
  });

  it('accepts http only for a collector on this machine', () => {
    for (const url of ['http://localhost:8787', 'http://127.0.0.1:8787', 'http://[::1]:8787']) expect(loadConfig({ ...ON, HD_EVENTS_URL: url }).hdEvents!.url).toBe(url);
    expect(problems({ ...ON, HD_EVENTS_URL: 'http://localhost.halleydesk.example' })).toHaveLength(1);
  });
});
