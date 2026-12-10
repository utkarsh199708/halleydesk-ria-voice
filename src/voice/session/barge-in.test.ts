/* Speaking over Ria on a browser call (offline speech): the page keeps recognising while its own voice says one of
   Ria's lines, and when the customer speaks over her it stops her voice, drops the lines it still had queued, says so
   on ria.voice ('stopped', with the key of the line it stopped) and sends the customer's words (ria.heard). The server
   treats the line as said up to there (the transcript says it was cut), says nothing more of that turn, and takes the
   words as the answer at once. A turn said in full (the opening with the AI and recording disclosure) goes on instead.
   FakeDialogue over the LiveKit carrier on a fake LiveKit, virtual clock. */
import { describe, expect, it } from 'vitest';
import type { CallReport } from '../../core/kernel.js';
import type { LineAudio, Voice } from '../contracts.js';
import { silence } from '../audio/index.js';
import { LIVEKIT_AUDIO, LiveKitCarrier } from '../livekit/carrier.js';
import { roomName, VOICE_TOPIC } from '../livekit/contracts.js';
import { FakeLiveKitSdk } from '../livekit/fake-sdk.js';
import { lineMessage } from '../livekit/line.js';
import { BrowserHeardStt } from '../offline/stt.js';
import { VirtualClock, type TimerId } from '../runtime/clock.js';
import { NativeVoiceRuntime, type VoiceEvent } from '../runtime/native.js';
import { speechClip } from '../telephony/loopback.js';
import { FakeDialogue, FakeNlu } from '../sim/fakes.js';
import { sampleInput } from '../sim/harness.js';

/** what the customer does once Ria has started the line `after`: speak over her (the page stops her), or answer */
interface Act {
  after: string;
  /** ms after the line started */
  ms: number;
  words: string;
  /** the page stops Ria's voice first (barge-in); false: the customer answers after she is done */
  stop?: boolean;
  /** the words reach the server before the 'stopped' message */
  wordsFirst?: boolean;
}

/** the page speaks each unvoiced line in 3.6 s (the server's estimate is 3 s) and reports every line */
async function bargeCall(o: { recorded?: string[]; acts: Act[]; lang?: string; listenMs?: number }) {
  const clock = new VirtualClock();
  const sdk = new FakeLiveKitSdk();
  const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'browser' }, sdk, clock });
  const recorded = o.recorded ?? [];
  const voice: Voice = {
    async lineAudio(line): Promise<LineAudio & { voiced: boolean }> {
      const rec = recorded.includes(line.key);
      return { audio: rec ? speechClip(3_000, LIVEKIT_AUDIO, 0.05) : silence(3_000, LIVEKIT_AUDIO), format: LIVEKIT_AUDIO, cached: false, chars: 0, voiced: rec };
    },
    prewarm: () => undefined, supports: () => true,
  };
  const stt = new BrowserHeardStt(carrier.heard, { clock });
  const sttCalls: number[] = [];
  const runtime = new NativeVoiceRuntime({
    carrier, voice, nlu: new FakeNlu(), clock, callerId: 'browser', maxConcurrentCalls: 1,
    stt: { name: stt.name, transcribe: (a, f, x) => { sttCalls.push(clock.now()); return stt.transcribe(a, f, x); } },
    createDialogue: (input) => new FakeDialogue({ lang: input.lang, langs: ['en', 'hi', 'hg'], ...(o.listenMs ? { listenMs: o.listenMs } : {}) }),
  });
  const reports: CallReport[] = [];
  runtime.onFinished(async (r) => { reports.push(r); });
  const room = roomName('C-BI');
  const events: { e: VoiceEvent; at: number }[] = [];
  const lines: { key: string; at: number; voiced: boolean }[] = [];
  /** what the page's voice said: each line from its start to its end, and whether it was stopped */
  const spoken: { key: string; line: string; from: number; to: number; stopped: boolean }[] = [];
  const wordsAt: number[] = [];
  const acts = [...o.acts];
  let feed: TimerId | null = null;

  /* ---- the page ---- */
  const queue: { key: string; line: string }[] = [];
  let now: { key: string; line: string; from: number; timer: TimerId } | null = null;
  const speakNext = (): void => {
    const next = queue.shift();
    if (!next) { now = null; return; }
    const from = clock.now();
    sdk.customerSends(room, { state: 'speaking', key: next.key, at: from }, VOICE_TOPIC);
    const timer = clock.setTimeout(() => {
      spoken.push({ ...next, from, to: clock.now(), stopped: false });
      sdk.customerSends(room, { state: 'done', key: next.key, at: clock.now() }, VOICE_TOPIC);
      speakNext();
    }, 3_600);
    now = { ...next, from, timer };
  };
  /** the customer speaks over Ria: the page cancels its voice and its queue */
  const stopVoice = (): void => {
    if (!now) return;
    clock.clearTimeout(now.timer);
    spoken.push({ key: now.key, line: now.line, from: now.from, to: clock.now(), stopped: true });
    sdk.customerSends(room, { state: 'stopped', key: now.key, at: clock.now() }, VOICE_TOPIC);
    queue.splice(0);
    now = null;
  };
  let seen = 0;
  runtime.onEvent((e) => {
    events.push({ e, at: clock.now() });
    if (e.type === 'line') {
      const d = e.data as { text: string; lang: string; voiced?: boolean; key: string };
      lines.push({ key: d.key, at: clock.now(), voiced: d.voiced !== false });
      carrier.sendLine(e.callId, lineMessage({ text: d.text, lang: d.lang, ...(typeof d.voiced === 'boolean' ? { voiced: d.voiced } : {}) }));
      const sent = sdk.rooms.get(room)?.sent ?? [];
      for (; seen < sent.length; seen++) {
        const m = JSON.parse(sent[seen].text) as { voiced?: boolean; key: string };
        if (m.voiced === false) { queue.push({ key: m.key, line: d.key }); if (!now) speakNext(); }
      }
      const act = acts[0];
      if (act && act.after === d.key) {
        acts.shift();
        clock.setTimeout(() => {
          const send = (): void => { wordsAt.push(clock.now()); sdk.customerSends(room, { text: act.words, source: 'speech' }); };
          if (act.stop === false) { send(); return; }
          if (act.wordsFirst) { send(); stopVoice(); } else { stopVoice(); send(); }
        }, act.ms);
      }
    }
    if (e.type === 'ringing') {
      void carrier.joinFor('C-BI').then(() => {
        sdk.customerJoins(room);
        sdk.customerPublishes(room);
        const tick = (): void => { sdk.customerAudio(room, new Int16Array(320)); feed = clock.setTimeout(tick, 20); };
        tick();
      });
    }
    if (e.type === 'ended' && feed !== null) clock.clearTimeout(feed);
  });
  await runtime.start({ callId: 'C-BI', policyNo: 'P1', to: '', input: sampleInput('P1', o.lang ?? 'en') });
  await clock.run(() => reports.length === 1, 10 * 60_000);
  const r = reports[0];
  const at = (key: string): number => lines.find((l) => l.key === key)!.at;
  const said = r.transcript.filter((t) => t.t === 'line' && t.who === 'agent').map((t) => t.key);
  const notes = r.transcript.filter((t) => t.t === 'note').map((t) => t.text);
  return { r, lines, keys: lines.map((l) => l.key), said, notes, spoken, wordsAt, sttCalls, at, events };
}

describe('speaking over a line the browser says (barge-in)', () => {
  it('the page stops her: the line is cut, the rest of the turn is not said, the words are the answer at once', async () => {
    const c = await bargeCall({
      acts: [
        { after: 'open2', ms: 4_000, words: 'yes', stop: false },
        { after: 'offer1', ms: 1_000, words: 'renew' },
        { after: 'renew1', ms: 4_000, words: 'whatsapp', stop: false },
      ],
    });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    // offer1 and offer2 were handed to the page together; the page said offer1 for a second and dropped offer2
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    const offer = c.spoken.filter((s) => s.line === 'offer1' || s.line === 'offer2');
    expect(offer).toEqual([expect.objectContaining({ line: 'offer1', stopped: true })]);
    expect(offer[0].to - offer[0].from).toBe(1_000);
    // the transcript: offer1 cut, offer2 never said
    expect(c.said).toEqual(['open1', 'open2', 'offer1', 'renew1', 'linkDone']);
    expect(c.notes).toContain('The customer spoke over Ria, so the rest of this line was not said.');
    // the words are the answer the moment they arrive: Ria's reply goes out at once, not after the estimate of offer2
    expect(c.sttCalls[1]).toBe(c.wordsAt[1]);
    expect(c.at('renew1') - c.wordsAt[1]).toBeLessThanOrEqual(150);
    expect(c.r.transcript.filter((t) => t.who === 'cust').map((t) => t.text)).toEqual(['yes', 'renew', 'whatsapp']);
  });

  it('words that reach the server before the stop are the answer too, as soon as she is stopped', async () => {
    const c = await bargeCall({
      acts: [
        { after: 'open2', ms: 4_000, words: 'yes', stop: false },
        { after: 'offer2', ms: 4_000, words: 'renew', wordsFirst: true },
        { after: 'renew1', ms: 4_000, words: 'whatsapp', stop: false },
      ],
    });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.said).toEqual(['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    expect(c.at('renew1') - c.wordsAt[1]).toBeLessThanOrEqual(150);
    // offer2 was being said when the customer spoke (the page speaks offer1 first, 3.6 s)
    expect(c.spoken.find((s) => s.line === 'offer2')).toMatchObject({ stopped: true });
    expect(c.notes.filter((n) => /spoke over Ria/.test(n))).toHaveLength(1);
  });

  it('a recorded line after the one the customer stopped is not played', async () => {
    const c = await bargeCall({
      recorded: ['offer2'],
      acts: [
        { after: 'open2', ms: 4_000, words: 'yes', stop: false },
        { after: 'offer1', ms: 1_000, words: 'renew' },
        { after: 'renew1', ms: 4_000, words: 'whatsapp', stop: false },
      ],
    });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'renew1', 'linkDone']);
    expect(c.at('renew1') - c.wordsAt[1]).toBeLessThanOrEqual(150);
  });

  it('the opening is said in full: a cut opening line is said again once, then the rest, and the words wait for the end', async () => {
    const c = await bargeCall({
      acts: [
        { after: 'open1', ms: 1_000, words: 'yes' },
        { after: 'offer2', ms: 4_000, words: 'renew', stop: false },
        { after: 'renew1', ms: 4_000, words: 'whatsapp', stop: false },
      ],
    });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    // open1 (the AI disclosure) said again, open2 (the recording notice and identity question) handed over again
    expect(c.keys).toEqual(['open1', 'open2', 'open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    expect(c.spoken.filter((s) => s.line.startsWith('open')).map((s) => s.line + (s.stopped ? ' (stopped)' : ''))).toEqual(['open1 (stopped)', 'open1', 'open2']);
    expect(c.said).toEqual(['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    expect(c.notes).toContain('The customer spoke over Ria during this line, so she said it again.');
    // the answer is taken once the opening is over
    const open2 = c.spoken.find((s) => s.line === 'open2')!;
    expect(c.at('offer1')).toBeGreaterThanOrEqual(open2.to);
    expect(c.r.transcript.filter((t) => t.who === 'cust').map((t) => t.text)).toEqual(['yes', 'renew', 'whatsapp']);
  });

  it('a page that never stops her keeps the old behaviour: the line is said in full and the words wait', async () => {
    const c = await bargeCall({
      acts: [
        { after: 'open2', ms: 4_000, words: 'yes', stop: false },
        { after: 'offer1', ms: 1_000, words: 'renew', stop: false },
        { after: 'renew1', ms: 4_000, words: 'whatsapp', stop: false },
      ],
    });
    expect(c.r.result?.outcome).toBe('renewal_agreed');
    expect(c.said).toEqual(['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    expect(c.notes.some((n) => /spoke over Ria/.test(n))).toBe(false);
    const offer2 = c.spoken.find((s) => s.line === 'offer2')!;
    expect(c.at('renew1')).toBeGreaterThanOrEqual(offer2.to);
  });
});

describe('a language asked for over Ria', () => {
  it('the language event goes out the moment the words arrive, before any line in the new language', async () => {
    const c = await bargeCall({
      lang: 'hi',
      acts: [
        { after: 'open2', ms: 4_000, words: 'yes', stop: false },
        { after: 'offer1', ms: 1_000, words: 'switch to en' },
      ],
    });
    const lang = c.events.find((x) => x.e.type === 'state' && (x.e.data as { state: string }).state === 'language')!;
    expect(lang.e.data).toMatchObject({ lang: 'en', why: 'asked' });
    expect(lang.at).toBe(c.wordsAt[1]);
    const next = c.events.find((x) => x.e.type === 'line' && x.at >= c.wordsAt[1])!;
    expect(c.events.indexOf(lang)).toBeLessThan(c.events.indexOf(next));
    expect((next.e.data as { lang: string }).lang).toBe('en');
  });
});
