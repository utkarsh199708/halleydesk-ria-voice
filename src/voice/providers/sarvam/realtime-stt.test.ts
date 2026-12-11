import { afterEach, describe, expect, it } from 'vitest';
import { WebSocketServer, type WebSocket } from 'ws';
import type { AddressInfo } from 'node:net';
import { SarvamRealtimeSpeechStream, type SarvamRealtimeOptions } from './realtime-stt.js';

const format = { encoding: 'pcm16' as const, sampleRate: 16000 as const };
const open: Array<() => void> = [];
afterEach(() => { for (const close of open.splice(0)) close(); });

async function rig(o: Partial<SarvamRealtimeOptions> = {}) {
  const server = new WebSocketServer({ port: 0 });
  await new Promise<void>((r) => server.once('listening', () => r()));
  const sockets: WebSocket[] = [];
  const urls: URL[] = [];
  server.on('connection', (s, req) => { sockets.push(s); urls.push(new URL(req.url!, 'ws://x')); });
  const stream = new SarvamRealtimeSpeechStream({
    apiKey: 'test-key', baseUrl: 'http://127.0.0.1:' + (server.address() as AddressInfo).port, format, output: 'english', ...o,
  });
  open.push(() => { stream.close(); for (const s of sockets) s.terminate(); server.close(); });
  await stream.ready;
  const settle = () => new Promise((r) => setTimeout(r, 50));
  await settle();
  const send = async (...events: object[]) => { for (const e of events) sockets.at(-1)!.send(JSON.stringify(e)); await settle(); };
  return { stream, sockets, urls, send, settle };
}

describe('Sarvam realtime stream', () => {
  it('does not spin when audio arrives after the connection dropped', async () => {
    const { stream, sockets, settle } = await rig();
    sockets[0].terminate();
    await settle();
    stream.sendAudio(Buffer.alloc(6400)); // 200 ms: more than one wire chunk
    stream.flushAudio();
    expect(stream.audioSecSent).toBe(0);
  });

  it('joins an answer the provider split into two phrases, waiting for the open one', async () => {
    const { stream, send } = await rig();
    await send({ event: 'vad.speech_start' }, { event: 'transcript.final', utterance_idx: 0, text: 'my budget is' },
      { event: 'vad.speech_start' });
    const next = stream.nextFinal(2_000);
    await send({ event: 'transcript.final', utterance_idx: 1, text: 'ten thousand' });
    expect((await next)?.english).toBe('my budget is ten thousand');
  });

  it('forgets finals of a finished turn when told to', async () => {
    const { stream, send } = await rig();
    await send({ event: 'transcript.final', utterance_idx: 0, text: 'stale' });
    stream.discard();
    expect(await stream.nextFinal(20)).toBeNull();
  });

  it('asks the provider to detect the language when so configured', async () => {
    expect((await rig({ langHint: 'hi', detectLanguage: true })).urls[0].searchParams.get('language_code')).toBe('auto');
    expect((await rig({ langHint: 'hi' })).urls[0].searchParams.get('language_code')).toBe('hi-IN');
  });

  it('asks for codemix on a call with Hinglish and tells Hindi from Hinglish by the transcript', async () => {
    const { stream, urls, sockets, settle } = await rig({ langHint: 'hi', langs: ['en', 'hi', 'hg'], output: 'both' });
    const text = urls.find(u => u.searchParams.get('mode') !== 'translate')!;
    expect(text.searchParams.get('mode')).toBe('codemix');
    expect(text.searchParams.get('language_code')).toBe('hi-IN');
    const next = stream.nextFinal(2_000);
    const lane = (mode: string) => sockets[urls.findIndex(u => (u.searchParams.get('mode') === 'translate') === (mode === 'translate'))];
    lane('translate').send(JSON.stringify({ event: 'transcript.final', utterance_idx: 0, text: 'Yes, send the link.', language_code: 'hi-IN' }));
    lane('codemix').send(JSON.stringify({ event: 'transcript.final', utterance_idx: 0, text: 'हाँ please link send करो', language_code: 'hi-IN' }));
    await settle();
    expect(await next).toMatchObject({ lang: 'hg', text: 'हाँ please link send करो', english: 'Yes, send the link.' });
  });

  it('asks for translit on a Hindi call without Hinglish', async () => {
    const { urls } = await rig({ langHint: 'hi', langs: ['en', 'hi'], output: 'both' });
    expect(urls.map(u => u.searchParams.get('mode')).sort()).toEqual(['translate', 'translit']);
  });

  it('keeps the new connection when the replaced one fails late', async () => {
    const { stream, settle, send } = await rig();
    const gaps: number[] = [];
    stream.onGap((ms) => gaps.push(ms));
    stream.restart();
    stream.restart(); // closes a socket that is still connecting
    await stream.ready;
    await settle();
    expect(gaps).toEqual([]);
    await send({ event: 'transcript.final', utterance_idx: 0, text: 'yes' });
    expect((await stream.nextFinal(500))?.english).toBe('yes');
  });
});
