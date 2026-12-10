/* Checks around a cloned voice. Nothing here is run in CI and nothing is billed unless
   the `first-audio` command is used with a real key.

     npx tsx tools/voice-clone-check.ts recording <file.wav>
         length, clipping, noise and level of an owner's recording, and what must be checked by ear
     npx tsx tools/voice-clone-check.ts first-audio <voices.json> [--runs 20]
         ELEVENLABS_API_KEY=... : time to the first audio byte over --runs requests (about 20 short
         lines), judged on p50 against 150 ms. Spends the vendor's credit; says how many requests first.
     npx tsx tools/voice-clone-check.ts lines
         prints the 20 test lines and the recording script

   voices.json is the voice catalogue (see src/voice/clone/consent.ts). The key is read from the
   environment only and never printed. */
import { readFileSync } from 'node:fs';
import { PHONE_AUDIO } from '../src/voice/contracts.js';
import { checkCoverage, checkRecording, RECORDING_SCRIPT } from '../src/voice/clone/recording-check.js';
import { checkTestLines, CLONE_TEST_LINES, firstAudioVerdict } from '../src/voice/clone/clone-check.js';
import { parseVoiceCatalogue } from '../src/voice/clone/consent.js';
import { ElevenLabsVoice } from '../src/voice/providers/elevenlabs.js';
import { speechText } from '../src/voice/text/index.js';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const [cmd, file] = process.argv.slice(2);
  if (cmd === 'recording' && file) {
    const r = checkRecording(readFileSync(file));
    console.log(JSON.stringify(r.metrics, null, 2));
    console.log(r.ok ? 'meets the guide on what can be measured' : 'does not meet the guide:\n- ' + r.problems.join('\n- '));
    console.log('listen for: ' + r.notChecked.join('; '));
    console.log('coverage of the script: ' + (checkCoverage(RECORDING_SCRIPT, ['en', 'hi', 'hinglish']).join('; ') || 'complete'));
    process.exitCode = r.ok ? 0 : 1;
    return;
  }
  if (cmd === 'lines') {
    for (const l of RECORDING_SCRIPT) console.log('record  [' + l.lang + ' ' + l.kind + '] ' + l.text);
    for (const l of CLONE_TEST_LINES) console.log('test ' + l.id + ' [' + l.lang + '] ' + speechText(l.text, l.lang === 'en' ? 'en' : 'hi'));
    console.log(checkTestLines().join('; ') || 'the test set is complete');
    return;
  }
  if (cmd === 'first-audio' && file) {
    const key = (process.env.ELEVENLABS_API_KEY ?? '').trim();
    if (!key) { console.error('ELEVENLABS_API_KEY is not set: nothing was requested'); process.exitCode = 2; return; }
    const runs = Math.max(1, Math.min(100, Number(arg('--runs') ?? 20)));
    const catalogue = parseVoiceCatalogue(JSON.parse(readFileSync(file, 'utf8')));
    const times: number[] = [];
    const tts = new ElevenLabsVoice({ apiKey: key, catalogue: () => catalogue, onFirstAudio: ms => times.push(ms) });
    console.log('about to make ' + runs + ' short requests to ElevenLabs');
    for (let i = 0; i < runs; i++) {
      const l = CLONE_TEST_LINES[i % CLONE_TEST_LINES.length];
      await tts.synthesize({ text: speechText(l.text, l.lang === 'en' ? 'en' : 'hi'), lang: l.lang === 'en' ? 'en' : 'hi', format: PHONE_AUDIO });
    }
    console.log(JSON.stringify(firstAudioVerdict(times)));
    return;
  }
  console.error('usage: tools/voice-clone-check.ts recording <file.wav> | first-audio <voices.json> | lines');
  process.exitCode = 2;
}
void main();
