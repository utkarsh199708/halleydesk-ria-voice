/* The browser side of a LiveKit call (web-src/js/live/livekit.js), the parts that decide what is heard:
   - the echo guard: her own line heard back by the microphone, in the caption (Roman Hinglish) or the spoken form
     (Devanagari, what a hi-IN recogniser writes), is not sent as the customer's words;
   - the microphone gate: while the browser speaks her line the microphone sent to the call is muted and recognition
     paused, opened again 500 ms after she finishes, and the server is told 'speaking' / 'done' on ria.voice;
   - what a recognition error means and what the person is told (Edge included).
   The page scripts are classic scripts, so voice-human.js and livekit.js run here in one vm context with a fake
   speech engine, a fake recogniser and a fake LiveKit room; no browser, no sound. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

const dir = join(__dirname, '..', '..', 'web-src', 'js', 'live');
const VH_SRC = readFileSync(join(dir, 'voice-human.js'), 'utf8');
const LK_SRC = readFileSync(join(dir, 'livekit.js'), 'utf8');

interface Gate { st: 'open' | 'held' | 'releasing'; key: string; until: number }
interface Plan { words: string; stop: boolean; locale: string; count: string }
interface Sent { topic: string; body: Record<string, unknown> }
/* the session object of livekit.js, as far as these tests touch it */
type Sess = Record<string, unknown> & { gate: Gate; lines: string[]; sr: FakeRec | null; lang: string; srBlocked: string };
interface Lk {
  lkNorm(t: string): string;
  lkEchoOf(t: string, lines: string[]): boolean;
  lkGate(): Gate;
  lkGateStep(g: Gate, ev: string, now: number, key?: string): string;
  lkSrErrorPlan(err: string, o: { locale?: string; lang?: string; edge?: boolean; fails?: number; noSpeech?: number }): Plan;
  lkSpeak(s: Sess, text: string, lang: string, speak: string, key: string): void;
  lkSpeakStop(s: Sess): void;
  lkGateTick(s: Sess, now: number): void;
  lkListen(s: Sess): void;
  lkEcho(s: Sess, t: string): boolean;
  LK: { settings: unknown };
}

class FakeTts {
  spoken: string[] = [];
  speaking = false;
  pending = false;
  private current: { text: string; onstart?: () => void; onend?: () => void; onerror?: (e: { error: string }) => void } | null = null;
  getVoices() { return [{ name: 'Microsoft Swara Online (Natural) - Hindi (India)', lang: 'hi-IN' }, { name: 'Microsoft Neerja Online (Natural) - English (India)', lang: 'en-IN' }]; }
  addEventListener(): void { /* voices are listed at once */ }
  removeEventListener(): void { /* nothing */ }
  speak(u: { text: string; onstart?: () => void; onend?: () => void }): void {
    this.spoken.push(u.text); this.current = u; this.speaking = true;
    setTimeout(() => { if (this.current !== u) return; u.onstart?.(); setTimeout(() => { if (this.current !== u) return; this.current = null; this.speaking = false; u.onend?.(); }, 40); }, 1);
  }
  cancel(): void { const c = this.current; this.current = null; this.speaking = false; c?.onerror?.({ error: 'interrupted' }); }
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
}

function load(o: { tts?: boolean; ua?: string } = {}): { lk: Lk; tts: FakeTts | null } {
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
  });
  runInContext(VH_SRC + '\n' + LK_SRC + '\n;this.__lk = { lkNorm, lkEchoOf, lkGate, lkGateStep, lkSrErrorPlan, lkSpeak, lkSpeakStop, lkGateTick, lkListen, lkEcho, LK };', ctx);
  return { lk: (ctx as unknown as { __lk: Lk }).__lk, tts };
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
    room: { localParticipant: { publishData: (data: Uint8Array, opts: { topic: string }) => { sent.push({ topic: opts.topic, body: JSON.parse(new TextDecoder().decode(data)) }); return Promise.resolve(); } } },
    mic, bar, say: null, hold: 0, an: {},
    gate: lk.lkGate(), tts: null, ttsKey: '', ttsOpen: false,
    sr: null as FakeRec | null, srBlocked: '', srFails: 0, srAlt: {}, srNoSpeech: 0, srQuick: 0, srAt: 0, srHeard: false, srPausing: false, srErrKeep: false,
  } as unknown as Sess;
  return { s, sent, mic, el };
}
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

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
  it('mutes when her line starts, opens 500 ms after it is done, not before', () => {
    const g = lk.lkGate();
    expect(lk.lkGateStep(g, 'speak', 1000, 'L1')).toBe('mute');
    expect(lk.lkGateStep(g, 'tick', 5000)).toBe('');
    expect(g.st).toBe('held');
    expect(lk.lkGateStep(g, 'done', 6000, 'L1')).toBe('');
    expect(g.st).toBe('releasing');
    expect(lk.lkGateStep(g, 'tick', 6499)).toBe('');
    expect(lk.lkGateStep(g, 'tick', 6500)).toBe('unmute');
    expect(g.st).toBe('open');
    expect(lk.lkGateStep(g, 'tick', 7000)).toBe('');
  });
  it('a next line that starts before the microphone opened keeps it muted (no opening in between)', () => {
    const g = lk.lkGate();
    lk.lkGateStep(g, 'speak', 0, 'A');
    lk.lkGateStep(g, 'done', 100, 'A');
    expect(lk.lkGateStep(g, 'speak', 300, 'B')).toBe('');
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

describe('her line spoken by this browser', () => {
  it("tells the server 'speaking' then 'done' (with the line's key), mutes the microphone and pauses recognition meanwhile, opens 500 ms after", async () => {
    const { lk, tts } = load();
    const { s, sent, mic } = session(lk);
    const rec = new FakeRec(); s.sr = rec;
    lk.lkSpeak(s, 'Haan, ya nahi?', 'hg', 'हां, या नहीं?', 'choicesYesNo');
    expect(sent[0]).toMatchObject({ topic: 'ria.voice', body: { state: 'speaking', key: 'choicesYesNo' } });
    expect(typeof sent[0]!.body.at).toBe('number');
    expect(mic.muted).toBe(true);
    expect(rec.stopped).toBe(true);
    /* while she speaks, recognised words are hers */
    expect(lk.lkEcho(s, 'मैं नेहा बोल रही हूं')).toBe(true);
    await wait(150);
    expect(tts!.spoken.join(' ')).toContain('नहीं');
    const done = sent.filter(m => m.body.state === 'done');
    expect(done).toHaveLength(1);
    expect(done[0]).toMatchObject({ topic: 'ria.voice', body: { state: 'done', key: 'choicesYesNo' } });
    expect(mic.muted).toBe(true);
    lk.lkGateTick(s, Date.now() + 100);
    expect(mic.muted).toBe(true);
    lk.lkGateTick(s, Date.now() + 600);
    expect(mic.muted).toBe(false);
    expect(mic.mutes).toBe(1);
    expect(mic.unmutes).toBe(1);
  });
  it("a new line cuts the one being said: 'done' for it, 'speaking' for the next, and the microphone stays muted", async () => {
    const { lk } = load();
    const { s, sent, mic } = session(lk);
    lk.lkSpeak(s, 'Namaste, main Ria bol rahi hoon.', 'hg', 'नमस्ते, मैं रिया बोल रही हूँ।', 'open1');
    await wait(5);
    lk.lkSpeakStop(s);
    lk.lkSpeak(s, 'Yeh call record ho sakti hai.', 'hg', 'यह कॉल रिकॉर्ड हो सकती है।', 'open2');
    lk.lkGateTick(s, Date.now() + 2000);
    expect(sent.map(m => m.body.state + ':' + m.body.key)).toEqual(['speaking:open1', 'done:open1', 'speaking:open2']);
    expect(mic.muted).toBe(true);
    expect(mic.unmutes).toBe(0);
    await wait(150);
    expect(sent.map(m => m.body.state + ':' + m.body.key).slice(-1)).toEqual(['done:open2']);
  });
  it("a browser without speech synthesis says 'done' at once, so the server does not wait", () => {
    const { lk } = load({ tts: false });
    const { s, sent } = session(lk);
    lk.lkSpeak(s, 'Haan, ya nahi?', 'hg', '', 'k');
    expect(sent.map(m => m.body.state)).toEqual(['speaking', 'done']);
    expect(s.gate.st).toBe('releasing');
  });
  it('without a key from the server the message has none', () => {
    const { lk } = load({ tts: false });
    const { s, sent } = session(lk);
    lk.lkSpeak(s, 'Hello', 'en', '', '');
    expect(sent[0]!.body).not.toHaveProperty('key');
    expect(Object.keys(sent[0]!.body).sort()).toEqual(['at', 'state']);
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
  it('is paused while her line is spoken and starts again when the microphone opens', async () => {
    const { lk } = load();
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s, rec, sent } = start(lk);
    lk.lkSpeak(s, 'Haan, ya nahi?', 'hg', 'हां, या नहीं?', 'k1');
    expect(rec.stopped).toBe(true);
    /* a result that arrives late from the stopped recogniser is not sent */
    rec.hear([{ t: 'हां या नहीं', final: true }]);
    expect(sent.filter(m => m.topic === 'ria.heard')).toEqual([]);
    expect(FakeRec.all).toHaveLength(1);
    await wait(150);
    lk.lkGateTick(s, Date.now() + 600);
    expect(FakeRec.all).toHaveLength(2);
    expect(s.sr).toBe(FakeRec.all[1]);
  });
  describe('an answer the person began before her line', () => {
  it('is still sent when its final words arrive after recognition was paused for her line', () => {
    const { lk } = load();
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s, rec, sent } = start(lk);
    rec.endOnStop = false;
    rec.hear([{ t: 'haan renew', final: false }]);
    lk.lkSpeak(s, 'Toh kya renew kar dein?', 'hg', 'तो क्या रिन्यू कर दें?', 'k2');
    expect(rec.stopped).toBe(true);
    rec.hear([{ t: 'haan renew kar do', final: true }]);
    expect(sent.filter(m => m.topic === 'ria.heard').map(m => m.body.text)).toEqual(['haan renew kar do']);
  });
  it('is not sent when it is her own line heard back', () => {
    const { lk } = load();
    lk.LK.settings = { speech: 'offline', livekit: { mode: 'browser' } };
    const { s, rec, sent } = start(lk);
    rec.endOnStop = false;
    lk.lkSpeak(s, 'Toh kya renew kar dein?', 'hg', 'तो क्या रिन्यू कर दें?', 'k2');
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
