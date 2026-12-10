/* ===================== Call controls (RR-224, RR-225, RR-311, RR-312) =====================
   The controls bar at the top of the Live call screen: Start, Mute, End, the call timer, the
   microphone level meter and the agent state (Listening, Thinking, Speaking). Everything the bar
   shows about the call comes from what the server reports; the bar decides nothing about the call.
   Mute asks the server (POST /api/live/mute), which stops the customer's audio from being heard,
   transcribed or recorded. A call with no live audio (the simulator) cannot be muted and the button
   says so. The level meter reads this browser's microphone and sends nothing anywhere. */
const CC = (function () {
  const AGENT = { listening: 'Listening', thinking: 'Thinking', speaking: 'Speaking' };
  const mic = { stream: null, ctx: null, node: null, timer: 0, level: 0, note: '', asking: false };

  /* server state events -> what the indicator shows. Anything that ends or hands over the call clears it. */
  function onEvent(c, event, d) {
    if (!c) return;
    d = d || {};
    if (event === 'state') {
      if (AGENT[d.state]) { c.agent = d.state; c.agentAt = Date.now(); }
      else if (d.state === 'mute') c.muted = !!d.muted;
      else if (d.state === 'reconnecting') c.reconnecting = true;
      else if (d.state === 'reconnected') c.reconnecting = false;
      else if (d.state === 'ending' || d.state === 'transfer' || d.state === 'voicemail') c.agent = '';
    } else if (event === 'ended') { c.agent = ''; c.muted = false; c.reconnecting = false; }
  }
  /* the state to show: from the server when it has said one, else from whether her line is still playing */
  function agentOf(c) {
    if (!c || c.status !== 'connected') return '';
    if (c.reconnecting) return 'reconnecting';
    if (c.agent && AGENT[c.agent]) return c.agent;
    if (c.agent === '') return '';
    return c.speakUntil > Date.now() ? 'speaking' : 'listening';
  }
  function agentLabel(a) { return a === 'reconnecting' ? 'Reconnecting' : AGENT[a] || ''; }
  function agentHtml(c) {
    const a = agentOf(c);
    return '<span class="cl-agent' + (a ? ' is-' + a : '') + '" id="clAgent" data-agent="' + a + '" role="status" aria-live="polite" aria-label="Agent state">' +
      (a ? '<i aria-hidden="true"></i>' + esc(agentLabel(a)) : '') + '</span>';
  }
  function paintAgent(c) {
    const el = document.getElementById ? document.getElementById('clAgent') : null; if (!el) return;
    const a = agentOf(c);
    if (el.dataset.agent === a) return;
    el.dataset.agent = a;
    el.className = 'cl-agent' + (a ? ' is-' + a : '');
    el.innerHTML = a ? '<i aria-hidden="true"></i>' + esc(agentLabel(a)) : '';
  }

  /* ---------- microphone level (this browser only) ---------- */
  function micSupported() { try { return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext)); } catch (e) { return false; } }
  function micStop() {
    clearInterval(mic.timer); mic.timer = 0; mic.level = 0;
    if (mic.stream) { for (const t of mic.stream.getTracks()) { try { t.stop(); } catch (e) { /* already stopped */ } } }
    if (mic.ctx) { try { mic.ctx.close(); } catch (e) { /* already closed */ } }
    mic.stream = mic.ctx = mic.node = null;
  }
  async function micStart(c) {
    if (mic.stream || mic.asking || !micSupported()) return;
    mic.asking = true; mic.note = '';
    try {
      const constraints = typeof RV !== 'undefined' && typeof RV.captureConstraints === 'function' ? RV.captureConstraints() : { audio: true };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx(), src = ctx.createMediaStreamSource(stream), an = ctx.createAnalyser();
      an.fftSize = 512; src.connect(an);
      mic.stream = stream; mic.ctx = ctx; mic.node = an;
      const buf = new Uint8Array(an.fftSize);
      mic.timer = setInterval(() => { an.getByteTimeDomainData(buf); let s = 0; for (let i = 0; i < buf.length; i++) { const v = (buf[i] - 128) / 128; s += v * v; } mic.level = Math.min(1, Math.sqrt(s / buf.length) * 4); paintMeter(); }, 80);
      applyMute(c);
    } catch (e) {
      mic.note = e && e.name === 'NotAllowedError' ? 'Microphone is blocked for this page' : 'No microphone level';
    } finally { mic.asking = false; }
    paintMeter();
  }
  /* a muted microphone is flat: the track is switched off, so the meter reads silence */
  function applyMute(c) { if (mic.stream) for (const t of mic.stream.getAudioTracks()) t.enabled = !(c && c.muted); }
  function meterHtml(c, active) {
    const on = !!(active && mic.stream);
    let bars = ''; for (let i = 0; i < 10; i++) bars += '<i></i>';
    const note = active && !mic.stream ? (mic.note || (micSupported() ? '' : 'No microphone level')) : '';
    return '<span class="cl-mic" id="clMic"><span class="cl-meter" id="clMeter" role="meter" aria-label="Microphone level" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"' + (on ? '' : ' data-off="1"') + '>' + bars + '</span>' +
      (active && !mic.stream && micSupported() && !mic.note ? '<button type="button" class="btn btn-sm" data-clmic>Show mic level</button>' : '') +
      (note ? '<span class="cl-mic-note">' + esc(note) + '</span>' : '') + '</span>';
  }
  function paintMeter() {
    const m = document.getElementById ? document.getElementById('clMeter') : null; if (!m) return;
    const c = typeof LC !== 'undefined' ? LC.calls[LC.sel] : null;
    const level = c && c.muted ? 0 : mic.level;
    const lit = Math.round(level * m.children.length);
    for (let i = 0; i < m.children.length; i++) m.children[i].classList.toggle('on', i < lit);
    m.setAttribute('aria-valuenow', String(Math.round(level * 100)));
  }
  /* the meter follows the call: it listens while a call is live (once this browser has allowed the microphone) and lets go at the end */
  function sync(c, active) {
    if (!active) { if (mic.stream) micStop(); mic.note = ''; return; }
    if (mic.stream || !micSupported()) return;
    try {
      if (navigator.permissions && navigator.permissions.query) {
        navigator.permissions.query({ name: 'microphone' }).then(p => { if (p.state === 'granted') micStart(c); }, () => {});
      }
    } catch (e) { /* the button asks instead */ }
  }

  /* ---------- the bar ---------- */
  /* o: { active, ringing, connected, ended, startOff, startDescribedBy, simulated, muted } */
  function barHtml(c, o) {
    const live = !!o.active, connected = !!o.connected;
    const muteOff = !connected || o.simulated || !!(c && c.reconnecting);
    const muteTitle = o.simulated ? 'The simulator has no customer audio to mute' : !connected ? 'Mute is available once the call is connected' : '';
    const muted = !!(c && c.muted);
    return '<div class="cl-ctl" id="clCtl" role="toolbar" aria-label="Call controls">' +
      '<button type="button" class="btn btn-primary cl-c-start" id="btnStart2" data-clstart' + (live || o.startOff ? ' disabled' : '') + (o.startDescribedBy ? ' aria-describedby="' + o.startDescribedBy + '"' : '') + '>Start AI call</button>' +
      '<button type="button" class="btn cl-c-mute" id="btnMute" data-clmute aria-pressed="' + muted + '"' + (muteOff ? ' disabled' : '') + (muteTitle ? ' title="' + esc(muteTitle) + '"' : '') + '>' + (muted ? 'Unmute' : 'Mute') + '</button>' +
      '<button type="button" class="btn btn-danger cl-c-end" id="btnEnd" data-clend' + (live && !(c && c.ending) ? '' : ' disabled') + '>End call</button>' +
      '<span class="cl-c-time fig" id="ctimer" aria-label="Call time">' + lcTimer(c) + '</span>' +
      meterHtml(c, live) + agentHtml(c) + '</div>';
  }
  async function toggleMute(id, btn) {
    const c = LC.calls[id]; if (!c || !lcActive(c)) return;
    const want = !c.muted;
    if (btn) btn.disabled = true;
    try {
      await api('POST', '/api/live/mute', { callId: id, muted: want });
      c.muted = want; applyMute(c);
    } catch (e) { liveShowError(btn, e.message); }
    if (S && S.ui.tab === 'call') lcPaint();
  }
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('click', e => {
      const t = e.target && e.target.closest ? e.target.closest('button') : null;
      if (!t || t.disabled || typeof S === 'undefined' || !S || !t.closest('#view-call')) return;
      if (t.dataset.clstart !== undefined) { lcStart(lcPolicyPick(), t, 'call'); return; }
      if (t.dataset.clend !== undefined) { if (LC.sel) lcStop(LC.sel, t); return; }
      if (t.dataset.clmute !== undefined) { if (LC.sel) toggleMute(LC.sel, t); return; }
      if (t.dataset.clmic !== undefined) { micStart(LC.calls[LC.sel]).then(() => { if (S.ui.tab === 'call') lcPaint(); }); }
    });
  }
  return { onEvent, agentOf, agentLabel, paintAgent, barHtml, sync, paintMeter, toggleMute, micStop, mic };
})();
