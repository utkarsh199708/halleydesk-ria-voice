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
  return { load, sync, stop, setOn, toggleHtml, available, has, clip, state: st };
})();
