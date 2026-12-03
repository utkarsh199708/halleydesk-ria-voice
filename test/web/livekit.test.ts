/* The browser side of a LiveKit call (web-src/js/live/livekit.js), the parts that decide what is heard:
   - the echo guard: her own line heard back by the microphone, in the caption (Roman Hinglish) or the spoken form
     (Devanagari, what a hi-IN recogniser writes), is not sent as the customer's words;
   - the microphone gate: while the browser speaks her lines the microphone sent to the call is muted (recognition
     keeps running), opened again 250 ms after the last one ends, and the server is told 'speaking' / 'done' on
     ria.voice;
   - barge-in: her echo taken off what is recognised (lkStripEcho), and the customer's own words while she speaks
     stop her at once ('stopped' on ria.voice, her voice cancelled, the microphone open, the words sent);
   - recognition follows a language change at once (aborted and started again in the new locale);
   - the queue of her lines (ria.line with seq and key): said back to back in seq order, one utterance each, a line
     with a recording between them waited for by its call audio;
   - early finalize: words unchanged for 600 ms are sent, and the recogniser's later final of them is not;
   - the silent warm-up of the voice when the call joins;
   - what a recognition error means and what the person is told (Edge included).
   The page scripts are classic scripts, so voice-human.js and livekit.js run here in one vm context with a fake
   speech engine, a fake recogniser and a fake LiveKit room; no browser, no sound. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { afterEach, describe, expect, it, vi } from 'vitest';

const dir = join(__dirname, '..', '..', 'web-src', 'js', 'live');
const VH_SRC = readFileSync(join(dir, 'voice-human.js'), 'utf8');
const LK_SRC = readFileSync(join(dir, 'livekit.js'), 'utf8');

interface Gate { st: 'open' | 'held' | 'releasing'; key: string; until: number }
interface Plan { words: string; stop: boolean; locale: string; count: string }
interface Sent { topic: string; body: Record<string, unknown> }
/* the session object of livekit.js, as far as these tests touch it */
type Sess = Record<string, unknown> & { gate: Gate; lines: string[]; sr: FakeRec | null; lang: string; srBlocked: string;
  vq: unknown[]; level: { mic: number; rem: number }; an: Record<string, unknown>; riaActive: boolean; lastRia: number };
interface Line { text: string; lang?: string; speak?: string; key?: string; seq?: number; voiced?: boolean; ms?: number }
interface Lk {
  lkNorm(t: string): string;
  lkEchoOf(t: string, lines: string[]): boolean;
  lkGate(): Gate;
  lkGateStep(g: Gate, ev: string, now: number, key?: string): string;
  lkSrErrorPlan(err: string, o: { locale?: string; lang?: string; edge?: boolean; fails?: number; noSpeech?: number }): Plan;
  lkLineIn(s: Sess, m: Line): void;
  lkQueueRun(s: Sess, now: number): void;
  lkSpeakStop(s: Sess): void;
  lkSend(s: Sess, m: { text: string; source: string }): boolean;
  lkJoin(s: Sess): Promise<void>;
  lkEnd(s: Sess): void;
  lkGateTick(s: Sess, now: number): void;
  lkListen(s: Sess): void;
  lkEcho(s: Sess, t: string): boolean;
  lkStripEcho(t: string, lines: string[]): { echo: string; rest: string };
  lkBargeWords(t: string, lines: string[]): boolean;
  lkCustomerPart(t: string, lines: string[], strict: boolean): string;
  LK: { settings: unknown };
}

interface FUtt { text: string; volume?: number; onstart?: () => void; onend?: () => void; onerror?: (e: { error: string }) => void }
class FakeTts {
  spoken: string[] = [];
  utts: FUtt[] = [];
  log: string[] = [];
  speaking = false;
  pending = false;
  /* how long each utterance takes to start (an online voice fetching its audio) and to be said */
  startMs = 1;
  sayMs = 40;
  private queue: FUtt[] = [];
  private current: FUtt | null = null;
  getVoices() { return [{ name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' }, { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' }]; }
  addEventListener(): void { /* voices are listed at once */ }
  removeEventListener(): void { /* nothing */ }
  /* the browser's own queue: an utterance given while another is said waits for it */
  speak(u: FUtt): void {
    this.spoken.push(u.text); this.utts.push(u); this.log.push('speak:' + u.text);
    this.queue.push(u); if (!this.current) this.run();
  }
  private run(): void {
    const u = this.queue.shift();
    if (!u) { if (!this.current) { this.speaking = false; this.pending = false; } return; }
    this.current = u; this.speaking = true; this.pending = this.queue.length > 0;
    setTimeout(() => {
      if (this.current !== u) return;
      this.log.push('start:' + u.text); u.onstart?.();
      setTimeout(() => { if (this.current !== u) return; this.log.push('end:' + u.text); this.current = null; u.onend?.(); this.run(); }, this.sayMs);
    }, this.startMs);
  }
  cancel(): void { const c = this.current; this.queue = []; this.current = null; this.speaking = false; this.pending = false; c?.onerror?.({ error: 'interrupted' }); }
  resume(): void { /* never paused */ }
}

class FakeRec {
  static all: FakeRec[] = [];
  lang = ''; continuous = false; interimResults = false; maxAlternatives = 1;
  started = false; aborted = false; stopped = false; endOnStop = true;
  onresult: ((e: unknown) => void) | null = null;
  onerror: ((e: { error: string }) => void) | null = null;
  onend: (() => void) | null = null;
  constructor() { FakeRec.all.push(this); }
  start(): void { this.started = true; }
  stop(): void { this.stopped = true; if (this.endOnStop) this.onend?.(); }
  abort(): void { this.aborted = true; this.onerror?.({ error: 'aborted' }); this.onend?.(); }
  /* results as Chrome gives them: a list of results, each a list of alternatives with isFinal */
  hear(parts: Array<{ t: string; final: boolean }>): void {
    const results = parts.map(p => Object.assign([{ transcript: p.t }], { isFinal: p.final }));
    this.onresult?.({ resultIndex: 0, results });
  }
  fail(error: string): void { this.onerror?.({ error }); this.onend?.(); }
  /* results kept over the recogniser's life, as Chrome keeps them in continuous mode: words not yet final are
     the last result, and become final at the same index */
  res: Array<{ t: string; final: boolean }> = [];
  interim(t: string): void {
    const last = this.res[this.res.length - 1];
    if (last && !last.final) last.t = t; else this.res.push({ t, final: false });
    this.emit();
  }
  final(t: string): void {
    const last = this.res[this.res.length - 1];
    if (last && !last.final) { last.t = t; last.final = true; } else this.res.push({ t, final: true });
    this.emit();
  }
  private emit(): void {
    const results = this.res.map(p => Object.assign([{ transcript: p.t }], { isFinal: p.final }));
    this.onresult?.({ resultIndex: this.res.length - 1, results });
  }
}

function load(o: { tts?: boolean; ua?: string; extra?: Record<string, unknown> } = {}): { lk: Lk; tts: FakeTts | null } {
  const tts = o.tts === false ? null : new FakeTts();
  const window: Record<string, unknown> = { addEventListener() { /* pagehide */ }, webkitSpeechRecognition: FakeRec };
  if (tts) {
    window.speechSynthesis = tts;
    window.SpeechSynthesisUtterance = function (this: Record<string, unknown>, text: string) { this.text = text; };
  }
  const noop = function () { return ''; };
  const ctx = createContext({
    window, navigator: { userAgent: o.ua || 'Mozilla/5.0 Chrome/131.0' },
    document: { addEventListener() { /* clicks */ }, createElement() { return {}; } },
    localStorage: { getItem: () => null, setItem() { /* kept */ }, removeItem() { /* gone */ } },
    setTimeout, clearTimeout, setInterval, clearInterval, Date, TextEncoder, TextDecoder,
    liveStart: noop, liveHydrate: noop, liveMerge: noop, lcStart: noop, lcSummary: noop, liveCallEvent: noop,
    renderConnChip: noop, renderWindowChip: noop, lcIdle: noop, lcPaint: noop,
    displayText: (t: string) => String(t).replace(/\[\[d:([^\]]+)\]\]/g, '$1'),
    langName: (c: string) => ({ en: 'English', hi: 'Hindi', hg: 'Hinglish' } as Record<string, string>)[c] || c,
    esc: (t: string) => t,
    LC: { calls: {}, sel: null, views: {} }, lcWave: noop,
    ...(o.extra || {}),
  });
  runInContext(VH_SRC + '\n' + LK_SRC + '\n;this.__lk = { lkNorm, lkEchoOf, lkGate, lkGateStep, lkSrErrorPlan, lkLineIn, lkQueueRun, lkSpeakStop, lkSend, lkJoin, lkEnd, lkGateTick, lkListen, lkEcho, lkStripEcho, lkBargeWords, lkCustomerPart, LK };', ctx);
  const lk = (ctx as unknown as { __lk: Lk }).__lk;
  /* lines start at once in these tests; the grouping wait has its own test */
  (lk.LK as Record<string, unknown>).groupMs = 0;
  return { lk, tts };
}

/* a fake call bar: the elements lkHearSet writes to */
function fakeBar(): { bar: { querySelector(sel: string): Record<string, unknown> | null; classList: { toggle(): void } }; el: Record<string, { textContent: string; hidden: boolean }> } {
  const el: Record<string, { textContent: string; hidden: boolean }> = {};
  for (const id of ['lkHearNow', 'lkHearSent', 'lkHearErr', 'lkMicL', 'lkNote', 'lkVoice']) el[id] = { textContent: '', hidden: id === 'lkHearErr', ...(id === 'lkVoice' ? { dataset: {} } : {}) };
  return { el, bar: { querySelector: (sel: string) => el[sel.replace('#', '')] ?? null, classList: { toggle() { /* drawn */ } } } };
}

function session(lk: Lk) {
  const sent: Sent[] = [];
  const mic = { muted: false, mutes: 0, unmutes: 0, mute() { this.muted = true; this.mutes++; return Promise.resolve(); }, unmute() { this.muted = false; this.unmutes++; return Promise.resolve(); } };
  const { bar, el } = fakeBar();
  const s = {
    callId: 'C-1', lang: 'hg', ended: false, joined: true, reconnecting: false, queue: [], sent: 0, lastRia: 0, lines: [] as string[],
    level: { mic: 0, rem: 0 }, riaActive: false, vq: [], vqN: 0, vqBusy: false, vqAgain: false, ttsItem: null, srStable: null, srEarly: null,
    room: { localParticipant: { publishData: (data: Uint8Array, opts: { topic: string }) => { sent.push({ topic: opts.topic, body: JSON.parse(new TextDecoder().decode(data)) }); return Promise.resolve(); } } },
    mic, bar, say: null, hold: 0, an: {} as Record<string, unknown>,
    gate: lk.lkGate(), tts: null, ttsKey: '', ttsOpen: false,
    sr: null as FakeRec | null, srBlocked: '', srFails: 0, srAlt: {}, srNoSpeech: 0, srQuick: 0, srAt: 0, srHeard: false, srPausing: false, srErrKeep: false,
  } as unknown as Sess;
  return { s, sent, mic, el };
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));
async function until(f: () => boolean, ms = 3000): Promise<void> {
  const end = Date.now() + ms;
  while (!f()) { if (Date.now() > end) throw new Error('timed out'); await wait(5); }
}
const voiceMsgs = (sent: Sent[]) => sent.filter(m => m.topic === 'ria.voice').map(m => m.body.state + ':' + (m.body.key ?? ''));
const heard = (sent: Sent[]) => sent.filter(m => m.topic === 'ria.heard').map(m => m.body.text);
/* a browser-spoken line (voiced: false), as the server sends it */
const line = (seq: number, text: string, speak = ''): Line => ({ text, lang: 'hg', ...(speak ? { speak } : {}), key: 'L' + seq, seq, voiced: false });

describe('echo guard', () => {
  const { lk } = load();
  it('keeps the vowel signs of Devanagari words (they are marks, not letters) and evens out nukta and chandrabindu', () => {
    expect(lk.lkNorm('नमस्ते, मैं रिया बोल रही हूँ।')).toBe('नमस्ते मैं रिया बोल रही हूं');
    expect(lk.lkNorm('ज़रूर')).toBe(lk.lkNorm('जरूर'));
    expect(lk.lkNorm('Kya meri baat Neha Gupta ji se ho rahi hai?')).toBe('kya meri baat neha gupta ji se ho rahi hai');
  });
  const lines = [
    'Yeh call record ho sakti hai. Kya meri baat Neha Gupta ji se ho rahi hai?',
    'यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात नेहा गुप्ता जी से हो रही है?',
  ];
  it('her spoken form heard back in Devanagari is echo, also with a word misheard or cut off', () => {
    expect(lk.lkEchoOf('क्या मेरी बात नेहा गुप्ता जी से हो रही है', lines)).toBe(true);
    expect(lk.lkEchoOf('यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रहे है', lines)).toBe(true);
    expect(lk.lkEchoOf('मेरी बात नेहा गुप्ता', lines)).toBe(true);
  });
  it('her caption heard back in Roman letters is echo', () => {
    expect(lk.lkEchoOf('kya meri baat neha gupta ji se ho rahi hai', lines)).toBe(true);
    expect(lk.lkEchoOf('Yeh call record ho sakti hai', lines)).toBe(true);
  });
  it("the customer's own answer is not echo, even when it repeats a few of her words", () => {
    expect(lk.lkEchoOf('हां मैं नेहा गुप्ता बोल रही हूं', lines)).toBe(false);
    expect(lk.lkEchoOf('haan ji main Neha Gupta hi bol rahi hoon', lines)).toBe(false);
    expect(lk.lkEchoOf('हां', lines)).toBe(false);
    /* an answer that takes her words but says one of its own */
    expect(lk.lkEchoOf('WhatsApp pe bhej do', ['Ek zaroori baat, please is call pe card details, OTP ya password mat batayiye. WhatsApp pe bhej doon, ya SMS pe?'])).toBe(false);
    expect(lk.lkEchoOf('yes', lines)).toBe(false);
    expect(lk.lkEchoOf('हां जी', ['हां, या नहीं?'])).toBe(false);
  });
  it('a whole short line said back exactly is echo; nothing at all is never sent', () => {
    expect(lk.lkEchoOf('हां या नहीं', ['हां, या नहीं?'])).toBe(true);
    expect(lk.lkEchoOf('  ', lines)).toBe(true);
  });
});

describe('microphone gate', () => {
  const { lk } = load();
  it('mutes when her line starts, opens 250 ms after it is done, not before', () => {
    const g = lk.lkGate();
    expect(lk.lkGateStep(g, 'speak', 1000, 'L1')).toBe('mute');
    expect(lk.lkGateStep(g, 'tick', 5000)).toBe('');
    expect(g.st).toBe('held');
    expect(lk.lkGateStep(g, 'done', 6000, 'L1')).toBe('');
    expect(g.st).toBe('releasing');
    expect(lk.lkGateStep(g, 'tick', 6249)).toBe('');
    expect(lk.lkGateStep(g, 'tick', 6250)).toBe('unmute');
    expect(g.st).toBe('open');
    expect(lk.lkGateStep(g, 'tick', 7000)).toBe('');
  });
  it('a next line that starts before the microphone opened keeps it muted (no opening in between)', () => {
    const g = lk.lkGate();
    lk.lkGateStep(g, 'speak', 0, 'A');
    lk.lkGateStep(g, 'done', 100, 'A');
    expect(lk.lkGateStep(g, 'speak', 200, 'B')).toBe('');
    expect(lk.lkGateStep(g, 'tick', 700)).toBe('');
    expect(g.st).toBe('held');
  });
  it("a late 'done' of an earlier line does not open the microphone during the current one", () => {
    const g = lk.lkGate();
    lk.lkGateStep(g, 'speak', 0, 'B');
    expect(lk.lkGateStep(g, 'done', 10, 'A')).toBe('');
    expect(lk.lkGateStep(g, 'tick', 2000)).toBe('');
    expect(g.st).toBe('held');
  });
  it('the call ending opens it at once; an open gate needs nothing', () => {
    const g = lk.lkGate();
    expect(lk.lkGateStep(g, 'open', 0)).toBe('');
    lk.lkGateStep(g, 'speak', 0, '');
    expect(lk.lkGateStep(g, 'open', 1)).toBe('unmute');
  });
});

describe('her lines spoken by this browser: the queue', () => {
  it("says the lines of a turn back to back in seq order; lines waiting together go as one utterance ('speaking' first key, 'done' last key)", async () => {
    const { lk, tts } = load();
    const { s, sent, mic } = session(lk);
    const rec = new FakeRec(); s.sr = rec;
    /* the lines of one turn come together; the second arrives before the first */
    lk.lkLineIn(s, line(2, 'Yeh call record ho sakti hai.', 'यह कॉल रिकॉर्ड हो सकती है।'));
    lk.lkLineIn(s, line(1, 'Namaste, main Ria bol rahi hoon, ek AI assistant.', 'नमस्ते, मैं रिया बोल रही हूँ, एक AI असिस्टेंट।'));
    lk.lkLineIn(s, line(3, 'Kya meri baat Neha Gupta ji se ho rahi hai?', 'क्या मेरी बात नेहा गुप्ता जी से हो रही है?'));
    expect(mic.muted).toBe(true);
    /* recognition keeps running while she speaks (it hears an interruption) */
    expect(rec.stopped).toBe(false);
    await until(() => voiceMsgs(sent).includes('done:L3'));
    /* L2 had already started when L1 came: it is not cut, L1 follows it, then L3 */
    expect(voiceMsgs(sent)).toEqual(['speaking:L2', 'done:L2', 'speaking:L1', 'done:L3']);
    expect(tts!.spoken).toEqual(['यह कॉल रिकॉर्ड हो सकती है।', 'नमस्ते, मैं रिया बोल रही हूँ, एक एआई असिस्टेंट। क्या मेरी बात नेहा गुप्ता जी से हो रही है?']);
    /* each next line is given to the browser the moment the one before ends */
    for (const t of tts!.spoken.slice(0, -1)) {
      const i = tts!.log.indexOf('end:' + t);
      expect(tts!.log[i + 1]!.startsWith('speak:')).toBe(true);
    }
    /* muted once for the whole queue, open 250 ms after the last line, not before */
    expect(mic.mutes).toBe(1);
    expect(mic.unmutes).toBe(0);
    expect(s.gate.st).toBe('releasing');
    lk.lkGateTick(s, Date.now() + 200);
    expect(mic.muted).toBe(true);
    lk.lkGateTick(s, Date.now() + 260);
    expect(mic.muted).toBe(false);
    expect(mic.unmutes).toBe(1);
  });
  it('lines that come in order are said in seq order, also when they come one by one while she speaks', async () => {
    const { lk, tts } = load();
    const { s, sent, mic } = session(lk);
    lk.lkLineIn(s, line(1, 'Pehli line.'));
    await wait(10);
    lk.lkLineIn(s, line(3, 'Teesri line.'));
    lk.lkLineIn(s, line(2, 'Doosri line.'));
    await until(() => voiceMsgs(sent).includes('done:L3'));
    expect(tts!.spoken).toEqual(['Pehli line.', 'Doosri line. Teesri line.']);
    expect(mic.unmutes).toBe(0);
  });
  it('the lines of one turn, arriving a few ms apart, are said as one utterance after a short wait', async () => {
    const { lk, tts } = load();
    (lk.LK as Record<string, unknown>).groupMs = 40;
    const { s, sent } = session(lk);
    lk.lkLineIn(s, line(1, 'Badhiya.'));
    await wait(5);
    lk.lkLineIn(s, line(2, 'WhatsApp theek rahega, ya SMS?'));
    await until(() => voiceMsgs(sent).includes('done:L2'));
    expect(tts!.spoken).toEqual(['Badhiya. WhatsApp theek rahega, ya SMS?']);
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'done:L2']);
  });
  it("while she speaks, her line heard back and a listener's 'haan' are not the customer's; their own words are", async () => {
    const { lk } = load();
    const { s } = session(lk);
    lk.lkLineIn(s, line(1, 'Haan, ya nahi?', 'हां, या नहीं?'));
    expect(lk.lkEcho(s, 'हां या नहीं')).toBe(true);
    expect(lk.lkEcho(s, 'हां जी')).toBe(true);
    expect(lk.lkEcho(s, 'मैं नेहा बोल रही हूं')).toBe(false);
  });
  it('a line with a recording between two she says: the next waits until her call audio has sounded and gone quiet', async () => {
    const { lk, tts } = load();
    const { s, sent, mic } = session(lk);
    s.an.rem = {}; /* the page measures her call audio */
    lk.lkLineIn(s, line(1, 'Pehli line.'));
    lk.lkLineIn(s, { text: 'Recorded line.', lang: 'en', key: 'L2', seq: 2 });
    lk.lkLineIn(s, line(3, 'Teesri line.'));
    await until(() => voiceMsgs(sent).includes('done:L1'));
    await wait(20);
    expect(tts!.spoken).toEqual(['Pehli line.']);
    const t0 = Date.now();
    s.level.rem = 0.1; lk.lkQueueRun(s, t0);
    lk.lkQueueRun(s, t0 + 800);
    /* quiet from t0 + 800: a pause shorter than 300 ms is still her recording */
    s.level.rem = 0; lk.lkQueueRun(s, t0 + 1000);
    lk.lkQueueRun(s, t0 + 1099);
    expect(tts!.spoken).toEqual(['Pehli line.']);
    lk.lkQueueRun(s, t0 + 1100);
    expect(tts!.spoken).toEqual(['Pehli line.', 'Teesri line.']);
    await until(() => voiceMsgs(sent).includes('done:L3'));
    /* the server is told only about the lines this browser says; the microphone stayed muted from L1 to L3 */
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'done:L1', 'speaking:L3', 'done:L3']);
    expect(mic.mutes).toBe(1);
    expect(mic.unmutes).toBe(0);
  });
  it('with the length of the recording known, a pause inside it does not let the next line start', async () => {
    const { lk, tts } = load();
    const { s, sent } = session(lk);
    s.an.rem = {};
    lk.lkLineIn(s, { text: 'Recorded line.', lang: 'en', key: 'L1', seq: 1, ms: 3000 });
    lk.lkLineIn(s, line(2, 'Doosri line.'));
    const t0 = Date.now();
    s.level.rem = 0.1; lk.lkQueueRun(s, t0);
    s.level.rem = 0; lk.lkQueueRun(s, t0 + 1500);
    lk.lkQueueRun(s, t0 + 2500);
    expect(tts!.spoken).toEqual([]);
    lk.lkQueueRun(s, t0 + 2900);
    expect(tts!.spoken).toEqual(['Doosri line.']);
    expect(voiceMsgs(sent)).toEqual(['speaking:L2']);
  });
  it('a recording that never sounds holds the next line for 2 seconds at most', () => {
    const { lk, tts } = load();
    const { s } = session(lk);
    s.an.rem = {};
    lk.lkLineIn(s, { text: 'Recorded line.', lang: 'en', key: 'L1', seq: 1 });
    lk.lkLineIn(s, line(2, 'Doosri line.'));
    const head = s.vq[0] as { headAt: number };
    lk.lkQueueRun(s, head.headAt + 1999);
    expect(tts!.spoken).toEqual([]);
    lk.lkQueueRun(s, head.headAt + 2000);
    expect(tts!.spoken).toEqual(['Doosri line.']);
  });
  it('lines with a recording only: no message, the microphone stays open (barge-in)', () => {
    const { lk } = load();
    const { s, sent, mic } = session(lk);
    lk.lkLineIn(s, { text: 'Recorded one.', lang: 'en', key: 'L1', seq: 1 });
    lk.lkLineIn(s, { text: 'Recorded two.', lang: 'en', key: 'L2', seq: 2 });
    expect(sent).toEqual([]);
    expect(mic.mutes).toBe(0);
    expect(s.gate.st).toBe('open');
  });
  it("words said over a recorded line (barge-in): the lines still waiting are not said; 'done' for the last of them", () => {
    const { lk, tts } = load();
    const { s, sent } = session(lk);
    s.an.rem = {};
    lk.lkLineIn(s, { text: 'Recorded line.', lang: 'en', key: 'L1', seq: 1 });
    lk.lkLineIn(s, line(2, 'Doosri line.'));
    lk.lkLineIn(s, line(3, 'Teesri line.'));
    lk.lkSend(s, { text: 'ruko, mujhe kuch poochna hai', source: 'speech' });
    expect(heard(sent)).toEqual(['ruko, mujhe kuch poochna hai']);
    expect(voiceMsgs(sent)).toEqual(['done:L3']);
    expect(s.vq).toEqual([]);
    lk.lkQueueRun(s, Date.now() + 5000);
    expect(tts!.spoken).toEqual([]);
  });
  it("typed words while she speaks: she stops ('stopped' with the key of the line she was on, before the words), the microphone opens at once", async () => {
    const { lk, tts } = load();
    const { s, sent, mic } = session(lk);
    lk.lkLineIn(s, line(1, 'Pehli line.'));
    lk.lkLineIn(s, line(2, 'Doosri line.'));
    await wait(10);
    lk.lkSend(s, { text: 'Yes, please renew it', source: 'typed' });
    expect(sent.map(m => m.topic + ':' + (m.body.state ?? m.body.text))).toEqual(['ria.voice:speaking', 'ria.voice:stopped', 'ria.heard:Yes, please renew it']);
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'stopped:L1']);
    await wait(100);
    expect(tts!.spoken).toEqual(['Pehli line.']);
    expect(s.gate.st).toBe('open');
    expect(mic.muted).toBe(false);
  });
  it("a browser without speech synthesis says 'speaking' and 'done' at once for each line, so the server does not wait", () => {
    const { lk } = load({ tts: false });
    const { s, sent } = session(lk);
    lk.lkLineIn(s, line(1, 'Haan, ya nahi?'));
    lk.lkLineIn(s, line(2, 'Bataiye.'));
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'done:L1', 'speaking:L2', 'done:L2']);
    expect(s.gate.st).toBe('releasing');
  });
  it('without a key from the server the message has none; without seq the lines keep the order they came in', () => {
    const { lk } = load({ tts: false });
    const { s, sent } = session(lk);
    lk.lkLineIn(s, { text: 'Hello', lang: 'en', voiced: false });
    expect(sent[0]!.body).not.toHaveProperty('key');
    expect(Object.keys(sent[0]!.body).sort()).toEqual(['at', 'state']);
  });
  it("the call ending stops her: 'done' for the line being said", async () => {
    const { lk } = load();
    const { s, sent } = session(lk);
    lk.lkLineIn(s, line(1, 'Pehli line.'));
    await wait(5);
    lk.lkSpeakStop(s);
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'done:L1']);
    await wait(100);
    expect(voiceMsgs(sent)).toHaveLength(2);
  });
});

describe('her echo taken off what is recognised (lkStripEcho)', () => {
  const { lk } = load();
  const open2 = [
    'Yeh call record ho sakti hai. Kya meri baat Neha Gupta ji se ho rahi hai?',
    'यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात नेहा गुप्ता जी से हो रही है?',
  ];
  it("the PO's call: her whole sentence and then the customer's words in one result: only the customer's are left", () => {
    expect(lk.lkStripEcho('यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रही है एस यू आर टॉकिंग टू नेहा गुप्ता', open2))
      .toEqual({ echo: 'यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रही है', rest: 'एस यू आर टॉकिंग टू नेहा गुप्ता' });
  });
  it('her caption heard back in Roman letters (an en-IN recogniser), then the answer', () => {
    expect(lk.lkStripEcho('kya meri baat Neha Gupta ji se ho rahi hai yes speaking', open2).rest).toBe('yes speaking');
  });
  it('her echo from the middle of her line, with a word misheard and a word not heard', () => {
    expect(lk.lkStripEcho('मेरी बात नेहा गुप्ता जी से हो रहे है हां मैं बोल रही हूं', open2).rest).toBe('हां मैं बोल रही हूं');
    expect(lk.lkStripEcho('यह कॉल रिकॉर्ड सकती है क्या मेरी बात हां', open2).rest).toBe('हां');
  });
  it('the end of one of her lines and the next one heard back together (a turn of two lines)', () => {
    const lines = ['Namaste, main Ria, ek AI assistant, SSG Insurance Brokers ki taraf se bol rahi hoon.', ...open2];
    expect(lk.lkStripEcho('SSG Insurance Brokers ki taraf se bol rahi hoon yeh call record ho sakti hai haan bolo', lines).rest).toBe('haan bolo');
  });
  it("the customer's answer that starts with two or three of her words keeps them; nothing of hers: the whole text", () => {
    expect(lk.lkStripEcho('WhatsApp pe bhej do', ['WhatsApp pe bhej doon, ya SMS pe?'])).toEqual({ echo: '', rest: 'WhatsApp pe bhej do' });
    expect(lk.lkStripEcho('हां मैं नेहा गुप्ता बोल रही हूं', open2)).toEqual({ echo: '', rest: 'हां मैं नेहा गुप्ता बोल रही हूं' });
    /* her words after the customer's own are theirs ("Neha Gupta" in "are you talking to Neha Gupta") */
    expect(lk.lkStripEcho('हां जी नेहा गुप्ता जी से', open2).rest).toBe('हां जी नेहा गुप्ता जी से');
  });
  it('her line alone: nothing is left', () => {
    expect(lk.lkStripEcho('यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रही है', open2).rest).toBe('');
    expect(lk.lkCustomerPart('क्या मेरी बात नेहा गुप्ता जी से हो रही है', open2, false)).toBe('');
  });
});

describe('words that stop her (lkBargeWords)', () => {
  const { lk } = load();
  const her = ['Aapki policy 12 December ko khatam ho rahi hai. Premium 16,600 rupaye hai.', 'आपकी पॉलिसी बारह दिसंबर को खत्म हो रही है। प्रीमियम सोलह हज़ार छह सौ रुपये है।'];
  it('a repair or holding word of their own, Roman or Devanagari (English written in Devanagari too)', () => {
    for (const t of ['ruko ruko suniye', 'रुको रुको सुनिए', 'wait', 'वेट', 'hello', 'हेलो', 'you are not listening', 'यू आर नॉट लिसनिंग', 'ek minute', 'एक मिनट', 'sorry', 'धीरे बोलिए']) {
      expect(lk.lkBargeWords(t, her), t).toBe(true);
    }
  });
  it('two words of their own', () => {
    expect(lk.lkBargeWords('मुझे इंग्लिश में बात करनी है', her)).toBe(true);
    expect(lk.lkBargeWords('talk to me in English', her)).toBe(true);
    expect(lk.lkBargeWords('nahi nahi', her)).toBe(true);
  });
  it("not a listener's 'haan' / 'hmm' / 'ji' / 'ok', one word, her own words, or her words misheard by a sign", () => {
    for (const t of ['haan haan', 'हां जी', 'hmm ok', 'अच्छा ठीक है', 'nahi', 'पॉलिसी खत्म हो रही', 'पॉलिसी खतम हो रहे हैं']) {
      expect(lk.lkBargeWords(t, her), t).toBe(false);
    }
  });
  it('a repair word that is in her own line is hers, the others still stop her', () => {
    const line = ['Suniye, ek zaroori baat.'];
    expect(lk.lkBargeWords('suniye', line)).toBe(false);
    expect(lk.lkBargeWords('ruko suniye', line)).toBe(true);
  });
});

describe('barge-in on a line this browser speaks', () => {
  const PO_SPEAK = 'यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात नेहा गुप्ता जी से हो रही है?';
  const PO_TEXT = 'Yeh call record ho sakti hai. Kya meri baat Neha Gupta ji se ho rahi hai?';
  const PO_HEARD = 'यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रही है एस यू आर टॉकिंग टू नेहा गुप्ता';
  /* a call with recognition running and her line being said (long enough to be interrupted) */
  async function speaking(lines: Line[], groupMs = 0) {
    const { lk, tts } = load();
    (lk.LK as Record<string, unknown>).groupMs = groupMs;
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    tts!.sayMs = 5000;
    const t = session(lk);
    FakeRec.all = [];
    lk.lkListen(t.s);
    const rec = FakeRec.all[0]!;
    for (const l of lines) lk.lkLineIn(t.s, l);
    await until(() => tts!.log.some(x => x.startsWith('start:')));
    return { lk, tts: tts!, rec, ...t };
  }
  const order = (sent: Sent[]) => sent.map(m => m.topic === 'ria.voice' ? m.body.state + ':' + m.body.key : 'heard:' + m.body.text);
  it('"ruko ruko suniye" during her Hinglish line stops her in the same tick: voice cancelled, \'stopped\', microphone open', async () => {
    const { tts, rec, sent, mic, s } = await speaking([line(1, 'Aapki policy 12 December ko khatam ho rahi hai.', 'आपकी पॉलिसी बारह दिसंबर को खत्म हो रही है।'), line(2, 'Premium 16,600 rupaye hai.', 'प्रीमियम सोलह हज़ार छह सौ रुपये है।')]);
    expect(tts.speaking).toBe(true);
    expect(mic.muted).toBe(true);
    rec.interim('ruko ruko suniye');
    /* the same tick: nothing awaited in between */
    expect(tts.speaking).toBe(false);
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'stopped:L1']);
    const stopped = sent.find(m => m.body.state === 'stopped')!;
    expect(Object.keys(stopped.body).sort()).toEqual(['at', 'key', 'state']);
    expect(typeof stopped.body.at).toBe('number');
    expect(mic.muted).toBe(false);
    expect(s.gate.st).toBe('open');
    expect(s.vq).toEqual([]);
    /* the words go when final; nothing of her turn is said after, no 'done' follows */
    rec.final('ruko ruko suniye');
    expect(heard(sent)).toEqual(['ruko ruko suniye']);
    await wait(80);
    expect(tts.spoken).toHaveLength(1);
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'stopped:L1']);
  });
  it('the same in Devanagari, as a hi-IN recogniser writes it, after her echo', async () => {
    const { tts, rec, sent } = await speaking([line(1, 'Aapki policy 12 December ko khatam ho rahi hai.', 'आपकी पॉलिसी बारह दिसंबर को खत्म हो रही है।')]);
    rec.interim('आपकी पॉलिसी बारह दिसंबर');
    expect(tts.speaking).toBe(true);
    rec.interim('आपकी पॉलिसी बारह दिसंबर रुको रुको सुनिए');
    expect(tts.speaking).toBe(false);
    rec.final('आपकी पॉलिसी बारह दिसंबर रुको रुको सुनिए');
    expect(order(sent)).toEqual(['speaking:L1', 'stopped:L1', 'heard:रुको रुको सुनिए']);
  });
  it("the PO's call: her sentence and his answer in one final while she speaks: she stops, only his words are sent", async () => {
    const { tts, rec, sent } = await speaking([{ ...line(2, PO_TEXT, PO_SPEAK) }]);
    rec.final(PO_HEARD);
    expect(tts.speaking).toBe(false);
    expect(order(sent)).toEqual(['speaking:L2', 'stopped:L2', 'heard:एस यू आर टॉकिंग टू नेहा गुप्ता']);
  });
  it("the PO's call: the same final after she finished: only his words are sent, nothing is stopped", async () => {
    const { lk } = load({ tts: false });
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s, sent } = session(lk);
    FakeRec.all = [];
    lk.lkListen(s);
    const rec = FakeRec.all[0]!;
    lk.lkLineIn(s, line(2, PO_TEXT, PO_SPEAK));
    lk.lkGateTick(s, Date.now() + 300);
    s.lastRia = Date.now() - 1000;
    rec.final(PO_HEARD);
    expect(order(sent)).toEqual(['speaking:L2', 'done:L2', 'heard:एस यू आर टॉकिंग टू नेहा गुप्ता']);
  });
  it('her voice heard back while she speaks, or a listener\'s "haan ji": she goes on, nothing is sent', async () => {
    const { tts, rec, sent, mic } = await speaking([line(2, PO_TEXT, PO_SPEAK)]);
    rec.interim('यह कॉल रिकॉर्ड हो सकती');
    rec.interim('यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रहे हैं');
    rec.final('यह कॉल रिकॉर्ड हो सकती है क्या मेरी बात नेहा गुप्ता जी से हो रहे हैं');
    rec.interim('हां जी');
    rec.final('हां जी');
    expect(tts.speaking).toBe(true);
    expect(mic.muted).toBe(true);
    expect(sent.map(m => m.topic + ':' + (m.body.state ?? m.body.text))).toEqual(['ria.voice:speaking']);
  });
  it('the customer talking over her (two words of their own, not final yet) stops her; the words go once unchanged for 600 ms, her echo taken off', async () => {
    const { tts, rec, sent } = await speaking([line(1, 'Aapki policy 12 December ko khatam ho rahi hai.', 'आपकी पॉलिसी बारह दिसंबर को खत्म हो रही है।')]);
    rec.interim('आपकी पॉलिसी बारह दिसंबर को टॉक टू मी');
    expect(tts.speaking).toBe(false);
    expect(heard(sent)).toEqual([]);
    rec.interim('आपकी पॉलिसी बारह दिसंबर को टॉक टू मी इन इंग्लिश');
    await until(() => heard(sent).length > 0);
    expect(order(sent)).toEqual(['speaking:L1', 'stopped:L1', 'heard:टॉक टू मी इन इंग्लिश']);
    rec.final('आपकी पॉलिसी बारह दिसंबर को टॉक टू मी इन इंग्लिश');
    expect(heard(sent)).toEqual(['टॉक टू मी इन इंग्लिश']);
  });
  it("interrupted in the second line of an utterance: 'stopped' names the first line of it; the lines waiting are not said", async () => {
    const { tts, rec, sent } = await speaking([line(1, 'Badhiya.'), line(2, 'WhatsApp theek rahega, ya SMS?'), { text: 'Recorded.', lang: 'hg', key: 'L3', seq: 3 }, line(4, 'Aur kuch?')], 20);
    rec.interim('wait wait');
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'stopped:L1']);
    await wait(50);
    expect(tts.spoken).toEqual(['Badhiya. WhatsApp theek rahega, ya SMS?']);
  });
});

describe('recognition follows her language at once', () => {
  it("a line in English while recognition listens in hi-IN: aborted and started in en-IN in the same moment", () => {
    const { lk } = load({ tts: false });
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s } = session(lk);
    FakeRec.all = [];
    lk.lkListen(s);
    const old = FakeRec.all[0]!;
    expect(old.lang).toBe('hi-IN');
    lk.lkLineIn(s, { text: "Sure, let's continue in English.", lang: 'en', key: 'L9', seq: 9, voiced: false });
    expect(old.aborted).toBe(true);
    expect(FakeRec.all).toHaveLength(2);
    expect(FakeRec.all[1]!.lang).toBe('en-IN');
    expect(FakeRec.all[1]!.started).toBe(true);
    expect(s.sr).toBe(FakeRec.all[1]);
    /* a late result of the old one is not sent */
    old.hear([{ t: 'सो टेल मी', final: true }]);
    expect(s.sent).toBe(0);
  });
  it('Hindi to Hinglish: the same locale, no restart', () => {
    const { lk } = load({ tts: false });
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s } = session(lk);
    s.lang = 'hi';
    FakeRec.all = [];
    lk.lkListen(s);
    lk.lkLineIn(s, line(1, 'Haan ji.'));
    expect(FakeRec.all).toHaveLength(1);
    expect(FakeRec.all[0]!.aborted).toBe(false);
  });
});

describe('early finalize', () => {
  afterEach(() => { vi.useRealTimers(); });
  function start(o: { ua?: string } = {}) {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(1_000_000);
    const { lk, tts } = load(o);
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const t = session(lk);
    FakeRec.all = [];
    lk.lkListen(t.s);
    return { lk, tts, ...t, rec: FakeRec.all[0]! };
  }
  it('words unchanged for 600 ms are sent; the recogniser\'s later final of the same utterance is not', () => {
    const { rec, sent, el } = start();
    rec.interim('हां मैं नेहा');
    vi.advanceTimersByTime(599);
    expect(heard(sent)).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(sent.filter(m => m.topic === 'ria.heard')).toEqual([{ topic: 'ria.heard', body: { text: 'हां मैं नेहा', lang: 'hg', source: 'speech' } }]);
    expect(el.lkHearSent!.textContent).toBe('Sent to Ria: हां मैं नेहा');
    /* the recogniser's final, 0.9 s later, with the same words or a word more */
    vi.advanceTimersByTime(900);
    rec.final('हां मैं नेहा बोल रही हूं');
    expect(heard(sent)).toEqual(['हां मैं नेहा']);
    /* the next utterance is the person's next answer */
    rec.interim('हां');
    rec.final('हां रिन्यू कर दो');
    expect(heard(sent)).toEqual(['हां मैं नेहा', 'हां रिन्यू कर दो']);
  });
  it('words that keep changing are timed again from the last change', () => {
    const { rec, sent } = start();
    rec.interim('haan');
    vi.advanceTimersByTime(400);
    rec.interim('haan renew');
    vi.advanceTimersByTime(500);
    expect(heard(sent)).toEqual([]);
    vi.advanceTimersByTime(100);
    expect(heard(sent)).toEqual(['haan renew']);
    /* more words of the same utterance after it was sent: not sent again early, nor its final */
    rec.interim('haan renew kar do');
    vi.advanceTimersByTime(2000);
    rec.final('haan renew kar do');
    expect(heard(sent)).toEqual(['haan renew']);
  });
  it('sent early, then a noise word takes its place as a final and its own final comes one result on: sent once, and she is not stopped by it', () => {
    const { lk, s, rec, sent, tts } = start();
    tts!.sayMs = 5000;
    rec.interim('यस गो अहेड टेल मी थे डिटेल्स');
    vi.advanceTimersByTime(600);
    expect(heard(sent)).toEqual(['यस गो अहेड टेल मी थे डिटेल्स']);
    lk.lkLineIn(s, line(6, 'Aapka hatchback insurance Insurer C ke saath hai.'));
    expect(s.sr).toBe(rec);
    vi.advanceTimersByTime(100);
    rec.final('हम्म');
    rec.final('यस गो अहेड टेल मी थे डिटेल्स');
    vi.advanceTimersByTime(2000);
    expect(heard(sent)).toEqual(['यस गो अहेड टेल मी थे डिटेल्स']);
    expect(voiceMsgs(sent)).not.toContain('stopped:L6');
  });
  it('a final that comes before 600 ms is sent once, and nothing early after it', () => {
    const { rec, sent } = start();
    rec.interim('yes');
    vi.advanceTimersByTime(300);
    rec.final('yes please');
    vi.advanceTimersByTime(2000);
    expect(heard(sent)).toEqual(['yes please']);
  });
  it('her own line heard back is not sent early', () => {
    const { s, rec, sent } = start();
    s.lines.push('Kya meri baat Neha Gupta ji se ho rahi hai?', 'क्या मेरी बात नेहा गुप्ता जी से हो रही है?');
    rec.interim('क्या मेरी बात नेहा गुप्ता जी से हो रही है');
    vi.advanceTimersByTime(1000);
    expect(heard(sent)).toEqual([]);
  });
  it('words heard just after her voice (within the echo time) are not sent early', () => {
    const { s, rec, sent } = start();
    rec.interim('haan ji');
    s.lastRia = Date.now() + 500;
    vi.advanceTimersByTime(600);
    expect(heard(sent)).toEqual([]);
  });
  it('sent early, then her answer starts: the rest of that utterance, heard while she speaks, neither stops her nor is sent again', () => {
    const { lk, s, rec, sent } = start();
    rec.interim('haan main Neha');
    vi.advanceTimersByTime(600);
    lk.lkLineIn(s, line(1, 'Dhanyavaad, Neha ji.', 'धन्यवाद, नेहा जी।'));
    expect(rec.stopped).toBe(false);
    rec.interim('haan main Neha bol rahi hoon');
    rec.final('haan main Neha bol rahi hoon');
    expect(heard(sent)).toEqual(['haan main Neha']);
    expect(voiceMsgs(sent)).toEqual(['speaking:L1']);
  });
  it('an answer begun before her line, unchanged for 600 ms while she speaks: sent early, and she stops for it', () => {
    const { lk, s, rec, sent, tts } = start();
    tts!.sayMs = 5000;
    rec.interim('haan renew');
    vi.advanceTimersByTime(300);
    lk.lkLineIn(s, line(1, 'Toh kya renew kar dein?', 'तो क्या रिन्यू कर दें?'));
    vi.advanceTimersByTime(300);
    expect(heard(sent)).toEqual(['haan renew']);
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'stopped:L1']);
    rec.final('haan renew kar do');
    expect(heard(sent)).toEqual(['haan renew']);
  });
});

describe('warming the voice when the call joins', () => {
  it('a silent utterance while the call connects: no message to the server, the microphone not paused; her first line is the first thing heard', async () => {
    const handlers: Record<string, (...a: unknown[]) => void> = {};
    let connected!: () => void;
    const { lk, tts } = load({ extra: {
      api: async () => ({ join: { token: 't', url: 'ws://lk' } }),
      LivekitClient: {
        Room: function () { return room; },
        RoomEvent: new Proxy({}, { get: (_t, k) => String(k) }),
        Track: { Kind: { Audio: 'audio' }, Source: { Microphone: 'microphone' } },
      },
    } });
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s, sent, mic } = session(lk);
    s.joined = false;
    const lp = (s.room as { localParticipant: Record<string, unknown> }).localParticipant;
    const room = {
      on: (ev: string, f: (...a: unknown[]) => void) => { handlers[ev] = f; },
      connect: () => new Promise<void>(r => { connected = r; }),
      localParticipant: { ...lp, publishTrack: () => Promise.resolve() },
      startAudio: () => Promise.resolve(), canPlaybackAudio: true, state: 'connected',
      disconnect() { /* left */ }, removeAllListeners() { /* none */ },
    };
    tts!.startMs = 30;
    const joining = lk.lkJoin(s);
    await until(() => tts!.spoken.length > 0);
    const warm = tts!.utts[0]!;
    expect(warm.volume).toBe(0);
    expect(warm.text).not.toMatch(/[\p{L}\p{N}]/u);
    expect(sent).toEqual([]);
    expect(mic.mutes).toBe(0);
    /* her first line comes while the warm-up is still being fetched */
    const body = { text: 'Namaste, main Ria bol rahi hoon, ek AI assistant.', lang: 'hg', speak: 'नमस्ते, मैं रिया बोल रही हूँ, एक AI असिस्टेंट।', key: 'L1', seq: 1, voiced: false };
    handlers.DataReceived!(new TextEncoder().encode(JSON.stringify(body)), null, 'reliable', 'ria.line');
    connected();
    await joining;
    await until(() => voiceMsgs(sent).includes('done:L1'));
    /* the warm-up was not cut (no cancel), and the first utterance with sound is the AI disclosure */
    expect(tts!.log.filter(x => x.startsWith('end:'))).toEqual(['end:.', 'end:' + tts!.utts[1]!.text]);
    const audible = tts!.utts.filter(u => u.volume !== 0);
    expect(audible[0]!.text).toMatch(/एआई असिस्टेंट/);
    expect(voiceMsgs(sent)).toEqual(['speaking:L1', 'done:L1']);
    lk.lkEnd(s);
  });
});

describe('recognition', () => {
  function start(lk: Lk, lang = 'hg') {
    const t = session(lk); t.s.lang = lang;
    FakeRec.all = [];
    lk.lkListen(t.s);
    return { ...t, rec: FakeRec.all[0]! };
  }
  it('listens in hi-IN for Hinglish with interim results; shows "Hearing: ..." then the words sent', () => {
    const { lk } = load();
    const { s, rec, el, sent } = start(lk);
    expect(rec.lang).toBe('hi-IN');
    expect(rec.interimResults).toBe(true);
    rec.hear([{ t: 'हां मैं', final: false }]);
    expect(el.lkHearNow!.textContent).toBe('Hearing: हां मैं');
    rec.hear([{ t: 'हां मैं नेहा बोल रही हूं', final: true }]);
    expect(sent).toEqual([{ topic: 'ria.heard', body: { text: 'हां मैं नेहा बोल रही हूं', lang: 'hg', source: 'speech' } }]);
    expect(el.lkHearNow!.textContent).toBe('');
    expect(el.lkHearSent!.textContent).toBe('Sent to Ria: हां मैं नेहा बोल रही हूं');
    expect(s.sr).toBe(rec);
  });
  it("does not send her recent line (spoken form) heard back after she finished", () => {
    const { lk } = load();
    const { s, rec, sent } = start(lk);
    s.lines.push('Kya meri baat Neha Gupta ji se ho rahi hai?', 'क्या मेरी बात नेहा गुप्ता जी से हो रही है?');
    rec.hear([{ t: 'क्या मेरी बात नेहा गुप्ता जी से हो रही है', final: true }]);
    expect(sent).toEqual([]);
  });
  it('Hindi refused (language-not-supported): listens in en-IN instead and says so', async () => {
    const { lk } = load({ ua: 'Mozilla/5.0 Chrome/142.0 Edg/142.0' });
    const { s, rec, el } = start(lk);
    rec.fail('language-not-supported');
    expect(el.lkHearErr!.hidden).toBe(false);
    expect(el.lkHearErr!.textContent).toMatch(/cannot recognise Hinglish speech \(hi-IN\), so it now listens in English \(en-IN\)/);
    await wait(300);
    const next = FakeRec.all[1]!;
    expect(next.lang).toBe('en-IN');
    expect(s.srBlocked).toBe('');
  });
  it('the same answer for English too: recognition stays off and the person is told to type (Edge named)', () => {
    const { lk } = load({ ua: 'Mozilla/5.0 Chrome/142.0 Edg/142.0' });
    const { s, rec, el } = start(lk, 'en');
    rec.fail('language-not-supported');
    expect(s.srBlocked).toBe('lang:en-IN');
    expect(el.lkHearErr!.textContent).toMatch(/Microsoft Edge.*Type your answer below\./);
  });
  it('a recogniser that ends at once again and again (Edge) stops, with a plain line', async () => {
    const { lk } = load({ ua: 'Mozilla/5.0 Chrome/142.0 Edg/142.0' });
    const { s, el } = start(lk);
    /* each end schedules the next start; started here at once instead of waiting for the back-off */
    for (let i = 0; i < 5 && !s.srBlocked; i++) {
      FakeRec.all[FakeRec.all.length - 1]!.fail('aborted');
      lk.lkListen(s);
    }
    expect(s.srBlocked).toBe('failing');
    expect(FakeRec.all).toHaveLength(5);
    expect(el.lkHearErr!.textContent).toMatch(/keeps stopping as soon as it starts.*Edge.*Type your answer below/);
    await wait(300);
    expect(FakeRec.all).toHaveLength(5);
  });
  it('a recogniser that hears something is not a loop, however short', () => {
    const { lk } = load();
    const { s } = start(lk);
    for (let i = 0; i < 8; i++) {
      const r = FakeRec.all[FakeRec.all.length - 1]!;
      r.hear([{ t: 'हां', final: false }]);
      r.stop();
      lk.lkListen(s);
    }
    expect(s.srBlocked).toBe('');
  });
  it('keeps running while her line is spoken (the microphone to the call muted); her line heard back is not sent', async () => {
    const { lk } = load();
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s, rec, sent, mic } = start(lk);
    lk.lkLineIn(s, { text: 'Haan, ya nahi?', lang: 'hg', speak: 'हां, या नहीं?', key: 'k1', voiced: false });
    expect(mic.muted).toBe(true);
    expect(rec.stopped).toBe(false);
    rec.hear([{ t: 'हां या नहीं', final: true }]);
    expect(heard(sent)).toEqual([]);
    expect(voiceMsgs(sent)).toEqual(['speaking:k1']);
    await until(() => voiceMsgs(sent).includes('done:k1'));
    lk.lkGateTick(s, Date.now() + 300);
    expect(mic.muted).toBe(false);
    expect(FakeRec.all).toHaveLength(1);
    expect(s.sr).toBe(rec);
  });
  describe('an answer the person began before her line', () => {
  it('is sent when its final words arrive while she speaks, and she stops for it', () => {
    const { lk } = load();
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s, rec, sent } = start(lk);
    rec.hear([{ t: 'haan renew', final: false }]);
    lk.lkLineIn(s, { text: 'Toh kya renew kar dein?', lang: 'hg', speak: 'तो क्या रिन्यू कर दें?', key: 'k2', voiced: false });
    rec.hear([{ t: 'haan renew kar do', final: true }]);
    expect(heard(sent)).toEqual(['haan renew kar do']);
    expect(voiceMsgs(sent)).toEqual(['speaking:k2', 'stopped:k2']);
  });
  it('is not sent when it is her own line heard back', () => {
    const { lk } = load();
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s, rec, sent } = start(lk);
    rec.endOnStop = false;
    lk.lkLineIn(s, { text: 'Toh kya renew kar dein?', lang: 'hg', speak: 'तो क्या रिन्यू कर दें?', key: 'k2', voiced: false });
    rec.hear([{ t: 'तो क्या रिन्यू कर दें', final: true }]);
    expect(sent.filter(m => m.topic === 'ria.heard')).toEqual([]);
  });
  });
});

describe('what a recognition error means', () => {
  const { lk } = load();
  it('no-speech: counted, said from the second in a row', () => {
    expect(lk.lkSrErrorPlan('no-speech', { noSpeech: 0 })).toMatchObject({ count: 'nospeech', words: '', stop: false });
    expect(lk.lkSrErrorPlan('no-speech', { noSpeech: 1 }).words).toMatch(/not hearing any words.*type your answer below/);
  });
  it('not-allowed and service-not-allowed stop recognition, with the typing fallback', () => {
    for (const e of ['not-allowed', 'service-not-allowed']) {
      const p = lk.lkSrErrorPlan(e, {});
      expect(p.stop).toBe(true);
      expect(p.words).toMatch(/Type your answer below\.$/);
    }
  });
  it('network: keeps trying, names Edge in Edge, stops at the sixth in a row', () => {
    const p = lk.lkSrErrorPlan('network', { edge: true, fails: 0 });
    expect(p).toMatchObject({ count: 'fail', stop: false });
    expect(p.words).toMatch(/Microsoft Edge's speech service could not be reached.*It keeps trying\./);
    expect(lk.lkSrErrorPlan('network', { edge: false, fails: 0 }).words).not.toMatch(/Edge/);
    expect(lk.lkSrErrorPlan('network', { fails: 5 })).toMatchObject({ stop: true });
  });
  it('language-not-supported: hi-IN falls back to en-IN, en-IN stops', () => {
    expect(lk.lkSrErrorPlan('language-not-supported', { locale: 'hi-IN', lang: 'Hindi' })).toMatchObject({ locale: 'en-IN', stop: false });
    expect(lk.lkSrErrorPlan('language-not-supported', { locale: 'en-IN' })).toMatchObject({ locale: '', stop: true });
  });
  it('aborted is not judged on its own', () => {
    expect(lk.lkSrErrorPlan('aborted', {})).toEqual({ words: '', stop: false, locale: '', count: '' });
  });
});
