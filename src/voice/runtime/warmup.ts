/* Warm-up before the meeting (RR-324).

   Five minutes before the lead arrives, the presenter runs the warm-up (`npx tsx tools/warmup.ts`, or
   runWarmup from code). It opens a connection to each service and makes one tiny real request to
   each, and primes the audio cache with the lines every call starts with, so the first real call does
   not pay for cold connections or for synthesizing its opening lines.

   - Every service is named in the report, ok or not, with how long it took; a failing one is listed
     by name in `failing`, with a short reason (numbers masked).
   - A warm-up is not a call: it makes no call record, no call report and no usage entry, so it can
     never appear in a session's figures (`excludedFromSession` says so in the report as well).
   - Nothing here is billed to a customer or dials anyone. The carrier is checked only for being
     configured, never by placing a call. */
import type { SpokenLine } from '../../core/kernel.js';
import { PHONE_AUDIO, type ChatModel, type SpeechToText, type TextToSpeech, type Voice } from '../contracts.js';
import { silence } from '../audio/index.js';
import { realClock, type Clock } from './clock.js';
import { errorText } from './log.js';

export interface WarmupTarget {
  /** the name the report shows: 'speech to text (sarvam)' */
  name: string;
  run(): Promise<void>;
}

export interface WarmupService { name: string; ok: boolean; ms: number; error?: string }

export interface WarmupReport {
  ok: boolean;
  at: string;
  totalMs: number;
  services: WarmupService[];
  /** names of the services that failed, for the line the presenter reads */
  failing: string[];
  /** always true: a warm-up makes no call and adds nothing to session figures */
  excludedFromSession: true;
  /** one sentence for the presenter */
  summary: string;
}

export interface WarmupOptions {
  clock?: Clock;
  /** a service that has not answered by now counts as failing (default 10 s) */
  timeoutMs?: number;
}

export async function runWarmup(targets: WarmupTarget[], o: WarmupOptions = {}): Promise<WarmupReport> {
  const clock = o.clock ?? realClock();
  const limit = o.timeoutMs ?? 10_000;
  const t0 = clock.now();
  const services = await Promise.all(targets.map(async (t): Promise<WarmupService> => {
    const s0 = clock.now();
    let timer: number | undefined;
    try {
      await Promise.race([
        t.run(),
        new Promise<never>((_, rej) => { timer = clock.setTimeout(() => rej(new Error('no answer within ' + Math.round(limit / 1000) + ' seconds')), limit); }),
      ]);
      return { name: t.name, ok: true, ms: clock.now() - s0 };
    } catch (e) {
      return { name: t.name, ok: false, ms: clock.now() - s0, error: errorText(e).replace(/\+?\d[\d\s-]{8,}\d/g, '[number removed]').replace(/\s+/g, ' ').slice(0, 160) };
    } finally {
      if (timer !== undefined) clock.clearTimeout(timer);
    }
  }));
  const failing = services.filter((s) => !s.ok).map((s) => s.name);
  return {
    ok: failing.length === 0,
    at: new Date(t0).toISOString(),
    totalMs: clock.now() - t0,
    services,
    failing,
    excludedFromSession: true,
    summary: failing.length === 0
      ? 'Warm-up done: ' + services.length + ' services answered. The first call can start.'
      : 'Warm-up found ' + failing.length + (failing.length === 1 ? ' service' : ' services') + ' not working: ' + failing.join(', ') + '. Fix or use the backup before the meeting.',
  };
}

export interface WarmupParts {
  stt?: SpeechToText | null;
  tts?: TextToSpeech | null;
  model?: ChatModel | null;
  /** the Voice facade the calls use, so primed audio lands in the cache the calls read */
  voice?: Voice | null;
  /** the lines every call starts with (fixed lines are cached once for all customers) */
  lines?: SpokenLine[];
  /** names of things that are required but absent, so the report names them instead of silently skipping */
  missing?: string[];
}

/** Targets for the usual services. A part that is absent is reported as failing by name, not skipped. */
export function warmupTargets(p: WarmupParts): WarmupTarget[] {
  const out: WarmupTarget[] = [];
  const absent = (name: string): WarmupTarget => ({ name, run: () => Promise.reject(new Error('not configured')) });
  if (p.stt) {
    const stt = p.stt;
    out.push({ name: 'speech to text (' + stt.name + ')', run: async () => { await stt.transcribe(silence(500, PHONE_AUDIO), PHONE_AUDIO, {}); } });
  } else out.push(absent('speech to text'));
  if (p.tts) {
    const tts = p.tts;
    out.push({ name: 'voice (' + tts.name + ')', run: async () => { await tts.synthesize({ text: 'Hello.', lang: 'en', format: PHONE_AUDIO }); } });
  } else out.push(absent('voice'));
  if (p.model) {
    const m = p.model;
    out.push({ name: 'language model (' + m.name + ')', run: async () => { await m.complete({ system: 'Reply with the single word OK.', user: 'ping', maxTokens: 4 }); } });
  }
  if (p.voice && p.lines?.length) {
    const { voice, lines } = p;
    out.push({ name: 'opening lines in the audio cache', run: async () => { for (const l of lines) await voice.lineAudio(l, 'shared'); } });
  }
  for (const m of p.missing ?? []) out.push(absent(m));
  return out;
}
