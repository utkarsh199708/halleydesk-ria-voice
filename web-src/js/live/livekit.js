/* =====================================================================
   Taking an AI call in this browser over LiveKit (CARRIER=livekit with
   LIVEKIT_MODE=browser). Nobody is dialled: the person who presses
   "Start AI call in this browser" is the customer. The page asks the server
   to start the call (calls.start, with the same checks as every call), asks
   GET /api/voice/livekit/join until the call's room is ready, joins it with
   the LiveKit client (vendor/livekit-client.js, the global LivekitClient),
   sends the microphone and plays Ria's voice.

   The transcript, the checks and the outcome still come from the server's
   live call events (call.js); this file only adds the audio and the controls.

   With SPEECH=offline the server has no speech service: this browser
   recognises the person's words (Web Speech API) and sends them as text on
   the data topic the server reads, and the person can type them instead.

   A line the server has no recording of (SPEECH=offline: its caption says voiced: false) plays as silence on the
   call; this browser speaks it with its own speech synthesis (voice-human.js: the most natural voice it has, a
   sentence at a time), and stops when the next line comes or the call ends. A test call from the agent builder
   (S.ui.lkAgent: { agentId, useDraft, label }) starts with that agent and shows which one on the call stage.

   On laptop speakers the microphone hears that voice. So while this browser speaks a line, the microphone sent to
   the call is muted (the server's voice activity detection would take her voice for the customer's; opened again
   LK_UNMUTE_MS after she finishes), and the server is told on the data topic ria.voice when she starts and when she
   has finished ({ state: 'speaking' | 'done', key, at }), so it waits for her real end instead of an estimate.
   Speech recognition keeps running while she speaks, so the person can interrupt her as on a phone call: her own
   words heard back are taken out of what is recognised (lkStripEcho: her recent lines, caption and spoken form), and
   when what is left is the customer's (a word such as "ruko", "wait", "listen", "hello", or two words of their own,
   lkBargeWords) she stops at once: her voice is cancelled, the server is told { state: 'stopped', key (the line she
   was on), at }, the microphone opens, and the customer's words go as their answer. Lines with a recording come
   over the call's audio, which the browser's echo cancellation removes from the microphone: those keep the
   server's own barge-in.

   The server sends all lines of a turn as soon as it has them (ria.line with `seq`, increasing in the call, and
   `key`). They wait in a queue (s.vq) and are said back to back in seq order: 'speaking' with a line's key when
   this browser starts it, 'done' with its key when it ends (the server takes the 'done' of the turn's last line as
   the end of her speech). The microphone stays muted from the first line this browser says to the last. A line
   with a recording that sits between two of them is played by the server over the call: the next line this
   browser says waits until her call audio has started and gone quiet again (lkRecordedOver).

   Recognition: a result that stays the same for LK_EARLY_MS while the person has stopped is sent at once as their
   words (the recogniser's own final result comes 0.8 to 1.5 seconds after they stop); its final result of the same
   utterance is then not sent again (lkEarlyDup).

   The names below are the same as in src/voice/livekit/contracts.ts.
   ===================================================================== */
const LK_HEARD_TOPIC = 'ria.heard';
const LK_LINE_TOPIC = 'ria.line';
const LK_VOICE_TOPIC = 'ria.voice';
const LK_RIA = 'ria';
/* the locale speech recognition listens in, per call language. Hindi and Hinglish calls listen in hi-IN: Google's
   hi-IN recogniser hears Hindi and the English mixed into it (it often writes the English words in Devanagari,
   "यस प्लीज़ रिन्यू इट"), while en-IN turns Hindi into garbled English. English calls listen in en-IN. The server
   reads the words, not the locale, to tell the languages apart (src/voice/nlu/detect-lang.ts). */
const LK_SR_LANG = { en: 'en-IN', hg: 'hi-IN', hi: 'hi-IN', ta: 'ta-IN' };
function lkSrLocale(lang) { return LK_SR_LANG[lang] || (lang ? lang + '-IN' : 'en-IN'); }
const LK_POLL_MS = 500, LK_POLL_FOR_MS = 15000;
/* recognised words that come in while Ria's voice plays, or this soon after, are her own voice heard back by the
   microphone (laptop speakers), not the customer */
const LK_ECHO_MS = 500;
/* how long the first of her browser lines waits for the rest of its turn (they arrive a few ms apart) */
const LK_GROUP_MS = 40;
/* the microphone opens again this long after this browser finished speaking her line (the room's echo dies away) */
const LK_UNMUTE_MS = 250;
/* recognised words unchanged for this long are sent as the person's words, before the recogniser's final result */
const LK_EARLY_MS = 600;
/* a line with a recording that sits before one this browser says: her call audio counts as sound above LK_LOUD;
   the line is over when it has been quiet for LK_REC_QUIET_MS after sounding (or, when the server says how long
   the recording is (ria.line `ms`), once that long has passed since it began); a recording that never sounds is
   taken as over after LK_REC_WAIT_MS, one that never goes quiet after LK_REC_MAX_MS */
const LK_LOUD = 0.02, LK_REC_QUIET_MS = 300, LK_REC_WAIT_MS = 2000, LK_REC_MAX_MS = 30000;
/* recognised words count as her own line heard back when a run of at least this many words of one of her recent
   lines makes up at least this share of the words (one misheard word does not let her line through) */
const LK_ECHO_RUN = 3, LK_ECHO_SHARE = 0.7;
/* her line heard back at the start of what was recognised is taken off when at least this many of her words came in
   her order (a whole line of hers of at least LK_ECHO_RUN words also counts): a customer who starts an answer with
   two or three of her words ("WhatsApp pe bhej do") keeps them */
const LK_STRIP_MIN = 4;
/* her recent lines kept for the echo guard: caption and spoken forms of about the last four lines */
const LK_LINES_KEEP = 12;
/* Words that stop her at once when the customer says them while she speaks (repair, holding, "are you there"):
   Roman and Devanagari, including English written in Devanagari by a hi-IN recogniser. Compared after lkNorm. */
const LK_REPAIR = new Set(('ruko ruk rukiye rukie rukna rukiyega suno suniye sunie suniyega sunna sun listen listening ' +
  'wait stop hold hello helo hallo excuse sorry pardon repeat dobara slowly slow dheere dhire minute second bas what ' +
  'रुको रुक रुकिए रुकिये रुकना रुकिएगा सुनो सुनिए सुनिये सुनिएगा सुनना सुन लिसन लिसनिंग लिसेन लिसनिंग वेट स्टॉप स्टाप ' +
  'होल्ड हेलो हैलो हलो एक्सक्यूज़ सॉरी सोरी पार्डन रिपीट दोबारा स्लो स्लोली धीरे मिनट मिनिट सेकंड सेकेंड बस व्हाट')
  .split(' ').map(w => lkNorm(w)));
/* Words a listener says to show they are following ("haan", "hmm", "ji", "ok"): said while she speaks they do not
   stop her, and do not count as the customer's own words */
const LK_BACKCHANNEL = new Set(('haan han haa ha hmm hm hmmm mm uh um umm ah aa oh ok okay okk achha acha accha theek ' +
  'thik hai ji yes yeah ya yep right हां हा हम्म हम हूं उम आ अ ओ ओह ओके ओक अच्छा ठीक है जी यस येस या राइट')
  .split(' ').map(w => lkNorm(w)));
/* speech recognition is started again after it stops; after this many failures in a row it is left off */
const LK_SR_MAX_FAILS = 6;
/* a recognition that ends this soon after it started, having heard nothing, this many times in a row, is a loop
   (Microsoft Edge does this when its speech service fails): it is left off and the person is told */
const LK_SR_QUICK_MS = 1000, LK_SR_QUICK_MAX = 5;
/* "no-speech" this many times in a row: the person is told nothing is being heard */
const LK_SR_NOSPEECH_NOTE = 2;
/* words said or typed while the connection is being restored wait for it, up to this many */
const LK_QUEUE_MAX = 10;
/* Things a customer often says, for a quick test without speaking. Sent as typed words, so the server
   understands them exactly as it would understand speech. */
const LK_QUICK = ['Yes, this is me', 'Yes, please renew it', 'The price is too high', 'Call me later', 'I have already renewed', 'I want to talk to a person'];
/* LK.settings: undefined until asked, null when calls on this server do not go over LiveKit. LK.s: the call
   taken in this browser (one at a time). */
const LK = { settings: undefined, loading: null, s: null, starting: false, ctx: null };

/* ---------- pure parts (no page needed; tested in test/web/livekit.test.ts) ---------- */
/* Words compared as words: lower case, punctuation gone. Devanagari keeps its vowel signs and virama (they are marks,
   \p{M}, not letters: dropping them splits नमस्ते into pieces), and spellings a recogniser varies freely are made one:
   the nukta (ज़ = ज), chandrabindu as anusvara (हूँ = हूं). */
function lkNorm(t) {
  return String(t || '').normalize('NFC').toLowerCase()
    .replace(/\u093C/g, '').replace(/\u0901/g, '\u0902')
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ').trim();
}
function lkWords(t) { const n = lkNorm(t); return n ? n.split(' ') : []; }
/* the longest run of words that a and b share in the same order, one after another */
function lkRun(a, b) {
  let best = 0;
  const prev = new Array(b.length + 1).fill(0);
  for (let i = 1; i <= a.length; i++) {
    let diag = 0;
    for (let j = 1; j <= b.length; j++) {
      const up = prev[j];
      prev[j] = a[i - 1] === b[j - 1] ? diag + 1 : 0;
      if (prev[j] > best) best = prev[j];
      diag = up;
    }
  }
  return best;
}
/* Her own line heard back by the microphone: the same words as one of her recent lines, in its caption (Roman
   Hinglish) or its spoken form (Devanagari, which is what a hi-IN recogniser writes down), or most of the words
   being a run taken from one. A customer who repeats two or three of her words inside a longer answer is not echo. */
function lkEchoOf(text, lines) {
  const t = lkWords(text); if (!t.length) return true;
  const joined = t.join(' ');
  return (lines || []).some(l => {
    const n = lkWords(l); if (!n.length) return false;
    if (n.join(' ') === joined) return true;
    if (t.length < LK_ECHO_RUN) return false;
    /* her voice heard back repeats her words; a customer who answers with some of them ("WhatsApp pe bhej do" to
       "WhatsApp pe bhej doon, ya SMS pe?") says at least one word she did not */
    const has = new Set(n);
    /* a long echo may come back with a word misheard: one new word per eight is allowed; a short answer must have none */
    if (t.filter(w => !has.has(w)).length > Math.floor(t.length / 8)) return false;
    const run = lkRun(t, n);
    return run >= LK_ECHO_RUN && run >= LK_ECHO_SHARE * t.length;
  });
}
/* How many words at the start of u (words) are her own voice heard back, walking one of her lines (her: word lists)
   from a word of it in her order. Tolerated, as a recogniser hears a voice from the speakers: up to two of her words
   not heard, one word misheard (when the next goes on in her line) per six heard, and going on into another of her
   lines (any of them: lines of one turn come back to back) at its first words. 0 when it is not her voice. */
function lkEchoWalk(u, her, l, j, k0) {
  /* from0: the line being walked was heard from its first word with nothing left out; full: one such line was heard
     to its end (a whole short line of hers) */
  let k = k0, miss = k0, hit = 0, len = 0, run = 0, best = 0, from0 = j === 0 && k0 === 0, full = false;
  while (k < u.length) {
    const line = her[l];
    if (j < line.length && line[j] === u[k]) {
      k++; j++; hit++; run++; len = k;
      if (run > best) best = run;
      if (from0 && j >= line.length) full = true;
      continue;
    }
    run = 0;
    if (j + 1 < line.length && line[j + 1] === u[k]) { j += 1; from0 = false; continue; }
    if (j + 2 < line.length && line[j + 2] === u[k]) { j += 2; from0 = false; continue; }
    if (j >= line.length - 2) {
      let next = -1, at = 0;
      for (let m = 0; m < her.length && next < 0; m++) {
        if (m === l) continue;
        for (let p = 0; p < 3 && p < her[m].length; p++) if (her[m][p] === u[k]) { next = m; at = p; break; }
      }
      if (next >= 0) { l = next; j = at; from0 = at === 0; continue; }
    }
    if (k + 1 < u.length && j + 1 < line.length && line[j + 1] === u[k + 1]) { k++; j++; miss++; from0 = false; continue; }
    break;
  }
  const ok = (hit >= LK_STRIP_MIN || (full && hit >= LK_ECHO_RUN)) && best >= LK_ECHO_RUN && miss <= Math.floor(hit / 6);
  return ok ? len : 0;
}
/* Her own line(s) heard back at the start of recognised words: { echo, rest }. `echo` is her part (taken off),
   `rest` the customer's words after it, as recognised. Nothing of hers at the start: echo '' and rest the whole text.
   The PO's call: she said "यह कॉल रिकॉर्ड हो सकती है। क्या मेरी बात नेहा गुप्ता जी से हो रही है?" and the recogniser
   wrote her sentence and then the customer's "एस यू आर टॉकिंग टू नेहा गुप्ता" as one result: only the last goes. */
function lkStripEcho(text, lines) {
  const toks = String(text || '').split(/\s+/).filter(Boolean);
  const u = [], tok = [];
  toks.forEach((t, i) => lkWords(t).forEach(w => { u.push(w); tok.push(i); }));
  const her = (lines || []).map(lkWords).filter(n => n.length);
  let n = 0;
  for (let l = 0; l < her.length; l++) {
    for (let j = 0; j < her[l].length; j++) {
      /* her voice from its first word heard, or with that word misheard */
      for (let k0 = 0; k0 < 2 && k0 < u.length; k0++) {
        if (her[l][j] !== u[k0]) continue;
        const len = lkEchoWalk(u, her, l, j, k0);
        if (len > n) n = len;
      }
    }
  }
  if (!n) return { echo: '', rest: toks.join(' ') };
  if (n >= u.length) return { echo: toks.join(' '), rest: '' };
  return { echo: toks.slice(0, tok[n]).join(' '), rest: toks.slice(tok[n]).join(' ') };
}
/* a vowel: a Devanagari vowel sign, anusvara or other mark, or a Roman vowel */
function lkVowel(c) { return /^[\p{M}aeiou]$/u.test(c || ''); }
/* two words of at least three letters that differ only in one vowel (changed, added or dropped): रही and रहे,
   है and हैं, rahi and rahe; not nahi and rahi */
function lkNear1(a, b) {
  const x = [...a], y = [...b];
  if (Math.max(x.length, y.length) < 3 || Math.abs(x.length - y.length) > 1) return false;
  let i = 0, j = 0, d = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (x.length > y.length) { if (!lkVowel(x[i])) return false; i++; }
    else if (y.length > x.length) { if (!lkVowel(y[j])) return false; j++; }
    else { if (!lkVowel(x[i]) || !lkVowel(y[j])) return false; i++; j++; }
  }
  return d === 1;
}
/* Words recognised while she speaks (her echo taken off) that are the customer's, strong enough to stop her: a
   repair or holding word of their own (LK_REPAIR), or two words of their own that are not "haan" / "hmm" / "ji"
   (LK_BACKCHANNEL). A word of hers, or one that differs from one of hers by a letter or a vowel sign (her voice
   misheard: रहे for रही), is not theirs. */
function lkBargeWords(text, lines) {
  const her = new Set();
  (lines || []).forEach(l => lkWords(l).forEach(w => her.add(w)));
  const hers = [...her];
  const own = lkWords(text).filter(w => !her.has(w));
  if (own.some(w => LK_REPAIR.has(w))) return true;
  const real = own.filter(w => [...w].length >= 2 && !LK_BACKCHANNEL.has(w) && !hers.some(h => lkNear1(h, w)));
  return real.length >= 2;
}
/* What of recognised words goes to the server as the customer's ('' for nothing): her echo at the start taken off
   (lkStripEcho), nothing when the rest is her line heard back (lkEchoOf); `strict` (she is speaking, or her voice
   was heard a moment ago): only words that would stop her (lkBargeWords), so her echo misheard and a listener's
   "haan" do not go. */
function lkCustomerPart(text, lines, strict) {
  const rest = lkStripEcho(text, lines).rest;
  if (!lkWords(rest).length || lkEchoOf(rest, lines)) return '';
  if (strict && !lkBargeWords(rest, lines)) return '';
  return rest;
}
/* The microphone while this browser speaks her line: 'open', 'held' (she is speaking: muted, recognition running),
   'releasing' (she finished: opens at g.until). lkGateStep(g, event, now, key) returns what to do now: 'mute',
   'unmute' or ''. Events: 'speak' (a line starts), 'done' (that line ended or was stopped; a 'done' for another
   line than the one held is late and changes nothing), 'tick' (time passes), 'open' (the call is over, or the person
   interrupted her: open now). */
function lkGate() { return { st: 'open', key: '', until: 0 }; }
function lkGateStep(g, ev, now, key) {
  if (ev === 'speak') {
    const was = g.st; g.st = 'held'; g.key = key || ''; g.until = 0;
    return was === 'open' ? 'mute' : '';
  }
  if (ev === 'done') {
    if (g.st !== 'held' || (key || '') !== g.key) return '';
    g.st = 'releasing'; g.until = now + LK_UNMUTE_MS;
    return '';
  }
  if (ev === 'tick') {
    if (g.st !== 'releasing' || now < g.until) return '';
    g.st = 'open'; g.key = ''; g.until = 0;
    return 'unmute';
  }
  if (ev === 'open') {
    const was = g.st; g.st = 'open'; g.key = ''; g.until = 0;
    return was === 'open' ? '' : 'unmute';
  }
  return '';
}
/* What to do about a speech recognition error, and the plain words for the person. o: { locale (the one that
   failed), lang (the call's language name), edge (Microsoft Edge), fails / noSpeech (counted so far, before this
   one) }. Returns { words, stop (leave recognition off), locale (listen in this one instead), count: 'fail' |
   'nospeech' | '' }. 'aborted' is not judged here: a recogniser that keeps ending at once is caught by its ends.
   Edge: its recognition runs on Microsoft's online service and has failed with "network" on every start in some
   versions (Edge 147, 2026), and with "language-not-supported" for every language on macOS; its on-device model
   has no Hindi. So hi-IN that is refused falls back to en-IN, and a refused en-IN means typing. */
function lkSrErrorPlan(err, o) {
  const type = ' Type your answer below.';
  const fails = (o && o.fails) || 0, noSpeech = (o && o.noSpeech) || 0, edge = !!(o && o.edge);
  const locale = (o && o.locale) || 'en-IN', lang = (o && o.lang) || locale;
  const plan = { words: '', stop: false, locale: '', count: '' };
  if (err === 'aborted') return plan;
  if (err === 'no-speech') {
    plan.count = 'nospeech';
    if (noSpeech + 1 >= LK_SR_NOSPEECH_NOTE) plan.words = 'Speech recognition is not hearing any words. If you are speaking, check that the microphone meter moves, or type your answer below.';
    return plan;
  }
  if (err === 'not-allowed' || err === 'service-not-allowed') {
    plan.stop = true;
    plan.words = (err === 'not-allowed' ? 'Speech recognition is not allowed for this page (the microphone is blocked in the site settings).' : 'This browser\'s speech recognition is turned off or not available here.') + type;
    return plan;
  }
  if (err === 'language-not-supported') {
    if (locale !== 'en-IN') {
      plan.locale = 'en-IN';
      plan.words = 'This browser cannot recognise ' + lang + ' speech (' + locale + '), so it now listens in English (en-IN). Hindi words may come out wrong: if they do, type your answer below.';
    } else {
      plan.stop = true;
      plan.words = 'This browser cannot recognise speech in English (en-IN)' + (edge ? ' (Microsoft Edge says this for every language on some computers; Google Chrome can recognise speech for this page)' : '') + '.' + type;
    }
    return plan;
  }
  plan.count = 'fail';
  const n = fails + 1;
  plan.stop = n >= LK_SR_MAX_FAILS;
  if (err === 'network') {
    plan.words = (edge ? 'Microsoft Edge\'s speech service could not be reached (network error; some Edge versions fail like this every time, Google Chrome can recognise speech for this page).'
      : 'The browser\'s speech service could not be reached (network error).') + type + (plan.stop ? ' Recognition is now off.' : ' It keeps trying.');
  } else if (err === 'audio-capture') {
    plan.words = 'Speech recognition could not use the microphone (another program may be using it).' + type + (plan.stop ? ' Recognition is now off.' : ' It keeps trying.');
  } else if (plan.stop || n >= 3) {
    plan.words = 'Speech recognition keeps failing (' + String(err || 'no reason given') + ').' + type + (plan.stop ? ' Recognition is now off.' : ' It keeps trying.');
  }
  return plan;
}

function lkBrowser() { return !!(LK.settings && LK.settings.livekit && LK.settings.livekit.mode === 'browser'); }
function lkOffline() { return !!(LK.settings && LK.settings.speech === 'offline'); }
function lkName() { return (typeof CONFIG !== 'undefined' && CONFIG.agentVoiceName) || 'Ria'; }
function lkSpeechApi() { return window.SpeechRecognition || window.webkitSpeechRecognition || null; }
function lkTtsApi() { return window.speechSynthesis && window.SpeechSynthesisUtterance ? window.speechSynthesis : null; }
/* the agent a test call from the builder runs with, set by its Test call button */
function lkAgentPick() { const a = typeof S !== 'undefined' && S && S.ui ? S.ui.lkAgent : null; return a && a.agentId ? a : null; }

/* How calls reach a person on this server. A plain fetch: a server without LiveKit answers 404, which is not
   an error to show. */
function lkLoadSettings() {
  if (LK.loading) return LK.loading;
  LK.loading = fetch('/api/voice/livekit/settings', { credentials: 'same-origin', cache: 'no-store', headers: { 'X-Requested-With': 'fetch', Accept: 'application/json' } })
    .then(r => (r.ok ? r.json() : null))
    .then(j => { LK.settings = (j && j.voiceCall) || null; })
    .catch(() => { LK.settings = null; })
    .then(() => { LK.loading = null; if (typeof S !== 'undefined' && S) { renderConnChip(); if (S.ui.tab === 'call') lcPaint(); } });
  return LK.loading;
}
/* the settings are known before the first drawing, so the screens never take a browser call for a simulated one */
const lkLiveStartBase = liveStart;
liveStart = async function () { await lkLoadSettings(); return lkLiveStartBase.apply(this, arguments); };
/* A demo server with browser calls reports its calls as simulated (S.live.simulator). They are real calls taken in
   this browser: the page must not offer to play the customer, nor load and play the recorded voice pack itself
   (Ria's voice comes over LiveKit; playing the pack too would say every line twice). */
function lkNotSimulated() { if (lkBrowser() && typeof S !== 'undefined' && S && S.live) S.live.simulator = false; }
const lkHydrateBase = liveHydrate;
liveHydrate = function () { const r = lkHydrateBase.apply(this, arguments); lkNotSimulated(); return r; };
const lkMergeBase = liveMerge;
liveMerge = function () { const r = lkMergeBase.apply(this, arguments); lkNotSimulated(); return r; };

/* ---------- starting ---------- */
/* what went wrong with the microphone; `during`: the call goes on with typed words only */
function lkMicWords(e, during) {
  const n = e && e.name;
  const why = n === 'NotAllowedError' || n === 'SecurityError' ? 'blocked' : n === 'NotFoundError' || n === 'OverconstrainedError' ? 'none' : 'busy';
  if (during) return (why === 'blocked' ? 'The microphone is blocked for this page' : why === 'none' ? 'No microphone was found' : 'The microphone could not be opened') +
    ', so ' + lkName() + ' cannot hear you. Type what you would say below.';
  if (why === 'blocked') return 'The microphone is blocked for this page. Allow it in your browser\'s site settings (the icon at the left of the address bar), then press Start again.';
  if (why === 'none') return 'No microphone was found. Connect one, then press Start again.';
  return 'The microphone is in use by another program or could not be opened. Close that program, then press Start again.';
}
const lcStartBase = lcStart;
lcStart = function (no, btn, from) { return lkBrowser() ? lkStart(no, btn, from) : lcStartBase(no, btn, from); };
async function lkStart(no, btn, from) {
  const p = getPolicy(no); if (!p) return;
  if (LK.starting) return;
  if (LK.s && !LK.s.ended) { liveShowError(btn, 'A call is already open in this browser. Hang up first.'); return; }
  if (typeof LivekitClient === 'undefined') { liveShowError(btn, 'The call client did not load. Reload the page and try again.'); return; }
  if (!window.isSecureContext || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    liveShowError(btn, 'Browsers allow the microphone only on an https:// address or on localhost. Open this page that way to take the call.');
    return;
  }
  /* made while the click still counts as the person's own action, so the browser lets the sound play */
  try { LK.ctx = LK.ctx || new (window.AudioContext || window.webkitAudioContext)(); LK.ctx.resume(); } catch (e) { LK.ctx = null; }
  if (LK.s) { lkEnd(LK.s); LK.s = null; }
  LK.starting = true;
  let mic = null, handed = false;
  try {
    let micErr = '';
    try { mic = await LivekitClient.createLocalAudioTrack(lkMicOptions()); }
    catch (e) {
      /* without a speech service on this server the words can be typed, so a missing microphone does not stop the call */
      if (!lkOffline()) { liveShowError(btn, lkMicWords(e)); return; }
      micErr = lkMicWords(e, true);
    }
    const lang = lcLangFor(p);
    const agent = lkAgentPick();
    const args = { policyNo: no, lang };
    if (agent) { args.agentId = agent.agentId; if (agent.useDraft) args.useDraft = true; }
    const r = await cmd('calls.start', args, { el: btn });
    if (!r.ok) return;
    const c = lcCall(r.result.callId, no); c.lang = r.result.lang || lang; c.browser = true;
    if (agent && agent.label) c.agentLabel = String(agent.label);
    /* the state fetched after the start may already have listed this call as one started elsewhere */
    if (c.fromState && !c.lines.length) { c.fromState = false; c.status = 'dialling'; c.stage = 'Connecting'; c.started = Date.now(); }
    /* a demo call in this browser may start outside the calling hours (it dials nobody): the note says so plainly */
    c.outsideHours = !inCallingWindow();
    c.lines.unshift({ who: 'note', text: c.outsideHours
      ? 'Checks before the call passed: not on the do-not-call list, under the call limit. Outside calling hours (' + windowLabel() + '): allowed only because this demo call is taken in this browser and dials nobody'
      : 'Checks before the call passed: not on the do-not-call list, inside calling hours, under the call limit' });
    LC.sel = c.id; S.ui.pick = no;
    LK.s = lkSession(c, mic, micErr); handed = true;
    LK.s.agent = agent;
    if (from !== 'call') showTab('call'); else lcPaint();
    lkJoin(LK.s);
  } finally {
    LK.starting = false;
    /* the microphone is the session's from here; before that, any way out closes it */
    if (mic && !handed) { try { mic.stop(); } catch (e) { /* stopped */ } }
  }
}

/* ---------- the call in this browser ---------- */
function lkEl(tag, attrs, html) {
  const el = document.createElement(tag);
  Object.keys(attrs || {}).forEach(k => { if (attrs[k] === true) el.setAttribute(k, ''); else if (attrs[k] !== false && attrs[k] != null) el.setAttribute(k, attrs[k]); });
  if (html) el.innerHTML = html;
  return el;
}
function lkQuickList(s) {
  const v = LC.views[s.callId];
  const own = v && Array.isArray(v.expect) ? v.expect.filter(o => o.takes !== 'time').map(o => o.label) : [];
  return own.length ? own : LK_QUICK;
}
function lkSession(c, mic, micErr) {
  const name = lkName(), offline = lkOffline(), sr = !!lkSpeechApi();
  const s = { callId: c.id, policyNo: c.policyNo, lang: c.lang, mic, room: null, remote: null, ended: false, state: '', riaActive: false,
    level: { mic: 0, rem: 0 }, an: {}, timer: 0, sr: null, srBlocked: '', srFails: 0, sent: 0,
    joined: false, reconnecting: false, queue: [], lastRia: 0, lines: [],
    /* the microphone while this browser speaks her line (lkGate), the line being spoken (its key, whether 'done'
       is still owed to the server) */
    gate: lkGate(), tts: null, ttsKey: '', ttsOpen: false, ttsItem: null,
    /* her lines still to be said or played, in seq order (lkLineIn), and how many came */
    vq: [], vqN: 0, vqBusy: false, vqAgain: false,
    /* early finalize: the recognised words being timed (srStable) and the utterance already sent (srEarly) */
    srStable: null, srEarly: null,
    /* recognition: a locale used instead of one the browser refused, "no-speech" and quick ends in a row */
    srAlt: {}, srNoSpeech: 0, srQuick: 0, srAt: 0, srHeard: false, srErrKeep: false };
  /* Ria's voice: one audio element outside the screens, so a re-drawn screen never cuts her off */
  let audio = $('#lkAudio');
  if (!audio) { audio = lkEl('audio', { id: 'lkAudio', autoplay: true, hidden: true }); document.body.appendChild(audio); }
  s.audio = audio;
  /* through the speaker chosen on the call screen (voice.js), also when it is changed during the call */
  if (typeof RV !== 'undefined' && RV.useSpeaker) RV.useSpeaker(audio);
  s.bar = lkEl('div', { class: 'lk-bar', id: 'lkBar' },
    '<span class="lk-state" id="lkState" role="status" aria-live="polite" data-state="connecting">Connecting</span>' +
    '<span class="lk-mic"' + (mic ? '' : ' hidden') + '><span class="lk-mic-l" id="lkMicL">Your microphone</span><span class="lk-meter" id="lkMic" aria-hidden="true"><i></i></span></span>' +
    '<button type="button" class="btn btn-sm" id="lkPlay" hidden>Play ' + esc(name) + '\'s voice</button>' +
    '<button type="button" class="btn btn-sm lk-hang" id="lkHangup">Hang up</button>' +
    /* what recognition is hearing now, the last words sent, and why it is not hearing (SPEECH=offline) */
    (offline && mic && sr ? '<div class="lk-hear" id="lkHear">' +
      '<p class="lk-hear-now" id="lkHearNow" aria-live="off"></p>' +
      '<p class="lk-hear-sent" id="lkHearSent" aria-live="polite"></p>' +
      '<p class="lk-hear-err" id="lkHearErr" role="alert" hidden></p></div>' : '') +
    '<p class="lk-note" id="lkNote" role="alert"' + (micErr ? '' : ' hidden') + '>' + (micErr ? esc(micErr) : '') + '</p>');
  if (offline) {
    const how = !mic ? 'Your words are not heard while the microphone is blocked. Type them and press Send.'
      : sr ? 'This browser recognises what you say and sends the words to ' + name + ' (Chrome uses Google\'s speech service for this, Edge uses Microsoft\'s). You can speak while she talks: she stops and listens. You can also type your words.'
      : 'This browser cannot recognise speech. Type what you would say and press Send.';
    s.say = lkEl('div', { class: 'lk-say', id: 'lkSay', 'data-errhost': true },
      '<p class="lk-say-h"><b>What you say to ' + esc(name) + '</b><span>' + esc(how) + '</span></p>' +
      '<div class="lk-say-row"><input id="lkText" class="search" type="text" maxlength="300" autocomplete="off" aria-label="What you say to ' + esc(name) + '" placeholder="Type what you would say">' +
        '<button type="button" class="btn btn-sm btn-primary" id="lkSend">Send</button></div>' +
      '<div class="lk-quick" role="group" aria-label="Quick replies">' + lkQuickList(s).map(t => '<button type="button" class="btn btn-sm lk-q" data-lkq="' + esc(t) + '">' + esc(t) + '</button>').join('') + '</div>' +
      '<p class="lk-last" id="lkLast" aria-live="polite"></p>');
  }
  return s;
}
function lkNote(s, words) {
  const n = s.bar && s.bar.querySelector('#lkNote'); if (!n) return;
  n.textContent = words || ''; n.hidden = !words;
}
function lkHearSet(s, id, words) {
  const el = s.bar && s.bar.querySelector('#' + id); if (!el) return;
  el.textContent = words || '';
  if (id === 'lkHearErr') el.hidden = !words;
}
/* what the microphone is asked for: the browser's echo cancellation, noise suppression and level control, and, where
   the browser knows it (getSupportedConstraints says voiceIsolation: Chromium on some systems), its voice isolation,
   which takes fan and traffic noise off the voice. A browser that does not know it is not asked (an unknown
   constraint is ignored by most browsers, but asking only where it is known keeps the request plain everywhere). */
function lkMicOptions() {
  const o = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  let sup = null;
  try {
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : null;
    sup = md && typeof md.getSupportedConstraints === 'function' ? md.getSupportedConstraints() : null;
  } catch (e) { sup = null; }
  if (sup && sup.voiceIsolation === true) o.voiceIsolation = true;
  /* the microphone chosen on the call screen (voice.js), asked for as LiveKit asks for its own default: one unplugged
     since leaves the browser's default instead of failing the call */
  const chosen = typeof RV !== 'undefined' && RV.chosenMic ? RV.chosenMic() : null;
  if (chosen) o.deviceId = { ideal: chosen };
  return o;
}
/* the microphone's own echo cancellation: asked for, but a device or browser can refuse it */
function lkMicCheck(s) {
  let st = null;
  try { st = s.mic && s.mic.mediaStreamTrack && s.mic.mediaStreamTrack.getSettings ? s.mic.mediaStreamTrack.getSettings() : null; } catch (e) { st = null; }
  if (st && st.echoCancellation === false) {
    lkNote(s, 'This microphone does not cancel echo, so ' + lkName() + '\'s voice from the speakers may be heard as yours. Headphones avoid this.');
  }
}
const LK_STATE_WORDS = { connecting: 'Connecting', reconnecting: 'Reconnecting', speaking: '', listening: 'Listening', ended: 'Call ended', failed: 'Not connected' };
function lkSetState(s, st) {
  if (s.state === st) return;
  s.state = st;
  const el = s.bar && s.bar.querySelector('#lkState');
  if (el) { el.textContent = st === 'speaking' ? lkName() + ' is speaking' : LK_STATE_WORDS[st]; el.dataset.state = st; }
  if (s.bar) s.bar.classList.toggle('is-ended', st === 'ended' || st === 'failed');
  if (st === 'ended' || st === 'failed') {
    if (s.say) s.say.querySelectorAll('input, button').forEach(b => { b.disabled = true; });
    const h = s.bar && s.bar.querySelector('#lkHangup'); if (h) h.hidden = true;
    const m = s.bar && s.bar.querySelector('.lk-mic'); if (m) m.hidden = true;
    const hr = s.bar && s.bar.querySelector('#lkHearNow'); if (hr) hr.textContent = '';
    const pl = s.bar && s.bar.querySelector('#lkPlay'); if (pl) pl.hidden = true;
  }
}
const lkWait = ms => new Promise(r => setTimeout(r, ms));
async function lkJoin(s) {
  lkSetState(s, 'connecting');
  const until = Date.now() + LK_POLL_FOR_MS;
  let join = null;
  while (!s.ended && Date.now() < until) {
    try { join = (await api('GET', '/api/voice/livekit/join?callId=' + encodeURIComponent(s.callId))).join; break; }
    catch (e) {
      /* 404 "not ready": the room is not ready yet, so it is asked again, as is a server that cannot be reached for
         a moment. Any other 404 means the call is over before it began (the server's checks refused it). */
      if (e.status === 404 && !/not ready/i.test(e.message)) { await lkNotMade(s, e.message); return; }
      if (e.status && e.status !== 404 && e.status < 500) { lkFail(s, e.message); return; }
    }
    await lkWait(LK_POLL_MS);
  }
  if (s.ended) return;
  if (!join || !join.token) { lkFail(s, 'The call did not open for this browser within ' + Math.round(LK_POLL_FOR_MS / 1000) + ' seconds, so it was stopped. Start it again.', true); return; }
  const L = LivekitClient;
  const room = new L.Room({ adaptiveStream: false, dynacast: false });
  s.room = room;
  room.on(L.RoomEvent.TrackSubscribed, (track) => {
    if (track.kind !== L.Track.Kind.Audio) return;
    track.attach(s.audio); s.remote = track; lkAnalyse(s, 'rem', track.mediaStreamTrack);
  });
  room.on(L.RoomEvent.TrackUnsubscribed, (track) => { try { track.detach(s.audio); } catch (e) { /* already detached */ } if (s.remote === track) { s.remote = null; lkUnanalyse(s, 'rem'); } });
  room.on(L.RoomEvent.AudioPlaybackStatusChanged, () => lkPlayable(s));
  room.on(L.RoomEvent.ActiveSpeakersChanged, (speakers) => { s.riaActive = speakers.some(p => p.identity === LK_RIA); });
  /* the connection drops and LiveKit restores it: Reconnecting, then Reconnected (or Disconnected when it gives up) */
  const lost = () => { if (s.ended || !s.joined) return; s.reconnecting = true; lkSetState(s, 'reconnecting'); };
  room.on(L.RoomEvent.Reconnecting, lost);
  room.on(L.RoomEvent.SignalReconnecting, lost);
  room.on(L.RoomEvent.Reconnected, () => { if (s.ended) return; s.reconnecting = false; lkSetState(s, 'listening'); lkFlush(s); });
  room.on(L.RoomEvent.Disconnected, () => lkEnd(s));
  /* Ria leaves when the call is over, just before the server closes the room: this browser leaves too, so the room
     is not closed under it. A full reconnect also drops every participant just before it says Reconnecting, so
     the check waits a moment and leaves only when the connection is not being restored. */
  room.on(L.RoomEvent.ParticipantDisconnected, (p) => {
    if (!p || p.identity !== LK_RIA || !s.joined) return;
    setTimeout(() => { if (!s.ended && !s.reconnecting && room.state === 'connected') lkEnd(s); }, 50);
  });
  room.on(L.RoomEvent.DataReceived, (payload, participant, kind, topic) => {
    if (topic !== LK_LINE_TOPIC) return;
    let m = null;
    try { m = JSON.parse(new TextDecoder().decode(payload)); } catch (e) { /* not a caption */ }
    if (!m || typeof m.text !== 'string') return;
    lkLineIn(s, m);
  });
  /* the browser's voice opens its connection while the call connects, so her first line starts sooner; silent */
  if (lkOffline() && lkTtsApi() && !s.tts && !s.vq.length) vhWarm(s.lang);
  try {
    await room.connect(join.url, join.token, { autoSubscribe: true });
    if (s.ended) { room.disconnect(); return; }
    if (s.mic) {
      await room.localParticipant.publishTrack(s.mic, { source: L.Track.Source.Microphone }); lkAnalyse(s, 'mic', s.mic.mediaStreamTrack);
      lkMicCheck(s);
      /* a line that began before the track was published: it starts muted */
      if (s.gate.st !== 'open') lkMicOn(s, false);
    }
  } catch (e) {
    lkFail(s, 'This browser could not join the call (' + (e && e.message ? e.message : 'no reason given') + '), so it was stopped. Check that the LiveKit server can be reached, then start it again.', true);
    return;
  }
  s.joined = true;
  lkSetState(s, 'listening');
  try { await room.startAudio(); } catch (e) { /* the button below lets the person allow it */ }
  lkPlayable(s);
  s.timer = setInterval(() => lkTick(s), 100);
  if (lkOffline()) lkListen(s);
}
/* `stop`: the server's call is still waiting for this browser, so it is stopped too */
/* The server closed the call before it was made (at the moment of dialling it checks again: do not call, calling
   hours, an approved script). The reason is in the Activity entry the server wrote; the stage shows it instead of
   waiting for a call that will not come. */
async function lkNotMade(s, words) {
  if (s.ended) return;
  try { await liveSync(); } catch (e) { /* the server's own words are shown */ }
  const entry = ((S && S.audit) || []).find(a => String(a.text || '').indexOf('(' + s.callId + ')') >= 0 && /not made/i.test(a.text));
  const why = entry ? entry.text : words;
  const c = LC.calls[s.callId];
  if (c && c.status !== 'ended') { c.status = 'ended'; c.endedAt = Date.now(); c.stage = 'Call not made'; c.notMade = why; }
  // the summary on the stage says why; the bar only says it is not connected
  lkFail(s, c ? '' : why);
  if (S && S.ui.tab === 'call') lcPaint();
}
const lcSummaryBase = lcSummary;
lcSummary = function (c) {
  if (c && c.notMade) return '<section class="cl-sum" aria-label="Call summary"><div class="cl-sum-top"><h2 class="cl-sum-out">Call not made</h2></div><p class="cl-sum-what">' + esc(c.notMade) + '</p></section>';
  /* the server stopped the call before anything was said (for example a prompted agent with no language model): its
     own reason is the summary, not "the call did not connect" */
  const rec = c && (S.calls || []).find(r => r.id === c.id);
  if (rec && rec.failure && !rec.connected) {
    return '<section class="cl-sum" aria-label="Call summary"><div class="cl-sum-top"><h2 class="cl-sum-out">Call not made</h2>' + (c.agentLabel ? '<span class="pill p-neutral">Test call</span>' : '') + '</div>' +
      '<p class="cl-sum-what">' + esc(rec.failure) + '</p>' +
      '<dl class="cl-sum-kv"><div class="cl-sk-next"><dt>Next action</dt><dd>' + esc(rec.next || '') + '</dd></div><div class="cl-sk-own"><dt>Owner</dt><dd>' + esc(rec.agent || '') + '</dd></div></dl>' +
      '<div class="cl-sum-act" data-errhost><button type="button" class="btn cl-b2" data-logopen="' + esc(rec.policyNo) + '" data-cpcall="' + esc(rec.id) + '">Open in call log</button></div></section>';
  }
  return lcSummaryBase(c);
};
function lkFail(s, words, stop) {
  if (s.ended) return;
  lkNote(s, words); lkEnd(s, 'failed');
  if (stop) lkStopServer(s);
}
/* the server's call, before this browser joined it (once joined, leaving the room is the customer hanging up) */
function lkStopServer(s) {
  const at = s.bar && s.bar.querySelector('#lkState');
  return cmd('calls.stop', { callId: s.callId }, { at, key: 'lk-stop:' + s.callId });
}
/* The browser may hold back sound until the person clicks on the page: then a button lets them allow it. */
function lkPlayable(s) {
  const b = s.bar && s.bar.querySelector('#lkPlay'); if (!b || !s.room) return;
  const blocked = !s.ended && !s.room.canPlaybackAudio;
  b.hidden = !blocked;
  if (blocked) lkNote(s, 'Your browser is holding back ' + lkName() + '\'s voice. Press Play ' + lkName() + '\'s voice to hear her.');
  else if (b.dataset.said) lkNote(s, '');
  b.dataset.said = blocked ? '1' : '';
}
function lkAnalyse(s, which, track) {
  if (!LK.ctx || !track) return;
  try {
    const src = LK.ctx.createMediaStreamSource(new MediaStream([track]));
    const an = LK.ctx.createAnalyser(); an.fftSize = 512; src.connect(an);
    lkUnanalyse(s, which);
    s.an[which] = { src, an, buf: new Uint8Array(an.fftSize) };
  } catch (e) { s.an[which] = null; }
}
function lkUnanalyse(s, which) {
  const a = s.an[which]; if (!a) return;
  try { a.src.disconnect(); a.an.disconnect(); } catch (e) { /* already disconnected */ }
  s.an[which] = null;
}
function lkLevel(a) {
  if (!a) return 0;
  a.an.getByteTimeDomainData(a.buf);
  let sum = 0; for (let i = 0; i < a.buf.length; i++) { const v = (a.buf[i] - 128) / 128; sum += v * v; }
  return Math.sqrt(sum / a.buf.length);
}
/* the microphone meter, and whether Ria is speaking (her audio, or LiveKit's own speaker detection) */
function lkTick(s) {
  if (s.ended) return;
  s.level.mic = lkLevel(s.an.mic); s.level.rem = lkLevel(s.an.rem);
  const bar = s.bar && s.bar.querySelector('#lkMic i');
  if (bar) bar.style.transform = 'scaleX(' + Math.min(1, s.level.mic * 5).toFixed(3) + ')';
  /* her real audio decides, for the waveform too (call.js otherwise guesses from the length of each line); a line
     this browser speaks itself counts as her voice too, also for the echo guard */
  const now = Date.now();
  if (s.vq.length) lkQueueRun(s, now);
  lkGateTick(s, now);
  if (s.level.rem > LK_LOUD || s.riaActive || s.tts) { s.hold = now + 250; s.lastRia = now; }
  const c = LC.calls[s.callId]; if (c) c.speakUntil = s.hold || 0;
  const was = s.state;
  if (s.joined && !s.reconnecting) lkSetState(s, (s.hold || 0) > now ? 'speaking' : 'listening');
  // the waveform turns with her voice at once, not at its own next half-second redraw
  if (s.state !== was && LC.sel === s.callId) lcWave(c);
}
function lkEnd(s, how) {
  if (s.ended) return;
  s.ended = true;
  clearInterval(s.timer);
  lkSpeakStop(s);
  lkEarlyStop(s);
  lkGateStep(s.gate, 'open', Date.now());
  /* a test call from the builder is over: the next call is an ordinary one unless the builder asks again */
  if (typeof S !== 'undefined' && S && S.ui && S.ui.lkAgent) S.ui.lkAgent = null;
  if (s.sr) { try { s.sr.abort(); } catch (e) { /* stopped */ } s.sr = null; }
  if (s.room) { try { s.room.disconnect(); } catch (e) { /* gone */ } try { s.room.removeAllListeners(); } catch (e) { /* none */ } }
  if (s.remote) { try { s.remote.detach(s.audio); } catch (e) { /* gone */ } s.remote = null; }
  if (s.audio) { try { s.audio.srcObject = null; } catch (e) { /* not set */ } }
  if (s.mic) { try { s.mic.stop(); } catch (e) { /* stopped */ } }
  lkUnanalyse(s, 'mic'); lkUnanalyse(s, 'rem');
  s.queue = [];
  // a note about the microphone or speech recognition no longer matters once the call is over; a failure keeps its own
  if (how !== 'failed') lkNote(s, '');
  lkSetState(s, how === 'failed' ? 'failed' : 'ended');
}

/* ---------- Ria's lines: the queue, and the lines the server has no recording of, spoken by this browser ---------- */
/* voice-human.js picks the most natural voice this browser has and speaks each line as one utterance. While a line
   is being said s.tts holds the handle, so lkTick counts her as speaking and the echo guard holds. */

/* the order of her lines: by the server's seq; a line without one (an older server) in the order it came */
function lkSeqOrder(a, b) { return a.seq != null && b.seq != null ? a.seq - b.seq : a.n - b.n; }
/* A ria.line: the caption for the echo guard, the language to listen in, and a place in the queue. A line that
   comes while the one before is still being said waits for it (the lines of one turn come together). */
function lkLineIn(s, m) {
  if (s.ended) return;
  /* her last lines, as shown, as sent to be spoken, and as this browser's voice says them ("AI" as एआई), for the
     echo guard */
  const forms = [m.text];
  if (typeof m.speak === 'string' && m.speak) forms.push(m.speak);
  if (typeof vhSpeechText === 'function') {
    const said = vhSpeechText(forms[forms.length - 1], typeof m.lang === 'string' ? m.lang : s.lang);
    if (said && forms.indexOf(said) < 0) forms.push(said);
  }
  forms.forEach(f => { if (lkWords(f).length) s.lines.push(f); });
  while (s.lines.length > LK_LINES_KEEP) s.lines.shift();
  const now = Date.now();
  s.lastRia = now; s.lastRiaStart = now;
  /* Ria speaks in the language the customer switched to: recognition listens in it from now on */
  if (typeof m.lang === 'string' && m.lang) lkFollowLang(s, m.lang);
  const item = {
    seq: typeof m.seq === 'number' && isFinite(m.seq) ? m.seq : null, n: ++s.vqN,
    key: typeof m.key === 'string' ? m.key : '', voiced: m.voiced !== false,
    /* Hinglish comes with its spoken form in Devanagari (m.speak), said by the Hindi voice; the caption stays Roman */
    text: m.text, speak: typeof m.speak === 'string' ? m.speak : '', lang: typeof m.lang === 'string' && m.lang ? m.lang : s.lang,
    ms: typeof m.ms === 'number' && m.ms > 0 ? m.ms : 0,
    /* how she says it (src/core/langs/tone.ts); vhSpeak takes the strongest of the lines said together */
    tone: typeof m.tone === 'string' ? m.tone : '',
    st: 'queued', headAt: 0, heardAt: 0, loudAt: 0,
  };
  /* the line being said or played stays first; the ones still waiting are kept in seq order */
  const live = s.vq.filter(x => x.st !== 'queued'), rest = s.vq.filter(x => x.st === 'queued');
  rest.push(item); rest.sort(lkSeqOrder);
  s.vq = live.concat(rest);
  /* the lines of one turn come a few ms apart: wait LK_GROUP_MS for the rest before starting, so they are said as
     one utterance (each new utterance costs an online voice its start-up time) */
  const groupMs = typeof LK.groupMs === 'number' ? LK.groupMs : LK_GROUP_MS;
  if (groupMs > 0 && !item.voiced && !s.vq.some(x => x.st === 'speaking' || x.st === 'playing')) {
    if (!s.vqWait) s.vqWait = setTimeout(() => { s.vqWait = 0; lkQueueRun(s, Date.now()); }, groupMs);
    return;
  }
  lkQueueRun(s, now);
}
/* A line with a recording at the head of the queue: over when her call audio sounded and is quiet again (or the
   server's `ms` has passed since it sounded). Her audio level when the page measures it, else LiveKit's own
   speaker detection. */
function lkRecordedOver(s, h, now) {
  const loud = s.an && s.an.rem ? s.level.rem > LK_LOUD : !!s.riaActive;
  if (loud) { if (!h.heardAt) h.heardAt = now; h.loudAt = now; }
  if (!h.heardAt) return now - h.headAt >= LK_REC_WAIT_MS;
  if (now - h.heardAt >= (h.ms ? h.ms + LK_REC_WAIT_MS : LK_REC_MAX_MS)) return true;
  /* a recording has pauses of its own between sentences: with its length known, only its end counts */
  if (h.ms) return now >= h.heardAt + h.ms - 100 && now - h.loudAt >= 100;
  return now - h.loudAt >= LK_REC_QUIET_MS;
}
/* Moves the queue on: a finished line goes, the next one this browser says starts at once (no pause), a line with
   a recording is waited for. Then the microphone: it opens once no line is left for this browser to say. */
function lkQueueRun(s, now) {
  if (s.ended || s.vqWait) return;
  if (s.vqBusy) { s.vqAgain = true; return; }
  s.vqBusy = true;
  try {
    do {
      s.vqAgain = false;
      while (s.vq.length) {
        const h = s.vq[0];
        if (h.st === 'done') { s.vq.shift(); continue; }
        if (h.voiced) {
          if (h.st === 'queued') { h.st = 'playing'; h.headAt = now; }
          if (!lkRecordedOver(s, h, now)) break;
          h.st = 'done'; s.vq.shift(); continue;
        }
        if (h.st === 'queued') {
          /* the browser lines waiting right after it, in the same language, go with it as one utterance */
          const more = [];
          for (let i = 1; i < s.vq.length; i++) {
            const n = s.vq[i];
            if (n.voiced || n.st !== 'queued' || (n.lang || 'en') !== (h.lang || 'en')) break;
            more.push(n);
          }
          lkSpeakItem(s, h, more);
        }
        if (h.st === 'speaking') break;
      }
    } while (s.vqAgain);
  } finally { s.vqBusy = false; }
  lkQueueGate(s, now);
}
/* the microphone opens (LK_UNMUTE_MS later) once no line is left for this browser to say */
function lkQueueGate(s, now) {
  if (s.gate.st !== 'held' || s.vq.some(x => !x.voiced && x.st !== 'done')) return;
  lkGateStep(s.gate, 'done', now, s.gate.key);
  lkGateTick(s, now);
}
/* stops everything she is saying or about to say. The call ended, or the person spoke over a line with a recording:
   the server is told the browser's lines are over ('done' with the key of the last one; the server takes every
   earlier line as over too). how 'stopped': the person interrupted her (lkBargeIn): 'stopped' with the key of the
   line she was on (the first of the lines said with it as one utterance; a line with a recording when she was
   playing one between two lines this browser says); the server drops the rest of her turn. */
function lkSpeakStop(s, how) {
  if (!s) return;
  if (s.vqWait) { clearTimeout(s.vqWait); s.vqWait = 0; }
  const h = s.tts; s.tts = null;
  const owed = s.vq.filter(x => !x.voiced && x.st !== 'done');
  const on = (s.ttsOpen && s.ttsItem) || s.vq.find(x => x.st !== 'done') || null;
  s.vq.forEach(x => { x.st = 'done'; }); s.vq = [];
  if (h && h.cancel) h.cancel();
  if (lkTtsApi()) vhStop();
  if (how === 'stopped' && on) {
    s.ttsOpen = false; s.ttsItem = null; s.lastRia = Date.now();
    lkVoiceSay(s, 'stopped', on.key);
  } else if (owed.length) {
    s.ttsOpen = false; s.ttsItem = null; s.lastRia = Date.now();
    lkVoiceSay(s, 'done', owed[owed.length - 1].key);
  }
  lkQueueGate(s, Date.now());
}
/* The person spoke (or typed) while this browser says her line, or in the moment after it while the microphone is
   still held: she stops at once (lkSpeakStop 'stopped'), the microphone sent to the call opens now (not
   LK_UNMUTE_MS later: the person is talking), and what follows is judged by its words only (her voice is gone, so
   the time after it no longer marks echo). */
function lkBargeIn(s) {
  if (!s || s.ended) return;
  const now = Date.now();
  if (s.tts || s.vq.some(x => x.st !== 'done')) lkSpeakStop(s, 'stopped');
  if (lkGateStep(s.gate, 'open', now) === 'unmute') lkMicOn(s, true);
  s.lastRia = now - LK_ECHO_MS; s.hold = 0;
}
/* tells the server where this browser is with her line (LK_VOICE_TOPIC, reliable): it waits for 'done' before it
   listens again. Sent even while reconnecting: a lost message only means the server waits for its own timeout. */
function lkVoiceSay(s, state, key) {
  /* not s.joined: her first line can come while the microphone is still being published */
  const room = s.room, lp = room && room.localParticipant;
  if (!lp) return;
  const body = { state, ...(key ? { key } : {}), at: Date.now() };
  try {
    const p = lp.publishData(new TextEncoder().encode(JSON.stringify(body)), { reliable: true, topic: LK_VOICE_TOPIC });
    if (p && p.catch) p.catch(() => { /* the server stops waiting by itself */ });
  } catch (e) { /* the server stops waiting by itself */ }
}
/* a line this browser said ended, failed or was stopped: 'done' with its key, once */
function lkItemDone(s, h) {
  if (h.st === 'done') return;
  h.st = 'done';
  if (s.ttsItem !== h) { vqFinishWith(s, h); return; }
  s.ttsItem = null;
  if (!s.ttsOpen) return;
  s.ttsOpen = false; s.lastRia = Date.now();
  vqFinishWith(s, h);
  lkVoiceSay(s, 'done', h.doneKey || h.key);
}
/* the lines that were said together with h are over too */
function vqFinishWith(s, h) { s.vq.forEach(x => { if (x.with === h) x.st = 'done'; }); }
/* the microphone sent to the call, and speech recognition, follow the gate */
function lkGateTick(s, now) {
  const act = lkGateStep(s.gate, 'tick', now);
  if (act === 'unmute') lkMicOn(s, true);
}
function lkMicOn(s, on) {
  if (s.mic) {
    try { const p = on ? s.mic.unmute() : s.mic.mute(); if (p && p.catch) p.catch(() => { /* the track is gone */ }); } catch (e) { /* the track is gone */ }
  }
  const l = s.bar && s.bar.querySelector('#lkMicL');
  if (l) l.textContent = on ? 'Your microphone' : lkName() + ' is speaking: speak to interrupt her';
  if (s.bar) s.bar.classList.toggle('is-held', !on);
  /* recognition is not paused (it hears an interruption); it is started if it is not running */
  if (on && !s.ended && s.joined && lkOffline()) lkListen(s);
}
/* her voice is in the room: she is speaking a line here (the microphone held), her call audio sounded a moment ago,
   or she stopped less than LK_ECHO_MS ago. Recognised words then count only when they would stop her. */
function lkNearVoice(s, now) { return s.gate.st !== 'open' || (s.hold || 0) > now || now - (s.lastRia || 0) < LK_ECHO_MS; }
/* Recognised words (a final result, or words sent early): what is the customer's goes to the server; when this
   browser is speaking her line, she stops first (lkBargeIn). An answer begun before her latest line started is
   judged by its words only (no echo can come before her voice). Returns whether words were sent. */
function lkHeard(s, text, began) {
  const before = !!began && began <= (s.lastRiaStart || 0);
  const part = lkCustomerPart(text, s.lines, !before && lkNearVoice(s, Date.now()));
  if (!part) {
    if (s.gate.st === 'open') lkLast(s, 'Not sent (it sounded like ' + lkName() + '\'s own voice): ' + text);
    return false;
  }
  if (s.gate.st !== 'open') lkBargeIn(s);
  return lkSend(s, { text: part, lang: s.lang, source: 'speech' });
}
/* Says one queued line in this browser: 'speaking' with its key, the microphone muted (it stays so until the
   queue has no line left for this browser), and 'done' when it ends. */
function lkSpeakItem(s, h, more) {
  const all = [h].concat(more || []);
  const words = all.map(x => displayText(String(x.text || '')).trim()).filter(Boolean).join(' ');
  const said = all.some(x => x.speak) ? all.map(x => displayText(String(x.speak || x.text || '')).trim()).filter(Boolean).join(' ') : '';
  const code = h.lang || 'en';
  h.st = 'speaking';
  /* lines said with it: 'speaking' goes with the first key, 'done' with the last (the server takes earlier ones as over) */
  (more || []).forEach(x => { x.st = 'speaking'; x.with = h; });
  h.doneKey = all[all.length - 1].key;
  s.ttsKey = h.key; s.ttsOpen = true; s.ttsItem = h;
  lkVoiceSay(s, 'speaking', h.key);
  if (lkGateStep(s.gate, 'speak', Date.now(), h.key) === 'mute') lkMicOn(s, false);
  const x = lkTtsApi() && words ? vhSpeak(said || words, code, {
    ...(said && said !== words ? { caption: words } : {}),
    tone: all.map(x => x.tone),
    onvoice: (v) => { if (!s.ended) lkVoiceUsed(s, code, v.voice, v.caption); },
    onend: (v) => {
      if (h.st !== 'speaking') return;
      if (s.tts === v) s.tts = null;
      lkItemDone(s, h);
      lkQueueRun(s, Date.now());
    },
  }) : null;
  if (x && !x.done && h.st === 'speaking') s.tts = x;
  /* nothing to say, or no voice in this browser: done at once, so the server does not wait */
  else lkItemDone(s, h);
}
/* which browser voice says her lines without a recording, and how to get a more natural one (offline only) */
function lkVoiceUsed(s, lang, voice, caption) {
  if (!lkOffline() || !s.bar) return;
  s.vh = s.vh || {};
  s.vh[lang] = { lang, name: voice ? voice.name : '', quality: voice ? vhQuality(voice) : 0, caption: !!caption };
  s.vhLast = lang;
  lkVoiceNote(s);
}
function lkVoiceNote(s) {
  if (!s.vh || !s.bar) return;
  let el = s.bar.querySelector('#lkVoice');
  if (!el) {
    el = lkEl('p', { class: 'lk-vh', id: 'lkVoice' });
    const note = s.bar.querySelector('#lkNote');
    s.bar.insertBefore(el, note || null);
  }
  const lang = s.vhLast, ranked = vhRank(vhVoices(), lang).slice(0, 8), own = vhChoice(lang);
  const pick = ranked.length > 1
    ? ' <label class="lk-vh-pick"><span>Voice for ' + esc(vhLangName(lang)) + '</span><select id="lkVoiceSel" data-lang="' + esc(lang) + '">' +
      '<option value="">Most natural available</option>' +
      ranked.map(r => '<option value="' + esc(r.voice.name) + '"' + (r.voice.name === own ? ' selected' : '') + '>' + esc(r.voice.name) + '</option>').join('') +
      '</select></label>'
    : '';
  const html = '<span>' + esc(vhNoteText(Object.keys(s.vh).map(k => s.vh[k]), vhIsEdge(), lkName())) + '</span>' + pick;
  /* drawn again only when it changes, so a list the person has open is not closed by her next line */
  if (el.dataset.html !== html) { el.innerHTML = html; el.dataset.html = html; }
}

/* ---------- the words, with SPEECH=offline ---------- */
function lkLast(s, words) { const last = s.say && s.say.querySelector('#lkLast'); if (last) last.textContent = words; }
function lkSend(s, msg) {
  if (s.ended) return false;
  if (!s.joined) { lkNote(s, 'Not connected yet. Wait until the call shows Listening.'); return false; }
  const text = String(msg.text || '').trim().slice(0, 300); if (!text) return false;
  const body = Object.assign({}, msg, { text });
  /* while the connection is being restored the words wait, and go as soon as it is back */
  if (s.reconnecting) {
    if (s.queue.length >= LK_QUEUE_MAX) { lkNote(s, 'Reconnecting. Wait until the call shows Listening, then say it again.'); return false; }
    s.queue.push(body);
    lkLast(s, 'Waiting for the connection: ' + text);
    return true;
  }
  /* words typed or said while this browser speaks her line: she stops ('stopped', before the words, so the server
     knows the words answer an interrupted turn); words said over a line with a recording (the microphone is open
     then): her lines still waiting are not said, as the server stops on barge-in */
  if (s.gate.st !== 'open') lkBargeIn(s);
  else if (s.vq.length) lkSpeakStop(s);
  lkPublish(s, body);
  return true;
}
function lkPublish(s, body) {
  s.room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(body)), { reliable: true, topic: LK_HEARD_TOPIC })
    .catch(() => lkNote(s, 'Your words could not be sent. Check the connection and try again.'));
  s.sent++;
  lkLast(s, (body.source === 'speech' ? 'Heard by this browser: ' : 'Sent: ') + body.text);
  lkHearSet(s, 'lkHearSent', 'Sent to ' + lkName() + ': ' + body.text);
}
function lkFlush(s) {
  const q = s.queue; s.queue = [];
  q.forEach(b => { if (!s.ended) lkPublish(s, b); });
}
/* nothing of these words is the customer's: her own line heard back (lkCustomerPart), or, while her voice is in the
   room, words too weak to stop her */
function lkEcho(s, text) { return !lkCustomerPart(text, s.lines, lkNearVoice(s, Date.now())); }
function lkSendTyped(s) {
  const inp = s.say && s.say.querySelector('#lkText'); if (!inp) return;
  if (!inp.value.trim()) { inp.focus(); return; }
  if (lkSend(s, { text: inp.value, source: 'typed' })) inp.value = '';
  inp.focus();
}
/* the locale recognition listens in for a language: the call's own, unless this browser refused it (lkSrErrorPlan) */
function lkSessLocale(s, lang) { const l = lkSrLocale(lang); return (s.srAlt && s.srAlt[l]) || l; }
/* a plain line under the call's state when recognition cannot hear; '' clears it */
function lkSrErr(s, words) { lkHearSet(s, 'lkHearErr', words); }
/* ---------- early finalize ---------- */
/* The recognisers of Chrome and Edge give their final result 0.8 to 1.5 seconds after the person stops. Words that
   have not changed for LK_EARLY_MS are sent then (lkEarlyFire); the utterance is remembered (s.srEarly: its
   recogniser, the result indexes it spanned, its words) so its final result, when it comes, is not sent again. */
function lkEarlyStop(s) {
  const st = s.srStable; if (!st) return;
  clearTimeout(st.timer); s.srStable = null;
}
/* result i of recogniser rec belongs to the utterance already sent early */
function lkEarlyHas(s, rec, i) {
  const e = s.srEarly;
  return !!e && e.rec === rec && i >= e.first && i < (e.hit ? e.first + 1 : e.end);
}
/* a final result that is the one of the utterance sent early: by its index, or by the same words. A final at its
   index that shares none of its words (a noise word, "हम्म", the recogniser put in that place, the real final then
   coming one index on) is not sent either, and does not count as its final: the one with its words, when it comes,
   is still known as already sent (else it would stop her as a barge-in and go to the server a second time). */
function lkEarlyDup(s, rec, i, t) {
  const e = s.srEarly;
  if (!e || e.rec !== rec) return false;
  const n = lkNorm(t);
  const mine = e.words.split(' ');
  const shared = n ? n.split(' ').filter(w => mine.includes(w)).length : 0;
  if (lkEarlyHas(s, rec, i)) { if (shared) e.hit = true; return true; }
  if (!e.hit && n && (n === e.words || shared >= Math.max(2, Math.ceil(mine.length * 0.6)))) { e.hit = true; return true; }
  return false;
}
/* the words not yet final (the results after the last final one): timed again whenever they change */
function lkEarlyWatch(s, rec, results) {
  let first = results.length;
  while (first > 0 && results[first - 1] && !results[first - 1].isFinal) first--;
  const parts = [];
  for (let i = first; i < results.length; i++) {
    const r = results[i]; const t = r && r[0] ? String(r[0].transcript || '').trim() : '';
    if (t) parts.push(t);
  }
  const text = parts.join(' '), norm = lkNorm(text), st = s.srStable;
  if (!norm || lkEarlyHas(s, rec, first)) { lkEarlyStop(s); return; }
  if (st && st.rec === rec && st.first === first && st.norm === norm) { st.end = results.length; return; }
  lkEarlyStop(s);
  s.srStable = { rec, first, end: results.length, text, norm, timer: setTimeout(() => lkEarlyFire(s, rec), LK_EARLY_MS) };
}
/* unchanged for LK_EARLY_MS: the customer's part of it is sent as their words (the same rule as a final result,
   lkHeard: her echo at the start taken off; while she speaks only words that stop her) */
function lkEarlyFire(s, rec) {
  const st = s.srStable;
  if (!st || st.rec !== rec) return;
  s.srStable = null;
  if (s.ended || s.sr !== rec) return;
  const began = s.srSpeechAt || Date.now();
  const before = began <= (s.lastRiaStart || 0);
  if (!lkCustomerPart(st.text, s.lines, !before && lkNearVoice(s, Date.now()))) return;
  s.srEarly = { rec, first: st.first, end: st.end, words: st.norm, hit: false };
  s.srSpeechAt = 0;
  lkHearSet(s, 'lkHearNow', '');
  lkHeard(s, st.text, began);
}
/* Recognition runs for the whole call, in the call's language; it stops by itself after a silence or an error,
   so it is started again each time until the call ends. It keeps running while this browser speaks her line: words
   that are the customer's (lkBargeWords, her echo taken off) stop her at once, already from the words not yet final.
   Interim results show as "Hearing: ..." while the person speaks; final results are sent (lkHeard), and words that
   stay the same for LK_EARLY_MS before that (early finalize, above). */
function lkListen(s) {
  const SR = lkSpeechApi();
  if (!SR || !s.mic || s.ended || s.srBlocked || s.sr) return;
  let rec;
  try { rec = new SR(); } catch (e) { s.srBlocked = 'failing'; lkSrErr(s, 'Speech recognition could not start in this browser. Type your answer below.'); return; }
  rec.continuous = true; rec.interimResults = true; rec.maxAlternatives = 1;
  rec.lang = lkSessLocale(s, s.lang); s.srLocale = rec.lang;
  s.srAt = Date.now(); s.srHeard = false;
  rec.onresult = ev => {
    if (s.sr !== rec) return;
    s.srFails = 0; s.srQuick = 0; s.srHeard = true; s.srNoSpeech = 0;
    /* it hears again: the error line goes (a note that it listens in another language stays) */
    if (!s.srErrKeep) lkSrErr(s, '');
    /* interim: the words not yet final; fresh: those of them not part of an utterance already sent early */
    let interim = '', fresh = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const t = r && r[0] ? String(r[0].transcript || '').trim() : '';
      if (!t) continue;
      if (!r.isFinal) {
        interim += (interim ? ' ' : '') + t;
        if (!lkEarlyHas(s, rec, i)) { fresh += (fresh ? ' ' : '') + t; if (!s.srSpeechAt) s.srSpeechAt = Date.now(); }
        continue;
      }
      /* the final result of an utterance already sent early */
      if (lkEarlyDup(s, rec, i, t)) continue;
      const began = s.srSpeechAt || Date.now(); s.srSpeechAt = 0;
      lkHeard(s, t, began);
    }
    /* the customer talks over her line: she stops now, at their first words; the words go when they are final (or
       unchanged for LK_EARLY_MS) */
    if (fresh && s.gate.st !== 'open' && lkCustomerPart(fresh, s.lines, s.srSpeechAt > (s.lastRiaStart || 0))) lkBargeIn(s);
    const show = interim ? lkCustomerPart(interim, s.lines, lkNearVoice(s, Date.now())) : '';
    lkHearSet(s, 'lkHearNow', show ? 'Hearing: ' + show : '');
    lkEarlyWatch(s, rec, ev.results);
  };
  rec.onerror = ev => {
    if (s.sr !== rec) return;
    const err = ev.error;
    /* stopped by this page (the language changed, the call ended) */
    if (s.ended) return;
    const plan = lkSrErrorPlan(err, { locale: rec.lang, lang: langName(s.lang), edge: vhIsEdge(), fails: s.srFails, noSpeech: s.srNoSpeech });
    if (plan.count === 'fail') s.srFails++;
    if (plan.count === 'nospeech') s.srNoSpeech++;
    if (plan.locale) s.srAlt[rec.lang] = plan.locale;
    if (plan.stop) s.srBlocked = err === 'language-not-supported' ? 'lang:' + rec.lang : err === 'not-allowed' || err === 'service-not-allowed' ? 'blocked' : 'failing';
    if (plan.words) { lkSrErr(s, plan.words); s.srErrKeep = !!plan.locale; }
  };
  rec.onend = () => {
    /* a recogniser stopped earlier, ending after a newer one started: nothing to do */
    if (s.sr !== rec) return;
    s.sr = null;
    lkEarlyStop(s);
    lkHearSet(s, 'lkHearNow', '');
    if (s.ended || s.srBlocked) return;
    /* ending at once, having heard nothing, again and again: a loop (Edge's speech service failing) */
    if (!s.srHeard && Date.now() - s.srAt < LK_SR_QUICK_MS) {
      s.srQuick++;
      if (s.srQuick >= LK_SR_QUICK_MAX) {
        s.srBlocked = 'failing';
        lkSrErr(s, 'Speech recognition keeps stopping as soon as it starts' + (vhIsEdge() ? ' (Microsoft Edge\'s speech service may be failing; Google Chrome can recognise speech for this page)' : '') + '. Type your answer below.');
        return;
      }
    } else s.srQuick = 0;
    setTimeout(() => lkListen(s), s.srFails > 2 || s.srQuick > 1 ? 3000 : 250);
  };
  /* "recognition has already started" (Edge) or any other refusal: tried again shortly */
  try { rec.start(); s.sr = rec; } catch (e) { s.sr = null; setTimeout(() => lkListen(s), 1000); }
}

/* ---------- the server's call events ---------- */
const lkCallEventBase = liveCallEvent;
liveCallEvent = function (e) {
  lkCallEventBase(e);
  const s = LK.s; if (!s || !e || e.callId !== s.callId) return;
  if (e.event === 'ended') { lkEnd(s); return; }
  /* the customer switched language (the call's 'state' language event): recognition follows */
  const c = LC.calls[s.callId];
  if (c && c.lang) lkFollowLang(s, c.lang);
};
/* Recognition in the call's new language, at once: the running recogniser is aborted and a new one starts in the new
   locale in the same moment (waiting for its end could take a second, and the customer's first words in the new
   language, said over her "Sure, let's continue in English", would be written in the old one: English in
   Devanagari). Hindi and Hinglish share hi-IN, so a switch between them needs no restart. A language the browser
   could not recognise before may work in the new one, so that note is cleared. */
function lkFollowLang(s, lang) {
  if (!s || s.ended || !lang || lang === s.lang) return;
  s.lang = lang;
  if (s.sr) {
    if (s.srLocale === lkSessLocale(s, lang)) return;
    const old = s.sr; s.sr = null;
    lkEarlyStop(s); s.srSpeechAt = 0; s.srEarly = null;
    try { old.abort(); } catch (err) { /* already ended */ }
    lkListen(s);
  } else if (s.srBlocked.indexOf('lang:') === 0 && s.srBlocked !== 'lang:' + lkSessLocale(s, lang)) {
    s.srBlocked = ''; lkSrErr(s, ''); if (s.joined && lkOffline()) lkListen(s);
  }
}

/* ---------- drawing: the call stage keeps its own drawing; this adds the browser call to it ---------- */
/* the rail: in demo mode with browser calls, calls are real calls taken in this browser, not simulated ones */
const lkConnChipBase = renderConnChip;
renderConnChip = function () {
  lkConnChipBase.apply(this, arguments);
  const c = $('#connChip'); if (!c || !lkBrowser() || !S || !S.demo) return;
  const t = c.querySelector('span:last-child'); if (t) t.textContent = 'Demo mode: calls are taken in this browser and no message is sent';
};
/* the calling-hours chip: outside the hours, demo calls in this browser still start (they dial nobody) */
const lkWindowChipBase = renderWindowChip;
renderWindowChip = function () {
  lkWindowChipBase.apply(this, arguments);
  const el = $('#windowChip'); if (!el || !lkBrowser() || !S || !S.demo || inCallingWindow()) return;
  const t = el.querySelector('span:last-child'); if (t) t.textContent = 'Calling hours ' + windowLabel() + ', closed now. Demo calls in this browser still start: they dial nobody';
};
const lcIdleBase = lcIdle;
lcIdle = function (p, lang) {
  if (!lkBrowser()) return lcIdleBase(p, lang);
  const n = CONFIG.agentVoiceName;
  return '<div class="cl-idle"><p class="cl-idle-h">How a call in this browser runs</p>' +
    '<ol class="cl-steps">' +
      '<li><span class="fig">1</span><span><b>Press Start AI call in this browser.</b> Allow the microphone when your browser asks. Nobody is dialled: you answer as ' + esc(p.first || 'the customer') + '. ' + esc(n) + ' opens in ' + esc(langName(lang)) + '.</span></li>' +
      '<li><span class="fig">2</span><span><b>Talk to ' + esc(n) + '.</b> Her voice plays here, and what she says and what she heard show here as the call goes on.' + (lkOffline() ? ' Your browser recognises your words, or you type them.' : '') + '</span></li>' +
      '<li><span class="fig">3</span><span><b>See the result here</b> when the call ends: the outcome, the next action and who owns it.</span></li>' +
    '</ol></div>';
};
const lcPaintBase = lcPaint;
lcPaint = function () {
  const a = document.activeElement;
  const keep = a && a.closest && a.closest('#lkBar, #lkSay') ? { id: a.id, sel: typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null } : null;
  lcPaintBase.apply(this, arguments);
  lkMount(keep);
};
function lkMount(keep) {
  if (!lkBrowser()) return;
  const b = $('#btnStart');
  if (b) {
    b.id = 'lkStart'; b.textContent = 'Start AI call in this browser';
    if (LK.s && !LK.s.ended) b.disabled = true;
  }
  const cs = $('#cstatus'); if (cs && cs.textContent === 'Dialling') cs.textContent = 'Connecting';
  const env = $('#view-call .cl-env');
  if (env) {
    /* a demo server with browser calls also reports itself as simulated; on this stage nothing is simulated */
    env.querySelectorAll('span').forEach(x => { if (/^Simulated\b/.test(x.textContent)) x.remove(); });
    env.appendChild(lkEl('span', {}, 'Nobody is dialled: calls are taken in this browser'));
    /* which agent the call on the stage runs with, for a test call from the builder (or the one about to start) */
    const shown = LC.sel && LC.calls[LC.sel] ? LC.calls[LC.sel].agentLabel : '';
    const pending = !(LK.s && !LK.s.ended) && lkAgentPick();
    const label = shown || (pending ? pending.label : '');
    if (label) env.appendChild(lkEl('span', { class: 'lk-agent' }, 'Testing: ' + esc(label)));
  }
  const play = $('#view-call .cl-f-play'); if (play) play.remove();
  const s = LK.s;
  if (!s || LC.sel !== s.callId) return;
  const sum = $('#sumBox'), tray = $('#clTray');
  if (sum && sum.parentNode) sum.parentNode.insertBefore(s.bar, sum);
  if (s.say && tray && tray.parentNode && !s.ended) tray.parentNode.insertBefore(s.say, tray);
  if (keep && keep.id) {
    const el = document.getElementById(keep.id);
    if (el && document.activeElement !== el) { try { el.focus({ preventScroll: true }); if (keep.sel && el.setSelectionRange) el.setSelectionRange(keep.sel[0], keep.sel[1]); } catch (e) { /* not focusable now */ } }
  }
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button'); if (!t || t.disabled) return;
  if (t.id === 'lkStart') { if (S) lcStart(lcPolicyPick(), t, 'call'); return; }
  const s = LK.s; if (!s) return;
  if (t.id === 'lkHangup') { const early = !s.joined; lkEnd(s); if (early) lkStopServer(s); return; }
  if (t.id === 'lkPlay') { if (s.room) s.room.startAudio().then(() => lkPlayable(s), () => lkPlayable(s)); return; }
  if (t.id === 'lkSend') { lkSendTyped(s); return; }
  if (t.dataset.lkq) { lkSend(s, { text: t.dataset.lkq, source: 'typed' }); return; }
});
/* the person's own choice of browser voice: kept in this browser, used from Ria's next line */
document.addEventListener('change', e => {
  const t = e.target; if (!t || t.id !== 'lkVoiceSel') return;
  const lang = t.dataset.lang; vhSetChoice(lang, t.value);
  /* Hindi and Hinglish share one voice: the choice applies to both */
  const s = LK.s; if (!s || !s.vh) return;
  Object.keys(s.vh).filter(k => vhVoiceLang(k) === vhVoiceLang(lang)).forEach(k => {
    const own = vhPickVoice(k), v = own || vhFallbackVoice(k);
    s.vh[k] = { lang: k, name: v ? v.name : '', quality: v ? vhQuality(v) : 0, caption: !own && !!v };
  });
  lkVoiceNote(s);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && e.target && e.target.id === 'lkText' && LK.s) { e.preventDefault(); lkSendTyped(LK.s); }
});
/* leaving the page hangs up, so the call does not wait for a browser that is gone */
window.addEventListener('pagehide', () => { if (LK.s) lkEnd(LK.s); });
