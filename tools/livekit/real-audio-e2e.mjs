// A browser call under real-world conditions: laptop speakers, a microphone that hears them, background noise, and
// the browser's own speech recognition and synthesis behaving like Edge/Chrome. It exists because a call that works
// with a silent fake microphone (browser-demo-e2e.mjs) can still fail on a real laptop: the owner's Hinglish call
// on Edge with speakers was handed over to a person after three "not understood" turns without the customer saying
// a word (call C-261202-1254-00122).
//
// What is real: the app (DEMO, CARRIER=livekit browser mode, SPEECH=offline), the LiveKit server, Chrome, WebRTC,
// the server's voice activity detection on the microphone audio, the page's own code.
// What is modelled (page.addInitScript, before the page's scripts run):
//   - the microphone: getUserMedia returns a WebAudio graph that carries SOUND exactly when the script says so:
//       echo    Ria's browser-spoken voice coming back from the speakers, while the (fake) speechSynthesis speaks;
//       noise   short bursts of background noise every few seconds;
//       cust    the customer's answer, ~1.2 s of speech-shaped sound;
//       residual a little of Ria's recorded (LiveKit) voice left over after the browser's echo cancellation.
//     The sound reaches the server only while the published track is live and enabled and LiveKit has not muted it,
//     exactly as with a real microphone; the harness records when the page muted it.
//   - speechSynthesis: Edge-like natural voices ("Microsoft Swara Online (Natural)"...): ~400 ms from speak() to the
//     first sound of every utterance (TTS_LATENCY_MS; TTS_QUEUED_LATENCY_MS for one queued behind another), then
//     ~14 characters a second (TTS_CHAR_MS 71), onstart/onend, cancel -> 'interrupted'. A volume-0 or punctuation-only
//     utterance (a warm-up) makes no sound and no echo.
//   - SpeechRecognition: Chrome/Edge-like. It captures the device itself (muting the LiveKit track does not stop
//     it hearing), so while it runs it hears Ria's browser voice too: sometimes nothing, sometimes her words as a
//     final result while she is still speaking, sometimes after she has finished, sometimes a fragment (hi-IN writes
//     what it heard in Devanagari, the speak form). Customer answers: interim results while they speak, the whole
//     answer as an unchanged interim result from ~100 ms after the sound ends, and the final result ~900 ms after
//     the sound ends (FINAL_LAG_MS), like Chrome. Noise bursts sometimes come back as "हम्म"/"hmm". 'no-speech' after 8 s
//     without speech, then 'end' (the page restarts it).
//
// Scenarios (choose with SCENARIOS=1,2,3,4; default all):
//   1  owner's case: Neha Gupta (Hinglish), the customer says nothing for 30 s while echo and noise happen.
//      Expected: no handover, no "not understood" turns (silence prompts only). PASS means the fix holds.
//   2  owner's case answered: Neha, with echo: "Yes, speaking" / "हाँ बोलिए, अभी टाइम है" / "Haan renew kar do" /
//      "WhatsApp pe bhej do" -> Renewal agreed, no handover.
//   3  English -> Hindi with echo: "Yes speaking" / "haan bolo mujhe abhi time hai" / "रिन्यू कर दो" / "SMS please"
//      -> Renewal agreed.
//   4  barge-in on a recorded English line: the customer says "Yes please renew it" over Ria's offer; her audio stops,
//      the call goes on to Renewal agreed.
//   5  typed answers (type + Send), Amit (Hinglish): Renewal agreed on WhatsApp.
//   Human conversation (HUMAN-BRIEF, H7). The recognizer keeps hearing while she speaks a browser line, as long as
//   the page lets it run: her echo comes back in it, and a customer who speaks over her is heard as ONE stream of
//   words, her words so far then theirs (Devanagari in hi-IN), exactly what a real recognizer on laptop speakers does.
//   6  the PO's call replayed (C-261203-1238-00122, Neha, Hinglish), the recognizer's words verbatim: her open2 heard
//      back in front of "एस यू आर टॉकिंग टू नेहा गुप्ता" in one final / "टॉक टू मी इन इंग्लिश" / "सो टेल मी व्हाट इस थे
//      मैटर" over her English line / "व्हाय वेयर यू नॉट लिसनिंग टू में" / then yes + WhatsApp. Expected: the echo part is
//      not taken as the answer, English after the request and never back to Hinglish, the complaint gets an apology
//      (no outcome), Renewal agreed on WhatsApp.
//   7  "रुको रुको, सुनिए" spoken over her browser-spoken Hinglish offer1, then "टॉक टू मी इन इंग्लिश", then English
//      answers. Expected: she stops within ~500 ms, does not restart the line, a hold/repair reply, English stays.
//   8  after "talk to me in English" every answer comes as Devanagari-written English (hi-IN recognizer), with the
//      Hindi homographs थे / में / है used as "the / me / hey". Expected: English stays, Renewal agreed on WhatsApp.
//   9  "व्हाय आर यू नॉट लिसनिंग टू मी" spoken over her offer2. Expected: she stops within ~500 ms, an apology and the
//      question again, never not-interested; Renewal agreed.
//   10 "वेट वन मिनट", then 8 s of silence, then "हाँ बोलिए". Expected: a short "take your time", then silence from her
//      for the whole 8 s (no prompt, no "not understood"), then the call goes on; Renewal agreed.
//   Pass/fail of 6-10 (each failure names the rule): no switch back after an English request; no outcome or outcome
//   line on a complaint/repair (its intent must be rep_*); she stops within 500 ms of the recognizer showing the
//   customer's words (and within 1000 ms of their first sound), says nothing more of the interrupted turn and does
//   not restart the interrupted line; her own words are never part of what the server took as the customer's
//   answer (a run of 3+ of her words); a wait is honoured; the expected outcome.
//   RESET_CMD (optional): a shell command run before each scenario (e.g. restart the demo server on fresh data, so
//   every scenario calls its own customer).
//
// Latency (every scenario): per customer turn, from the end of the customer's sound (typed: the press of Send) to the
// final words sent (ria.heard), to Ria's next line received (ria.line), to her first sound (speechSynthesis onstart of
// an audible utterance; for a recorded line the first energy on her LiveKit track, read with an AnalyserNode in the
// page), plus the gaps between her consecutive lines of one turn and between the sentences of one line. Median and
// p90 per scenario, for spoken and typed turns and overall: printed, in summary.txt and latency.txt, and in
// result.json (result.latency, and each scenario's latency.turns).
//
// Usage (Playwright is not a dependency of the repository; PLAYWRIGHT names its folder when it is not resolvable):
//   BASE=http://localhost:8080 SERVER_LOG=./data/demo-server.log node tools/livekit/real-audio-e2e.mjs
// Env: E2E_OUT (default ./data/e2e-real), SCENARIOS, SEED, CHROME (default /usr/bin/google-chrome), HEADED=1.
// Writes result.json (everything, with timelines) and summary.txt to E2E_OUT. Exit code 0 when every scenario passed.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve, join } from 'node:path';
import { execSync } from 'node:child_process';

async function loadPlaywright() {
  try { return await import('playwright'); } catch { /* not resolvable from here */ }
  const dir = process.env.PLAYWRIGHT || '/opt/npm-tools/node_modules/playwright';
  return await import(join(dir, 'index.mjs'));
}
const { chromium } = await loadPlaywright();

const BASE = process.env.BASE || 'http://localhost:8080';
const DIR = resolve(process.env.E2E_OUT || './data/e2e-real');
const LOG = process.env.SERVER_LOG ? resolve(process.env.SERVER_LOG) : '';
const SEED = Number(process.env.SEED || 7);
const PICK = (process.env.SCENARIOS || '1,2,3,4').split(',').map((x) => x.trim()).filter(Boolean);
const USER = { email: 'deepa@demo.invalid', pass: 'DemoPass12345' };
mkdirSync(DIR + '/shots', { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const logLen = () => (LOG && existsSync(LOG) ? readFileSync(LOG, 'utf8').length : 0);

/* Ria's lines that ask the question again: the customer repeats the answer before */
const AGAIN = /^(unclear1|silence\d?|rephrase\w*|choices\w*|sorryAgain|again\w*)$/;
/* lines that mean the call gave up on understanding the customer */
const GAVE_UP = /^(unclear2|human1)$/;
/* lines that count as a "not understood" turn */
const MISS = /^(unclear1|rephrase\w*|choices\w*)$/;

const SCENARIOS = {
  1: { title: 'Owner\'s case: Neha (Hinglish), silent customer, speakers echo + noise for 30 s', policyNo: 'HD-MOT-2026-00122', lang: 'hg',
    answers: [], silentMs: 30_000, hangUpAtMs: 40_000, echo: { drop: 0.45, during: 0.55, late: 0, fragment: 0 }, noiseWordP: 0,
    expect: 'no handover, no not-understood turns (silence prompts only)' },
  2: { title: 'Owner\'s case answered: Neha (Hinglish) with echo', policyNo: 'HD-MOT-2026-00122', lang: 'hg',
    answers: ['Yes, speaking', 'हाँ बोलिए, अभी टाइम है', 'Haan renew kar do', 'WhatsApp pe bhej do'], expectOutcome: 'renewal_agreed', expectChannel: 'whatsapp',
    expect: 'Renewal agreed, no handover' },
  3: { title: 'English -> Hindi switching with echo', policyNo: 'HD-MOT-2026-00101', lang: 'en',
    answers: ['Yes speaking', 'haan bolo mujhe abhi time hai', 'रिन्यू कर दो', 'SMS please'], expectOutcome: 'renewal_agreed', expectChannel: 'sms',
    expect: 'Renewal agreed by SMS, no handover' },
  4: { title: 'Barge-in on a recorded English line', policyNo: 'HD-MOT-2026-00101', lang: 'en',
    answers: ['Yes speaking', 'Yes, go ahead', { barge: 'offer1', text: 'Yes please renew it', afterMs: 1500 }, 'WhatsApp is fine'], expectOutcome: 'renewal_agreed',
    expect: 'Ria\'s recorded line stops within ~1.5 s of the customer speaking over it; Renewal agreed' },
  5: { title: 'Typed answers (type + Send): Amit (Hinglish), browser-spoken lines', policyNo: 'HD-MOT-2026-00123', lang: 'hg', typed: true,
    answers: ['Yes, speaking', 'Haan bolo, abhi time hai', 'Haan renew kar do', 'WhatsApp pe bhej do'], expectOutcome: 'renewal_agreed', expectChannel: 'whatsapp',
    expect: 'Renewal agreed on WhatsApp, no handover' },
  /* ---- human conversation (H7). An answer: a string (the recognizer's words whatever its locale), or { text, ... }:
       text      a string, or { hi, en }: what a hi-IN / en-IN recognizer writes for the same speech
       echoPrefix her last line heard back by the recognizer in front of the answer, in the same final (speakers)
       barge     said over her line whose key matches this (regex), afterMs after its first sound; bargeLang: only
                 over the line in this language
       meta      a repair/request, never repeated when she asks again: 'lang:en' (an English request: the call must
                 switch to English and stay), or a regex the server's intent must match ('rep_wait', ...)
       waitMs    said only after this long of silence from her (a hold), measured from her going quiet ---- */
  6: { title: 'PO\'s call replayed: Neha (Hinglish), echo in her answer, "talk to me in English", Devanagari English, complaint', policyNo: 'HD-MOT-2026-00122', lang: 'hg', human: true,
    answers: [
      { text: 'एस यू आर टॉकिंग टू नेहा गुप्ता', echoPrefix: true },
      { text: 'टॉक टू मी इन इंग्लिश', meta: 'lang:en' },
      { text: 'सो टेल मी व्हाट इस थे मैटर', barge: 'confirmed', bargeLang: 'en', afterMs: 600 },
      { text: 'व्हाय वेयर यू नॉट लिसनिंग टू में', meta: 'rep_notlistening' },
      { text: { hi: 'यस प्लीज़ रिन्यू इट', en: 'Yes please renew it' } },
      { text: { hi: 'व्हाट्सऐप प्लीज़', en: 'WhatsApp please' } },
    ], expectOutcome: 'renewal_agreed', expectChannel: 'whatsapp',
    expect: 'echo not taken as the answer; English after the request and no switch back; apology on the complaint, no outcome; Renewal agreed on WhatsApp' },
  7: { title: 'Interrupting her browser-spoken Hinglish offer: "ruko ruko, suniye", then "talk to me in English"', policyNo: 'HD-MOT-2026-00122', lang: 'hg', human: true,
    echo: { drop: 0.15, during: 0.35, late: 0.35, fragment: 0.15 },
    answers: [
      'हाँ जी, बोल रही हूँ', 'हाँ बोलिए, अभी टाइम है',
      { text: 'रुको रुको, सुनिए', barge: 'offer1', afterMs: 2500, meta: 'rep_(wait|notlistening)' },
      { text: 'टॉक टू मी इन इंग्लिश', meta: 'lang:en' },
      { text: { hi: 'यस प्लीज़ रिन्यू इट', en: 'Yes please renew it' } },
      { text: { hi: 'व्हाट्सऐप प्लीज़', en: 'WhatsApp please' } },
    ], expectOutcome: 'renewal_agreed', expectChannel: 'whatsapp',
    expect: 'she stops within ~500 ms, no restart of the line, a hold/repair reply; English after the request and no switch back; Renewal agreed' },
  8: { title: 'After "talk to me in English", answers in Devanagari-written English (थे / में / है as the / me / hey)', policyNo: 'HD-MOT-2026-00122', lang: 'hg', human: true,
    answers: [
      'यस स्पीकिंग',
      { text: 'टॉक टू मी इन इंग्लिश', meta: 'lang:en' },
      'यस गो अहेड टेल मी थे डिटेल्स',
      'ओके रिन्यू इट फॉर में',
      'है यस सेंड में थे लिंक ऑन व्हाट्सऐप',
    ], expectOutcome: 'renewal_agreed', expectChannel: 'whatsapp',
    expect: 'English after the request and no switch back; Renewal agreed on WhatsApp' },
  9: { title: '"Why are you not listening to me" over her browser-spoken offer', policyNo: 'HD-MOT-2026-00122', lang: 'hg', human: true,
    echo: { drop: 0.15, during: 0.35, late: 0.35, fragment: 0.15 },
    answers: [
      'हाँ जी, बोल रही हूँ', 'हाँ बोलिए, अभी टाइम है',
      { text: 'व्हाय आर यू नॉट लिसनिंग टू मी', barge: 'offer2\\w*', afterMs: 1500, meta: 'rep_notlistening' },
      'हाँ रिन्यू कर दो', 'व्हाट्सऐप पे भेज दो',
    ], expectOutcome: 'renewal_agreed', expectChannel: 'whatsapp',
    expect: 'she stops within ~500 ms, apologises and asks again, no outcome on the complaint; Renewal agreed on WhatsApp' },
  10: { title: '"Wait one minute", 8 s of silence, then "haan boliye"', policyNo: 'HD-MOT-2026-00122', lang: 'hg', human: true,
    answers: [
      'हाँ जी, बोल रही हूँ',
      { text: 'वेट वन मिनट', meta: 'rep_wait' },
      { text: 'हाँ बोलिए', waitMs: 8000 },
      'हाँ रिन्यू कर दो', 'व्हाट्सऐप पे भेज दो',
    ], expectOutcome: 'renewal_agreed', expectChannel: 'whatsapp',
    expect: 'a short "take your time" and then silence for the 8 s hold; the call goes on; Renewal agreed on WhatsApp' },
};
/* lines that end the call or take it towards an outcome: never the reply to a complaint or a repair */
const OUTCOME_LINE = /^(notInt|dnc|wrongNum|elseClose|soldYes|soldNo|sold1|else1|else2|human1|unavailClose|laterClose|later1|advisorBooked|linkDone|voicemail|silenceEnd|unclear2|confirmNotInt|confirmSold|confirmElsewhere|close\w*)$/;
/* lines that end the call: nothing more is said to them */
const CLOSING = /^(notInt|dnc|wrongNum|elseClose|soldYes|soldNo|unavailClose|laterClose|advisorBooked|linkDone|voicemail|silenceEnd|close\w*)$/;
/* an answer in the scenario list, as an object */
const asAnswer = (x) => (typeof x === 'string' ? { text: x } : x);
/* all the forms of an answer's words */
const forms = (a) => (a && typeof a.text === 'object' ? [a.text.hi, a.text.en] : [a && a.text]).filter(Boolean);
const label = (a) => forms(a).join(' | ');

/* =================================== the page rig (runs in the page) =================================== */
function pageRig(cfg) {
  const R = window.__rig = { cfg, ev: [], tracks: [], gum: [], recs: new Set(), segs: [], tl: [], published: [], ttsBusy: false };
  const now = () => Date.now();
  const log = (k, d) => { R.ev.push([now(), k, d === undefined ? null : d]); };
  R.log = log;
  let seed = (cfg.seed >>> 0) || 1;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };

  /* ---------- the microphone: a WebAudio graph ---------- */
  let A = null;
  function graph() {
    if (A) return A;
    const ctx = new AudioContext({ sampleRate: 48000 });
    const dest = ctx.createMediaStreamDestination();
    // speech-shaped sound: a buzz at the voice's pitch through a formant band, with a syllable-rate envelope
    const voice = (f0, syllHz) => {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth'; osc.frequency.value = f0;
      const vib = ctx.createOscillator(); vib.frequency.value = 0.7; const vibG = ctx.createGain(); vibG.gain.value = f0 * 0.08; vib.connect(vibG).connect(osc.frequency);
      const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 800; bp.Q.value = 0.7;
      const syl = ctx.createGain(); syl.gain.value = 0.55;
      const lfo = ctx.createOscillator(); lfo.frequency.value = syllHz; const lfoG = ctx.createGain(); lfoG.gain.value = 0.45; lfo.connect(lfoG).connect(syl.gain);
      const gate = ctx.createGain(); gate.gain.value = 0;
      osc.connect(bp).connect(syl).connect(gate).connect(dest);
      osc.start(); vib.start(); lfo.start();
      return gate;
    };
    const nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate); const d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = ctx.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 200;
    const noise = ctx.createGain(); noise.gain.value = 0; ns.connect(hp).connect(noise).connect(dest); ns.start();
    A = { ctx, dest, gates: { echo: voice(215, 4.6), residual: voice(205, 4.2), cust: voice(135, 4.1), noise } };
    return A;
  }
  function gate(name, level) {
    if (!A) return;
    const g = A.gates[name]; const t = A.ctx.currentTime;
    g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(level, t, 0.008);
  }
  const md = navigator.mediaDevices;
  if (md && md.getUserMedia) {
    const orig = md.getUserMedia.bind(md);
    md.getUserMedia = async function (c) {
      let copy = null; try { copy = JSON.parse(JSON.stringify(c || {})); } catch (e) { copy = String(c); }
      R.gum.push(copy); log('getUserMedia', copy);
      if (!c || !c.audio) return orig(c);
      const g = graph(); try { await g.ctx.resume(); } catch (e) { /* resumed later */ }
      const t = g.dest.stream.getAudioTracks()[0].clone();
      R.tracks.push(t);
      return new MediaStream([t]);
    };
  }
  /* the microphone's sound reaches the call only through a live, enabled, unmuted published track */
  function lkMicTrack() { try { return (typeof LK !== 'undefined' && LK && LK.s && LK.s.mic) || null; } catch (e) { return null; } }
  R.micOpen = () => {
    const live = R.tracks.filter((t) => t.readyState === 'live');
    if (!live.length || !live.some((t) => t.enabled)) return false;
    const m = lkMicTrack();
    if (m && (m.isMuted || m.isUpstreamPaused)) return false;
    if (m && m.mediaStreamTrack && (!m.mediaStreamTrack.enabled || m.mediaStreamTrack.readyState !== 'live')) return false;
    return true;
  };

  /* ---------- the acoustic scene: what the device hears, for the recognizer ---------- */
  function segStart(kind, text, ms, o) {
    const seg = { kind, text: text || '', start: now(), ms, o: o || {}, recs: [...R.recs].filter((r) => r.running) };
    R.segs.push(seg);
    log('sound+' + kind, { text: seg.text.slice(0, 80), ms, micOpen: R.micOpen(), recRunning: seg.recs.length });
    seg.recs.forEach((r) => r.hearStart(seg));
    return seg;
  }
  function segEnd(seg, how) {
    if (seg.ended) return; seg.ended = now();
    log('sound-' + seg.kind, { how: how || 'end', micOpen: R.micOpen() });
    seg.recs.forEach((r) => r.hearEnd(seg, how));
  }

  /* ---------- SpeechRecognition (Chrome/Edge-like) ---------- */
  const words = (t) => String(t || '').split(/\s+/).filter(Boolean);
  class FakeRec extends EventTarget {
    constructor() {
      super();
      this.lang = ''; this.continuous = false; this.interimResults = false; this.maxAlternatives = 1;
      ['onstart', 'onend', 'onresult', 'onerror', 'onaudiostart', 'onaudioend', 'onspeechstart', 'onspeechend', 'onsoundstart', 'onsoundend', 'onnomatch'].forEach((k) => { this[k] = null; });
      this.running = false; this.results = []; this.timers = new Set(); this.pend = new Map(); this.id = ++FakeRec.n;
    }
    fire(type, extra) {
      const e = new Event(type); Object.assign(e, extra || {});
      try { if (typeof this['on' + type] === 'function') this['on' + type](e); } catch (err) { console.error(err); }
      this.dispatchEvent(e);
    }
    later(ms, fn) { const t = setTimeout(() => { this.timers.delete(t); fn(); }, ms); this.timers.add(t); return t; }
    start() {
      if (this.running) throw new DOMException('recognition has already started', 'InvalidStateError');
      this.running = true; this.results = []; R.recs.add(this);
      log('rec-start', { id: this.id, lang: this.lang, interim: this.interimResults, continuous: this.continuous, micOpen: R.micOpen() });
      this.later(60, () => { if (this.running) { this.fire('start'); this.fire('audiostart'); } });
      this.armNoSpeech();
      // speech already going on when it starts is heard from here on
      R.segs.filter((s) => !s.ended && s.kind !== 'noise').forEach((s) => { s.recs.push(this); this.hearStart(s); });
    }
    armNoSpeech() {
      clearTimeout(this.ns); this.timers.delete(this.ns);
      this.ns = this.later(cfg.noSpeechMs, () => {
        if (!this.running || this.pend.size) return;
        log('rec-error', { id: this.id, error: 'no-speech' });
        this.fire('error', { error: 'no-speech', message: '' });
        this.finish();
      });
    }
    stop() { if (!this.running) return; log('rec-stop', { id: this.id }); for (const [seg, p] of this.pend) if (p.text) this.result(p.text, true, seg, p); this.pend.clear(); this.finish(); }
    abort() { if (!this.running) return; log('rec-abort', { id: this.id }); this.pend.clear(); this.fire('error', { error: 'aborted', message: '' }); this.finish(); }
    finish() {
      if (!this.running) return;
      this.running = false; R.recs.delete(this);
      this.timers.forEach((t) => clearTimeout(t)); this.timers.clear();
      log('rec-end', { id: this.id });
      setTimeout(() => this.fire('end'), 20);
    }
    result(text, isFinal, seg, p) {
      if (!this.running) return;
      /* how many of the words are the customer's (after her echo heard in front of them) */
      const custWords = seg && seg.kind === 'cust' ? Math.max(0, words(text).length - ((p && p.pre) || 0)) : 0;
      const kind = seg ? (seg.kind === 'cust' && p && p.pre ? 'mix' : seg.kind) : '';
      const alt = { transcript: text, confidence: isFinal ? 0.86 : 0.5 };
      const r = Object.assign([alt], { isFinal, item: (i) => (i === 0 ? alt : null) });
      const last = this.results.length - 1;
      let idx;
      if (last >= 0 && !this.results[last].isFinal) { this.results[last] = r; idx = last; } else { this.results.push(r); idx = this.results.length - 1; }
      const list = Object.assign(this.results.slice(), { item: (i) => list[i] });
      if (!isFinal && !this.interimResults) return;
      log(isFinal ? 'rec-final' : 'rec-interim', { id: this.id, text, kind, custWords, lang: this.lang, micOpen: R.micOpen(), ttsBusy: R.ttsBusy });
      this.fire('result', { resultIndex: idx, results: list });
    }
    /* what this recognizer will make of a sound, decided when it starts */
    hearStart(seg) {
      this.armNoSpeech();
      let text = '', when = 'none', pre = '';
      const en = /^en/i.test(this.lang || '');
      if (seg.kind === 'cust') {
        /* what this recognizer writes for the customer's speech: hi-IN writes English in Devanagari */
        const own = seg.o.alt ? (en ? seg.o.alt.en : seg.o.alt.hi) : seg.text;
        if (seg.o.prefix) pre = en ? seg.o.prefix.en : seg.o.prefix.hi;
        else {
          /* her voice still comes from the speakers while the customer starts: the recognizer hears one stream, her
             words so far, then the customer's (the louder, nearer voice) */
          for (const [es, ep] of this.pend) {
            if (es.kind !== 'echo' || es.ended || !ep.text) continue;
            const ew = words(ep.text), k = Math.round(ew.length * Math.min(1, (now() - es.start) / Math.max(1, es.ms)));
            pre = ew.slice(0, k).join(' '); this.pend.delete(es); break;
          }
        }
        text = (pre ? pre + ' ' : '') + own; when = 'late';
      } else if (seg.kind === 'echo') {
        const m = seg.o.mode; when = m === 'drop' ? 'none' : m === 'during' ? 'during' : 'late';
        text = m === 'fragment' ? words(seg.text).slice(0, 4).join(' ') : m === 'drop' ? '' : seg.text;
      } else if (seg.kind === 'noise') { if (seg.o.word) { text = seg.o.word; when = 'late'; } }
      if (!text) return;
      const p = { text, when, pre: words(pre).length }; this.pend.set(seg, p);
      const w = words(text);
      if (seg.kind === 'cust') {
        /* the customer: an interim result every cfg.custInterimMs, a word more as it is said (her words in front at once) */
        const cw = w.length - p.pre;
        for (let t = cfg.custInterimMs; t < seg.ms; t += cfg.custInterimMs) {
          const k = p.pre + Math.max(1, Math.round((cw * t) / seg.ms));
          this.later(t, () => { if (this.pend.get(seg) === p && !seg.ended) this.result(w.slice(0, k).join(' '), false, seg, p); });
        }
      } else {
        // interim results while the sound goes on, a few more words each time
        const steps = Math.max(1, Math.floor(seg.ms / 400));
        for (let i = 1; i <= steps && i <= w.length; i++) {
          this.later(i * 400, () => { if (this.pend.get(seg) === p && !seg.ended) this.result(w.slice(0, Math.max(1, Math.round((w.length * i) / (steps + 1)))).join(' '), false, seg, p); });
        }
      }
      if (when === 'during') this.later(Math.max(200, seg.ms * 0.8), () => { if (this.pend.get(seg) === p) { this.pend.delete(seg); this.result(text, true, seg, p); } });
    }
    hearEnd(seg, how) {
      const p = this.pend.get(seg); if (!p) return;
      if (how === 'cancel' && seg.kind === 'echo') { this.pend.delete(seg); return; }
      if (p.when !== 'late') return;
      /* Chrome/Edge: the whole answer shows as an interim result just after the sound stops and stays unchanged until
         the final one, ~finalLagMs after the sound ended (cfg.stableMs of a stable interim) */
      if (seg.kind === 'cust' && this.interimResults && cfg.finalLagMs > cfg.stableMs) {
        this.later(cfg.finalLagMs - cfg.stableMs, () => { if (this.pend.get(seg) === p) this.result(p.text, false, seg, p); });
      }
      this.later(seg.kind === 'echo' ? cfg.echoLateMs : cfg.finalLagMs, () => { if (this.pend.get(seg) === p) { this.pend.delete(seg); this.result(p.text, true, seg, p); this.armNoSpeech(); } });
    }
  }
  FakeRec.n = 0;
  window.SpeechRecognition = FakeRec; window.webkitSpeechRecognition = FakeRec;

  /* ---------- speechSynthesis (Edge-like natural voices) ---------- */
  const V = (name, lang, local) => ({ name, lang, localService: !!local, default: false, voiceURI: name });
  const voices = [
    V('Microsoft Swara Online (Natural) - Hindi (India)', 'hi-IN'), V('Microsoft Madhur Online (Natural) - Hindi (India)', 'hi-IN'),
    V('Microsoft Neerja Online (Natural) - English (India)', 'en-IN'), V('Microsoft Prabhat Online (Natural) - English (India)', 'en-IN'),
    V('Microsoft Aria Online (Natural) - English (United States)', 'en-US'), V('Microsoft Heera - English (India)', 'en-IN', true),
    V('Microsoft Kalpana - Hindi (India)', 'hi-IN', true),
  ];
  class FakeUtterance extends EventTarget {
    constructor(text) {
      super(); this.text = text || ''; this.lang = ''; this.voice = null; this.rate = 1; this.pitch = 1; this.volume = 1;
      ['onstart', 'onend', 'onerror', 'onpause', 'onresume', 'onmark', 'onboundary'].forEach((k) => { this[k] = null; });
    }
  }
  const fireU = (u, type, extra) => {
    const e = new Event(type); Object.assign(e, { utterance: u, charIndex: 0, elapsedTime: 0 }, extra || {});
    try { if (typeof u['on' + type] === 'function') u['on' + type](e); } catch (err) { console.error(err); }
    u.dispatchEvent(e);
  };
  const synth = new EventTarget();
  let q = [], cur = null, curSeg = null, tm = 0, voicesReady = false;
  const ttsMs = (u) => Math.round((cfg.ttsLeadMs + [...u.text].length * cfg.ttsCharMs) / Math.max(0.5, u.rate || 1));
  const audible = (u) => !(typeof u.volume === 'number' && u.volume <= 0.01) && /\S/.test(String(u.text || '').replace(/[.\u0964,!?]/g, ''));
  /* her voice from the speakers comes back word by word, with pauses at commas and full stops; after the browser's
     echo cancellation some words are left loud and some are not (cfg.echoWordP) */
  /* which of her lines (the call's 'line' events, window.__lines) an utterance says: the one sharing most of its words,
     the latest on a tie. { idx, key, lang } or null */
  R.lineStart = {}; R.utt = null; R.lastLine = null;
  const normW = (t) => String(t || '').normalize('NFC').toLowerCase().replace(/़/g, '').replace(/ँ/g, 'ं').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  function lineOf(text) {
    const L = window.__lines || [], uw = normW(text); if (!uw.length) return null;
    let best = null, bs = 0;
    for (let i = L.length - 1; i >= 0; i--) {
      const x = L[i]; if (x.ev !== 'line' || !x.d) continue;
      const lw = new Set(normW((x.d.speak || '') + ' ' + (x.d.text || '')));
      const sc = uw.filter((w) => lw.has(w)).length / uw.length;
      if (sc > bs + 1e-9) { bs = sc; best = { idx: i, key: x.d.key || '', lang: x.d.lang || '' }; }
    }
    return bs >= 0.5 ? best : null;
  }
  R.lineOf = lineOf;
  /* the lines whose first words (two) appear in an utterance said from start for ms: [{ idx, key, lang, j, at }] */
  function linesIn(text, start, ms) {
    const L = window.__lines || [], tw = normW(text); if (!tw.length) return [];
    const cum = []; let c = 0; for (const w of tw) { cum.push(c); c += [...w].length + 1; }
    const byJ = new Map();
    L.forEach((x, i) => {
      if (x.ev !== 'line' || !x.d) return;
      const head = normW(x.d.speak || x.d.text).slice(0, 2); if (!head.length) return;
      for (let j = 0; j + head.length <= tw.length; j++) {
        if (head.every((w, k) => tw[j + k] === w)) { if (!byJ.has(j) || byJ.get(j).idx < i) byJ.set(j, { idx: i, key: x.d.key || '', lang: x.d.lang || '', j, at: start + Math.round((ms * cum[j]) / c) }); break; }
      }
    });
    return [...byJ.values()].sort((a, b) => a.j - b.j);
  }
  /* the line she is saying at this moment (browser voice) */
  R.curLine = () => { const u = R.utt; if (!u || !R.ttsBusy) return null; const t = now(); let cl = u.base; for (const sp of u.spans) if (sp.at <= t) cl = sp; return cl; };
  let echoTimers = [];
  function echoStop() { echoTimers.forEach(clearTimeout); echoTimers = []; gate('echo', 0); }
  function echoWords(text, ms) {
    echoStop();
    const toks = words(text); if (!toks.length) return;
    const plan = toks.map((w) => ({ on: [...w].length * cfg.ttsCharMs, off: /[,;:]$/.test(w) ? 380 : /[.?!\u0964]$/.test(w) ? 650 : 90, loud: rnd() < cfg.echoWordP, lvl: 0.6 + rnd() * 0.4 }));
    const total = plan.reduce((a, p) => a + p.on + p.off, 0), k = ms / total;
    let t = 0;
    for (const p of plan) {
      const on = p.on * k, off = p.off * k;
      if (p.loud) { echoTimers.push(setTimeout(() => gate('echo', cfg.echoLevel * p.lvl), t), setTimeout(() => gate('echo', 0), t + on)); }
      t += on + off;
    }
  }
  function pump() {
    if (cur || !q.length) return;
    const u = cur = q.shift(); synth.pending = q.length > 0;
    tm = setTimeout(() => {
      if (cur !== u) return;
      const loud = audible(u);
      synth.speaking = true; if (loud) R.ttsBusy = true;
      const ms = ttsMs(u);
      /* the line of hers this utterance belongs to (the call's line events), and when that line first sounded */
      const ln = loud ? lineOf(u.text) : null;
      u.__key = ln ? ln.key : ''; u.__idx = ln ? ln.idx : -1;
      /* the page may say several lines in one utterance (or one line in several): where each line begins inside it,
         from its first words and the characters before them */
      let idxs = [];
      if (loud) {
        const t0u = now(), spans = linesIn(u.text, t0u, ttsMs(u));
        const base = !spans.length ? ln : spans[0].j === 0 ? spans[0] : (R.lastLine || ln);
        R.utt = { start: t0u, base, spans };
        for (const sp of [base].concat(spans)) if (sp && !R.lineStart[sp.idx]) R.lineStart[sp.idx] = sp.at || t0u;
        R.lastLine = spans.length ? spans[spans.length - 1] : base;
        idxs = [...new Set([base].concat(spans).filter(Boolean).map((x) => x.idx))];
      }
      u.__idxs = idxs;
      log('tts-start', { text: u.text.slice(0, 100), key: u.__key, idx: u.__idx, idxs, voice: u.voice && u.voice.name, lang: u.lang, ms, volume: u.volume, audible: loud });
      fireU(u, 'start');
      if (!loud) {
        tm = setTimeout(() => { if (cur !== u) return; cur = null; synth.speaking = false; log('tts-end', { text: u.text.slice(0, 40), audible: false }); fireU(u, 'end', { elapsedTime: ms }); pump(); }, ms);
        return;
      }
      // Ria's voice from the speakers into the microphone, and into the recognizer when it runs
      const r = rnd(), e = cfg.echo; let mode = 'drop';
      if (r < e.drop) mode = 'drop'; else if (r < e.drop + e.during) mode = 'during'; else if (r < e.drop + e.during + e.late) mode = 'late'; else mode = 'fragment';
      echoWords(u.text, ms);
      curSeg = segStart('echo', u.text, ms, { mode });
      tm = setTimeout(() => {
        if (cur !== u) return;
        cur = null; synth.speaking = false; R.ttsBusy = false;
        echoStop(); const s = curSeg; curSeg = null; if (s) segEnd(s, 'end');
        log('tts-end', { text: u.text.slice(0, 40), key: u.__key || '', idx: u.__idx, idxs: u.__idxs || [], audible: true });
        fireU(u, 'end', { elapsedTime: ms });
        pump();
      }, ms);
    }, u.__queued ? cfg.ttsQueuedLatencyMs : cfg.ttsLatencyMs);
  }
  Object.assign(synth, {
    speaking: false, pending: false, paused: false, onvoiceschanged: null,
    getVoices: () => (voicesReady ? voices.slice() : []),
    speak(u) { u.__queued = !!cur; q.push(u); synth.pending = !!cur; pump(); },
    cancel() {
      const was = cur, rest = q; q = []; cur = null; clearTimeout(tm);
      if (was) {
        log('tts-cancel', { text: was.text.slice(0, 40), key: was.__key || '', idx: was.__idx, idxs: was.__idxs || [], started: synth.speaking, audible: synth.speaking && audible(was) });
        if (synth.speaking) { echoStop(); const s = curSeg; curSeg = null; if (s) segEnd(s, 'cancel'); }
        fireU(was, 'error', { error: 'interrupted' });
      }
      rest.forEach((u) => fireU(u, 'error', { error: 'canceled' }));
      synth.speaking = false; synth.pending = false; R.ttsBusy = false;
    },
    pause() {}, resume() {},
  });
  setTimeout(() => {
    voicesReady = true;
    const e = new Event('voiceschanged');
    try { if (typeof synth.onvoiceschanged === 'function') synth.onvoiceschanged(e); } catch (err) { console.error(err); }
    synth.dispatchEvent(e);
  }, 250);
  Object.defineProperty(window, 'speechSynthesis', { configurable: true, get: () => synth });
  window.SpeechSynthesisUtterance = FakeUtterance;
  // Edge's user agent, so the page gives Edge's advice
  try { Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => cfg.userAgent }); } catch (e) { /* keep Chrome's */ }

  /* ---------- the customer and the room, driven by the harness ---------- */
  /* the customer speaks for ms. text: the words, or { hi, en } (what a hi-IN / en-IN recognizer writes). o.echoPrefix:
     the recognizer also writes her last line (as heard back from the speakers) in front of the words, in one final */
  const clean = (t) => String(t || '').replace(/[.,!?।;:"'‘’“”—]+/g, ' ').replace(/\s+/g, ' ').trim();
  R.say = (text, ms, o) => {
    graph(); gate('cust', cfg.custLevel);
    o = o || {};
    const alt = text && typeof text === 'object' ? text : null;
    let prefix = null;
    if (o.echoPrefix) {
      const L = (window.__lines || []).filter((x) => x.ev === 'line' && x.d);
      const d = L.length ? L[L.length - 1].d : null;
      if (d) prefix = { hi: clean(d.speak || d.text), en: clean(d.text) };
    }
    const s = segStart('cust', alt ? alt.hi : text, ms, { alt, prefix });
    setTimeout(() => { gate('cust', 0); segEnd(s, 'end'); }, ms);
    return { at: s.start, micOpen: R.micOpen(), recRunning: s.recs.length, recLang: s.recs.map((r) => r.lang).join(','), prefix: prefix ? prefix.hi : '' };
  };
  /* a typed answer: the words in the box, then Send (the time of the click is the turn's start) */
  R.type = (text) => {
    const inp = document.querySelector('#lkText'), b = document.querySelector('#lkSend');
    if (!inp || !b) return { at: now(), error: 'no text box' };
    inp.value = text; inp.dispatchEvent(new Event('input', { bubbles: true }));
    const at = now(); log('typed-send', { text }); b.click();
    return { at, micOpen: R.micOpen(), recRunning: R.recs.size };
  };
  R.noiseOn = true;
  const burst = () => {
    if (R.noiseOn && A) {
      const ms = 250 + Math.round(rnd() * 400);
      const word = rnd() < cfg.noiseWordP ? (cfg.lang === 'en' ? 'hmm' : 'हम्म') : '';
      gate('noise', cfg.noiseLevel);
      const s = segStart('noise', '', ms, { word });
      setTimeout(() => { gate('noise', 0); segEnd(s, 'end'); }, ms);
    }
    setTimeout(burst, cfg.noiseEveryMs * (0.6 + rnd() * 0.8));
  };
  setTimeout(burst, cfg.noiseEveryMs);

  /* timeline: whether the mic is open, the browser speaks, the recognizer runs, the page's state; residual echo */
  let lastKey = '';
  setInterval(() => {
    const s = (typeof LK !== 'undefined' && LK) ? LK.s : null;
    const rem = s && s.level ? s.level.rem || 0 : 0;
    if (A) gate('residual', Math.min(0.05, rem * cfg.residualGain));
    const row = { mic: R.micOpen(), tts: R.ttsBusy, rec: R.recs.size > 0, st: s ? s.state : '', rem: Math.round(rem * 1000) / 1000, micLvl: s && s.level ? Math.round((s.level.mic || 0) * 1000) / 1000 : 0 };
    R.tl.push([now(), row]);
    const key = [row.mic, row.tts, row.rec, row.st].join('|');
    if (key !== lastKey) { lastKey = key; log('state', { mic: row.mic, tts: row.tts, rec: row.rec, page: row.st }); }
  }, 50);

  /* Ria's LiveKit audio (recorded lines): an AnalyserNode on the remote track, sampled every 10 ms; segments of energy
     above cfg.remThr with a 120 ms hangover, as [start, end] */
  R.rem = []; let remTrack = null, remAn = null, remBuf = null, remOn = 0, remLast = 0, remCtx = null;
  setInterval(() => {
    const s = (typeof LK !== 'undefined' && LK) ? LK.s : null;
    const t = s && s.remote && s.remote.mediaStreamTrack;
    if (t && t !== remTrack) {
      remTrack = t;
      try {
        remCtx = remCtx || new AudioContext(); remCtx.resume().catch(() => {});
        const src = remCtx.createMediaStreamSource(new MediaStream([t]));
        remAn = remCtx.createAnalyser(); remAn.fftSize = 256; src.connect(remAn); remBuf = new Uint8Array(remAn.fftSize);
        log('rig-rem-analyser', { id: t.id });
      } catch (e) { log('rig-error', 'rem analyser: ' + e); remAn = null; }
    }
    if (!remAn) return;
    remAn.getByteTimeDomainData(remBuf);
    let sum = 0; for (let i = 0; i < remBuf.length; i++) { const v = (remBuf[i] - 128) / 128; sum += v * v; }
    const rms = Math.sqrt(sum / remBuf.length), n = now();
    if (rms > cfg.remThr) { if (!remOn) remOn = n; remLast = n; }
    else if (remOn && n - remLast > 120) { R.rem.push([remOn, remLast]); remOn = 0; }
  }, 10);
  R.remSegs = () => (remOn ? R.rem.concat([[remOn, remLast]]) : R.rem.slice());
  /* every data message the page sends (ria.heard, ria.voice, ...) and every ria.line it receives */
  R.lineRecv = [];
  window.addEventListener('load', () => {
    try {
      const Rm = window.LivekitClient && window.LivekitClient.Room && window.LivekitClient.Room.prototype;
      if (Rm && !Rm.__rig) {
        Rm.__rig = true; const emit = Rm.emit;
        Rm.emit = function (ev, payload, participant, kind, topic) {
          if (ev === 'dataReceived' && topic === 'ria.line') {
            let m = null; try { m = JSON.parse(new TextDecoder().decode(payload)); } catch (e) { /* not JSON */ }
            if (m) { R.lineRecv.push([now(), { key: m.key, seq: m.seq, voiced: m.voiced, lang: m.lang, text: String(m.text || ''), speak: String(m.speak || '') }]); log('line-recv', { key: m.key, seq: m.seq, voiced: m.voiced }); }
          }
          return emit.apply(this, arguments);
        };
      }
    } catch (e) { log('rig-error', 'room hook: ' + e); }
    try {
      const P = window.LivekitClient && window.LivekitClient.LocalParticipant && window.LivekitClient.LocalParticipant.prototype;
      if (!P || P.__rig) return;
      const orig = P.publishData; P.__rig = true;
      P.publishData = function (data, opts) {
        let body = null; try { body = JSON.parse(new TextDecoder().decode(data)); } catch (e) { body = '(binary)'; }
        const topic = opts && opts.topic; R.published.push([now(), topic, body]); log('publish ' + topic, body);
        return orig.apply(this, arguments);
      };
    } catch (e) { log('rig-error', String(e)); }
  });
}

/* =================================== the harness (node) =================================== */
const result = { at: new Date().toISOString(), base: BASE, seed: SEED, scenarios: {} };

async function runScenario(n) {
  const sc = SCENARIOS[n];
  if (process.env.RESET_CMD) {
    console.log('\n(reset: ' + process.env.RESET_CMD + ')');
    try { execSync(process.env.RESET_CMD, { stdio: 'inherit', timeout: 120000 }); } catch (e) { console.error('reset failed: ' + e.message); }
  }
  const out = { n, typed: !!sc.typed, title: sc.title, expect: sc.expect, policyNo: sc.policyNo, lang: sc.lang, answers: [], events: [], fail: [] };
  result.scenarios[n] = out;
  console.log('\n=== Scenario ' + n + ': ' + sc.title);
  const cfg = {
    seed: SEED * 100 + Number(n), lang: sc.lang,
    echo: sc.echo || { drop: 0.3, during: 0.3, late: 0.25, fragment: 0.15 },
    echoLevel: 0.35, echoWordP: 0.7, custLevel: 0.8, noiseLevel: 0.25, residualGain: 0.02, noiseEveryMs: 5500, noiseWordP: sc.noiseWordP ?? 0.15,
    /* Edge "Online (Natural)" voices: ~400 ms from speak() to the first sound of EVERY utterance (each one is fetched
       from Microsoft's service), then ~14 characters a second. Chrome's recognizer: the final result ~900 ms after
       the person's sound stops; the full words show as an unchanged interim result for the last ~800 ms of that. */
    ttsCharMs: Number(process.env.TTS_CHAR_MS || 71), ttsLeadMs: 100, ttsLatencyMs: Number(process.env.TTS_LATENCY_MS || 400),
    /* an utterance queued while another one speaks: the same start delay by default (no prefetch is assumed for Edge;
       TTS_QUEUED_LATENCY_MS=0 models a browser that fetches the next utterance while the current one plays) */
    ttsQueuedLatencyMs: Number(process.env.TTS_QUEUED_LATENCY_MS ?? process.env.TTS_LATENCY_MS ?? 400),
    custInterimMs: 250, noSpeechMs: 8000, finalLagMs: Number(process.env.FINAL_LAG_MS || 900), stableMs: 800, echoLateMs: 750, remThr: 0.02,
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
  };
  out.model = cfg;
  const browser = await chromium.launch({
    executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: !process.env.HEADED,
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx.addInitScript(pageRig, cfg);
  const page = await ctx.newPage();
  const consoleMsgs = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') consoleMsgs.push(m.type() + ': ' + m.text().slice(0, 200)); });
  page.on('pageerror', (e) => consoleMsgs.push('pageerror: ' + e.message));
  const logFrom = logLen();
  const shot = async (name) => { try { await page.screenshot({ path: DIR + '/shots/s' + n + '-' + name + '.png' }); } catch { /* page gone */ } };
  let t0 = 0;
  try {
    await page.goto(BASE + '/');
    await page.fill('#siEmail', USER.email); await page.fill('#siPass', USER.pass); await page.click('#siGo');
    await page.waitForSelector('#userBox .lv-who', { timeout: 20000 });
    await page.waitForFunction(() => typeof LK !== 'undefined' && LK.settings !== undefined, null, { timeout: 10000 });
    const settings = await page.evaluate(() => LK.settings);
    if (!(settings && settings.livekit && settings.livekit.mode === 'browser' && settings.speech === 'offline')) throw new Error('server is not in browser mode with offline speech: ' + JSON.stringify(settings));
    await page.evaluate(() => showTab('call'));
    // the scenario's customer, or (when an earlier run already called them and they cannot be called again today)
    // another customer who prefers the same language
    const pick = await page.evaluate(({ no, lang }) => {
      const ok = S.policies.filter((p) => !noCallWord(p) && !(typeof liveCallOn === 'function' && liveCallOn(p.no)));
      const p = ok.find((x) => x.no === no) || ok.find((x) => x.lang === lang);
      return p ? { no: p.no, name: p.name, lang: p.lang } : null;
    }, { no: sc.policyNo, lang: sc.lang });
    if (!pick) throw new Error('no customer who prefers ' + sc.lang + ' can be called (reset the demo data: a fresh DATA_DIR)');
    if (pick.no !== sc.policyNo) out.fail.push('note: ' + sc.policyNo + ' cannot be called again on this data; used ' + pick.name + ' (' + pick.no + ') instead');
    out.customer = pick; console.log('customer ' + pick.name + ' (' + pick.no + ', ' + pick.lang + ')');
    await page.selectOption('#cPick', pick.no);
    await page.waitForSelector('#lkStart');
    const lb = '[data-lang="' + sc.lang + '"]';
    if (await page.$(lb) && (await page.getAttribute(lb, 'aria-pressed')) !== 'true') await page.click(lb);
    if (await page.isDisabled('#lkStart')) throw new Error('start button disabled: ' + await page.evaluate(() => (document.querySelector('.lv-block') || {}).textContent));
    await page.evaluate(() => {
      window.__lines = [];
      const base = liveCallEvent;
      liveCallEvent = function (e) { if (e && (e.event === 'line' || e.event === 'heard' || e.event === 'state' || e.event === 'ended')) window.__lines.push({ t: Date.now(), ev: e.event, d: e.data || null }); return base.apply(this, arguments); };
    });
    t0 = await page.evaluate(() => Date.now());
    await page.click('#lkStart');
    await page.waitForFunction(() => LK.s && LK.s.callId, null, { timeout: 15000 });
    out.callId = await page.evaluate(() => LK.s.callId);
    console.log('call ' + out.callId);

    const view = () => page.evaluate((id) => {
      const c = LC.calls[id] || { lines: [], status: 'missing' };
      const R = window.__rig, ev = R.ev;
      let lastTts = 0; for (let i = ev.length - 1; i >= 0; i--) if (ev[i][1] === 'tts-end' || ev[i][1] === 'tts-cancel') { lastTts = ev[i][0]; break; }
      const ls = window.__lines.filter((x) => x.ev === 'line');
      /* the line she is saying now: a browser-spoken one (the utterance's line), or the recording at the head of the
         page's queue once it has sounded; since: when that line first sounded */
      let cur = null;
      const cl = R.curLine();
      if (cl) cur = { key: cl.key, lang: cl.lang, since: R.lineStart[cl.idx] || 0, browser: true };
      else {
        const h = LK.s && LK.s.vq && LK.s.vq[0];
        if (h && h.voiced && h.st === 'playing' && h.heardAt) {
          const m = ls.filter((x) => x.d && x.d.text === h.text).pop();
          if (m) cur = { key: m.d.key, lang: m.d.lang || '', since: h.heardAt, browser: false };
        }
      }
      return { status: c.status, lines: c.lines.map((l) => ({ who: l.who, key: l.key || '', text: l.text, heard: l.heard })), page: LK.s ? LK.s.state : '',
        tts: R.ttsBusy, lastTts, lastLine: ls.length ? ls[ls.length - 1].t : 0, lastLang: ls.length && ls[ls.length - 1].d ? ls[ls.length - 1].d.lang || '' : '', lastVoiced: ls.length && ls[ls.length - 1].d ? ls[ls.length - 1].d.voiced !== false : false,
        cur, rem: LK.s && LK.s.level ? LK.s.level.rem : 0, now: Date.now() };
    }, out.callId);

    const answers = (sc.answers || []).map(asAnswer);
    /* how long the customer speaks: ~0.3 s a word, at least 1.2 s */
    const speakMs = (a, min) => Math.max(min || 1200, Math.round(300 * Math.max(...forms(a).map((f) => f.split(/\s+/).length))));
    let ai = 0, prevAnswer = null, answeredAtAgentCount = 0, quietSince = 0, barged = new Set(), speakingSince = 0, lastKeySeen = '', hold = null;
    out.barges = []; out.holds = [];
    const deadline = Date.now() + (sc.hangUpAtMs ? sc.hangUpAtMs + 15000 : 150000 + answers.reduce((x, a) => x + (a.waitMs || 0), 0));
    let hungUp = false, midShot = false;
    const say = async (a, o) => {
      const r = sc.typed ? await page.evaluate((t) => window.__rig.type(t), typeof a.text === 'string' ? a.text : a.text.en)
        : await page.evaluate(([t, ms, op]) => window.__rig.say(t, ms, op), [a.text, speakMs(a, o && o.min), { echoPrefix: !!a.echoPrefix }]);
      return r;
    };
    for (;;) {
      if (Date.now() > deadline) throw new Error('the call did not end in time');
      const v = await view();
      if (v.status === 'ended') break;
      const el = v.now - t0;
      if (sc.hangUpAtMs && el > sc.hangUpAtMs && !hungUp) { await shot('before-hang-up'); hungUp = true; out.hungUpAtMs = el; await page.click('#lkHangup').catch(() => {}); }
      const agent = v.lines.filter((l) => l.who === 'agent');
      const last = agent[agent.length - 1];
      if (last && last.key !== lastKeySeen) { lastKeySeen = last.key; speakingSince = v.now; }
      const busy = v.tts || v.page === 'speaking' || v.page === 'connecting' || v.rem > 0.02;
      quietSince = busy ? 0 : (quietSince || v.now);
      const next = answers[ai];
      // barge-in: speak over a line of Ria's (browser-spoken or recorded) afterMs after it first sounded
      const cur = v.cur || (last && v.lastVoiced && !v.tts && v.page === 'speaking' ? { key: last.key, lang: v.lastLang, since: speakingSince, browser: false } : null);
      if (next && next.barge && !barged.has(ai) && cur && new RegExp('^(' + next.barge + ')$').test(cur.key) && (!next.bargeLang || cur.lang === next.bargeLang) && cur.since && v.now - cur.since > next.afterMs) {
        barged.add(ai);
        const r = await say(next, { min: 1300 });
        const rec = { to: cur.key, said: label(next), t: r.at - t0, abs: r.at, micOpen: r.micOpen, recRunning: r.recRunning, recLang: r.recLang, barge: true, browser: cur.browser, meta: next.meta || '' };
        out.answers.push(rec);
        out.barges.push({ at: r.at, line: cur.key, lang: cur.lang, browser: cur.browser, intoLineMs: v.now - cur.since, said: label(next), meta: next.meta || '' });
        if (!out.barge) out.barge = { at: r.at, line: cur.key };
        console.log('  barge-in at ' + ((r.at - t0) / 1000).toFixed(1) + ' s over ' + cur.key + (cur.browser ? ' (browser voice)' : ' (recording)') + ': ' + label(next) + (r.recRunning ? '' : '  (RECOGNIZER NOT RUNNING)'));
        prevAnswer = next.meta ? null : next; ai++; answeredAtAgentCount = agent.length;
        continue;
      }
      if (!sc.silentMs && !hungUp && last && agent.length > answeredAtAgentCount && quietSince && v.now - quietSince > 900 && v.now - Math.max(v.lastTts, v.lastLine) > 900) {
        let a = null;
        if (GAVE_UP.test(last.key) || CLOSING.test(last.key)) a = null;
        else if (AGAIN.test(last.key) && prevAnswer && !hold) a = prevAnswer;
        else if (next !== undefined) {
          if (next.barge && !barged.has(ai)) {
            /* the line to speak over never played: said after her turn instead, and the scenario fails */
            out.fail.push('could not interrupt: no line ' + next.barge + (next.bargeLang ? ' (' + next.bargeLang + ')' : '') + ' was spoken where expected (said "' + label(next) + '" after ' + last.key + ' instead)');
            barged.add(ai);
          }
          if (next.waitMs && !hold) { hold = { start: v.now, lines: agent.length, after: last.key }; console.log('  holding ' + next.waitMs + ' ms of silence after ' + last.key); }
          if (hold && v.now - hold.start < next.waitMs) { await sleep(100); continue; }
          a = next; ai++;
        }
        if (a) {
          const r = await say(a);
          const h = hold; hold = null;
          if (h) out.holds.push({ start: h.start, end: r.at, ms: r.at - h.start, after: h.after });
          out.answers.push({ to: last.key, said: label(a), t: r.at - t0, abs: r.at, micOpen: r.micOpen, recRunning: r.recRunning, recLang: r.recLang, meta: a.meta || '', ...(a.echoPrefix ? { echoPrefix: r.prefix } : {}), ...(sc.typed ? { typed: true } : {}) });
          console.log('  ' + ((r.at - t0) / 1000).toFixed(1) + ' s  ' + (sc.typed ? 'typed' : 'answer') + ' to ' + last.key + ': ' + label(a) + (a.echoPrefix ? '  (with her echo in front: ' + r.prefix + ')' : '') + (sc.typed ? '' : (r.micOpen ? '' : '  (MIC CLOSED)') + (r.recRunning ? '' : '  (RECOGNIZER NOT RUNNING)')));
          prevAnswer = a.meta ? null : a; answeredAtAgentCount = agent.length;
          if (!midShot && out.answers.length === 2) { midShot = true; await shot('mid-call'); }
        }
      }
      await sleep(100);
    }
    await page.waitForFunction((id) => (S.calls || []).some((r) => r.id === id), out.callId, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(600);
    await shot('ended');
    const fin = await page.evaluate((id) => {
      const c = LC.calls[id] || { lines: [] };
      const rec = (S.calls || []).find((r) => r.id === id) || null;
      return { lines: c.lines, events: window.__lines, rig: { ev: window.__rig.ev, tl: window.__rig.tl, gum: window.__rig.gum, published: window.__rig.published, lineRecv: window.__rig.lineRecv, rem: window.__rig.remSegs() },
        rec: rec && { outcome: rec.outcome, channel: rec.channel, handover: rec.handover || (rec.result && rec.result.handover) || null, summary: rec.summary, log: (rec.log || []).map((x) => (x && x.text) || x) },
        ui: (document.querySelector('#sumBox .cl-sum-out') || {}).textContent || '', last: (document.querySelector('#lkLast') || {}).textContent || '' };
    }, out.callId);
    analyse(out, fin, t0, sc);
    latency(out, fin, t0);
  } catch (err) {
    out.fail.push('run: ' + String(err && err.stack || err).slice(0, 800));
    await shot('error');
  } finally {
    out.console = consoleMsgs.slice(0, 30);
    if (LOG && existsSync(LOG)) {
      out.serverLog = readFileSync(LOG, 'utf8').slice(logFrom).split('\n').filter((l) => out.callId && l.includes(out.callId))
        .map((l) => { try { const j = JSON.parse(l); const { level, time, pid, hostname, callId, ...rest } = j; return rest; } catch { return l.slice(0, 200); } }).slice(0, 80);
    }
    await browser.close();
  }
  out.notes = out.fail.filter((f) => f.startsWith('note: ')); out.fail = out.fail.filter((f) => !f.startsWith('note: '));
  out.pass = out.fail.length === 0;
  console.log((out.pass ? 'PASS' : 'FAIL') + ' scenario ' + n + (out.fail.length ? ':\n  - ' + out.fail.join('\n  - ') : ''));
}

function analyse(out, fin, t0, sc) {
  const rel = (t) => Math.round(t - t0);
  out.outcome = fin.rec ? fin.rec.outcome : null; out.channel = fin.rec ? fin.rec.channel : null; out.handover = fin.rec ? fin.rec.handover : null;
  out.summaryShown = fin.ui; out.recordLog = fin.rec ? fin.rec.log : [];
  // the transcript as the call stage shows it, with the server's times (ms since answer) where it has them
  out.stageLines = fin.lines.map((l) => ({ who: l.who, key: l.key || undefined, text: l.text, heard: l.heard || undefined }));
  // the transcript from the server's live events, timed by this page's clock from the press of Start
  out.transcript = fin.events.filter((x) => x.ev === 'line' || x.ev === 'heard' || (x.ev === 'state' && x.d && x.d.state === 'language')).map((x) => {
    const d = x.d || {};
    if (x.ev === 'line') return { at: rel(x.t), who: 'agent', key: d.key, lang: d.lang, text: d.text, speak: d.speak || undefined, ...(d.voiced === false ? { browserSpoken: true } : {}) };
    if (x.ev === 'heard') return { at: rel(x.t), who: 'cust', text: d.text || '', heard: d.label || (d.intent ? d.intent : 'Not understood'), intent: d.intent || null };
    return { at: rel(x.t), who: 'note', text: 'language -> ' + d.lang };
  });
  const keys = fin.lines.filter((l) => l.who === 'agent').map((l) => l.key);
  out.keys = keys;
  out.notUnderstood = out.transcript.filter((l) => l.who === 'cust' && l.heard === 'Not understood').map((l) => ({ at: l.at, text: l.text }));
  out.misses = keys.filter((k) => MISS.test(k));
  out.gaveUp = keys.filter((k) => GAVE_UP.test(k));
  out.events = fin.rig.ev.map(([t, k, d]) => [rel(t), k, d]);
  out.gum = fin.rig.gum;
  out.published = fin.rig.published.map(([t, topic, body]) => ({ t: rel(t), topic, body }));
  out.lineEvents = fin.events.map((x) => ({ t: rel(x.t), ev: x.ev, key: x.d && x.d.key, voiced: x.d && x.d.voiced, text: x.d && (x.d.text || x.d.label || x.d.intent || x.d.state) }));
  // was the microphone muted while the browser spoke?
  const tl = fin.rig.tl;
  const ttsRows = tl.filter(([, r]) => r.tts);
  out.mic = {
    gumEchoCancellation: fin.rig.gum.map((c) => c && c.audio && (c.audio.echoCancellation ?? (c.audio.mandatory && c.audio.mandatory.echoCancellation))),
    ttsSamples: ttsRows.length,
    micOpenWhileTtsPct: ttsRows.length ? Math.round((100 * ttsRows.filter(([, r]) => r.mic).length) / ttsRows.length) : null,
    recognizerRunningWhileTtsPct: ttsRows.length ? Math.round((100 * ttsRows.filter(([, r]) => r.rec).length) / ttsRows.length) : null,
    micOpenOtherwisePct: tl.length - ttsRows.length ? Math.round((100 * tl.filter(([, r]) => !r.tts && r.mic).length) / (tl.length - ttsRows.length)) : null,
  };
  out.mic.mutedDuringBrowserSpeech = out.mic.micOpenWhileTtsPct === null ? 'no browser speech' : out.mic.micOpenWhileTtsPct <= 10 ? 'yes' : out.mic.micOpenWhileTtsPct >= 90 ? 'no' : 'partly (' + (100 - out.mic.micOpenWhileTtsPct) + '% of the time)';
  const heardSent = out.published.filter((p) => p.topic === 'ria.heard');
  const voiceMsgs = out.published.filter((p) => p.topic === 'ria.voice');
  out.heardSent = heardSent.map((p) => ({ t: p.t, text: p.body && p.body.text, source: p.body && p.body.source }));
  out.voiceMsgs = voiceMsgs.map((p) => ({ t: p.t, ...p.body }));
  const echoSent = heardSent.filter((p) => p.body && p.body.source === 'speech' && !(sc.answers || []).some((a) => forms(asAnswer(a)).includes(p.body.text)));
  out.echoWordsSent = echoSent.map((p) => ({ t: p.t, text: p.body.text }));
  // timings: each answer to Ria's next line
  const lineTimes = out.lineEvents.filter((x) => x.ev === 'line');
  for (const a of out.answers) { const nl = lineTimes.find((x) => x.t > a.t); a.nextLine = nl ? { key: nl.key, afterMs: nl.t - a.t } : null; }
  out.durationMs = lineTimes.length ? out.lineEvents[out.lineEvents.length - 1].t : null;
  // barge-in: when did Ria's audio stop after the customer started speaking
  if (out.barge) {
    let stopAt = null, quiet = 0;
    for (const [t, r] of tl) { if (t < out.barge.at) continue; if (r.rem < 0.01) { quiet = quiet || t; if (t - quiet >= 250) { stopAt = quiet; break; } } else quiet = 0; }
    out.barge.riaAudioStoppedAfterMs = stopAt ? stopAt - out.barge.at : null;
    out.barge.at = rel(out.barge.at);
  }

  // verdicts
  if (out.gaveUp.length) out.fail.push('Ria gave up: ' + out.gaveUp.join(', ') + ' (outcome ' + out.outcome + ', handover ' + out.handover + ')');
  if (sc.silentMs) {
    if (out.notUnderstood.length) out.fail.push(out.notUnderstood.length + ' "Not understood" turn(s) while the customer said nothing (' + out.notUnderstood.map((x) => (x.at / 1000).toFixed(1) + ' s' + (x.text ? ' "' + x.text + '"' : ' no words')).join(', ') + ')');
    if (out.misses.length) out.fail.push('miss lines while the customer said nothing: ' + out.misses.join(', '));
    if (out.outcome === 'transferred_to_human') out.fail.push('handed over to a person with no customer words');
  } else {
    if (sc.expectOutcome && out.outcome !== sc.expectOutcome) out.fail.push('outcome ' + out.outcome + ', expected ' + sc.expectOutcome);
    if (sc.expectChannel && out.channel && out.channel !== sc.expectChannel) out.fail.push('channel ' + out.channel + ', expected ' + sc.expectChannel);
  }
  if (out.barge && !sc.human && !(out.barge.riaAudioStoppedAfterMs !== null && out.barge.riaAudioStoppedAfterMs < 2500)) out.fail.push('barge-in: Ria\'s recorded line did not stop (' + JSON.stringify(out.barge) + ')');
  if (out.mic.gumEchoCancellation.some((x) => x !== true)) out.fail.push('echoCancellation not requested on the microphone: ' + JSON.stringify(out.gum));
  if (sc.human) human(out, fin, t0, sc);
}

/* =================================== human conversation checks (scenarios 6-10) =================================== */
/* words as compared: like the page's lkNorm (nukta dropped, chandrabindu as anusvara, punctuation gone) */
const hw = (t) => String(t || '').normalize('NFC').toLowerCase().replace(/\u093C/g, '').replace(/\u0901/g, '\u0902').replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
/* the longest run of words a and b share in order, one after another */
function runOf(a, b) {
  let best = 0; const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) { let diag = 0; for (let j = 1; j <= b.length; j++) { const up = prev[j]; prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0; if (prev[j] > best) best = prev[j]; diag = up; } }
  return best;
}
function human(out, fin, t0, sc) {
  const rel = (t) => Math.round(t - t0);
  const tr = out.transcript, ev = out.events;
  const agentLines = tr.filter((l) => l.who === 'agent');
  const heard = tr.filter((l) => l.who === 'cust');
  const notes = tr.filter((l) => l.who === 'note');
  const answers = out.answers;
  const own = new Set((sc.answers || []).flatMap((a) => forms(asAnswer(a))).flatMap(hw));
  const fmt = (ms) => (ms / 1000).toFixed(1) + ' s';
  /* the server's take of each answer: the heard event in its window that shares most of its words */
  answers.forEach((a, k) => {
    const from = a.t, to = k + 1 < answers.length ? answers[k + 1].t : Infinity;
    const aw = new Set(a.said.split('|').flatMap(hw));
    let best = null, bs = -1;
    for (const h of heard) {
      if (h.at < from || h.at >= to) continue;
      const w = hw(h.text), sc2 = w.length ? w.filter((x) => aw.has(x)).length / w.length : 0;
      if (sc2 > bs) { bs = sc2; best = h; }
    }
    a.heardAs = best && bs > 0 ? { at: best.at, text: best.text, intent: best.intent } : null;
    a.reply = agentLines.filter((l) => l.at >= from && l.at < to).map((l) => l.key);
  });
  /* 1. her own words are never taken as the customer's answer */
  for (const h of heard) {
    const mine = agentLines.filter((l) => l.at <= h.at + 50).slice(-4);
    const words = hw(h.text).map((w) => (own.has(w) ? '\u0000' : w));
    let run = 0, of = '';
    for (const l of mine) for (const t of [l.text, l.speak]) { const r = runOf(words, hw(t)); if (r > run) { run = r; of = l.key; } }
    if (run >= 3) out.fail.push('echo taken as the customer\'s words: at ' + fmt(h.at) + ' the server took "' + h.text + '" (' + run + ' words of her line ' + of + ') -> ' + (h.intent || 'not understood'));
  }
  /* 2. repairs and complaints: a rep_* intent, never an outcome or a line towards one */
  for (const a of answers) {
    if (!a.meta || a.meta.startsWith('lang:')) continue;
    if (!a.heardAs) { out.fail.push('"' + a.said + '" (' + fmt(a.t) + ') never reached the server as words' + (a.barge && a.browser ? ' (said over her browser voice: the recognizer was ' + (a.recRunning ? 'running' : 'not running') + ')' : '')); continue; }
    if (!new RegExp('^(' + a.meta + ')$').test(a.heardAs.intent || '')) out.fail.push('"' + a.said + '" taken as ' + (a.heardAs.intent || 'not understood') + ', expected ' + a.meta + ' (server heard "' + a.heardAs.text + '")');
    const nxt = agentLines.find((l) => l.at >= a.heardAs.at - 50);
    if (nxt && OUTCOME_LINE.test(nxt.key)) out.fail.push('outcome on a complaint/repair: "' + a.said + '" -> ' + nxt.key + ' "' + nxt.text + '"');
  }
  /* 3. an English request is followed, and kept */
  const req = answers.find((a) => a.meta === 'lang:en');
  if (req) {
    const en = notes.find((x) => x.at >= req.t && /-> en$/.test(x.text));
    if (!en) out.fail.push('no switch to English after "' + req.said + '" (heard as ' + (req.heardAs ? (req.heardAs.intent || 'not understood') + ' "' + req.heardAs.text + '"' : 'nothing') + ')');
    else {
      out.englishAt = en.at;
      for (const x of notes.filter((y) => y.at > en.at && !/-> en$/.test(y.text))) {
        const why = heard.filter((h) => h.at <= x.at + 100).pop();
        out.fail.push('switched back after the English request: ' + x.text + ' at ' + fmt(x.at) + (why ? ' on "' + why.text + '" (' + (why.intent || 'not understood') + ')' : ''));
      }
      const other = agentLines.filter((l) => l.at >= en.at && l.lang && l.lang !== 'en');
      if (other.length) out.fail.push(other.length + ' of her lines after the English request not in English: ' + other.map((l) => l.key + ' (' + l.lang + ')').slice(0, 8).join(', '));
    }
  }
  /* 4. interrupted: she stops at once, says nothing more of that turn, does not restart the line */
  for (const b of out.barges) {
    b.atRel = rel(b.at);
    const prevA = answers.filter((a) => a.abs < b.at).pop();
    const turnIdx = [];
    (fin.events || []).forEach((x, i) => { if (x.ev === 'line' && x.d && x.t < b.at && (!prevA || x.t >= prevA.abs)) turnIdx.push(i); });
    b.turnLines = turnIdx.map((i) => fin.events[i].d.key);
    const nl = agentLines.find((l) => l.at > b.atRel);
    b.nextLine = nl ? nl.key : null;
    if (b.browser) {
      const nextA = answers.find((a) => a.abs > b.at), until = nextA ? nextA.t : Infinity;
      const words = ev.find((e) => e[0] >= b.atRel && e[0] < until && (e[1] === 'rec-interim' || e[1] === 'rec-final') && e[2] && e[2].custWords > 0);
      const cancel = ev.find((e) => e[0] >= b.atRel && e[1] === 'tts-cancel' && e[2] && e[2].started);
      b.wordsShownAfterMs = words ? words[0] - b.atRel : null;
      b.stoppedAfterMs = cancel ? cancel[0] - b.atRel : null;
      b.stoppedAfterWordsMs = cancel && words ? cancel[0] - words[0] : null;
      const stopAt = cancel ? cancel[0] : b.atRel;
      const after = ev.filter((e) => e[0] > stopAt && e[1] === 'tts-start' && e[2] && e[2].audible !== false && (e[2].idxs || [e[2].idx]).some((i) => turnIdx.includes(i)));
      const ends = ev.filter((e) => e[0] >= b.atRel && (e[1] === 'tts-end' || e[1] === 'tts-cancel') && e[2] && (e[2].idxs || [e[2].idx]).some((i) => turnIdx.includes(i)));
      b.spokeOnMs = cancel ? 0 : (ends.length ? ends[ends.length - 1][0] - b.atRel : null);
      b.saidAfterStop = [...new Set(after.map((e) => e[2].key))];
      if (!cancel) out.fail.push('she did not stop when interrupted over ' + b.line + ': spoke on for ' + (b.spokeOnMs == null ? '?' : fmt(b.spokeOnMs)) + (words ? '' : ' (the recognizer never showed the customer\'s words while she spoke)'));
      else {
        if (b.stoppedAfterMs > 1000) out.fail.push('she stopped ' + b.stoppedAfterMs + ' ms after the customer began over ' + b.line + ' (limit 1000)');
        if (b.stoppedAfterWordsMs != null && b.stoppedAfterWordsMs > 500) out.fail.push('she stopped ' + b.stoppedAfterWordsMs + ' ms after the recognizer showed the customer\'s words (limit 500)');
        if (b.saidAfterStop.length) out.fail.push('after the interruption she still said: ' + b.saidAfterStop.join(', '));
      }
    } else {
      let stopAt = null, quiet = 0;
      for (const [t, r] of fin.rig.tl) { if (t < b.at) continue; if (r.rem < 0.01) { quiet = quiet || t; if (t - quiet >= 250) { stopAt = quiet; break; } } else quiet = 0; }
      b.stoppedAfterMs = stopAt ? stopAt - b.at : null;
      if (b.stoppedAfterMs == null || b.stoppedAfterMs > 1000) out.fail.push('her recorded line ' + b.line + ' did not stop within 1000 ms of the customer speaking over it (' + b.stoppedAfterMs + ' ms)');
    }
    if (b.nextLine && b.nextLine === b.line) out.fail.push('after the interruption she restarted the line ' + b.line);
  }
  /* 5. a wait is honoured: a short reply, then nothing from her for the whole hold */
  for (const h of out.holds) {
    h.startRel = rel(h.start); h.endRel = rel(h.end);
    const w = answers.filter((a) => a.abs < h.start && a.meta && /wait/.test(a.meta)).pop();
    h.replyToWait = w ? w.reply : [];
    h.linesDuring = agentLines.filter((l) => l.at > h.startRel && l.at < h.endRel).map((l) => l.key);
    if (h.linesDuring.length) out.fail.push('she spoke during the ' + fmt(h.ms) + ' hold: ' + h.linesDuring.join(', '));
    const bad = h.replyToWait.filter((k) => MISS.test(k) || AGAIN.test(k) || OUTCOME_LINE.test(k));
    if (bad.length) out.fail.push('the wait was not honoured: she answered "' + (w ? w.said : '') + '" with ' + h.replyToWait.join(' + '));
  }
}

/* =================================== latency, per turn =================================== */
/* A turn: the customer's answer (spoken: from the end of their sound; typed: from the press of Send) to Ria's first
   sound, and the gaps between her lines until the next answer. Steps, all measured by the page's clock:
     final   customer sound off -> the page sends the final words (ria.heard)
     line    words sent -> Ria's next line arrives (ria.line received)
     sound   line arrives -> her first sound (speechSynthesis onstart of an audible utterance for a browser-spoken
             line; the first energy on her LiveKit audio track, AnalyserNode, for a recorded line)
     total   customer sound off (or Send) -> her first sound
     heard   words sent -> the server's 'heard' call event reaches the page (the server took the turn)
   Gaps: between the end of one of her lines and the first sound of the next one in the same turn ("line gap"), and
   between the utterances of one browser-spoken line ("sentence pause"). The opening (before any answer) counts for
   gaps only. */
const STEPS = ['final', 'line', 'sound', 'total', 'heard'];
const STEP_NAMES = { final: 'sound off -> final words sent', line: 'words sent -> ria.line received', sound: 'ria.line -> first Ria sound',
  total: 'sound off (or Send) -> first Ria sound', heard: 'words sent -> server heard event', lineGap: 'gap between Ria\'s lines (one turn)', sentencePause: 'pause between sentences (one line)' };
const normWords = (t) => String(t || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ').split(/\s+/).filter(Boolean);

function latency(out, fin, t0) {
  const ev = fin.rig.ev, rel = (t) => (t == null ? null : Math.round(t - t0));
  const lines = (fin.rig.lineRecv || []).map(([t, m], i) => ({ i, recv: t, ...m, words: new Set(normWords(m.speak || '').concat(normWords(m.text))) }));
  // the script's name of each line (the call's 'line' events carry it; ria.line's key is the line's own id)
  const named = (fin.events || []).filter((x) => x.ev === 'line' && x.d);
  for (const l of lines) { const m = named.find((x) => x.d.text === l.text && !x.used); if (m) { m.used = true; l.name = m.d.key; } }
  // her browser-spoken utterances (audible ones), start and end
  const utts = [];
  for (const [t, k, d] of ev) {
    if (k === 'tts-start' && d && d.audible !== false) utts.push({ start: t, end: null, text: d.text || '' });
    else if ((k === 'tts-end' || k === 'tts-cancel') && utts.length && utts[utts.length - 1].end == null && !(d && d.audible === false)) utts[utts.length - 1].end = t;
  }
  // each utterance belongs to the unvoiced line received before it whose words it shares most (lines keep their order)
  let prevIdx = 0;
  for (const u of utts) {
    const uw = normWords(u.text); let best = null, bestScore = -1;
    for (const l of lines) {
      if (l.voiced !== false || l.recv > u.start || l.i < prevIdx) continue;
      const sc = uw.length ? uw.filter((w) => l.words.has(w)).length / uw.length : 0;
      if (sc > bestScore + 1e-9) { best = l; bestScore = sc; }
    }
    if (!best) continue;
    // nothing shared: the most recent unvoiced line
    if (bestScore === 0) best = lines.filter((l) => l.voiced === false && l.recv <= u.start && l.i >= prevIdx).pop() || best;
    (best.utts = best.utts || []).push(u); prevIdx = best.i;
  }
  // recorded lines: energy on her LiveKit track, from the line's arrival (or the end of her previous sound) on
  const rem = (fin.rig.rem || []).slice().sort((a, b) => a[0] - b[0]);
  let soundEnd = 0;
  lines.forEach((l, j) => {
    if (l.voiced === false) {
      if (l.utts && l.utts.length) { l.soundStart = l.utts[0].start; l.soundEnd = l.utts[l.utts.length - 1].end || l.utts[l.utts.length - 1].start; }
    } else {
      const from = Math.max(l.recv - 300, soundEnd);
      const nxt = lines[j + 1];
      const segs = rem.filter((s) => s[0] >= from && (!nxt || nxt.recv <= l.recv + 50 || s[0] < Math.max(nxt.recv, from + 1)));
      if (segs.length) { l.soundStart = segs[0][0]; l.soundEnd = segs[segs.length - 1][1]; l.remSegs = segs.length; }
    }
    if (l.soundEnd) soundEnd = l.soundEnd;
  });
  const published = fin.rig.published || [];
  const heardEvts = (fin.events || []).filter((x) => x.ev === 'heard');
  const answers = out.answers || [];
  const turns = [];
  const firstAnswerAt = answers.length ? answers[0].abs : Infinity;
  turns.push({ n: 0, kind: 'opening', lines: lines.filter((l) => l.recv < firstAnswerAt) });
  answers.forEach((a, k) => {
    const nextAt = k + 1 < answers.length ? answers[k + 1].abs : Infinity;
    const t = { n: k + 1, kind: a.typed ? 'typed' : a.barge ? 'barge-in' : 'spoken', said: a.said, to: a.to };
    if (a.typed) t.custEnd = a.abs;
    else { const se = ev.find(([tt, kk]) => kk === 'sound-cust' && tt >= a.abs); t.custEnd = se ? se[0] : a.abs + 1200; }
    const sent = published.find(([tt, topic, body]) => topic === 'ria.heard' && tt >= a.abs - 5 && body && String(body.text || '').trim() === String(a.said).trim());
    t.sent = sent ? sent[0] : null;
    const from = t.sent || t.custEnd;
    const he = heardEvts.find((x) => x.t >= from - 5 && x.t < nextAt); t.heardEvt = he ? he.t : null;
    t.lines = lines.filter((l) => l.recv >= from && l.recv < nextAt);
    const first = t.lines[0];
    t.firstLine = first ? first.recv : null;
    t.firstSound = first && first.soundStart ? first.soundStart : null;
    t.firstVoiced = first ? first.voiced !== false : null;
    t.ms = {
      final: t.sent != null && !a.typed ? t.sent - t.custEnd : null,
      line: t.sent != null && t.firstLine != null ? t.firstLine - t.sent : null,
      sound: t.firstLine != null && t.firstSound != null ? t.firstSound - t.firstLine : null,
      total: t.firstSound != null ? t.firstSound - t.custEnd : null,
      heard: t.sent != null && t.heardEvt != null ? t.heardEvt - t.sent : null,
    };
    if (a.typed) t.ms.final = t.sent != null ? t.sent - t.custEnd : null;
    turns.push(t);
  });
  for (const t of turns) {
    t.gaps = [];
    for (let j = 1; j < t.lines.length; j++) {
      const a = t.lines[j - 1], b = t.lines[j];
      if (a.soundEnd && b.soundStart) t.gaps.push({ from: a.name || a.key, to: b.name || b.key, ms: b.soundStart - a.soundEnd, fromVoiced: a.voiced !== false, toVoiced: b.voiced !== false });
    }
    t.sentencePauses = [];
    for (const l of t.lines) for (let j = 1; l.utts && j < l.utts.length; j++) if (l.utts[j - 1].end) t.sentencePauses.push({ key: l.key, ms: l.utts[j].start - l.utts[j - 1].end });
    t.maxGap = t.gaps.length ? Math.max(...t.gaps.map((g) => g.ms)) : null;
  }
  out.latency = {
    turns: turns.map((t) => ({
      n: t.n, kind: t.kind, said: t.said, to: t.to,
      custEnd: rel(t.custEnd), sent: rel(t.sent), heardEvt: rel(t.heardEvt), firstLine: rel(t.firstLine), firstSound: rel(t.firstSound), firstVoiced: t.firstVoiced,
      ms: t.ms, maxGap: t.maxGap, gaps: t.gaps, sentencePauses: t.sentencePauses,
      path: out.typed ? 'typed' : 'spoken',
      lines: t.lines.map((l) => ({ key: l.key, name: l.name, seq: l.seq, voiced: l.voiced !== false, recv: rel(l.recv), soundStart: rel(l.soundStart), soundEnd: rel(l.soundEnd), utterances: l.utts ? l.utts.length : 0, remSegs: l.remSegs || 0 })),
    })),
  };
  out.latency.stats = latStats([out]);
}

function pct(xs, p) { const a = xs.filter((x) => x != null).sort((x, y) => x - y); if (!a.length) return null; return a[Math.min(a.length - 1, Math.max(0, Math.ceil((p / 100) * a.length) - 1))]; }
function latStats(scs, filter) {
  const turns = scs.flatMap((s) => (s.latency ? s.latency.turns : [])).filter((t) => t.n > 0 && (!filter || filter(t)));
  const allTurns = scs.flatMap((s) => (s.latency ? s.latency.turns : [])).filter((t) => !filter || filter(t));
  const st = {};
  for (const k of STEPS) { const v = turns.map((t) => t.ms[k]).filter((x) => x != null); st[k] = { n: v.length, median: pct(v, 50), p90: pct(v, 90), max: v.length ? Math.max(...v) : null }; }
  const gaps = allTurns.flatMap((t) => t.gaps.map((g) => g.ms));
  st.lineGap = { n: gaps.length, median: pct(gaps, 50), p90: pct(gaps, 90), max: gaps.length ? Math.max(...gaps) : null, over300: gaps.filter((g) => g > 300).length };
  const sp = allTurns.flatMap((t) => t.sentencePauses.map((g) => g.ms));
  st.sentencePause = { n: sp.length, median: pct(sp, 50), p90: pct(sp, 90), max: sp.length ? Math.max(...sp) : null };
  return st;
}
function latTable() {
  const cols = [];
  for (const s of Object.values(result.scenarios)) if (s.latency) cols.push(['S' + s.n, latStats([s])]);
  const all = Object.values(result.scenarios);
  cols.push(['spoken', latStats(all, (t) => t.path === 'spoken')]);
  cols.push(['typed', latStats(all, (t) => t.path === 'typed')]);
  cols.push(['ALL', latStats(all)]);
  result.latency = Object.fromEntries(cols);
  const f = (x) => (x == null ? '-' : String(Math.round(x)));
  const W = 40, C = 16;
  const L = ['Latency per turn, ms: median / p90 (n)  [p90 = nearest rank; with few turns it is the slowest one]',
    'step'.padEnd(W) + cols.map(([n]) => n.padStart(C)).join('')];
  for (const k of [...STEPS, 'lineGap', 'sentencePause']) {
    L.push(STEP_NAMES[k].padEnd(W) + cols.map(([, st]) => (f(st[k].median) + ' / ' + f(st[k].p90) + ' (' + st[k].n + ')').padStart(C)).join(''));
  }
  L.push('line gaps > 300 ms'.padEnd(W) + cols.map(([, st]) => String(st.lineGap.over300).padStart(C)).join(''));
  L.push('');
  for (const s of Object.values(result.scenarios)) {
    if (!s.latency) continue;
    L.push('S' + s.n + ' ' + s.title);
    for (const t of s.latency.turns) {
      if (t.n === 0) { if (t.gaps.length) L.push('   opening  gaps ' + t.gaps.map((g) => g.from + '->' + g.to + ' ' + g.ms).join(', ')); continue; }
      L.push('   #' + t.n + ' ' + t.kind.padEnd(8) + ' "' + String(t.said).slice(0, 26) + '"'.padEnd(1) + '  final ' + f(t.ms.final) + '  line ' + f(t.ms.line) + '  sound ' + f(t.ms.sound) +
        (t.firstVoiced ? ' (recorded)' : ' (browser)') + '  TOTAL ' + f(t.ms.total) + '  heardEvt ' + f(t.ms.heard) +
        (t.gaps.length ? '  gaps ' + t.gaps.map((g) => g.from + '->' + g.to + ' ' + g.ms).join(', ') : '') +
        (t.sentencePauses.length ? '  sentence pauses ' + t.sentencePauses.map((g) => g.ms).join(',') : ''));
    }
  }
  return L.join('\n');
}

function summaryText() {
  const L = [];
  for (const s of Object.values(result.scenarios)) {
    L.push('=== Scenario ' + s.n + ': ' + s.title + ' -> ' + (s.pass ? 'PASS' : 'FAIL'));
    for (const x of s.notes || []) L.push(x);
    L.push('call ' + s.callId + (s.customer ? ' (' + s.customer.name + ')' : '') + '  outcome ' + s.outcome + (s.channel ? ' (' + s.channel + ')' : '') + '  handover ' + s.handover + '  shown "' + s.summaryShown + '"');
    if (s.mic) L.push('mic: echoCancellation requested ' + JSON.stringify(s.mic.gumEchoCancellation) + '; muted during browser speech: ' + s.mic.mutedDuringBrowserSpeech +
      ' (mic open ' + s.mic.micOpenWhileTtsPct + '% / recognizer running ' + s.mic.recognizerRunningWhileTtsPct + '% of browser-speech time); ria.voice messages ' + (s.voiceMsgs || []).length);
    for (const l of s.transcript || []) L.push('  ' + (l.at == null ? '      ' : (l.at / 1000).toFixed(1).padStart(5) + 's') + ' ' + l.who.padEnd(5) + ' ' + (l.key ? '[' + l.key + (l.lang ? ' ' + l.lang : '') + (l.browserSpoken ? ', browser voice' : '') + '] ' : '') + (l.text || (l.who === 'cust' ? '(no words)' : '')) + (l.heard ? '  -> ' + l.heard : ''));
    for (const a of s.answers) L.push('  answer @' + (a.t / 1000).toFixed(1) + 's to ' + a.to + ': "' + a.said + '"' + (a.barge ? ' (barge-in' + (a.browser ? ' over her browser voice' : '') + ')' : '') + (a.echoPrefix ? ' [her echo in front: "' + a.echoPrefix + '"]' : '') + (a.micOpen ? '' : ' MIC CLOSED') + (a.recRunning ? '' : ' REC OFF') + (a.recLang ? ' rec ' + a.recLang : '') + (a.nextLine ? ' -> ' + a.nextLine.key + ' after ' + a.nextLine.afterMs + ' ms' : '') +
      (s.answers && 'heardAs' in a ? (a.heardAs ? '  | server took "' + a.heardAs.text + '" as ' + (a.heardAs.intent || 'not understood') : '  | never reached the server') + (a.reply && a.reply.length ? ' -> ' + a.reply.join(' + ') : '') : ''));
    const bs = (s.barges || []).filter((b) => b.atRel != null);
    if (s.barge && !bs.length) L.push('  barge-in: Ria\'s audio stopped ' + s.barge.riaAudioStoppedAfterMs + ' ms after the customer started');
    for (const b of bs) L.push('  interruption @' + ((b.atRel ?? 0) / 1000).toFixed(1) + 's over ' + b.line + (b.browser ? ' (browser voice, ' : ' (recording, ') + b.intoLineMs + ' ms into it): ' +
      (b.browser ? 'customer words shown after ' + b.wordsShownAfterMs + ' ms, she stopped after ' + b.stoppedAfterMs + ' ms (' + b.stoppedAfterWordsMs + ' ms after the words)' + (b.stoppedAfterMs == null ? ', spoke on ' + b.spokeOnMs + ' ms' : '') + (b.stoppedAfterMs != null && b.saidAfterStop && b.saidAfterStop.length ? ', still said ' + b.saidAfterStop.join(',') : '')
        : 'her audio stopped after ' + b.stoppedAfterMs + ' ms') + '; next line ' + b.nextLine);
    for (const h of s.holds || []) L.push('  hold ' + (h.ms / 1000).toFixed(1) + ' s after ' + h.after + ': reply to the wait ' + JSON.stringify(h.replyToWait) + ', lines during the hold ' + JSON.stringify(h.linesDuring));
    if (s.englishAt != null) L.push('  English from ' + (s.englishAt / 1000).toFixed(1) + ' s');
    if ((s.echoWordsSent || []).length) L.push('  echo words sent to the server as the customer\'s: ' + s.echoWordsSent.map((x) => (x.t / 1000).toFixed(1) + 's "' + x.text + '"').join('; '));
    for (const f of s.fail) L.push('  FAIL: ' + f);
    L.push('');
  }
  return L.join('\n');
}

for (const n of PICK) {
  if (!SCENARIOS[n]) { console.error('no scenario ' + n); continue; }
  await runScenario(n);
}
result.pass = Object.values(result.scenarios).every((s) => s.pass);
const lat = latTable();
writeFileSync(DIR + '/result.json', JSON.stringify(result, null, 2));
const sum = summaryText() + '\n' + lat + '\n';
writeFileSync(DIR + '/summary.txt', sum);
writeFileSync(DIR + '/latency.txt', lat + '\n');
console.log('\n' + sum);
console.log((result.pass ? 'ALL PASSED' : 'SOME SCENARIOS FAILED') + ' -> ' + DIR + '/result.json');
process.exitCode = result.pass ? 0 : 1;
