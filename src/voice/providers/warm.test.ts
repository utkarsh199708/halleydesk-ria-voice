import { describe, expect, it } from 'vitest';
import { VirtualClock } from '../runtime/clock.js';
import type { VoiceLog } from '../runtime/log.js';
import { buildModelPrompt, MODEL_SYSTEM_PROMPT } from '../nlu/model.js';
import { loopbackRig } from '../sim/harness.js';
import { chatOk, scriptedFetch } from './fixtures.js';
import { OpenAiCompatibleChat } from './openai-compatible.js';
import { WarmPool, warmHttp, type Warmable } from './warm.js';

function part(name: string, opts: { fail?: boolean } = {}): Warmable & { opened: number } {
  const p = { name, opened: 0, async warm() { p.opened++; if (opts.fail) throw new Error('no route'); } };
  return p;
}

describe('warm provider connections', () => {
  it('opens each connection once before the first turn and logs it', async () => {
    const clock = new VirtualClock();
    const lines: object[] = [];
    const log: VoiceLog = { info: (o) => lines.push(o), warn: (o) => lines.push(o), error: (o) => lines.push(o) };
    const a = part('stt'); const b = part('llm'); const c = part('tts');
    const pool = new WarmPool({ parts: [a, b, c], clock, log });
    await pool.ensure('startup');
    await pool.ensure('call');
    expect([a.opened, b.opened, c.opened]).toEqual([1, 1, 1]);
    expect(lines.map((l) => (l as { provider: string }).provider)).toEqual(['stt', 'llm', 'tts']);
  });

  it('re-opens a connection that sat idle for ten minutes, before the next call', async () => {
    const clock = new VirtualClock();
    const a = part('stt');
    const pool = new WarmPool({ parts: [a], clock });
    await pool.ensure('startup');
    await clock.advance(10 * 60_000);
    await pool.ensure('call');
    expect(a.opened).toBe(2);
    pool.touch('stt');
    await clock.advance(60_000);
    await pool.ensure('call');
    expect(a.opened).toBe(2);
  });

  it('shares one warm-up between overlapping calls and survives a failing provider', async () => {
    const clock = new VirtualClock();
    const a = part('stt'); const bad = part('llm', { fail: true });
    const pool = new WarmPool({ parts: [a, bad], clock });
    await Promise.all([pool.ensure('call'), pool.ensure('call')]);
    expect(a.opened).toBe(1);
    await pool.ensure('call');
    expect(bad.opened).toBeGreaterThan(1); // a failed warm-up is tried again, not trusted
  });

  it('warms by a HEAD request that carries no call data', async () => {
    const { fetch, calls } = scriptedFetch([{ status: 404, body: '' }]);
    await warmHttp('https://api.example.in', fetch);
    expect(calls[0]!.init.method).toBe('HEAD');
    expect(calls[0]!.init.body).toBeUndefined();
  });

  it('is asked by the runtime when a call is dialled, while the phone rings', async () => {
    let asked = 0;
    const rig = loopbackRig({ script: { steps: [{ silence: true }], answerAfterMs: 3000 }, runtime: { warm: async () => { asked++; } } });
    await rig.call();
    expect(asked).toBe(1);
  });
});

describe('prompt caching', () => {
  it('keeps the fixed prompt as an identical prefix on every turn', () => {
    const opt = (id: string) => ({ id, label: id, hint: id, examples: [] });
    const a = buildModelPrompt({ heard: { text: 'yes', english: 'yes', audioSec: 1, ms: 1 }, options: [opt('yes')], lang: 'en', lastLineEnglish: 'x' });
    const b = buildModelPrompt({ heard: { text: 'no', english: 'no', audioSec: 1, ms: 1 }, options: [opt('no'), opt('yes')], lang: 'ta', lastLineEnglish: 'y' });
    expect(a.system).toBe(MODEL_SYSTEM_PROMPT);
    expect(b.system).toBe(a.system);
  });

  it('reports cached prompt tokens from the endpoint, and sends the cache key', async () => {
    const withCache = (cached: number) => ({ ...chatOk('ok'), usage: { prompt_tokens: 1500, prompt_tokens_details: { cached_tokens: cached } } });
    const { fetch, calls } = scriptedFetch([{ status: 200, body: withCache(0) }, { status: 200, body: withCache(1280) }, { status: 200, body: chatOk('ok') }]);
    const chat = new OpenAiCompatibleChat({ baseUrl: 'https://llm.example.in/v1', apiKey: 'k', model: 'm', fetch, promptCacheKey: 'ria-nlu-v1' });
    await chat.complete({ system: 's', user: 'u1', maxTokens: 10 });
    expect(chat.promptCacheStats().lastCachedTokens).toBe(0);
    await chat.complete({ system: 's', user: 'u2', maxTokens: 10 });
    expect(chat.promptCacheStats()).toMatchObject({ calls: 2, promptTokens: 3000, cachedTokens: 1280, lastCachedTokens: 1280 });
    await chat.complete({ system: 's', user: 'u3', maxTokens: 10 });
    expect(chat.promptCacheStats().lastCachedTokens).toBe(0); // an endpoint that reports nothing counts as no hit
    expect(JSON.parse(String(calls[0]!.init.body)).prompt_cache_key).toBe('ria-nlu-v1');
  });
});
