import { describe, expect, it } from 'vitest';
import type { SpokenLine } from '../../core/kernel.js';
import { PHONE_AUDIO } from '../contracts.js';
import { silence } from '../audio/index.js';
import { loopbackRig } from '../sim/harness.js';
import { speechClip } from '../telephony/loopback.js';
import { createDialogue } from '../../core/script/index.js';
import { samplePolicies } from '../../core/sample/index.js';
import { buildSlots, istMoment } from '../../core/time.js';
import { defaultRules, type DialogueInput } from '../../core/types.js';

const closingLine = (lang: string): SpokenLine => ({ key: 'closeTrouble', lang, text: 'Sorry, we have a problem on this line. We will call you again. Goodbye.', speak: 'Sorry, we have a problem on this line. We will call you again. Goodbye.', personal: false });

const happy = { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] };
const happyHeard = [{ text: 'yes' }, { text: 'renew' }, { text: 'whatsapp' }];

describe('a whole call over the loopback carrier', () => {
  it('plays the lines in order, sends only utterances to speech to text and reaches the right outcome', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    const r = await rig.call();
    expect(r.status).toBe('completed');
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(rig.linesSaid()).toEqual(['open1', 'open2', 'offer1', 'offer2', 'renew1', 'linkDone']);
    // three utterances, each its speech plus a short pre-roll and tail; never the whole call
    expect(rig.stt.received).toHaveLength(3);
    for (const x of rig.stt.received) { expect(x.ms).toBeGreaterThan(600); expect(x.ms).toBeLessThan(1500); expect(x.langHint).toBe('en'); }
    expect(rig.nlu.inputs.map((i) => i.heard.english)).toEqual(['yes', 'renew', 'whatsapp']);
    expect(rig.carrier.stats.get('CALL-1')?.hungUpBy).toBe('ria');
  });

  it('adds up usage: connected seconds, seconds sent to speech to text, characters synthesized and cached', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    const r = await rig.call();
    const sttSec = rig.stt.received.reduce((s, x) => s + x.ms / 1000, 0);
    expect(r.usage.sttSec).toBeCloseTo(sttSec, 2);
    const chars = r.transcript.filter((t) => t.who === 'agent').reduce((s, t) => s + t.text.length, 0);
    expect(r.usage.ttsChars + r.usage.ttsCachedChars).toBe(chars);
    expect(r.usage.llmCalls).toBe(0);
    expect(r.usage.telephonySec).toBeGreaterThan(10);
    expect(r.durationSec).toBe(Math.round(r.usage.telephonySec));
    // personal lines are cached per policy, fixed lines are shared
    expect(rig.voice.requests.find((x) => x.key === 'offer1')?.scope).toBe('policy:HD-MOT-2026-00102');
    expect(rig.voice.requests.find((x) => x.key === 'open1')?.scope).toBe('shared');
    // a second call to the same customer is served from the cache
    rig.stt.push(...happyHeard);
    await rig.call('CALL-2');
    const r2 = rig.reports.find((x) => x.callId === 'CALL-2')!;
    expect(r2.usage.ttsChars).toBe(0);
    expect(r2.usage.ttsCachedChars).toBe(chars);
  });

  it('counts a model call when the rules could not decide', async () => {
    const rig = loopbackRig({ script: happy, heard: [{ text: 'maybe-yes' }, { text: 'renew' }, { text: 'whatsapp' }] });
    const r = await rig.call();
    expect(r.usage.llmCalls).toBe(1);
    expect(r.result?.outcome).toBe('renewal_agreed');
  });

  it('times the transcript from the answer and keeps it in order', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    const r = await rig.call();
    const ats = r.transcript.map((t) => t.at ?? -1);
    expect(ats.every((a) => a >= 0)).toBe(true);
    for (let i = 1; i < ats.length; i++) expect(ats[i]).toBeGreaterThanOrEqual(ats[i - 1]);
    expect(r.transcript.filter((t) => t.who === 'cust').map((t) => t.intent)).toEqual(['me', 'renew', 'wa']);
  });

  it('stops Ria when the customer interrupts a line that allows it', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: 800 }, { sayDuring: 900, afterMs: 500 }, { say: 700 }] },
      heard: happyHeard,
    });
    const r = await rig.call();
    expect(rig.carrier.stats.get('CALL-1')?.clears).toBeGreaterThanOrEqual(1);
    // offer2 never started: it is not in the record
    expect(rig.linesSaid()).toEqual(['open1', 'open2', 'offer1', 'renew1', 'linkDone']);
    expect(r.transcript.some((t) => t.key === 'offer2')).toBe(false);
    expect(r.transcript.some((t) => t.t === 'note' && /spoke over Ria/.test(t.text))).toBe(true);
    expect(r.result?.outcome).toBe('renewal_agreed');
  });

  it('does not stop the disclosure, and still hears what the customer said meanwhile', async () => {
    const rig = loopbackRig({
      script: { steps: [{ sayDuring: 800, afterMs: 300 }, { silence: true }, { say: 900 }, { say: 700 }] },
      heard: happyHeard,
    });
    const r = await rig.call();
    expect(rig.carrier.stats.get('CALL-1')?.clears).toBe(0);
    expect(rig.linesSaid().slice(0, 3)).toEqual(['open1', 'open2', 'offer1']);
    expect(rig.dialogues[0]).toBeDefined();
    expect(r.transcript.find((t) => t.who === 'cust')?.intent).toBe('me');
    expect(r.result?.outcome).toBe('renewal_agreed');
  });

  it('goes to dialogue.silence() when the customer says nothing', async () => {
    const rig = loopbackRig({ script: { steps: [{ silence: true }, { silence: true }] } });
    const r = await rig.call();
    expect(rig.stt.received).toHaveLength(0);
    expect(rig.linesSaid()).toEqual(['open1', 'open2', 'still', 'noReply']);
    expect(r.result?.outcome).toBe('person_unavailable');
  });

  it('goes to dialogue.unclear() when the words match nothing', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 600 }, { say: 600 }] }, heard: [{ text: 'mumble' }, { text: 'mumble again' }] });
    const r = await rig.call();
    expect(rig.linesSaid()).toEqual(['open1', 'open2', 'repeat', 'handUnclear']);
    expect(r.result?.outcome).toBe('human_followup_needed');
    expect(r.transcript.filter((t) => t.who === 'cust').map((t) => t.text)).toEqual(['mumble', 'mumble again']);
  });

  it('ignores noise and very short blips', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: Buffer.concat([speechClip(120, PHONE_AUDIO), silence(600, PHONE_AUDIO), speechClip(1500, PHONE_AUDIO, 0.002)]) }, { say: 800 }, { hangup: true }] },
      heard: [{ text: 'yes' }],
    });
    const r = await rig.call();
    // the blip and the faint noise never reach speech to text
    expect(rig.stt.received).toHaveLength(1);
    expect(rig.linesSaid().slice(0, 4)).toEqual(['open1', 'open2', 'still', 'offer1']);
    expect(r.transcript.find((t) => t.who === 'cust')?.intent).toBe('me');
  });

  it('follows the customer into another language after one utterance in it', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: 800 }, { say: 900 }, { say: 700 }] },
      heard: [
        { text: 'ஆமாம்', english: 'yes', lang: 'ta' },
        { text: 'புதுப்பிக்கவும்', english: 'renew', lang: 'ta' },
        { text: 'வாட்ஸ்அப்', english: 'whatsapp', lang: 'ta' },
      ],
    });
    const r = await rig.call();
    const d = rig.dialogues[0] as unknown as { calls: string[] };
    // the first Tamil answer switches before it is handled, so Ria's reply to it is in Tamil
    expect(d.calls.indexOf('setLang:ta')).toBeLessThan(d.calls.indexOf('handle:me'));
    expect(d.calls.filter((c) => c.startsWith('setLang'))).toEqual(['setLang:ta']);
    expect(r.langsUsed).toEqual(['en', 'ta']);
    expect(r.transcript.find((t) => t.key === 'renew1')?.lang).toBe('ta');
    expect(rig.stt.received.map((x) => x.langHint)).toEqual(['en', 'ta', 'ta']);
    expect(rig.events.filter((e) => e.type === 'state' && (e.data as { state: string }).state === 'language').map((e) => e.data))
      .toEqual([{ state: 'language', lang: 'ta', why: 'spoke' }]);
  });

  it('switches when the customer asks for a language of the call, and not to one the call does not have', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 800 }, { say: 800 }, { say: 800 }] }, heard: [{ text: 'switch to fr' }, { text: 'switch to hi' }, { text: 'yes' }], dialogue: { langs: ['en', 'hi'] } });
    const r = await rig.call();
    const d = rig.dialogues[0] as unknown as { calls: string[] };
    // French is not one of the call's languages (DialogueInput.langs): the script engine is not even asked
    expect(d.calls).not.toContain('setLang:fr');
    expect(d.calls).toContain('setLang:hi');
    expect(r.langsUsed).toEqual(['en', 'hi']);
  });

  it('leaves the voicemail message when the carrier says a machine answered', async () => {
    const rig = loopbackRig({ script: { machine: true, greetingMs: 3000 } });
    const r = await rig.call();
    expect(r.status).toBe('voicemail');
    expect(rig.linesSaid()).toEqual(['voicemail']);
    expect(rig.stt.received).toHaveLength(0);
    expect(r.result?.outcome).toBe('no_answer_voicemail');
  });

  it('notices an answering machine by a long greeting', async () => {
    const rig = loopbackRig({ script: { greetingMs: 9000 } });
    const r = await rig.call();
    expect(r.status).toBe('voicemail');
    // the message is left after the greeting ends, so the machine records it; nothing goes to speech to text
    expect(rig.linesSaid()).toEqual(['open1', 'open2', 'voicemail']);
    expect(r.transcript.find((t) => t.key === 'voicemail')?.at).toBeGreaterThanOrEqual(9.3);
    expect(rig.stt.received).toHaveLength(0);
  });

  it('notices an answering machine by its beep', async () => {
    const rig = loopbackRig({ script: { greetingMs: 1500, beepMs: 500 } });
    const r = await rig.call();
    expect(r.status).toBe('voicemail');
    expect(rig.linesSaid().at(-1)).toBe('voicemail');
  });

  it('handles the customer hanging up in the middle of a line', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 800 }, { hangup: true, duringLine: true, afterMs: 600 }] }, heard: [{ text: 'yes' }] });
    const r = await rig.call();
    const d = rig.dialogues[0] as unknown as { calls: string[] };
    expect(d.calls.at(-1)).toBe('hangup');
    expect(r.status).toBe('completed');
    expect(r.result?.outcome).toBe('callback_requested');
    expect(rig.carrier.stats.get('CALL-1')?.hungUpBy).toBe('customer');
    expect(r.failure).toBeUndefined();
    expect(rig.linesSaid().at(-1)).toBe('offer1');
  });

  it('ends cleanly with a report when speech to text fails mid-call, saying the closing line first', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard, runtime: { closingLine } });
    rig.stt.failOn = 2;
    const r = await rig.call();
    expect(r.status).toBe('failed');
    expect(r.failure).toMatch(/^Speech to text failed/);
    expect(r.result?.outcome).toBe('callback_requested');
    expect(rig.linesSaid().at(-1)).toBe('closeTrouble');
    expect(r.transcript.at(-1)?.key).toBe('closeTrouble');
    expect(rig.carrier.stats.get('CALL-1')?.hungUpBy).toBe('ria');
  });

  it('ends cleanly when the voice provider fails mid-call', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard, runtime: { closingLine } });
    rig.voice.failOn = 5; // open1, open2, the closing line, offer1, then offer2 fails
    const r = await rig.call();
    expect(r.status).toBe('failed');
    expect(r.failure).toMatch(/^Voice failed/);
    expect(rig.linesSaid().at(-1)).toBe('closeTrouble');
    expect(rig.carrier.stats.get('CALL-1')?.closed).toBe(true);
  });

  it('hangs up without a closing line when none is cached, but never leaves the line open', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    rig.stt.failOn = 1;
    const r = await rig.call();
    expect(r.status).toBe('failed');
    expect(rig.carrier.stats.get('CALL-1')?.hungUpBy).toBe('ria');
  });

  it('transfers to the team when the script ends with a transfer', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 700 }] }, heard: [{ text: 'person' }] });
    const r = await rig.call();
    expect(r.result?.outcome).toBe('transferred_to_human');
    expect(rig.carrier.stats.get('CALL-1')?.transferredTo).toBe('+911140000000');
    expect(rig.linesSaid().at(-1)).toBe('human1');
  });

  it('says so in the record when a transfer is not possible, and hangs up', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 700 }] }, heard: [{ text: 'person' }], runtime: { transferTo: '' } });
    const r = await rig.call();
    expect(rig.carrier.stats.get('CALL-1')?.transferredTo).toBeNull();
    expect(rig.carrier.stats.get('CALL-1')?.hungUpBy).toBe('ria');
    expect(r.transcript.some((t) => t.t === 'note' && /No number is set for transfers/.test(t.text))).toBe(true);
  });

  it('cannot run for ever: the call length limit ends it', async () => {
    const rig = loopbackRig({ script: { steps: [{ silence: true }, { silence: true }] }, dialogue: { listenMs: 30_000 }, runtime: { session: { maxCallMs: 40_000, silenceRePromptMs: 30_000 }, closingLine } });
    const r = await rig.call();
    expect(r.failure).toMatch(/limit of 1 minutes|limit/);
    expect(r.status).toBe('completed');
    expect(r.durationSec).toBeLessThanOrEqual(46);
    expect(rig.linesSaid().at(-1)).toBe('closeTrouble');
  });

  it('cannot loop for ever on unclear answers', async () => {
    // a script engine that never hands over
    const rig = loopbackRig({
      script: { steps: Array.from({ length: 10 }, () => ({ say: 500 })) },
      heard: Array.from({ length: 10 }, () => ({ text: 'mumble' })),
      createDialogue: () => {
        const turn = { say: [{ key: 'repeat', lang: 'en', text: 'Sorry?', speak: 'Sorry?', personal: false }], expect: [], listenMs: 5000, bargeIn: true };
        let done = false;
        return {
          lang: 'en', start: () => turn, handle: () => turn, unclear: () => turn, silence: () => turn, voicemail: () => turn,
          hangup: () => { done = true; }, setLang: () => false, transcript: () => [], flags: () => ({ dnc: true, window: true, ai: true, rec: true, id: false, nopay: true }),
          result: () => { if (!done) throw new Error('not ended'); return { outcome: 'call_failed' } as never; },
        };
      },
    });
    const r = await rig.call();
    expect(r.failure).toMatch(/not understood 4 times/);
    expect(rig.stt.received).toHaveLength(4);
    expect(rig.carrier.stats.get('CALL-1')?.hungUpBy).toBe('ria');
  });

  it('records both sides when recording is on', async () => {
    const saved: { name: string; bytes: number }[] = [];
    const rig = loopbackRig({ script: happy, heard: happyHeard, runtime: { saveRecording: async (name, wav) => { saved.push({ name, bytes: wav.length }); return 'recordings/' + name; } } });
    const r = await rig.call();
    expect(r.recordingRef).toBe('recordings/CALL-1.wav');
    expect(saved[0].bytes).toBeGreaterThan(8000 * 2 * 10);
  });

  it('does not record by default', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    const r = await rig.call();
    expect(r.recordingRef).toBeUndefined();
  });

  it('works on a 16-bit PCM carrier with 100 ms frames (the Exotel shape)', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard, format: { encoding: 'pcm16', sampleRate: 8000 }, frameMs: 100 });
    const r = await rig.call();
    expect(r.result?.outcome).toBe('renewal_agreed');
    expect(rig.stt.received).toHaveLength(3);
  });

  it('sends the Live call screen what happens', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await rig.call();
    const types = rig.events.map((e) => e.type);
    expect(types[0]).toBe('ringing');
    expect(types).toContain('answered');
    expect(types.at(-1)).toBe('ended');
    const heard = rig.events.filter((e) => e.type === 'heard').map((e) => e.data as { text: string; intent: string });
    expect(heard.map((h) => h.intent)).toEqual(['me', 'renew', 'wa']);
    expect(rig.states()).toEqual(expect.arrayContaining(['speaking', 'listening', 'thinking', 'ending']));
  });
});

describe('what understanding is given', () => {
  const now = istMoment('2026-11-23', 11 * 60);
  const rules = defaultRules();
  const policy = samplePolicies(now).find((p) => p.no === 'HD-MOT-2026-00101')!;
  const input = (lang: string): DialogueInput => ({
    policy, rules, lang, now, attempt: 1, reason: 'first', slots: buildSlots(now, rules),
    handoverTo: 'Kowsalya Ravi', langs: ['en', 'ta'], checks: { dnc: true, window: true },
  });

  it('passes the English wording of all the turn\'s lines on a Tamil call, amounts included', async () => {
    const rig = loopbackRig({
      script: { steps: [{ say: 800 }, { say: 800 }, { say: 800 }, { say: 800 }] },
      heard: [
        { text: 'ஆமாம்', english: 'me', lang: 'ta' },
        { text: 'சொல்லுங்க', english: 'go', lang: 'ta' },
        { text: 'விலை அதிகம்', english: 'price', lang: 'ta' },
        { text: 'குறைவானது', english: 'the cheaper one', lang: 'ta' },
      ],
      createDialogue: () => createDialogue(input('ta')),
    });
    await rig.call('CALL-TA', policy.no, 'ta');
    const english = createDialogue(input('en'));
    const turns = [english.start(), english.handle('me'), english.handle('go'), english.handle('price')];
    const given = rig.nlu.inputs.map((i) => i.lastLineEnglish);
    expect(given).toEqual(turns.map((t) => t.say.map((l) => l.text).join(' ')));
    // the quotes turn: both amounts are there for "the cheaper one"
    expect(given[3]).toMatch(/₹[\d,]+.*₹[\d,]+/);
    expect(given.join(' ')).not.toMatch(/[\u0B80-\u0BFF]/);
  });

  it('passes every line of the turn, not only the last one', async () => {
    const rig = loopbackRig({ script: happy, heard: happyHeard });
    await rig.call();
    expect(rig.nlu.inputs[0].lastLineEnglish).toBe('Hello, this is Ria, an AI assistant calling for the broker. This call may be recorded. Am I speaking with the policy holder?');
    expect(rig.nlu.inputs[1].lastLineEnglish).toMatch(/^Your policy .*Shall I send the payment link\?$/);
  });

  it('passes no wording rather than another language when the engine cannot give English', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 800 }, { hangup: true }] }, heard: [{ text: 'ஆமாம்', english: 'yes', lang: 'ta' }] });
    await rig.call('CALL-1', 'HD-MOT-2026-00102', 'ta');
    expect(rig.nlu.inputs[0].lastLineEnglish).toBe('');
  });

  it('understands the English rendering when the words in the customer\'s own script are empty', async () => {
    const rig = loopbackRig({ script: happy, heard: [{ text: '', english: 'yes' }, { text: '  ', english: 'renew' }, { text: 'whatsapp' }] });
    const r = await rig.call();
    expect(rig.nlu.inputs.map((i) => i.heard.english)).toEqual(['yes', 'renew', 'whatsapp']);
    expect(r.transcript.filter((t) => t.who === 'cust').map((t) => t.intent)).toEqual(['me', 'renew', 'wa']);
    expect(r.result?.outcome).toBe('renewal_agreed');
  });

  it('does not take a reply with no words, or only "hmm", as an answer: Ria listens on, and the silence that follows is a silence', async () => {
    const rig = loopbackRig({ script: { steps: [{ say: 600 }, { say: 600 }, { say: 600 }] }, heard: [{ text: '', english: '' }, { text: '', english: ' ' }, { text: 'hmm...', english: 'umm' }] });
    const r = await rig.call();
    expect(rig.nlu.inputs).toHaveLength(0);
    const calls = (rig.dialogues[0] as unknown as { calls: string[] }).calls;
    expect(calls).not.toContain('unclear');
    expect(calls).toContain('silence');
    expect(rig.events.filter((e) => e.type === 'heard')).toHaveLength(0);
    expect(r.transcript.some((t) => t.t === 'line' && t.who === 'cust')).toBe(false);
  });

  it('the wait for an answer runs on through utterances with no words', async () => {
    // three wordless sounds 1.2 s apart inside the 6 s wait, then nothing: Ria checks the customer is there 6 s after
    // she began to listen, not 6 s after the last sound (the usual 5 s cap on a turn's wait is lifted to keep the
    // fake script's 6 s)
    const fmt = PHONE_AUDIO;
    const sounds = Buffer.concat([speechClip(600, fmt), silence(1_200, fmt), speechClip(600, fmt), silence(1_200, fmt), speechClip(600, fmt)]);
    const rig = loopbackRig({
      script: { steps: [{ say: sounds, afterMs: 500 }, { silence: true }, { silence: true }] }, heard: [{ text: '' }, { text: '' }, { text: '' }],
      runtime: { session: { silenceRePromptMs: 6_000 } },
    });
    let listenAt = -1;
    let stillAt = -1;
    rig.runtime.onEvent((e) => {
      if (listenAt < 0 && e.type === 'state' && (e.data as { state: string }).state === 'listening') listenAt = rig.clock.now();
      if (stillAt < 0 && e.type === 'line' && (e.data as { key: string }).key === 'still') stillAt = rig.clock.now();
    });
    await rig.call();
    expect(rig.stt.received).toHaveLength(3);
    expect((rig.dialogues[0] as unknown as { calls: string[] }).calls.slice(0, 2)).toEqual(['start', 'silence']);
    expect(stillAt - listenAt).toBeGreaterThanOrEqual(6_000);
    expect(stillAt - listenAt).toBeLessThan(6_500);
  });
});

