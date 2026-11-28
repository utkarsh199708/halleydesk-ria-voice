/* A short live check of the Sarvam providers at phone quality.

     SARVAM_API_KEY=... npx tsx tools/voice-smoke.ts [--max-chars 300] [--langs en,ta] [--no-model] [--dry-run] [--out DIR] [--base-url URL]

   Synthesizes one short line per language as 8 kHz mu-law, transcribes it back, classifies a
   sample reply with the rules and (unless --no-model) with the language model, and prints
   timings, characters, seconds and the rupee cost. It prints what it is about to spend before
   it spends anything. The key is read from the environment only and never printed. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { IntentOption } from '../src/core/kernel.js';
import { PHONE_AUDIO } from '../src/voice/contracts.js';
import { durationMs, writeWav } from '../src/voice/audio/index.js';
import { buildModelPrompt, createNlu, parseModelReply } from '../src/voice/nlu/index.js';
import {
  chatCost, roughTokens, SarvamChat, SarvamSpeechToText, SarvamVoice, sttCost, ttsCost,
} from '../src/voice/providers/sarvam/index.js';
import { speechText } from '../src/voice/text/index.js';

const SAMPLE: Record<string, string> = {
  en: 'Hello, I am Ria, an AI assistant. Your renewal premium is ₹16,600, for the car ending [[d:2291]].',
  ta: 'வணக்கம், நான் ரியா, AI உதவியாளர். உங்கள் பிரீமியம் ₹16,600, பதிவு எண் [[d:2291]]-ல் முடியும் வாகனத்திற்கு.',
  hi: 'नमस्ते, मैं रिया हूँ, एक AI सहायक। आपका रिन्यूअल प्रीमियम ₹16,600 है।',
};
const OPTIONS: IntentOption[] = [
  { id: 'renew', label: 'Renew now', hint: 'The customer agrees to renew now.', examples: ["Yes, let's renew it.", 'Send me the payment link.'] },
  { id: 'price', label: 'Price too high', hint: 'The customer says the premium is too high.', examples: ["That's too high. Anything cheaper?"] },
  { id: 'later', label: 'Call me later', hint: 'The customer asks to be called another time.', examples: ['Can you call me later?'] },
  { id: 'human', label: 'Wants a person', hint: 'The customer wants to speak to a person.', examples: ["I'd like to speak to a person."] },
];
const REPLY_RULES = 'Haan theek hai, link bhej do.';
const REPLY_MODEL = 'My son handles these things, he said go for it but keep it low.';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(name);
const rs = (n: number) => 'Rs ' + n.toFixed(n < 1 ? 4 : 2);

async function main(): Promise<void> {
  const key = (process.env.SARVAM_API_KEY ?? '').trim();
  const maxChars = Number(arg('--max-chars') ?? 300);
  const langs = (arg('--langs') ?? 'en,ta').split(',').map(s => s.trim()).filter(Boolean);
  const useModel = !flag('--no-model');
  const outDir = arg('--out');
  const baseUrl = arg('--base-url'); // a local stand-in for tests, or a proxy
  const tts = new SarvamVoice({ apiKey: key, baseUrl, timeoutMs: 20000, retries: 1 });
  const stt = new SarvamSpeechToText({ apiKey: key, baseUrl, timeoutMs: 20000, retries: 1 });

  const plan: Array<{ lang: string; text: string; chars: number }> = [];
  let total = 0;
  for (const lang of langs) {
    if (!SAMPLE[lang] || !tts.supports(lang)) { console.log('skip ' + lang + ': no sample line or the voice does not speak it'); continue; }
    const text = speechText(SAMPLE[lang], lang);
    const chars = [...text].length;
    if (total + chars > maxChars) { console.log('skip ' + lang + ': would pass --max-chars ' + maxChars); continue; }
    plan.push({ lang, text, chars });
    total += chars;
  }
  // about 14 characters a second of speech; Indian-language lines are billed twice by speech to text (translate + transcribe)
  const estSec = plan.reduce((s, p) => s + (p.chars / 14) * (p.lang === 'en' ? 1 : 2), 0);
  const prompt = buildModelPrompt({ heard: { text: REPLY_MODEL, english: REPLY_MODEL, audioSec: 0, ms: 0 }, options: OPTIONS, lang: 'en', lastLineEnglish: 'Shall I send the payment link?' });
  const estModel = useModel ? chatCost(roughTokens(prompt.system + prompt.user), 80) : 0;
  const estTts = plan.reduce((s, p) => s + ttsCost(p.chars, tts.settingsFor(p.lang).model), 0);
  console.log('About to spend, at Sarvam pay-as-you-go list prices:');
  for (const p of plan) console.log('  voice ' + p.lang + ': ' + p.chars + ' characters with ' + tts.settingsFor(p.lang).model + ' (' + rs(ttsCost(p.chars, tts.settingsFor(p.lang).model)) + ')');
  console.log('  speech to text: about ' + estSec.toFixed(1) + ' s (' + rs(sttCost(estSec)) + ')');
  console.log('  language model: ' + (useModel ? 'one call of about ' + roughTokens(prompt.system + prompt.user) + ' tokens in (' + rs(estModel) + ')' : 'not used (--no-model)'));
  console.log('  total about ' + rs(estTts + sttCost(estSec) + estModel));
  if (flag('--dry-run')) { console.log('Dry run: nothing sent.'); return; }
  if (!key) { console.error('Set SARVAM_API_KEY in the environment first.'); process.exitCode = 2; return; }

  let spentChars = 0, spentSec = 0, spent = 0;
  for (const p of plan) {
    const s = await tts.synthesize({ text: p.text, lang: p.lang, format: PHONE_AUDIO });
    const sec = durationMs(s.audio.length, PHONE_AUDIO) / 1000;
    spentChars += s.chars;
    spent += ttsCost(s.chars, tts.settingsFor(p.lang).model);
    console.log('\n[' + p.lang + '] voice: ' + s.chars + ' characters -> ' + sec.toFixed(2) + ' s of phone audio in ' + s.ms + ' ms');
    if (outDir) { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, 'smoke_' + p.lang + '.wav'), writeWav(s.audio, PHONE_AUDIO)); }
    const h = await stt.transcribe(s.audio, PHONE_AUDIO, { langHint: p.lang });
    spentSec += h.audioSec;
    spent += sttCost(h.audioSec);
    console.log('[' + p.lang + '] speech to text: ' + h.audioSec.toFixed(2) + ' s billed, ' + h.ms + ' ms, detected ' + (h.lang ?? 'none') + (h.confidence != null ? ' (' + h.confidence.toFixed(2) + ')' : ''));
    console.log('  sent : ' + p.text);
    console.log('  heard: ' + h.text);
    if (h.english !== h.text) console.log('  English: ' + h.english);
  }

  const nlu = createNlu();
  const r1 = await nlu.classify({ heard: { text: REPLY_RULES, english: REPLY_RULES, audioSec: 0, ms: 0 }, options: OPTIONS, lang: 'en', lastLineEnglish: 'Shall I send the payment link?' });
  console.log('\nrules: "' + REPLY_RULES + '" -> ' + (r1.intent ?? 'unclear') + ' (' + r1.confidence + ', ' + r1.ms + ' ms)');
  if (useModel) {
    const chat = new SarvamChat({ apiKey: key, baseUrl, timeoutMs: 15000, retries: 1 });
    const reply = await chat.complete({ system: prompt.system, user: prompt.user, maxTokens: 80 });
    const parsed = parseModelReply(reply.text, OPTIONS);
    const c = chatCost(roughTokens(prompt.system + prompt.user), roughTokens(reply.text));
    spent += c;
    console.log('model (' + chat.name + '): "' + REPLY_MODEL + '" -> ' + (parsed.intent ?? 'unclear') + ' in ' + reply.ms + ' ms; raw reply ' + JSON.stringify(reply.text.slice(0, 200)));
  }
  console.log('\nSpent: ' + spentChars + ' characters of voice, ' + spentSec.toFixed(2) + ' s of speech to text' + (useModel ? ', one model call' : '') + '; about ' + rs(spent) + ' at list prices.');
}

main().catch(e => { console.error((e as Error).message); process.exitCode = 1; });
