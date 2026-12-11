/* Ria's browser voice (web-src/js/live/voice-human.js): the words as she says them, one utterance per line (pieces
   only for a very long line, no pauses added), the voice chosen from a browser's list, the queue of pieces with
   cancel, and the silent warm-up when a call joins. The page script is a classic script,
   so it runs here in a vm context with a fake speech engine; no browser and no sound. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

interface FakeVoice { name: string; lang: string; localService?: boolean; default?: boolean }
interface Utt { text: string; lang: string; voice: FakeVoice | null; rate: number; pitch: number; volume: number;
  onstart?: (e: unknown) => void; onend?: (e: unknown) => void; onerror?: (e: { error: string }) => void }
interface Chunk { text: string }
interface Handle { cancel(): void; voice: FakeVoice | null; done: boolean; error: string; caption: boolean; tone: string; gapMs: number }
interface Vh {
  vhSpeechText(t: string, lang: string): string;
  vhChunks(t: string, lang: string, max?: number, tone?: unknown): Chunk[];
  vhRank(v: FakeVoice[], lang: string): Array<{ voice: FakeVoice; score: number }>;
  vhPickVoice(lang: string, v?: FakeVoice[]): FakeVoice | null;
  vhVoiceLang(lang: string): string;
  vhSetChoice(lang: string, name: string): void;
  vhTune(v: FakeVoice | null): { rate: number; pitch: number };
  vhNoteText(used: Array<{ lang: string; name: string; quality: number; caption?: boolean }>, edge: boolean): string;
  vhSpeak(t: string, lang: string, o: { caption?: string; tone?: string | string[]; onstart?: (h: Handle) => void; onend?: (h: Handle) => void; onvoice?: (h: Handle) => void }): Handle | null;
  vhJoinTone(t: unknown): string;
  vhProsody(v: FakeVoice | null, tone?: unknown): { rate: number; pitch: number; volume: number };
  vhToneText(t: string, tone?: unknown): string;
  vhGapMs(prev: string | null, next: string): number;
  vhStop(): void;
  vhWarm(lang: string): { done: boolean } | null;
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
  log: string[] = [];
  speak(u: Utt): void { this.log.push('speak:' + u.text); this.spoken.push(u); this.queue.push(u); this.pending = true; if (!this.current) this.run(); }
  private run(): void {
    const u = this.queue.shift();
    this.pending = this.queue.length > 0;
    if (!u) { this.speaking = false; return; }
    this.current = u; this.speaking = true;
    setTimeout(() => {
      if (this.current !== u) return;
      if (this.failWith) { this.current = null; u.onerror?.({ error: this.failWith }); this.run(); return; }
      u.onstart?.({}); this.log.push('start:' + u.text);
      setTimeout(() => { if (this.current !== u) return; this.current = null; this.log.push('end:' + u.text); u.onend?.({}); this.run(); }, 5);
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
  runInContext(SRC + '\n;this.__vh = { vhSpeechText, vhChunks, vhRank, vhPickVoice, vhVoiceLang, vhSetChoice, vhTune, vhNoteText, vhSpeak, vhStop, vhWarm, vhJoinTone, vhProsody, vhToneText, vhGapMs };', ctx);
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
/* Windows 11 with the Hindi and English (India) language packs, offline: only the computer's own voices */
const WINDOWS_LOCAL: FakeVoice[] = [
  { name: 'Microsoft David - English (United States)', lang: 'en-US', localService: true, default: true },
  { name: 'Microsoft Zira - English (United States)', lang: 'en-US', localService: true },
  { name: 'Microsoft Ravi - English (India)', lang: 'en-IN', localService: true },
  { name: 'Microsoft Heera - English (India)', lang: 'en-IN', localService: true },
  { name: 'Microsoft Hemant - Hindi (India)', lang: 'hi-IN', localService: true },
  { name: 'Microsoft Kalpana - Hindi (India)', lang: 'hi-IN', localService: true },
];
/* Chrome on Windows with the Indian language packs: Google's network voices and the computer's own */
const CHROME_IN: FakeVoice[] = [...WINDOWS_LOCAL, ...CHROME.filter(v => !v.localService)];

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
  it('reads a Hinglish line\'s Devanagari spoken form as Hindi (rupee word, AI)', () => {
    expect(vh.vhSpeechText('रिन्यूअल प्रीमियम 9,870 रुपये है।', 'hg')).toBe('रिन्यूअल प्रीमियम 9,870 रुपये है।');
    expect(vh.vhSpeechText('प्रीमियम ₹16,600 है।', 'hg')).toBe('प्रीमियम 16,600 रुपये है।');
    expect(vh.vhSpeechText('एक AI असिस्टेंट।', 'hg')).toBe('एक एआई असिस्टेंट।');
  });
  it('says AI as the letters, and leaves words that only contain them alone', () => {
    expect(vh.vhSpeechText('I\'m an AI assistant calling on behalf of SSG.', 'en')).toBe('I\'m an A.I. assistant calling on behalf of SSG.');
    expect(vh.vhSpeechText('main ek AI assistant hoon', 'hg')).toBe('main ek A.I. assistant hoon');
    expect(vh.vhSpeechText('एक AI असिस्टेंट हूँ।', 'hi')).toBe('एक एआई असिस्टेंट हूँ।');
    expect(vh.vhSpeechText('AIR and FAIR, AIs', 'en')).toBe('AIR and FAIR, AIs');
  });
  it('leaves dates, times and WhatsApp as they are', () => {
    const t = 'I\'ll send the link on WhatsApp. Your policy ends on 2 Dec 2026. I\'ll call at 4:05 PM.';
    expect(vh.vhSpeechText(t, 'en')).toBe(t);
  });
});

describe('one utterance per line', () => {
  const vh = load();
  it('says a line of several sentences as one piece, with nothing added between its sentences', () => {
    const c = vh.vhChunks('Thank you. Do you have a minute? This call may be recorded.', 'en');
    expect(c).toEqual([{ text: 'Thank you. Do you have a minute? This call may be recorded.' }]);
    expect(vh.vhChunks('नमस्ते, मैं Ria हूँ। क्या मेरी बात सुरेश जी से हो रही है?', 'hi')).toHaveLength(1);
  });
  it('a line up to 220 characters is one piece', () => {
    const line = Array(44).fill('word').join(' ') + '.';
    expect([...line].length).toBeLessThanOrEqual(220);
    expect(vh.vhChunks(line, 'en')).toEqual([{ text: line }]);
  });
  const s1 = 'Option two is a policy from another insurer at a slightly higher price, with roadside assistance.';
  const s2 = 'It has zero depreciation cover on all parts and engine protection for flooded roads, as you asked.';
  const s3 = 'It also has a personal accident cover for the owner driver. Shall I tell you the price?';
  it('a longer line is cut only at sentence ends, as few pieces as fit in 220 characters', () => {
    const c = vh.vhChunks(s1 + ' ' + s2 + ' ' + s3, 'en');
    expect(c.map(x => x.text)).toEqual([s1 + ' ' + s2, s3]);
    expect(c.every(x => [...x.text].length <= 220)).toBe(true);
  });
  it('keeps Mr., Rs. and A.I. inside their sentence when it cuts', () => {
    const c = vh.vhChunks('This call may be recorded. Am I speaking with Mr. Suresh Raja? Yes, I\'m Ria, an AI assistant from SSG.', 'en', 45);
    expect(c.map(x => x.text)).toEqual(['This call may be recorded.', 'Am I speaking with Mr. Suresh Raja?', 'Yes, I\'m Ria, an A.I. assistant from SSG.']);
  });
  it('a single sentence longer than the limit is cut at its commas', () => {
    const long = 'Option two is a policy from another insurer at a slightly higher price, with roadside assistance included, zero depreciation cover on all parts, engine protection for flooded roads, a personal accident cover for the owner driver, and a free inspection of the car at your home on a day of your choice.';
    const c = vh.vhChunks(long, 'en');
    expect(c.length).toBeGreaterThan(1);
    expect(c.every(x => [...x.text].length <= 220)).toBe(true);
    expect(c[0]!.text.endsWith(',')).toBe(true);
    expect(c.map(x => x.text).join(' ')).toBe(long);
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
  it('in Edge: the natural Indian women\'s voices; Hinglish with the Hindi one (it is spoken from Devanagari)', () => {
    expect(top(EDGE, 'en')).toBe('Microsoft Neerja Online (Natural) - English (India)');
    expect(top(EDGE, 'hg')).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
    expect(top(EDGE, 'hi')).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
    expect(top(EDGE, 'ta')).toBe('Microsoft Pallavi Online (Natural) - Tamil (India)');
  });
  it('in Chrome without Indian voices: Google\'s women\'s voices, Google हिन्दी for Hinglish', () => {
    expect(top(CHROME, 'en')).toBe('Google UK English Female');
    expect(top(CHROME, 'hg')).toBe('Google हिन्दी');
    expect(top(CHROME, 'hi')).toBe('Google हिन्दी');
    expect(top(CHROME, 'ta')).toBe(null);
  });
  it('Hindi and Hinglish: natural hi-IN, then Google हिन्दी, then Kalpana, Hemant last; never an English voice', () => {
    const names = (v: FakeVoice[], lang: string) => vh.vhRank(v, lang).map(r => r.voice.name);
    expect(names([...EDGE, ...CHROME_IN], 'hi')).toEqual([
      'Microsoft Swara Online (Natural) - Hindi (India)', 'Google हिन्दी', 'Microsoft Kalpana - Hindi (India)',
      'Microsoft Madhur Online (Natural) - Hindi (India)', 'Microsoft Hemant - Hindi (India)',
    ]);
    expect(names([...EDGE, ...CHROME_IN], 'hg')).toEqual(names([...EDGE, ...CHROME_IN], 'hi'));
    expect(top(WINDOWS_LOCAL, 'hg')).toBe('Microsoft Kalpana - Hindi (India)');
    expect(top(CHROME.filter(v => !/हिन्दी/.test(v.name)), 'hg')).toBe(null);
    expect(vh.vhVoiceLang('hg')).toBe('hi');
  });
  it('English: Neerja, then Google UK English Female, Google US English, then Heera, Ravi only after the women\'s voices', () => {
    const names = vh.vhRank([...EDGE.filter(v => !/Sonia/.test(v.name)), ...CHROME_IN], 'en').map(r => r.voice.name);
    expect(names.slice(0, 4)).toEqual(['Microsoft Neerja Online (Natural) - English (India)', 'Google UK English Female', 'Google US English', 'Microsoft Heera - English (India)']);
    expect(names.indexOf('Microsoft Ravi - English (India)')).toBeGreaterThan(names.indexOf('Microsoft Zira - English (United States)'));
    expect(top(WINDOWS_LOCAL, 'en')).toBe('Microsoft Heera - English (India)');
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
  it('keeps the person\'s own choice, when it can speak the language, one choice for Hindi and Hinglish', () => {
    const vh2 = load();
    vh2.vhSetChoice('hg', 'Microsoft Madhur Online (Natural) - Hindi (India)');
    expect(vh2.vhPickVoice('hg', EDGE)?.name).toBe('Microsoft Madhur Online (Natural) - Hindi (India)');
    expect(vh2.vhPickVoice('hi', EDGE)?.name).toBe('Microsoft Madhur Online (Natural) - Hindi (India)');
    // a voice that cannot speak Hindi is not taken
    vh2.vhSetChoice('hi', 'Microsoft Neerja Online (Natural) - English (India)');
    expect(vh2.vhPickVoice('hi', EDGE)?.name).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
    vh2.vhSetChoice('hg', '');
    expect(vh2.vhPickVoice('hg', EDGE)?.name).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
  });
  it('natural and Google voices at their own pace and pitch, the computer\'s own voices a little slower', () => {
    expect(vh.vhTune(EDGE[3])).toEqual({ rate: 1, pitch: 1 });
    expect(vh.vhTune(EDGE[5])).toEqual({ rate: 1, pitch: 1 });
    expect(vh.vhTune(CHROME[4])).toEqual({ rate: 1, pitch: 1 });
    expect(vh.vhTune(CHROME[6])).toEqual({ rate: 1, pitch: 1 });
    const zira = vh.vhTune(EDGE[1]);
    expect(zira.rate).toBeGreaterThanOrEqual(0.9); expect(zira.rate).toBeLessThan(0.96);
    expect(zira.pitch).toBeGreaterThanOrEqual(1); expect(zira.pitch).toBeLessThanOrEqual(1.05);
  });
});

describe('the note on the call stage', () => {
  const vh = load();
  it('names the voice and points to Edge or Sarvam', () => {
    const t = vh.vhNoteText([{ lang: 'hg', name: 'Google हिन्दी', quality: 2 }, { lang: 'hi', name: 'Google हिन्दी', quality: 2 }], false);
    expect(t).toBe('Ria\'s voice for Hinglish and Hindi lines: Google हिन्दी. Google\'s voices need the internet. For the most natural voice open this page in Microsoft Edge (it has natural Indian voices), or connect Sarvam.');
  });
  it('says plainly when the voice is a robotic one of the computer, and how to get a natural one', () => {
    const t = vh.vhNoteText([{ lang: 'hg', name: 'Microsoft Kalpana - Hindi (India)', quality: 1 }], false);
    expect(t).toBe('Ria\'s voice for Hinglish lines: Microsoft Kalpana - Hindi (India). This is a voice installed on this computer and it sounds robotic. For a natural voice open this page in Microsoft Edge (natural voices: Swara for Hindi, Neerja for English), or Chrome with an internet connection (Google हिन्दी), or connect Sarvam.');
    expect(vh.vhNoteText([{ lang: 'en', name: 'Microsoft Heera - English (India)', quality: 1 }], false)).toMatch(/robotic\. For a natural voice open this page in Microsoft Edge \(natural voices: Neerja/);
    // Edge showing only the computer's voices is offline
    expect(vh.vhNoteText([{ lang: 'hi', name: 'Microsoft Kalpana - Hindi (India)', quality: 1 }], true)).toMatch(/robotic\. For a natural voice make sure this computer is online/);
  });
  it('says when Hinglish is read from its English letters because the browser has no Hindi voice', () => {
    expect(vh.vhNoteText([{ lang: 'hg', name: 'Google UK English Female', quality: 2, caption: true }], false)).toMatch(/no Hindi voice, so Hinglish is read from its English letters\./);
  });
  it('does not send an Edge user to Edge, and says when the voice is already a natural one', () => {
    expect(vh.vhNoteText([{ lang: 'hi', name: 'Google हिन्दी', quality: 2 }], true)).toMatch(/For a more natural voice, connect Sarvam\.$/);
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
    const h = vh.vhSpeak('हाँ जी। आपका प्रीमियम 16,600 रुपये है।', 'hg', { caption: 'Haan ji. Aapka premium ₹16,600 hai.', onvoice: x => ev.push('voice:' + x.voice?.name), onstart: () => ev.push('start'), onend: () => ev.push('end') });
    expect(h).not.toBeNull();
    await until(() => !!h && h.done);
    expect(tts.spoken.map(u => u.text)).toEqual(['हाँ जी। आपका प्रीमियम 16,600 रुपये है।']);
    expect(tts.spoken.every(u => u.voice?.name === 'Microsoft Swara Online (Natural) - Hindi (India)' && u.lang === 'hi-IN' && u.rate === 1 && u.pitch === 1 && u.volume === 1)).toBe(true);
    expect(ev).toEqual(['voice:Microsoft Swara Online (Natural) - Hindi (India)', 'start', 'end']);
  });
  it('reads the Roman caption with the English voice when the browser has no Hindi voice', async () => {
    const tts = new FakeTts(CHROME.filter(v => !/हिन्दी/.test(v.name)));
    const vh = load(tts);
    const h = vh.vhSpeak('आपका प्रीमियम 16,600 रुपये है।', 'hg', { caption: 'Aapka premium ₹16,600 hai.' })!;
    await until(() => h.done);
    expect(h.caption).toBe(true);
    expect(tts.spoken.map(u => u.text)).toEqual(['Aapka premium 16,600 rupaye hai.']);
    expect(tts.spoken[0].voice?.name).toBe('Google UK English Female');
  });
  it('keeps one voice per language on the page, even when a better one is listed later', async () => {
    const tts = new FakeTts(WINDOWS_LOCAL);
    const vh = load(tts);
    const a = vh.vhSpeak('नमस्ते।', 'hg', {})!;
    await until(() => a.done);
    tts.voices = [...EDGE, ...WINDOWS_LOCAL];
    const b = vh.vhSpeak('जी।', 'hi', {})!;
    await until(() => b.done);
    expect(tts.spoken.map(u => u.voice?.name)).toEqual(['Microsoft Kalpana - Hindi (India)', 'Microsoft Kalpana - Hindi (India)']);
    // English has its own voice; the person's choice starts a new one
    const c = vh.vhSpeak('Hello.', 'en', {})!;
    await until(() => c.done);
    expect(tts.spoken[2].voice?.name).toBe('Microsoft Neerja Online (Natural) - English (India)');
    vh.vhSetChoice('hi', '');
    const d = vh.vhSpeak('जी।', 'hg', {})!;
    await until(() => d.done);
    expect(tts.spoken[3].voice?.name).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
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
  const LONG = ['Option two is a policy from another insurer at a slightly higher price, with roadside assistance.',
    'It has zero depreciation cover on all parts and engine protection for flooded roads, as you asked.',
    'It also has a personal accident cover for the owner driver.'];
  it('a long line in pieces: each next piece starts as the one before ends, with no pause', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const h = vh.vhSpeak(LONG.join(' '), 'en', {})!;
    await until(() => h.done);
    expect(tts.spoken.map(u => u.text)).toEqual([LONG[0] + ' ' + LONG[1], LONG[2]]);
    const i = tts.log.indexOf('end:' + LONG[0] + ' ' + LONG[1]);
    expect(tts.log[i + 1]).toBe('speak:' + LONG[2]);
  });
  it('stops at once when cancelled: no further piece, no end callback', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    let ended = false;
    const h = vh.vhSpeak(LONG.join(' '), 'en', { onend: () => { ended = true; } })!;
    await until(() => tts.spoken.length >= 1);
    h.cancel();
    await wait(600);
    expect(tts.spoken.map(u => u.text)).toEqual([LONG[0] + ' ' + LONG[1]]);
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
    expect(tts.spoken.map(u => u.text)).toEqual(['One. Two. Three.', 'Next line.']);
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

describe('warming the voice when a call joins', () => {
  it('one silent utterance in the voice her lines will use: volume 0, no word in it', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const w = vh.vhWarm('hg')!;
    expect(w).not.toBeNull();
    await until(() => w.done);
    expect(tts.spoken).toHaveLength(1);
    const u = tts.spoken[0]!;
    expect(u.volume).toBe(0);
    expect(u.text).not.toMatch(/[\p{L}\p{N}]/u);
    expect(u.voice?.name).toBe('Microsoft Swara Online (Natural) - Hindi (India)');
  });
  it('her first line, coming while it runs, is not cut and is the first thing that can be heard', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    vh.vhWarm('en');
    const ev: string[] = [];
    const h = vh.vhSpeak('Hello, I\'m Ria, an AI assistant.', 'en', { onstart: () => ev.push('start'), onend: () => ev.push('end') })!;
    await until(() => h.done);
    expect(tts.cancels).toBe(0);
    expect(tts.spoken.map(u => [u.text, u.volume])).toEqual([['.', 0], ['Hello, I\'m Ria, an A.I. assistant.', 1]]);
    expect(tts.spoken.filter(u => u.volume > 0)[0]!.text).toMatch(/A\.I\. assistant/);
    expect(ev).toEqual(['start', 'end']);
  });
  it('is not done while something is being said, or without a voice for the language', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const h = vh.vhSpeak('Hello.', 'en', {})!;
    expect(vh.vhWarm('en')).toBeNull();
    await until(() => h.done);
    const w = vh.vhWarm('xx');
    await until(() => !w || w.done);
    expect(tts.spoken.map(u => u.text)).toEqual(['Hello.']);
    expect(load(null).vhWarm('en')).toBeNull();
  });
});

/* The tone of a line (ria.line `tone`, src/core/langs/tone.ts): small changes of rate, pitch and volume, a question
   mark kept, commas for breath in figures, and a short pause between lines said back to back. */
const TONES = ['neutral', 'warm', 'apology', 'important', 'question', 'bright'];
describe('the tone of a line', () => {
  const vh = load();
  const neerja = EDGE[3], swara = EDGE[5], googleHi = CHROME[6], kalpana = WINDOWS_LOCAL[5];
  it('says an apology slower and softer, figures slower, a greeting a little quicker and higher', () => {
    expect(vh.vhProsody(swara, 'neutral')).toEqual({ rate: 1, pitch: 1, volume: 1 });
    expect(vh.vhProsody(swara, undefined)).toEqual({ rate: 1, pitch: 1, volume: 1 });
    expect(vh.vhProsody(swara, 'apology')).toEqual({ rate: 0.93, pitch: 0.97, volume: 0.9 });
    expect(vh.vhProsody(neerja, 'important')).toEqual({ rate: 0.92, pitch: 1, volume: 1 });
    expect(vh.vhProsody(neerja, 'warm')).toEqual({ rate: 0.96, pitch: 0.99, volume: 1 });
    expect(vh.vhProsody(googleHi, 'question')).toEqual({ rate: 1, pitch: 1.02, volume: 1 });
    expect(vh.vhProsody(googleHi, 'bright')).toEqual({ rate: 1.04, pitch: 1.03, volume: 1 });
    expect(vh.vhProsody(swara, 'shouting')).toEqual({ rate: 1, pitch: 1, volume: 1 });
  });
  it('keeps every tone, on every kind of voice, within small changes natural voices take well', () => {
    for (const v of [neerja, swara, googleHi, kalpana, EDGE[1], null]) {
      for (const t of TONES) {
        const p = vh.vhProsody(v, t);
        expect(p.rate).toBeGreaterThanOrEqual(0.85); expect(p.rate).toBeLessThanOrEqual(1.1);
        expect(p.pitch).toBeGreaterThanOrEqual(0.95); expect(p.pitch).toBeLessThanOrEqual(1.05);
        expect(p.volume).toBeGreaterThanOrEqual(0.9); expect(p.volume).toBeLessThanOrEqual(1);
      }
    }
    // an older voice keeps its own slower base under the tone
    expect(vh.vhProsody(kalpana, 'important').rate).toBeLessThan(vh.vhProsody(swara, 'important').rate);
  });
  it('carries lines said together in the tone that matters most', () => {
    expect(vh.vhJoinTone(['bright', 'important', 'question'])).toBe('important');
    expect(vh.vhJoinTone(['question', 'apology'])).toBe('apology');
    expect(vh.vhJoinTone(['neutral', undefined, 'question'])).toBe('question');
    expect(vh.vhJoinTone([])).toBe('neutral');
    expect(vh.vhJoinTone('toString')).toBe('neutral');
  });
  it('gives a question its question mark back and figures a comma to breathe at, and adds no words', () => {
    expect(vh.vhToneText('Shall I renew it for you', 'question')).toBe('Shall I renew it for you?');
    expect(vh.vhToneText('क्या मैं इसे रिन्यू कर दूँ?', 'question')).toBe('क्या मैं इसे रिन्यू कर दूँ?');
    expect(vh.vhToneText('So, shall I renew it.', 'question')).toBe('So, shall I renew it.');
    expect(vh.vhToneText('Premium: 16,600 rupees; NCB 20 percent.', 'important')).toBe('Premium, 16,600 rupees, NCB 20 percent.');
    expect(vh.vhToneText('We will call at 10:30 tomorrow.', 'important')).toBe('We will call at 10:30 tomorrow.');
    expect(vh.vhToneText('Premium: 16,600 rupees', 'neutral')).toBe('Premium: 16,600 rupees');
    for (const t of TONES) {
      const words = (x: string) => x.match(/[\p{L}\p{N}]+/gu) ?? [];
      const line = 'Sorry, I didn\'t quite get that; could you say yes or no';
      expect(words(vh.vhToneText(line, t))).toEqual(words(line));
    }
  });
  it('splits by tone only as before: a line up to 220 characters stays one utterance', () => {
    const line = 'Your hatchback insurance with ICICI Lombard ends on 30 November: that\'s the registration ending 3358; the renewal premium is ₹16,600.';
    const c = vh.vhChunks(line, 'en', 0, 'important');
    expect(c).toHaveLength(1);
    expect(c[0].text).toBe('Your hatchback insurance with ICICI Lombard ends on 30 November, that\'s the registration ending 3 3 5 8, the renewal premium is 16,600 rupees.');
  });
  it('adds no pause before the first line of a reply, and at most 150 ms between lines said back to back', () => {
    for (const n of TONES) expect(vh.vhGapMs(null, n)).toBe(0);
    for (const p of TONES) for (const n of TONES) { const g = vh.vhGapMs(p, n); expect(g).toBeGreaterThanOrEqual(0); expect(g).toBeLessThanOrEqual(150); }
    expect(vh.vhGapMs('apology', 'question')).toBe(150);
    expect(vh.vhGapMs('warm', 'neutral')).toBe(150);
    expect(vh.vhGapMs('bright', 'important')).toBe(120);
    expect(vh.vhGapMs('neutral', 'question')).toBe(0);
    expect(vh.vhGapMs('question', 'bright')).toBe(0);
  });
});

describe('speaking a line in its tone', () => {
  it('speaks with the tone\'s rate, pitch and volume; with no tone exactly as before', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const a = vh.vhSpeak('Sorry, I didn\'t quite get that. Could you just say yes or no?', 'en', { tone: 'apology' })!;
    await until(() => a.done);
    expect(a.tone).toBe('apology');
    expect(tts.spoken[0]).toMatchObject({ rate: 0.93, pitch: 0.97, volume: 0.9 });
    await wait(450);
    const b = vh.vhSpeak('Hello.', 'en', {})!;
    await until(() => b.done);
    expect(tts.spoken[1]).toMatchObject({ rate: 1, pitch: 1, volume: 1 });
  });
  it('says the lines of one turn in their strongest tone', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const h = vh.vhSpeak('हाँ जी। आपका प्रीमियम 16,600 रुपये है। क्या मैं इसे रिन्यू कर दूँ?', 'hg', { tone: ['neutral', 'important', 'question'] })!;
    await until(() => h.done);
    expect(tts.spoken).toHaveLength(1);
    expect(tts.spoken[0]).toMatchObject({ rate: 0.92, pitch: 1, volume: 1 });
  });
  it('starts the first line of a reply at once, and pauses briefly after an apology before the next line', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const t0 = Date.now();
    const a = vh.vhSpeak('Sorry about that.', 'en', { tone: 'apology' })!;
    await until(() => a.done);
    expect(a.gapMs).toBe(0);
    expect(Date.now() - t0).toBeLessThan(120);
    const endA = Date.now();
    const b = vh.vhSpeak('Shall I renew it for you?', 'en', { tone: 'question' })!;
    let startedB = 0;
    await until(() => { if (!startedB && tts.log.includes('start:Shall I renew it for you?')) startedB = Date.now(); return b.done; });
    expect(b.gapMs).toBeGreaterThan(100);
    expect(b.gapMs).toBeLessThanOrEqual(150);
    expect(startedB - endA).toBeGreaterThanOrEqual(100);
    expect(startedB - endA).toBeLessThan(150 + 60);
    // a line long after the last one (the person spoke in between) starts at once
    await wait(450);
    const c = vh.vhSpeak('Thank you.', 'en', { tone: 'bright' })!;
    await until(() => c.done);
    expect(c.gapMs).toBe(0);
  });
  it('never pauses before a line that follows a neutral one, and a cancelled line leaves no pause behind', async () => {
    const tts = new FakeTts(EDGE);
    const vh = load(tts);
    const a = vh.vhSpeak('Sure.', 'en', {})!;
    await until(() => a.done);
    const b = vh.vhSpeak('Shall I renew it?', 'en', { tone: 'question' })!;
    await until(() => b.done);
    expect(b.gapMs).toBe(0);
    await wait(450);
    const c = vh.vhSpeak('I understand.', 'en', { tone: 'warm' })!;
    c.cancel();
    const d = vh.vhSpeak('Yes?', 'en', { tone: 'question' })!;
    await until(() => d.done);
    expect(d.gapMs).toBe(0);
  });
});

