/* A text-to-speech fake for tests: no network, a tone whose length follows the text, and a record
   of every request (including the pace asked for). */
import type { LangCode } from '../../core/kernel.js';
import type { Synthesized, SynthRequest, TextToSpeech } from '../contracts.js';
import { bytesForMs } from '../audio/frames.js';
import { fromSamples } from '../audio/pcm.js';

export class FakeTts implements TextToSpeech {
  readonly name = 'fake-tts';
  readonly requests: SynthRequest[] = [];
  fail = false;
  /** milliseconds of audio per character */
  msPerChar = 50;
  constructor(public id = 'fake', private langs: readonly string[] = ['en', 'ta', 'hi']) {}
  supports(lang: LangCode): boolean { return this.langs.includes(lang.split('-')[0]); }
  voiceId(lang: LangCode): string { return this.id + '|' + lang; }
  async synthesize(req: SynthRequest): Promise<Synthesized> {
    this.requests.push(req);
    if (this.fail) throw new Error('provider down');
    const ms = Math.max(50, [...req.text].length * this.msPerChar / (req.pace ?? 1));
    const n = bytesForMs(ms, { ...req.format, encoding: 'pcm16' }) / 2;
    const s = new Int16Array(n);
    for (let i = 0; i < n; i++) s[i] = Math.round(6000 * Math.sin((2 * Math.PI * 300 * i) / req.format.sampleRate));
    return { audio: fromSamples(s, req.format.encoding), format: req.format, chars: [...req.text].length, ms: 1 };
  }
}
