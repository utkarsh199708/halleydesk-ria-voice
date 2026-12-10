/* A whole voice runtime on the loopback carrier with fake providers and a virtual clock:
   the audio path end to end, without a phone, a network or real time. For tests. */
import type { CallReport, Dialogue } from '../../core/kernel.js';
import type { DialogueInput } from '../../core/types.js';
import type { AudioFormat } from '../contracts.js';
import { LoopbackCarrier, type LoopbackScript } from '../telephony/loopback.js';
import { VirtualClock } from '../runtime/clock.js';
import { NativeVoiceRuntime, type RuntimeOptions, type VoiceEvent } from '../runtime/native.js';
import { FakeDialogue, FakeNlu, FakeSpeechToText, FakeVoice, type FakeDialogueOptions, type ScriptedHeard } from './fakes.js';

/** a dialogue input with only what the fakes read */
export function sampleInput(policyNo = 'HD-MOT-2026-00102', lang = 'en'): DialogueInput {
  return {
    policy: { no: policyNo }, rules: {}, lang, now: new Date(Date.UTC(2026, 10, 23, 5, 0, 0)), attempt: 1, reason: 'cadence',
    slots: [], handoverTo: 'desk', langs: ['en', 'ta', 'hi'], checks: { dnc: true, window: true },
  } as unknown as DialogueInput;
}

export interface RigOptions {
  script: LoopbackScript | ((callId: string) => LoopbackScript);
  heard?: ScriptedHeard[];
  dialogue?: FakeDialogueOptions;
  createDialogue?: (input: DialogueInput) => Dialogue;
  format?: AudioFormat;
  frameMs?: number;
  runtime?: Partial<RuntimeOptions>;
}

export function loopbackRig(o: RigOptions) {
  const clock = new VirtualClock();
  const carrier = new LoopbackCarrier({ clock, script: typeof o.script === 'function' ? o.script : () => o.script as LoopbackScript, ...(o.format ? { format: o.format } : {}), ...(o.frameMs ? { frameMs: o.frameMs } : {}) });
  const voice = new FakeVoice();
  const stt = new FakeSpeechToText([...(o.heard ?? [])]);
  const nlu = new FakeNlu();
  const dialogues: Dialogue[] = [];
  const runtime = new NativeVoiceRuntime({
    carrier, voice, stt, nlu, clock,
    createDialogue: (input) => {
      const d = o.createDialogue ? o.createDialogue(input) : new FakeDialogue({ lang: input.lang, ...o.dialogue });
      dialogues.push(d);
      return d;
    },
    callerId: '1600123456', maxConcurrentCalls: 3, transferTo: '+911140000000',
    ...o.runtime,
    // the loopback caller is synthetic tones, which a speech model rightly ignores
    session: { vadBackend: 'energy', ...o.runtime?.session },
  });
  const reports: CallReport[] = [];
  const events: VoiceEvent[] = [];
  runtime.onFinished(async (r) => { reports.push(r); });
  runtime.onEvent((e) => events.push(e));

  async function call(callId = 'CALL-1', policyNo = 'HD-MOT-2026-00102', lang = 'en'): Promise<CallReport> {
    await runtime.start({ callId, policyNo, to: '+919876543210', input: sampleInput(policyNo, lang) });
    await clock.run(() => reports.some((r) => r.callId === callId));
    const r = reports.find((x) => x.callId === callId);
    if (!r) throw new Error('no report for ' + callId);
    return r;
  }

  const linesSaid = (callId = 'CALL-1'): string[] => events.filter((e) => e.callId === callId && e.type === 'line').map((e) => (e.data as { key: string }).key);
  const states = (callId = 'CALL-1'): string[] => events.filter((e) => e.callId === callId && e.type === 'state').map((e) => (e.data as { state: string }).state);

  return { clock, carrier, voice, stt, nlu, runtime, reports, events, dialogues, call, linesSaid, states };
}
