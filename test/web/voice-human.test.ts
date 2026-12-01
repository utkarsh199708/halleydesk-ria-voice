/* Ria's browser voice (web-src/js/live/voice-human.js): the words as she says them, the pieces and pauses, the
   voice chosen from a browser's list, and the queue of pieces with cancel. The page script is a classic script,
   so it runs here in a vm context with a fake speech engine; no browser and no sound. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

interface FakeVoice { name: string; lang: string; localService?: boolean; default?: boolean }
interface Utt { text: string; lang: string; voice: FakeVoice | null; rate: number; pitch: number; volume: number;
  onstart?: (e: unknown) => void; onend?: (e: unknown) => void; onerror?: (e: { error: string }) => void }
interface Chunk { text: string; pause: number }
interface Handle { cancel(): void; voice: FakeVoice | null; done: boolean; error: string }
interface Vh {
  vhSpeechText(t: string, lang: string): string;
  vhChunks(t: string, lang: string, max?: number): Chunk[];
  vhRank(v: FakeVoice[], lang: string): Array<{ voice: FakeVoice; score: number }>;
  vhPickVoice(lang: string, v?: FakeVoice[]): FakeVoice | null;
  vhSetChoice(lang: string, name: string): void;
  vhTune(v: FakeVoice | null): { rate: number; pitch: number };
  vhNoteText(used: Array<{ lang: string; name: string; quality: number }>, edge: boolean): string;
  vhSpeak(t: string, lang: string, o: { onstart?: (h: Handle) => void; onend?: (h: Handle) => void; onvoice?: (h: Handle) => void }): Handle | null;
  vhStop(): void;
}

const SRC = readFileSync(join(__dirname, '..', '..', 'web-src', 'js', 'live', 'voice-human.js'), 'utf8');

class FakeTts {
  voices: FakeVoice[];
  spoken: Utt[] = [];
  cancels = 0;
  resumes = 0;
  failWith = '';
  speaking = false;
  pending = false;
  private queue: Utt[] = [];
  private current: Utt | null = null;
  private listeners: Array<() => void> = [];
  constructor(voices: FakeVoice[]) { this.voices = voices; }
  getVoices(): FakeVoice[] { return this.voices; }
  addEventListener(_t: string, f: () => void): void { this.listeners.push(f); }
  removeEventListener(_t: string, f: () => void): void { this.listeners = this.listeners.filter(x => x !== f); }
  fireVoicesChanged(): void { this.listeners.slice().forEach(f => f()); }
  speak(u: Utt): void { this.spoken.push(u); this.queue.push(u); this.pending = true; if (!this.current) this.run(); }
  private run(): void {
    const u = this.queue.shift();
    this.pending = this.queue.length > 0;
    if (!u) { this.speaking = false; return; }
    this.current = u; this.speaking = true;
    setTimeout(() => {
      if (this.current !== u) return;
      if (this.failWith) { this.current = null; u.onerror?.({ error: this.failWith }); this.run(); return; }
      u.onstart?.({});
      setTimeout(() => { if (this.current !== u) return; this.current = null; u.onend?.({}); this.run(); }, 5);
    }, 1);
  }
  cancel(): void {
    const c = this.current; this.queue = []; this.current = null; this.speaking = false; this.pending = false; this.cancels++;
    c?.onerror?.({ error: 'interrupted' });
  }
  resume(): void { this.resumes++; }
}

function load(tts: FakeTts | null = null, ua = 'Mozilla/5.0 Chrome/131.0'): Vh {
  const store = new Map<string, string>();
  const window: Record<string, unknown> = {};
  if (tts) {
    window.speechSynthesis = tts;
    window.SpeechSynthesisUtterance = function (this: Utt, text: string) { this.text = text; this.lang = ''; this.voice = null; this.rate = 1; this.pitch = 1; this.volume = 1; };
  }
  const ctx = createContext({
    window, navigator: { userAgent: ua },
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
    setTimeout, clearTimeout, setInterval, clearInterval, Date,
  });
  runInContext(SRC + '\n;this.__vh = { vhSpeechText, vhChunks, vhRank, vhPickVoice, vhSetChoice, vhTune, vhNoteText, vhSpeak, vhStop };', ctx);
  return (ctx as unknown as { __vh: Vh }).__vh;
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!f()) { if (Date.now() > end) throw new Error('timed out'); await wait(10); }
}

/* what Microsoft Edge on Windows 11 lists for India (a subset of its online voices) */
const EDGE: FakeVoice[] = [
  { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true },
  { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true },
  { name: 'Microsoft Prabhat Online (Natural) - English (India)', lang: 'en-IN', localService: false },
  { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN', localService: false },
  { name: 'Microsoft Madhur Online (Natural) - Hindi (India)', lang: 'hi-IN', localService: false },
  { name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN', localService: false },
  { name: 'Microsoft Valluvar Online (Natural) - Tamil (India)', lang: 'ta-IN', localService: false },
  { name: 'Microsoft Pallavi Online (Natural) - Tamil (India)', lang: 'ta-IN', localService: false },
  { name: 'Microsoft Sonia Online (Natural) - English (United Kingdom)', lang: 'en-GB', localService: false },
];
/* Chrome on Windows 11 with no Indian language pack */
const CHROME: FakeVoice[] = [
  { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true },
  { name: 'Microsoft Mark - English (United States)', lang: 'en-US', localService: true },
  { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true },
  { name: 'Google US English', lang: 'en-US', localService: false },
  { name: 'Google UK English Female', lang: 'en-GB', localService: false },
  { name: 'Google UK English Male', lang: 'en-GB', localService: false },
  { name: 'Google हिन्दी', lang: 'hi-IN', localService: false },
];

describe('the words as Ria says them', () => {
  const vh = load();
  it('says an amount with the rupee word of the language', () => {
    expect(vh.vhSpeechText('The renewal premium is ₹16,600.', 'en')).toBe('The renewal premium is 16,600 rupees.');
    expect(vh.vhSpeechText('Renewal premium ₹16,600 hai.', 'hg')).toBe('Renewal premium 16,600 rupaye hai.');
    expect(vh.vhSpeechText('प्रीमियम ₹16,600 है।', 'hi')).toBe('प्रीमियम 16,600 रुपये है।');
    expect(vh.vhSpeechText('Rs. 16600/- only', 'en')).toBe('16,600 rupees only');
    expect(vh.vhSpeechText('₹1', 'en')).toBe('1 rupee');
  });
  it('says lakhs in words in English and Hinglish, and leaves Indian grouping to Hindi voices', () => {
    expect(vh.vhSpeechText('at ₹1,44,170.', 'en')).toBe('at 1 lakh 44 thousand 170 rupees.');
    expect(vh.vhSpeechText('₹1,00,000', 'hg')).toBe('1 lakh rupaye');
    expect(vh.vhSpeechText('₹2,05,00,000', 'en')).toBe('2 crore 5 lakh rupees');
    expect(vh.vhSpeechText('₹1,44,170', 'hi')).toBe('1,44,170 रुपये');
  });
  it('reads registration numbers and their last digits one by one', () => {
    expect(vh.vhSpeechText('That\'s the registration ending 2291.', 'en')).toBe('That\'s the registration ending 2 2 9 1.');
    expect(vh.vhSpeechText('Gaadi number TN 09 AB 1234 hai.', 'hg')).toBe('Gaadi number T N, 0 9, A B, 1 2 3 4 hai.');
    expect(vh.vhSpeechText('MH12AB1234', 'en')).toBe('M H, 1 2, A B, 1 2 3 4');
    expect(vh.vhSpeechText('नंबर के आखिरी अंक 2291 हैं', 'hi')).toBe('नंबर के आखिरी अंक 2 2 9 1 हैं');
    expect(vh.vhSpeechText('registration [[d:2291]]', 'en')).toBe('registration 2 2 9 1');
    expect(vh.vhSpeechText('Policy 3001234567 is due', 'en')).toBe('Policy 3 0 0 1 2 3 4 5 6 7 is due');
  });
  it('says AI as the letters, and leaves words that only contain them alone', () => {
    expect(vh.vhSpeechText('I\'m an AI assistant calling on behalf of SSG.', 'en')).toBe('I\'m an A.I. assistant calling on behalf of SSG.');
    expect(vh.vhSpeechText('main ek AI assistant hoon', 'hg')).toBe('main ek A.I. assistant hoon');
    expect(vh.vhSpeechText('एक AI असिस्टेंट हूँ।', 'hi')).toBe('एक ए.आई. असिस्टेंट हूँ।');
    expect(vh.vhSpeechText('AIR and FAIR, AIs', 'en')).toBe('AIR and FAIR, AIs');
  });
  it('leaves dates, times and WhatsApp as they are', () => {
    const t = 'I\'ll send the link on WhatsApp. Your policy ends on 2 Dec 2026. I\'ll call at 4:05 PM.';
    expect(vh.vhSpeechText(t, 'en')).toBe(t);
  });
});

describe('pieces and pauses', () => {
  const vh = load();
  it('speaks a sentence at a time, with a longer pause after a question and none after the last', () => {
    const c = vh.vhChunks('Thank you. Do you have a minute? This call may be recorded.', 'en');
    expect(c.map(x => x.text)).toEqual(['Thank you.', 'Do you have a minute?', 'This call may be recorded.']);
    expect(c.map(x => x.pause)).toEqual([200, 240, 0]);
  });
  it('keeps Mr., Rs. and A.I. inside their sentence', () => {
    const c = vh.vhChunks('This call may be recorded. Am I speaking with Mr. Suresh Raja? Yes, I\'m Ria, an AI assistant from SSG.', 'en');
    expect(c.map(x => x.text)).toEqual(['This call may be recorded.', 'Am I speaking with Mr. Suresh Raja?', 'Yes, I\'m Ria, an A.I. assistant from SSG.']);
  });
  it('splits Hindi at the danda', () => {
    const c = vh.vhChunks('नमस्ते, मैं Ria हूँ। क्या मेरी बात सुरेश जी से हो रही है?', 'hi');
    expect(c.map(x => x.text)).toEqual(['नमस्ते, मैं Ria हूँ।', 'क्या मेरी बात सुरेश जी से हो रही है?']);
  });
  it('cuts a long sentence at its commas, every piece short enough for Chrome', () => {
    const long = 'Option two is a policy from another insurer at a slightly higher price, with roadside assistance included, zero depreciation cover on all parts, engine protection for flooded roads, and a personal accident cover for the owner driver.';
    const c = vh.vhChunks(long, 'en');
    expect(c.length).toBeGreaterThan(1);
    expect(c.every(x => [...x.text].length <= 160)).toBe(true);
    expect(c.map(x => x.text).join(' ')).toBe(long);
    expect(c.slice(0, -1).every(x => x.pause === 60)).toBe(true);
  });
  it('cuts a long piece without commas at a space', () => {
    const c = vh.vhChunks(Array(60).fill('word').join(' '), 'en', 50);
    expect(c.every(x => x.text.length <= 50)).toBe(true);
    expect(c.map(x => x.text).join(' ')).toBe(Array(60).fill('word').join(' '));
  });
  it('says nothing for an empty line', () => { expect(vh.vhChunks('  ', 'en')).toEqual([]); });
});

describe('choosing the voice', () => {
  const vh = load();
  const top = (v: FakeVoice[], lang: string) => vh.vhRank(v, lang)[0]?.voice.name ?? null;
  it('in Edge: the natural Indian women\'s voices', () => {
    expect(top(EDGE, 'en')).toBe('Microsoft Neerja Online (Natural) - English (India)');
    expect(top(EDGE, 'hg')).toBe('Microsoft Neerja Online (Natural) - English (India)');
    expect(top(EDGE, 'hi')).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
    expect(top(EDGE, 'ta')).toBe('Microsoft Pallavi Online (Natural) - Tamil (India)');
  });
  it('in Chrome without Indian voices: Google\'s women\'s voices, Google हिन्दी for Hinglish', () => {
    expect(top(CHROME, 'en')).toBe('Google UK English Female');
    expect(top(CHROME, 'hg')).toBe('Google हिन्दी');
    expect(top(CHROME, 'hi')).toBe('Google हिन्दी');
    expect(top(CHROME, 'ta')).toBe(null);
  });
  it('only voices that speak the language, a man\'s voice only when there is no other', () => {
    const v = vh.vhRank(CHROME, 'en').map(r => r.voice.name);
    expect(v).not.toContain('Google हिन्दी');
    expect(v.indexOf('Microsoft Zira - English (United States)')).toBeLessThan(v.indexOf('Google UK English Male'));
    expect(top([{ name: 'Microsoft David - English (United States)', lang: 'en-US' }], 'en')).toBe('Microsoft David - English (United States)');
  });
  it('reads Android-style locales', () => {
    expect(top([{ name: 'English India', lang: 'en_IN' }, { name: 'English US', lang: 'en_US' }], 'en')).toBe('English India');
  });
  it('keeps the person\'s own choice, when it can speak the language', () => {
    const vh2 = load();
    vh2.vhSetChoice('hg', 'Microsoft Swara Online (Natural) - Hindi (India)');
    expect(vh2.vhPickVoice('hg', EDGE)?.name).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
    vh2.vhSetChoice('hi', 'Microsoft Neerja Online (Natural) - English (India)');
    expect(vh2.vhPickVoice('hi', EDGE)?.name).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
    vh2.vhSetChoice('hg', '');
    expect(vh2.vhPickVoice('hg', EDGE)?.name).toBe('Microsoft Neerja Online (Natural) - English (India)');
  });
  it('natural voices at their own pace, older voices a little slower', () => {
    expect(vh.vhTune(EDGE[3])).toEqual({ rate: 1, pitch: 1 });
    expect(vh.vhTune(CHROME[4]).rate).toBeLessThan(1);
    const zira = vh.vhTune(EDGE[1]);
    expect(zira.rate).toBeGreaterThanOrEqual(0.9); expect(zira.rate).toBeLessThan(0.96);
    expect(zira.pitch).toBeGreaterThanOrEqual(1); expect(zira.pitch).toBeLessThanOrEqual(1.05);
  });
});

describe('the note on the call stage', () => {
  const vh = load();
  it('names the voice and points to Edge or Sarvam', () => {
    const t = vh.vhNoteText([{ lang: 'hg', name: 'Google हिन्दी', quality: 2 }, { lang: 'hi', name: 'Google हिन्दी', quality: 2 }], false);
    expect(t).toBe('Ria\'s voice for Hinglish and Hindi lines: Google हिन्दी. For the most natural voice open this page in Microsoft Edge (it has natural Indian voices), or connect Sarvam.');
  });
  it('does not send an Edge user to Edge, and says when the voice is already a natural one', () => {
    expect(vh.vhNoteText([{ lang: 'hi', name: 'Microsoft Kalpana - Hindi (India)', quality: 1 }], true)).toMatch(/For a more natural voice, connect Sarvam\.$/);
    expect(vh.vhNoteText([{ lang: 'hi', name: 'Microsoft Swara Online (Natural) - Hindi (India)', quality: 3 }], true)).not.toMatch(/Edge/);
  });
  it('says plainly when the browser has no voice for a language', () => {
    expect(vh.vhNoteText([{ lang: 'ta', name: '', quality: 0 }], false)).toMatch(/^Ria's voice for Tamil lines: none in this browser, so these lines may be silent\./);
  });
});

describe('speaking a line', () => {
  it('speaks the pieces in order with the chosen voice, then says it ended once', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const ev: string[] = [];
    const h = vh.vhSpeak('Haan ji. Aapka premium ₹16,600 hai.', 'hg', { onvoice: x => ev.push('voice:' + x.voice?.name), onstart: () => ev.push('start'), onend: () => ev.push('end') });
    expect(h).not.toBeNull();
    await until(() => !!h && h.done);
    expect(tts.spoken.map(u => u.text)).toEqual(['Haan ji.', 'Aapka premium 16,600 rupaye hai.']);
    expect(tts.spoken.every(u => u.voice?.name === 'Microsoft Neerja Online (Natural) - English (India)' && u.lang === 'en-IN' && u.rate === 1)).toBe(true);
    expect(ev).toEqual(['voice:Microsoft Neerja Online (Natural) - English (India)', 'start', 'end']);
  });
  it('waits for a voice list that comes late (Chrome)', async () => {
    const tts = new FakeTts([]);
    const vh = load(tts);
    const h = vh.vhSpeak('Namaste.', 'hi', {});
    await wait(20);
    expect(tts.spoken).toHaveLength(0);
    tts.voices = CHROME; tts.fireVoicesChanged();
    await until(() => !!h && h.done);
    expect(tts.spoken[0].voice?.name).toBe('Google हिन्दी');
  });
  it('stops at once when cancelled: no further piece, no end callback', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    let ended = false;
    const h = vh.vhSpeak('One. Two. Three.', 'en', { onend: () => { ended = true; } })!;
    await until(() => tts.spoken.length >= 1);
    h.cancel();
    await wait(600);
    expect(tts.spoken.map(u => u.text)).toEqual(['One.']);
    expect(tts.cancels).toBe(1);
    expect(ended).toBe(false);
  });
  it('a new line ends the one before', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const first = vh.vhSpeak('One. Two. Three.', 'en', {})!;
    await until(() => tts.spoken.length >= 1);
    const second = vh.vhSpeak('Next line.', 'en', {})!;
    await until(() => second.done);
    expect(tts.spoken.map(u => u.text)).toEqual(['One.', 'Next line.']);
    expect(first.done).toBe(false);
  });
  it('gives up when the browser refuses to speak, and says why', async () => {
    const tts = new FakeTts(EDGE); tts.failWith = 'not-allowed';
    const vh = load(tts);
    let err = '';
    const h = vh.vhSpeak('One. Two.', 'en', { onend: x => { err = x.error; } })!;
    await until(() => h.done);
    expect(err).toBe('not-allowed');
    expect(tts.spoken).toHaveLength(1);
  });
  it('without speech synthesis there is nothing to speak', () => {
    expect(load(null).vhSpeak('Hello.', 'en', {})).toBeNull();
  });
});
