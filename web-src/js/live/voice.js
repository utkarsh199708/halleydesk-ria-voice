/* =====================================================================
   Recorded voice on the Live call screen (simulator only). The voice pack
   (voice/index.json and one recording per line, made by tools/voice-pack.mjs)
   holds Ria's lines for the sample customers. When a simulated call is on
   screen, each line she says is played from its recording, one after another.
   A line is found by its exact words, so a recording is never played for a
   line it was not made from; a line without one is shown as text only.
   On a real call the voice is on the phone line, not in this page.
   ===================================================================== */
const RV = (function () {
  const st = { langs: null, loading: null, q: [], cur: null, audio: null, blocked: false, on: true, played: 0, missed: 0 };
  try { st.on = localStorage.getItem('hd.sound') !== 'off'; } catch (e) { /* storage refused: sound stays on for this visit */ }

  function repaint() { try { if (S && S.ui.tab === 'call') lcPaint(); } catch (e) { /* the screen is not up yet */ } }
  function load() {
    if (st.langs || st.loading) return st.loading || Promise.resolve();
    st.loading = fetch('voice/index.json', { credentials: 'same-origin' })
      .then(r => (r.ok ? r.json() : Promise.reject(new Error('no voice pack'))))
      .then(j => { st.langs = (j && j.langs) || {}; })
      .catch(() => { st.langs = {}; })
      .then(() => { st.loading = null; repaint(); });
    return st.loading;
  }
  function canPlay(mime) { try { const a = document.createElement('audio'); return !!(a.canPlayType && a.canPlayType(mime)); } catch (e) { return false; } }
  function sim() { return !!(S && S.live && S.live.simulator); }
  /* this server has recordings (in any language) and this browser can play them */
  function available() { return sim() && !!st.langs && Object.keys(st.langs).some(has); }
  function has(lang) { const l = st.langs && st.langs[lang]; return !!(l && l.clips && canPlay(l.mime || 'audio/ogg')); }
  function clip(text, lang) { return has(lang) ? st.langs[lang].clips[text] || null : null; }

  function callOf(id) { return (typeof LC !== 'undefined' && LC.calls[id]) || null; }
  function finishCurrent() { const c = st.cur; if (c) c.finish(false); }
  /* stop what is playing and drop what is waiting (the customer spoke over her, the call was stopped, another call was opened) */
  function stop() { st.q.length = 0; finishCurrent(); }
  function unblockOnce() {
    const go = () => { document.removeEventListener('pointerdown', go, true); document.removeEventListener('keydown', go, true); st.blocked = false; repaint(); };
    document.addEventListener('pointerdown', go, true); document.addEventListener('keydown', go, true);
  }
  function pump() {
    if (st.cur || !st.q.length) return;
    const it = st.q.shift();
    const a = st.audio || (st.audio = new Audio());
    dvApplySpeaker();
    a.preload = 'auto';
    let done = false, timer = 0;
    const finish = next => {
      if (done) return; done = true; clearTimeout(timer);
      a.onended = a.onerror = null; try { a.pause(); } catch (e) { /* already stopped */ }
      st.cur = null;
      const c = callOf(it.callId); if (c) c.speakUntil = Date.now();
      if (next !== false) pump();
    };
    st.cur = { it, finish };
    a.onended = () => finish(true); a.onerror = () => { st.missed++; finish(true); };
    a.src = 'voice/' + encodeURIComponent(it.lang) + '/' + encodeURIComponent(it.file);
    timer = setTimeout(() => finish(true), it.ms + 4000); // a recording that never reports its end does not hold up the next line
    const c = callOf(it.callId); if (c) c.speakUntil = Date.now() + it.ms;
    let pr; try { pr = a.play(); } catch (e) { pr = Promise.reject(e); }
    if (pr && pr.then) pr.then(() => { st.played++; }, err => {
      if (err && err.name === 'NotAllowedError') { st.blocked = true; st.q.length = 0; unblockOnce(); finish(false); repaint(); }
      else if (!done) { st.missed++; finish(true); }
    });
  }
  /* Queue the lines of this call that have not been voiced yet. Lines that arrive while the call is not the one
     on screen, or while sound is off, are counted as voiced: nothing is replayed late. */
  function sync(c) {
    if (!c || !sim()) return;
    if (!st.langs) { load().then(() => sync(c)); return; }
    const agent = c.lines.filter(l => l.who === 'agent');
    if (c.voiced === undefined) c.voiced = c.fromState ? agent.length : 0;
    const fresh = agent.slice(c.voiced); c.voiced = agent.length;
    if (!fresh.length || !st.on || st.blocked || S.ui.tab !== 'call' || LC.sel !== c.id) return;
    fresh.forEach(l => {
      const k = clip(l.text, l.lang || c.lang);
      if (k) st.q.push({ callId: c.id, lang: l.lang || c.lang, file: k[0], ms: k[1] }); else st.missed++;
    });
    pump();
  }
  function setOn(v) { st.on = !!v; try { localStorage.setItem('hd.sound', st.on ? 'on' : 'off'); } catch (e) { /* not kept between visits */ } if (!st.on) stop(); }
  /* the switch on the Live call screen, with what the person should know about this language.
     RR-226: when this browser cannot play the recordings at all, it says so plainly instead of
     hiding the switch — the call still shows as text. */
  function toggleHtml(lang) {
    if (!available()) {
      if (!sim() || !st.langs || !Object.keys(st.langs).length) return '';
      return '<div class="cl-field cl-f-sound"><span class="cl-sound-note">This browser cannot play ' + esc(CONFIG.agentVoiceName) + '\u2019s voice, so this call shows as text.</span></div>';
    }
    const name = CONFIG.agentVoiceName;
    const note = st.blocked ? 'Your browser is holding the sound back. Click anywhere to let it play.'
      : lang && !has(lang) ? 'No recording in ' + langName(lang) + ': that call plays as text.' : '';
    return '<div class="cl-field cl-f-sound"><label class="lv-toggle"><input type="checkbox" id="clSound"' + (st.on ? ' checked' : '') + '> Play ' + esc(name) + '\'s voice</label>' +
      (note && st.on ? '<span class="cl-sound-note">' + esc(note) + '</span>' : '') + '</div>';
  }
  /* ---------- RR-228 microphone and speaker picker; RR-230 capture settings ----------
     The browser's own audio I/O. The speaker choice applies to the voice element at once
     through setSinkId; the microphone choice is kept for capture and verified by the
     microphone check below. Choices live in this browser only. */
  const DV = { mic: null, spk: null, list: null, loading: null, note: '', check: '', watching: false, sinks: [] };
  try {
    DV.mic = localStorage.getItem('hd.mic') || null;
    DV.spk = localStorage.getItem('hd.spk') || null;
  } catch (e) { /* choices are not kept on this browser */ }
  function dvSupported() { try { return !!(navigator.mediaDevices && navigator.mediaDevices.enumerateDevices); } catch (e) { return false; } }
  function dvRemember() {
    try {
      if (DV.mic) localStorage.setItem('hd.mic', DV.mic); else localStorage.removeItem('hd.mic');
      if (DV.spk) localStorage.setItem('hd.spk', DV.spk); else localStorage.removeItem('hd.spk');
    } catch (e) { /* choices are not kept on this browser */ }
  }
  function dvList() {
    if (!dvSupported()) return Promise.resolve([]);
    if (DV.list) return Promise.resolve(DV.list);
    if (!DV.loading) DV.loading = navigator.mediaDevices.enumerateDevices().then(ds => {
      DV.list = (ds || []).filter(d => d.deviceId).map((d, i) => ({
        id: d.deviceId,
        kind: d.kind,
        label: d.label || (d.kind === 'audioinput' ? 'Microphone ' + (i + 1) : d.kind === 'audiooutput' ? 'Speaker ' + (i + 1) : 'Device ' + (i + 1)),
      }));
      DV.loading = null;
      // an unplugged choice falls back to the default instead of pointing at nothing. With no ids at all
      // the browser is only hiding the devices, so the saved choices are kept
      if (!DV.list.length) return DV.list;
      if (DV.mic && !DV.list.some(d => d.kind === 'audioinput' && d.id === DV.mic)) { DV.mic = null; DV.note = 'The chosen microphone was unplugged, so the default is used.'; }
      if (DV.spk && !DV.list.some(d => d.kind === 'audiooutput' && d.id === DV.spk)) { DV.spk = null; DV.note = 'The chosen speaker was unplugged, so the default is used.'; dvApplySpeaker(); }
      dvRemember();
      return DV.list;
    }).catch(() => { DV.loading = null; DV.list = []; return DV.list; });
    return DV.loading;
  }
  function dvWatch() {
    if (DV.watching || !dvSupported()) return;
    DV.watching = true;
    try {
      navigator.mediaDevices.addEventListener('devicechange', () => { DV.list = null; DV.loading = null; DV.note = ''; void dvList().then(() => repaint()); });
    } catch (e) { /* this browser never tells: the list stays as it is */ }
  }
  /* the chosen speaker on the voice element and on those of a call taken in this browser (useSpeaker); a browser
     without setSinkId keeps its default */
  function dvApplySpeaker() {
    for (const a of [st.audio].concat(DV.sinks)) {
      if (!a || typeof a.setSinkId !== 'function') continue;
      try {
        const p = a.setSinkId(DV.spk || '');
        if (p && p.catch) p.catch(() => { DV.note = 'This browser would not switch the speaker, so the default is used.'; repaint(); });
      } catch (e) { DV.note = 'This browser would not switch the speaker, so the default is used.'; }
    }
  }
  /* A call taken in this browser over LiveKit (livekit.js) plays her voice through its own element and opens the
     microphone itself: it takes the choices made here. The microphone is read when the call starts. */
  function useSpeaker(el) { if (el && DV.sinks.indexOf(el) < 0) DV.sinks.push(el); dvApplySpeaker(); }
  function chosenMic() { return DV.mic; }
  /* RR-230: the capture this page asks for — echo cancelled, noise suppressed, gain
     controlled, one channel. The check below reports which of these the browser applied. */
  function captureConstraints(deviceId) {
    const audio = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };
    if (deviceId) audio.deviceId = { exact: deviceId };
    return { audio };
  }
  /* Microphone check: captures a moment with those settings, reports which the browser
     applied, then lets the microphone go at once. */
  async function probeMic(deviceId) {
    const stream = await navigator.mediaDevices.getUserMedia(captureConstraints(deviceId || DV.mic || undefined));
    try {
      const track = stream.getAudioTracks()[0];
      const s = track ? track.getSettings() : {};
      return { ok: true, applied: { echoCancellation: !!s.echoCancellation, noiseSuppression: !!s.noiseSuppression, autoGainControl: !!s.autoGainControl } };
    } finally {
      for (const t of stream.getTracks()) { try { t.stop(); } catch (e) { /* already stopped */ } }
    }
  }
  function dvOptions(devs, current) {
    return '<option value="">Default</option>' + devs.map(d =>
      '<option value="' + esc(d.id) + '"' + (d.id && d.id === current ? ' selected' : '') + '>' + esc(d.label) + '</option>').join('');
  }
  /* the picker in the Live call set-up row; the names appear once this page may use the
     microphone (press Check microphone), until then only Default is listed */
  function devicesHtml() {
    if (!dvSupported()) return '';
    dvWatch();
    const list = DV.list || [];
    const ins = list.filter(d => d.kind === 'audioinput'), outs = list.filter(d => d.kind === 'audiooutput');
    if (!DV.list && !DV.loading) { void dvList().then(() => repaint()); }
    return '<div class="cl-field cl-dev" id="clDev"><span class="cl-lbl" id="clDevLbl">Microphone and speaker</span>' +
      '<div class="cl-dev"><div class="cl-field"><label for="dvMic">Microphone</label><select id="dvMic">' + dvOptions(ins, DV.mic) + '</select></div>' +
      '<div class="cl-field"><label for="dvSpk">Speaker</label><select id="dvSpk">' + dvOptions(outs, DV.spk) + '</select></div>' +
      '<button type="button" class="btn btn-sm" data-dvtest>Check microphone</button></div>' +
      (DV.check ? '<span class="cl-dev-ok">' + esc(DV.check) + '</span>' : '') +
      (DV.note ? '<span class="cl-dev-note">' + esc(DV.note) + '</span>' :
        !list.length ? '<span class="cl-dev-note">Microphone and speaker names appear after this page may use the microphone (press Check microphone).</span>' : '') +
      '</div>';
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('change', e => {
      const t = e.target || {};
      if (t.id === 'dvMic' || t.id === 'dvSpk') {
        if (t.id === 'dvMic') DV.mic = t.value || null; else DV.spk = t.value || null;
        DV.note = '';
        dvRemember();
        if (t.id === 'dvSpk') dvApplySpeaker();
        repaint();
      }
    });
    document.addEventListener('click', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-dvtest]') : null;
      if (!t) return;
      t.disabled = true; DV.check = ''; DV.note = '';
      probeMic().then(
        r => {
          const got = Object.keys(r.applied).filter(k => r.applied[k]);
          DV.check = got.length === 3 ? 'Microphone works: echo cancellation, noise suppression and auto gain are on.'
            : got.length ? 'Microphone works. On: ' + got.join(', ') + '. The rest fell back to this browser\u2019s default.'
            : 'Microphone works, but this browser applied none of the capture settings.';
        },
        err => {
          if (DV.mic && err && err.name === 'OverconstrainedError') {
            DV.mic = null; dvRemember();
            DV.note = 'The chosen microphone is not connected, so the default is used. Check again.';
            return;
          }
          DV.note = (err && err.name === 'NotAllowedError' ? 'The microphone is blocked for this page. Allow it in the browser\u2019s site settings, then check again.' : 'The microphone could not be opened' + (err && err.message ? ': ' + err.message : '') + '.');
        }
      ).then(() => {
        if (t.isConnected !== false) t.disabled = false;
        // the device names appear once the page may use the microphone: ask for the list again
        DV.list = null; DV.loading = null;
        return dvList();
      }).then(() => repaint());
    });
  }

  return { load, sync, stop, setOn, toggleHtml, available, has, clip, devicesHtml, captureConstraints, probeMic, useSpeaker, chosenMic, state: st };
})();
