/* Speaking over a RECORDED line (LiveKit agents' interruption rules, copied into CallSession):
   - sound stops Ria only after 500 ms of speech (minBargeInMs; it was 300 ms), a recognised word at once;
   - a line of a turn said in full (the opening disclosure) is never stopped;
   - false interruption: when sound alone stopped her and no words came within 2 s (falseInterruptionMs), or what came
     had no words, she goes on with the cut line from where she stopped, after a short bridge ("Sorry, as I was
     saying…"), and says the rest of the turn, once per line, instead of going silent;
   - a line the BROWSER speaks that the page stopped (it stops her only for real words) is never resumed.
   Over the loopback carrier (telephony: the server's speech to text reads the sound) and over LiveKit (the customer's
   browser sends the words: words drive the turn), FakeDialogue, virtual clock. */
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
import { loopbackRig } from '../sim/harness.js';
import { FakeDialogue, FakeNlu } from '../sim/fakes.js';
import { sampleInput } from '../sim/harness.js';
import { SESSION_DEFAULTS } from './types.js';

const RESUMED_NOTE = 'A short backchannel or unclear sound was ignored while Ria resumed her line.';
/** a line she played herself and was stopped in: the transcript keeps the part said */
const CUT_NOTE = 'The customer spoke over Ria; the transcript keeps a word-prefix estimate from playback time because exact word alignment is unavailable.';

describe('the interruption settings', () => {
  it('500 ms of speech to stop her (was 300), 2 s to wait for words before she resumes', () => {
    expect(SESSION_DEFAULTS.bargeInMs).toBe(500);
    expect(SESSION_DEFAULTS.minBargeInMs).toBe(500);
    expect(SESSION_DEFAULTS.falseInterruptionMs).toBe(2_000);
  });
});

/* ---------- telephony: the server's speech to text reads the sound ---------- */

const notes = (r: CallReport): string[] => r.transcript.filter((t) => t.t === 'note').map((t) => t.text);
const agentKeys = (r: CallReport): (string | undefined)[] => r.transcript.filter((t) => t.t === 'line' && t.who === 'agent').map((t) => t.key);

describe('a recorded line on a phone call', () => {
  it('a 300 ms sound does not stop her any more (under 500 ms)', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: 800 }, { sayDuring: 300, afterMs: 500 }] },
      heard: [{ text: 'yes' }, { text: '' }],
    });
    const r = await rig.call();
    expect(rig.carrier.stats.get('CALL-1')?.clears).toBe(0);
    // offer1 and offer2 said once each, in full; the cough (no words) is no answer
    expect(rig.linesSaid().slice(0, 4)).toEqual(['open1', 'open2', 'offer1', 'offer2']);
    expect(rig.linesSaid().filter((k) => k === 'offer1')).toHaveLength(1);
    expect(notes(r).some((n) => /spoke over Ria|A sound stopped Ria/.test(n))).toBe(false);
  });

  it('a sound of 800 ms with no words stops her, and she goes on with the cut line from where she stopped and the rest of the turn', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: 800 }, { sayDuring: 800, afterMs: 500 }, { say: 900 }, { say: 700 }] },
      heard: [{ text: 'yes' }, { text: '' }, { text: 'renew' }, { text: 'whatsapp' }],
    });
    const r = await rig.call();
    expect(rig.carrier.stats.get('CALL-1')?.clears).toBeGreaterThanOrEqual(1);
    // the bridge, then the rest of offer1 (not announced again as a line), then offer2
    expect(rig.linesSaid()).toEqual(['open1', 'open2', 'offer1', 'falseInterruptionBridge', 'offer2', 'renew1', 'linkDone']);
    // from where she stopped, not from the start: from the bridge to offer2 is the bridge and less than all of offer1
    // (the sound began 500 ms into offer1); the fake voice gives 40 ms of audio a character
    const at = (key: string): number => (rig.events.find((e) => e.type === 'line' && (e.data as { key: string }).key === key)!.data as { at: number }).at * 1_000;
    const textOf = (key: string): string => r.transcript.find((t) => t.t === 'line' && t.key === key)!.text;
    expect(at('offer2') - at('falseInterruptionBridge')).toBeLessThan((textOf('falseInterruptionBridge').length + textOf('offer1').length) * 40 - 500 + 100);
    // the script engine was not asked: the cough is not an answer, nor unclear, nor a silence
    expect((rig.dialogues[0] as unknown as { calls: string[] }).calls).toEqual(['start', 'handle:me', 'handle:renew', 'handle:wa']);
    // the transcript: offer1 once and whole, the note and the bridge right after it, offer2 said
    expect(agentKeys(r)).toEqual(['open1', 'open2', 'offer1', 'falseInterruptionBridge', 'offer2', 'renew1', 'linkDone']);
    expect(textOf('offer1')).not.toMatch(/…$/);
    expect(notes(r)).toContain(RESUMED_NOTE);
    expect(notes(r).some((n) => /spoke over Ria/.test(n))).toBe(false);
    // the re-said line's audio is the one fetched before: not asked of the voice again
    expect(rig.voice.requests.filter((x) => x.key === 'offer1')).toHaveLength(1);
    expect(r.result?.outcome).toBe('renewal_agreed');
  });

  it('real words over her: stopped, the words are the answer, nothing is resumed', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: 800 }, { sayDuring: 900, afterMs: 500 }, { say: 700 }] },
      heard: [{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }],
    });
    const r = await rig.call();
    expect(rig.linesSaid()).toEqual(['open1', 'open2', 'offer1', 'renew1', 'linkDone']);
    expect(notes(r)).toContain(CUT_NOTE);
    expect(notes(r)).not.toContain(RESUMED_NOTE);
    expect(r.result?.outcome).toBe('renewal_agreed');
  });

  it('only once per line: a second wordless sound over the same line leaves her listening (no loop on a noisy line)', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: 800 }, { sayDuring: 800, afterMs: 500 }, { sayDuring: 800, afterMs: 500 }] },
      heard: [{ text: 'yes' }, { text: '' }, { text: '' }],
    });
    await rig.call();
    // offer1, resumed once after the bridge, stopped again: not resumed a second time; she listens, and the silence
    // after it is a silence
    expect(rig.linesSaid().slice(0, 5)).toEqual(['open1', 'open2', 'offer1', 'falseInterruptionBridge', 'still']);
    expect((rig.dialogues[0] as unknown as { calls: string[] }).calls.slice(0, 3)).toEqual(['start', 'handle:me', 'silence']);
  });

  it('the opening disclosure is not stopped by a sound at all', async () => {
    const rig = loopbackRig({
      script: { steps: [{ sayDuring: 800, afterMs: 300 }, { silence: true }, { say: 900 }, { say: 700 }] },
      heard: [{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }],
    });
    const r = await rig.call();
    expect(rig.carrier.stats.get('CALL-1')?.clears).toBe(0);
    expect(rig.linesSaid().slice(0, 3)).toEqual(['open1', 'open2', 'offer1']);
    expect(notes(r)).not.toContain(RESUMED_NOTE);
  });
});

/* ---------- LiveKit: the customer's browser sends the words ---------- */

/** what the customer does once Ria has started the line `after` (ms after it started): make a sound for noiseMs,
    send words, or both; `stop`: the page stops her own voice first (a line the browser speaks) */
interface Act { after: string; ms: number; noiseMs?: number; words?: string; wordsMs?: number; stop?: boolean }

/** recorded lines are 3 s of call audio; the page speaks each unvoiced line in 3.6 s and reports it */
async function lkCall(o: { recorded: string[]; acts: Act[] }) {
  const clock = new VirtualClock();
  const sdk = new FakeLiveKitSdk();
  const carrier = new LiveKitCarrier({ settings: { url: 'ws://lk', apiKey: 'k', apiSecret: 's', publicUrl: 'ws://lk', mode: 'browser' }, sdk, clock });
  const voice: Voice = {
    async lineAudio(line): Promise<LineAudio & { voiced: boolean }> {
      const rec = o.recorded.includes(line.key);
      return { audio: rec ? speechClip(3_000, LIVEKIT_AUDIO, 0.05) : silence(3_000, LIVEKIT_AUDIO), format: LIVEKIT_AUDIO, cached: false, chars: 0, voiced: rec };
    },
    prewarm: () => undefined, supports: () => true,
  };
  const stt = new BrowserHeardStt(carrier.heard, { clock });
  const runtime = new NativeVoiceRuntime({
    carrier, voice, nlu: new FakeNlu(), clock, callerId: 'browser', maxConcurrentCalls: 1, stt,
    createDialogue: (input) => new FakeDialogue({ lang: input.lang, langs: ['en', 'hi', 'hg'] }),
    // the customer's sound here is a synthetic tone: the energy detector hears it, as in the loopback harness
    session: { vadBackend: 'energy' },
  });
  const reports: CallReport[] = [];
  runtime.onFinished(async (r) => { reports.push(r); });
  const room = roomName('C-FI');
  const events: { e: VoiceEvent; at: number }[] = [];
  const lines: { key: string; at: number }[] = [];
  const noiseAt: number[] = [];
  const wordsAt: number[] = [];
  const acts = [...o.acts];
  let feed: TimerId | null = null;
  let loudUntil = -1;

  /* ---- the page: speaks unvoiced lines, stops them when the customer speaks over her ---- */
  const queue: { key: string; line: string }[] = [];
  let now: { key: string; line: string; timer: TimerId } | null = null;
  const speakNext = (): void => {
    const next = queue.shift();
    if (!next) { now = null; return; }
    sdk.customerSends(room, { state: 'speaking', key: next.key, at: clock.now() }, VOICE_TOPIC);
    const timer = clock.setTimeout(() => {
      sdk.customerSends(room, { state: 'done', key: next.key, at: clock.now() }, VOICE_TOPIC);
      speakNext();
    }, 3_600);
    now = { ...next, timer };
  };
  const stopVoice = (): void => {
    if (!now) return;
    clock.clearTimeout(now.timer);
    sdk.customerSends(room, { state: 'stopped', key: now.key, at: clock.now() }, VOICE_TOPIC);
    queue.splice(0);
    now = null;
  };
  let seen = 0;
  runtime.onEvent((e) => {
    events.push({ e, at: clock.now() });
    if (e.type === 'line') {
      const d = e.data as { text: string; lang: string; voiced?: boolean; key: string };
      lines.push({ key: d.key, at: clock.now() });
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
          if (act.noiseMs) { noiseAt.push(clock.now()); loudUntil = clock.now() + act.noiseMs; }
          if (act.words !== undefined) {
            clock.setTimeout(() => {
              if (act.stop) stopVoice();
              wordsAt.push(clock.now());
              sdk.customerSends(room, { text: act.words, source: 'speech' });
            }, act.wordsMs ?? 0);
          }
        }, act.ms);
      }
    }
    if (e.type === 'ringing') {
      void carrier.joinFor('C-FI').then(() => {
        sdk.customerJoins(room);
        sdk.customerPublishes(room);
        let n = 0;
        const tick = (): void => {
          const f = new Int16Array(320);
          // a loud 300 Hz tone while the customer makes a sound (a cough, a door, a fan)
          if (clock.now() < loudUntil) for (let i = 0; i < f.length; i++) f[i] = Math.round(8_000 * Math.sin(2 * Math.PI * 300 * ((n * 320 + i) / 16_000)));
          n++;
          sdk.customerAudio(room, f);
          feed = clock.setTimeout(tick, 20);
        };
        tick();
      });
    }
    if (e.type === 'ended' && feed !== null) clock.clearTimeout(feed);
  });
  await runtime.start({ callId: 'C-FI', policyNo: 'P1', to: '', input: sampleInput('P1', 'en') });
  await clock.run(() => reports.length === 1, 10 * 60_000);
  const r = reports[0];
  const keys = lines.map((l) => l.key);
  const atAll = (key: string): number[] => lines.filter((l) => l.key === key).map((l) => l.at);
  return { r, keys, atAll, noiseAt, wordsAt, events };
}

const ALL = ['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone', 'still', 'repeat'];

describe('a recorded line over LiveKit audio (words drive the turn)', () => {
  it('a sound with no words: she stops after 500 ms, and 2 s on she goes on with the cut line and the rest', async () => {
    const c = await lkCall({
      recorded: ALL,
      acts: [
        { after: 'open2', ms: 3_500, words: 'yes' },
        { after: 'offer1', ms: 1_000, noiseMs: 800 },
        { after: 'offer2', ms: 3_500, words: 'renew' },
        { after: 'renew1', ms: 3_500, words: 'whatsapp' },
      ],
    });
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'falseInterruptionBridge', 'offer2', 'renew1', 'linkDone']);
    const [first] = c.atAll('offer1');
    const [again] = c.atAll('falseInterruptionBridge');
    const stopAt = c.noiseAt[0] + 500;
    // no sooner than 2 s after the stop; the words of a sound that just ended are given the usual grace, no more
    expect(again - stopAt).toBeGreaterThanOrEqual(2_000);
    expect(again - c.noiseAt[0]).toBeLessThanOrEqual(800 + 700 + 1_500 + 100);
    expect(first).toBeLessThan(c.noiseAt[0]);
    expect(notes(c.r)).toContain(RESUMED_NOTE);
    expect(agentKeys(c.r)).toEqual(['open1', 'open2', 'offer1', 'falseInterruptionBridge', 'offer2', 'renew1', 'linkDone']);
    expect(c.r.result?.outcome).toBe('renewal_agreed');
  });

  it('a sound, then words within 2 s: a real interruption, the words are the answer, nothing is resumed', async () => {
    const c = await lkCall({
      recorded: ALL,
      acts: [
        { after: 'open2', ms: 3_500, words: 'yes' },
        { after: 'offer1', ms: 1_000, noiseMs: 800, words: 'renew', wordsMs: 1_400 },
        { after: 'renew1', ms: 3_500, words: 'whatsapp' },
      ],
    });
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'renew1', 'linkDone']);
    expect(notes(c.r)).not.toContain(RESUMED_NOTE);
    expect(notes(c.r)).toContain(CUT_NOTE);
    expect(c.r.result?.outcome).toBe('renewal_agreed');
  });

  it('a recognised word stops her at once, with no sound needed', async () => {
    const c = await lkCall({
      recorded: ALL,
      acts: [
        { after: 'open2', ms: 3_500, words: 'yes' },
        { after: 'offer1', ms: 200, words: 'renew' },
        { after: 'renew1', ms: 3_500, words: 'whatsapp' },
      ],
    });
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'renew1', 'linkDone']);
    expect(c.atAll('renew1')[0] - c.wordsAt[1]).toBeLessThanOrEqual(150);
    expect(notes(c.r)).not.toContain(RESUMED_NOTE);
  });

  it('a 400 ms sound does not stop her', async () => {
    const c = await lkCall({
      recorded: ALL,
      acts: [
        { after: 'open2', ms: 3_500, words: 'yes' },
        { after: 'offer1', ms: 1_000, noiseMs: 400 },
        { after: 'offer2', ms: 3_500, words: 'renew' },
        { after: 'renew1', ms: 3_500, words: 'whatsapp' },
      ],
    });
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    expect(notes(c.r).some((n) => /spoke over Ria|A sound stopped Ria/.test(n))).toBe(false);
  });

  it('a "hmm" after the sound is no words: she resumes', async () => {
    const c = await lkCall({
      recorded: ALL,
      acts: [
        { after: 'open2', ms: 3_500, words: 'yes' },
        { after: 'offer1', ms: 1_000, noiseMs: 700, words: 'hmm', wordsMs: 900 },
        { after: 'offer2', ms: 3_500, words: 'renew' },
        { after: 'renew1', ms: 3_500, words: 'whatsapp' },
      ],
    });
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'falseInterruptionBridge', 'offer2', 'renew1', 'linkDone']);
    expect(c.r.result?.outcome).toBe('renewal_agreed');
  });

  it('a line the browser speaks, stopped by the page for real words, is not resumed', async () => {
    const c = await lkCall({
      recorded: [],
      acts: [
        { after: 'open2', ms: 4_000, words: 'yes' },
        { after: 'offer1', ms: 1_000, words: 'renew', stop: true },
        { after: 'renew1', ms: 4_000, words: 'whatsapp' },
      ],
    });
    expect(c.keys).toEqual(['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    expect(agentKeys(c.r)).toEqual(['open1', 'open2', 'offer1', 'renew1', 'linkDone']);
    expect(notes(c.r)).not.toContain(RESUMED_NOTE);
    expect(c.r.result?.outcome).toBe('renewal_agreed');
  });
});
