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

   The names below are the same as in src/voice/livekit/contracts.ts.
   ===================================================================== */
const LK_HEARD_TOPIC = 'ria.heard';
const LK_LINE_TOPIC = 'ria.line';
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
/* speech recognition is started again after it stops; after this many failures in a row it is left off */
const LK_SR_MAX_FAILS = 6;
/* words said or typed while the connection is being restored wait for it, up to this many */
const LK_QUEUE_MAX = 10;
/* Things a customer often says, for a quick test without speaking. Sent as typed words, so the server
   understands them exactly as it would understand speech. */
const LK_QUICK = ['Yes, this is me', 'Yes, please renew it', 'The price is too high', 'Call me later', 'I have already renewed', 'I want to talk to a person'];
/* LK.settings: undefined until asked, null when calls on this server do not go over LiveKit. LK.s: the call
   taken in this browser (one at a time). */
const LK = { settings: undefined, loading: null, s: null, starting: false, ctx: null };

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
    try { mic = await LivekitClient.createLocalAudioTrack({ echoCancellation: true, noiseSuppression: true, autoGainControl: true }); }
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
    joined: false, reconnecting: false, queue: [], lastRia: 0, lines: [] };
  /* Ria's voice: one audio element outside the screens, so a re-drawn screen never cuts her off */
  let audio = $('#lkAudio');
  if (!audio) { audio = lkEl('audio', { id: 'lkAudio', autoplay: true, hidden: true }); document.body.appendChild(audio); }
  s.audio = audio;
  s.bar = lkEl('div', { class: 'lk-bar', id: 'lkBar' },
    '<span class="lk-state" id="lkState" role="status" aria-live="polite" data-state="connecting">Connecting</span>' +
    '<span class="lk-mic"' + (mic ? '' : ' hidden') + '><span class="lk-mic-l">Your microphone</span><span class="lk-meter" id="lkMic" aria-hidden="true"><i></i></span></span>' +
    '<button type="button" class="btn btn-sm" id="lkPlay" hidden>Play ' + esc(name) + '\'s voice</button>' +
    '<button type="button" class="btn btn-sm lk-hang" id="lkHangup">Hang up</button>' +
    '<p class="lk-note" id="lkNote" role="alert"' + (micErr ? '' : ' hidden') + '>' + (micErr ? esc(micErr) : '') + '</p>');
  if (offline) {
    const how = !mic ? 'Your words are not heard while the microphone is blocked. Type them and press Send.'
      : sr ? 'This browser recognises what you say and sends the words to ' + name + ' (Chrome uses Google\'s speech service for this). You can also type them.'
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
    s.lines.push(m.text); if (s.lines.length > 3) s.lines.shift(); s.lastRia = Date.now();
    /* Ria speaks in the language the customer switched to: recognition listens in it from now on */
    if (typeof m.lang === 'string' && m.lang) lkFollowLang(s, m.lang);
    /* a new line ends whatever the browser was still saying of the one before */
    lkSpeakStop(s);
    /* Hinglish comes with its spoken form in Devanagari (m.speak), said by the Hindi voice; the caption stays Roman */
    if (m.voiced === false) lkSpeak(s, m.text, typeof m.lang === 'string' ? m.lang : s.lang, typeof m.speak === 'string' ? m.speak : '');
  });
  try {
    await room.connect(join.url, join.token, { autoSubscribe: true });
    if (s.ended) { room.disconnect(); return; }
    if (s.mic) { await room.localParticipant.publishTrack(s.mic, { source: L.Track.Source.Microphone }); lkAnalyse(s, 'mic', s.mic.mediaStreamTrack); }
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
  if (s.level.rem > 0.02 || s.riaActive || s.tts) { s.hold = now + 250; s.lastRia = now; }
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

/* ---------- Ria's lines the server has no recording of, spoken by this browser ---------- */
/* voice-human.js picks the most natural voice this browser has and speaks the line a sentence at a time. While
   any of it is still to be said (the pauses between sentences included) s.tts holds the handle, so lkTick counts
   her as speaking and the echo guard holds. */
function lkSpeakStop(s) {
  const h = s ? s.tts : null;
  if (s) s.tts = null;
  if (h && h.cancel) h.cancel();
  if (!lkTtsApi()) return;
  vhStop();
}
function lkSpeak(s, text, lang, speak) {
  if (!lkTtsApi() || s.ended) return;
  const words = displayText(String(text || '')).trim(); if (!words) return;
  const said = displayText(String(speak || '')).trim();
  const code = lang || 'en';
  const h = vhSpeak(said || words, code, {
    ...(said && said !== words ? { caption: words } : {}),
    onvoice: (x) => { if (!s.ended) lkVoiceUsed(s, code, x.voice, x.caption); },
    onend: (x) => { if (s.tts === x) { s.tts = null; s.lastRia = Date.now(); } },
  });
  if (h && !h.done) s.tts = h;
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
  lkPublish(s, body);
  return true;
}
function lkPublish(s, body) {
  s.room.localParticipant.publishData(new TextEncoder().encode(JSON.stringify(body)), { reliable: true, topic: LK_HEARD_TOPIC })
    .catch(() => lkNote(s, 'Your words could not be sent. Check the connection and try again.'));
  s.sent++;
  lkLast(s, (body.source === 'speech' ? 'Heard by this browser: ' : 'Sent: ') + body.text);
}
function lkFlush(s) {
  const q = s.queue; s.queue = [];
  q.forEach(b => { if (!s.ended) lkPublish(s, b); });
}
/* her own line heard back: the same words as a recent caption, or three or more words found inside one */
function lkNorm(t) { return String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
function lkEcho(s, text) {
  if (Date.now() - s.lastRia < LK_ECHO_MS || (s.hold || 0) > Date.now()) return true;
  const t = lkNorm(text); if (!t) return true;
  return s.lines.some(l => { const n = lkNorm(l); return n === t || (t.split(' ').length >= 3 && n.indexOf(t) >= 0); });
}
function lkSendTyped(s) {
  const inp = s.say && s.say.querySelector('#lkText'); if (!inp) return;
  if (!inp.value.trim()) { inp.focus(); return; }
  if (lkSend(s, { text: inp.value, source: 'typed' })) inp.value = '';
  inp.focus();
}
/* Recognition runs for the whole call, in the call's language; it stops by itself after a silence or an error,
   so it is started again each time until the call ends. */
function lkListen(s) {
  const SR = lkSpeechApi();
  if (!SR || !s.mic || s.ended || s.srBlocked || s.sr) return;
  const rec = new SR();
  rec.continuous = true; rec.interimResults = false; rec.maxAlternatives = 1;
  rec.lang = lkSrLocale(s.lang); s.srLocale = rec.lang;
  rec.onresult = ev => {
    s.srFails = 0;
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      const t = r.isFinal && r[0] ? String(r[0].transcript || '').trim() : '';
      if (!t) continue;
      if (lkEcho(s, t)) { lkLast(s, 'Not sent (it sounded like ' + lkName() + '\'s own voice): ' + t); continue; }
      lkSend(s, { text: t, lang: s.lang, source: 'speech' });
    }
  };
  rec.onerror = ev => {
    const err = ev.error;
    if (err === 'no-speech' || err === 'aborted') return;
    if (err === 'not-allowed' || err === 'service-not-allowed') {
      s.srBlocked = 'blocked'; lkNote(s, 'Speech recognition is not allowed in this browser. Type what you would say below.');
    } else if (err === 'language-not-supported') {
      s.srBlocked = 'lang:' + s.lang; lkNote(s, 'This browser cannot recognise ' + langName(s.lang) + ' speech. Type what you would say below.');
    } else {
      s.srFails++;
      if (s.srFails >= LK_SR_MAX_FAILS) { s.srBlocked = 'failing'; lkNote(s, 'Speech recognition stopped after failing ' + s.srFails + ' times in a row (' + err + '). Type what you would say below.'); }
      else if (s.srFails === 3) lkNote(s, 'Speech recognition keeps failing in this browser (' + err + '). Type what you would say below; it keeps trying.');
    }
  };
  rec.onend = () => { if (s.sr === rec) s.sr = null; if (!s.ended && !s.srBlocked) setTimeout(() => lkListen(s), s.srFails > 2 ? 3000 : 250); };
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
/* Recognition in the call's new language: the running recognizer is stopped and starts again (its onend) in the new
   locale. Hindi and Hinglish share hi-IN, so a switch between them needs no restart. A language the browser
   could not recognise before may work in the new one, so that note is cleared. */
function lkFollowLang(s, lang) {
  if (!s || s.ended || !lang || lang === s.lang) return;
  s.lang = lang;
  const locale = lkSrLocale(lang);
  if (s.sr) {
    if (s.srLocale === locale) return;
    try { s.sr.stop(); } catch (err) { /* restarts on end */ }
  } else if (s.srBlocked.indexOf('lang:') === 0) {
    s.srBlocked = ''; lkNote(s, ''); if (s.joined && lkOffline()) lkListen(s);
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
