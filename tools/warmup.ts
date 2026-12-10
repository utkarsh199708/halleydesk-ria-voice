/* Warm-up before the meeting (RR-324). Run it about five minutes before the lead arrives, on the machine
   and network the meeting uses:

     SARVAM_API_KEY=... npx tsx tools/warmup.ts [--langs en,hi,ta] [--llm-base-url U --llm-model M] [--data-dir DIR]

   It makes one tiny real request to speech to text, the voice and (when LLM_* is set, or with the
   Sarvam key) the language model, primes the audio cache with the opening lines, and prints every
   service by name with its time. Exit code 1 when any service failed. It dials nobody and makes no call
   record, so it never counts in a session's figures. It costs a few rupees of vendor usage. */
import { defaultRules } from '../src/core/types.js';
import { createDialogue } from '../src/core/script/index.js';
import { samplePolicies } from '../src/core/sample/index.js';
import { audioCacheFor } from '../src/server/wiring/audio.js';
import { OpenAiCompatibleChat, SarvamChat, SarvamSpeechToText, SarvamVoice } from '../src/voice/providers/index.js';
import { runWarmup, warmupTargets } from '../src/voice/runtime/warmup.js';
import { createVoice } from '../src/voice/voice.js';
import type { ChatModel } from '../src/voice/contracts.js';

const arg = (n: string): string | undefined => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : undefined; };

async function main(): Promise<void> {
  const key = (process.env.SARVAM_API_KEY ?? '').trim();
  const langs = (arg('--langs') ?? 'en,hi,ta').split(',').map((s) => s.trim()).filter(Boolean);
  const dataDir = arg('--data-dir') ?? process.env.DATA_DIR ?? './data';
  const llmUrl = arg('--llm-base-url') ?? process.env.LLM_BASE_URL;
  const llmModel = arg('--llm-model') ?? process.env.LLM_MODEL;
  const llmKey = process.env.LLM_API_KEY ?? '';

  const stt = key ? new SarvamSpeechToText({ apiKey: key, timeoutMs: 10_000, retries: 0 }) : null;
  const tts = key ? new SarvamVoice({ apiKey: key, timeoutMs: 10_000, retries: 0 }) : null;
  const model: ChatModel | null = llmUrl && llmModel && llmKey
    ? new OpenAiCompatibleChat({ baseUrl: llmUrl, apiKey: llmKey, model: llmModel, auth: 'bearer' })
    : key ? new SarvamChat({ apiKey: key }) : null;
  const voice = tts ? createVoice({ tts, cache: audioCacheFor(dataDir) }) : null;

  /* the fixed (not personal) opening lines of each language, from the real script engine */
  const now = new Date();
  const lines = langs.flatMap((lang) => {
    const d = createDialogue({ policy: samplePolicies(now)[0]!, rules: defaultRules(), lang, now, attempt: 1, reason: 'first', slots: [], handoverTo: 'desk', langs, checks: { dnc: true, window: true } });
    return d.start().say.filter((l) => !l.personal);
  });

  const report = await runWarmup(warmupTargets({ stt, tts, model, voice, lines, missing: key ? [] : ['SARVAM_API_KEY'] }));
  for (const s of report.services) console.log((s.ok ? 'ok     ' : 'FAILED ') + s.name.padEnd(48) + String(s.ms).padStart(6) + ' ms' + (s.error ? '  ' + s.error : ''));
  console.log('\n' + report.summary);
  process.exit(report.ok ? 0 : 1);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
