/* ===================== Live call =====================
   The call stage for calls the server runs. "Start AI call" asks the server to call (calls.start); the server
   checks do not call, the call limit and calling hours before anything is dialled. Each call in progress shows
   what the server reports as it happens (the live `call` events): ringing, answered, each line Ria says, what the
   customer was heard to say, the checks as they are met, and the outcome at the end. When the server runs the
   simulator, a person can play the customer: the replies Ria expects come from GET /api/live/<callId> and the
   choice goes to POST /api/live/reply. Nothing about the call is decided in the browser. */
const LC = { calls: {}, sel: null, views: {}, timer: 0, fetching: {}, starting: {} };
const CL_BARS = 48;
const CL_STAGE_OF = {
  open1: 'Opening and identity check', open2: 'Opening and identity check', robot: 'Opening and identity check', confirmed: 'Opening and identity check', confirmedCallback: 'Opening and identity check',
  offer1: 'Renewal offer', offer2Premium: 'Renewal offer', offer2Ncb: 'Renewal offer', offer2Ask: 'Renewal offer',
  renew1: 'Taking the renewal', renew2: 'Taking the renewal', cardStop: 'Taking the renewal', linkDone: 'Taking the renewal',
  price1: 'Price concern', quote: 'Price concern', quoteNote: 'Price concern', quotePlain: 'Price concern', priceAsk: 'Price concern', quoteChosen: 'Price concern', discount: 'Price concern', askTime: 'Price concern', advisorBooked: 'Price concern', sendDetails: 'Price concern',
  later1: 'Booking a callback', laterConfirm: 'Booking a callback', laterClose: 'Booking a callback',
  else1: 'Renewed elsewhere', else2: 'Renewed elsewhere', elseClose: 'Renewed elsewhere', sold1: 'Vehicle sold', soldYes: 'Vehicle sold', soldNo: 'Vehicle sold',
  human1: 'Transfer to a person', notInt: 'Closing the call', dnc: 'Closing the call', wrong1: 'Customer not available', unavailClose: 'Customer not available', wrongNum: 'Customer not available', voicemail: 'Voicemail', unclear2: 'Transfer to a person', silenceEnd: 'Closing the call'
};
function clDaysText(n) { return n <= 0 ? 'due today' : n === 1 ? '1 day left' : n + ' days left'; }
function clHM(m) { const h = Math.floor(m / 60), mm = m % 60; return (((h + 11) % 12) + 1) + (mm ? ':' + String(mm).padStart(2, '0') : '') + (h < 12 ? ' AM' : ' PM'); }
function clHours() { return clHM(parseHM(CONFIG.callingWindow.start)) + ' to ' + clHM(parseHM(CONFIG.callingWindow.end)); }
function clWave(n) { let h = ''; for (let i = 0; i < n; i++) h += '<i></i>'; return h; }

/* ---------- the calls the page knows about ---------- */
function lcCall(id, policyNo) {
  let c = LC.calls[id];
  if (!c) {
    const p = policyNo ? getPolicy(policyNo) : null;
    c = LC.calls[id] = { id, policyNo, name: p ? p.name : policyNo, status: 'dialling', stage: 'Dialling', lines: [], partial: null, started: Date.now(), answered: 0, endedAt: 0, outcome: null,
      flags: { dnc: true, window: true, ai: false, rec: false, id: false, nopay: true }, voicemail: false, interactive: false, lang: p ? p.lang : '',
      /* RR-222: a call this screen started is watched at once; one that arrived (the schedule, another
         screen) waits on an incoming card until it is accepted or declined, and is never auto-opened */
      mine: false, accepted: false, declined: false };
  }
  return c;
}
function lcActive(c) { return c && c.status !== 'ended'; }
/* a call to this customer is in progress (known from the live events or from the state) */
function liveCallOn(no) {
  if (Object.values(LC.calls).some(c => c.policyNo === no && lcActive(c))) return true;
  return !!(S && S.live && (S.live.calls || []).some(x => x.policyNo === no && x.state !== 'finished'));
}
function lcAnyActive() { return Object.values(LC.calls).some(lcActive) || !!(S && S.live && (S.live.calls || []).length); }
function renderLiveDot() { const d = $('#liveDot'); if (d) d.innerHTML = lcAnyActive() ? '<span class="live" title="Call in progress"></span>' : ''; }
/* calls the state says are running, which this page has not heard of yet (started elsewhere, or before the page opened) */
function lcSyncFromState() {
  (S.live && S.live.calls || []).forEach(x => {
    const known = !!LC.calls[x.id]; const c = lcCall(x.id, x.policyNo);
    if (!known) { c.fromState = true; c.stage = 'In progress'; c.status = 'connected'; }
    if (x.state === 'stopping') c.stage = 'Ending the call';
  });
  Object.values(LC.calls).forEach(c => {
    if (!lcActive(c)) return;
    const stillLive = (S.live.calls || []).some(x => x.id === c.id);
    const done = (S.calls || []).find(r => r.id === c.id);
    if (!stillLive && done) { c.status = 'ended'; c.outcome = c.outcome || done.outcome; c.endedAt = c.endedAt || Date.now(); }
  });
}

/* ---------- live events from the server ---------- */
function lcHas(c, who, text) { return c.lines.slice(-8).some(l => l.who === who && l.text === text); }
function liveCallEvent(e) {
  if (!e || !e.callId) return;
  const c = lcCall(e.callId, e.policyNo), d = e.data || {};
  if (typeof CC !== 'undefined') CC.onEvent(c, e.event, d); // the state indicator and mute follow what the server says
  switch (e.event) {
    case 'ringing': c.status = 'ringing'; c.stage = 'Ringing'; break;
    case 'answered': c.status = 'connected'; c.answered = Date.now(); c.stage = d.machine ? 'Voicemail' : 'Connected'; if (d.machine) c.voicemail = true; break;
    case 'line':
      c.status = 'connected'; if (!c.answered) c.answered = Date.now();
      if (c.viewed && lcHas(c, 'agent', displayText(d.text || ''))) break; // already taken from the played call's view
      c.lines.push({ who: 'agent', text: displayText(d.text || ''), key: d.key || '', lang: d.lang || c.lang, at: d.at });
      if (d.key === 'open1' || d.key === 'voicemail' || d.key === 'robot') c.flags.ai = true;
      if (d.key === 'open2' || d.key === 'robot') c.flags.rec = c.flags.rec || d.key === 'open2';
      if (d.key === 'confirmed' || d.key === 'confirmedCallback') c.flags.id = true;
      if (d.lang) c.lang = d.lang;
      if (CL_STAGE_OF[d.key]) c.stage = CL_STAGE_OF[d.key];
      c.speakUntil = Date.now() + Math.min(5000, Math.max(900, String(d.text || '').length * 55));
      break;
    case 'heard':
      c.partial = null;
      if (c.viewed && lcHas(c, 'cust', d.text || '')) break;
      c.lines.push({ who: 'cust', text: d.text || '', heard: d.label || (d.intent ? '' : 'Not understood'), at: d.at,
        ...(Array.isArray(d.wordConfidence) ? { wordConfidence: d.wordConfidence } : {}) });
      if (d.intent === 'me') c.flags.id = true;
      if (d.intent === 'card') c.lines.push({ who: 'note', text: 'Payment details refused on the call. Link only.', kind: 'warn' });
      break;
    case 'partial':
    case 'partial_transcript': // RR-214 side-channel name for the same words
      c.partial = { text: d.text || '', lang: d.lang || c.lang, at: d.at };
      break;
    case 'state':
      if (d.state === 'voicemail') { c.voicemail = true; c.stage = 'Voicemail'; }
      if (d.state === 'language' && d.lang) { c.lang = d.lang; c.lines.push({ who: 'note', text: 'Language switched to ' + langName(d.lang) + ' for the next lines.' }); }
      if (d.state === 'ending') c.stage = 'Call ending';
      if (d.state === 'listening' && c.interactive) lcFetchView(c.id);
      break;
    case 'ended':
      c.partial = null;
      c.status = 'ended'; c.endedAt = Date.now(); c.outcome = d.outcome || null; c.durationSec = d.durationSec; c.endStatus = d.status;
      c.stage = 'Call ended'; LC.views[c.id] = null;
      liveSyncSoon();
      break;
  }
  if (typeof cbAfterEvent === 'function') cbAfterEvent(c, e); // RR-306 to RR-316: slots, score, reply times, summary
  /* RR-222: a simulated call that arrived is never auto-opened; it waits on the incoming card until accepted */
  if (!lcSimulated() || c.mine || c.accepted) {
    if (!LC.sel || !LC.calls[LC.sel] || (!lcActive(LC.calls[LC.sel]) && lcActive(c) && e.event === 'ringing')) LC.sel = c.id;
  }
  if (e.event === 'line') RV.sync(c); // her recorded voice, when this server has it (the simulator)
  renderLiveDot();
  if (S && S.ui.tab === 'call' && LC.sel === c.id) lcPaint();
  else if (S && S.ui.tab === 'call') { lcPaintList(); lcPaintInvite(); }
}
/* A played call's view carries its whole transcript: when live updates were late or missed (a reconnect), the lines
   are taken from it, so the person playing the customer always sees what Ria said. */
function lcFromView(id, v) {
  const c = LC.calls[id]; if (!c || !v || !Array.isArray(v.transcript)) return;
  const spoken = it => it.t === 'line';
  const have = c.lines.filter(l => l.who === 'agent' || l.who === 'cust').length;
  if (v.transcript.filter(spoken).length <= have) return;
  const head = c.lines.length && c.lines[0].who === 'note' ? [c.lines[0]] : [];
  c.lines = head.concat(v.transcript.map(it => it.t === 'line'
    ? (it.who === 'agent' ? { who: 'agent', text: displayText(it.text || ''), key: it.key || '', lang: it.lang || c.lang, at: it.at } : { who: 'cust', text: it.text || '', heard: it.heard || '', at: it.at })
    : { who: 'note', text: it.text || '', kind: it.kind }));
  c.partial = null;
  c.viewed = true;
  if (c.status !== 'ended') { c.status = 'connected'; if (!c.answered) c.answered = Date.now(); }
  RV.sync(c);
  if (S && S.ui.tab === 'call' && LC.sel === id) lcPaint();
}
async function lcFetchView(id, tries) {
  if (LC.fetching[id]) return;
  LC.fetching[id] = true;
  try {
    const r = await api('GET', '/api/live/' + encodeURIComponent(id));
    LC.views[id] = r.view || r.result || r;
    lcFromView(id, LC.views[id]);
  } catch (e) {
    /* the call may wait for a free line before it is dialled (the screen says so); keep asking while it is still waiting */
    const waiting = S && S.live && (S.live.calls || []).some(x => x.id === id && x.state !== 'finished');
    const n = tries || 0;
    if (e.status === 404 && (n < 6 || (waiting && n < 300))) { LC.fetching[id] = false; setTimeout(() => lcFetchView(id, n + 1), n < 6 ? 400 : 1000); return; }
    if (e.status === 404) LC.views[id] = { unavailable: 'Playing the customer is not available on this server. The call goes on with the simulated customer.' };
  } finally { LC.fetching[id] = false; }
  if (S && S.ui.tab === 'call' && LC.sel === id) lcPaintTray();
}

/* ---------- starting, replying, stopping ---------- */
function lcPolicyPick() { const sel = $('#cPick'); return sel ? sel.value : S.ui.pick; }
function lcLangFor(p) {
  const on = liveLangs().map(l => l.code);
  if (S.ui.lang && on.indexOf(S.ui.lang) >= 0 && S.ui.langFor === p.no) return S.ui.lang;
  return on.indexOf(p.lang) >= 0 ? p.lang : (CONFIG.languages && CONFIG.languages.default) || on[0] || 'en';
}
async function lcStart(no, btn, from) {
  /* RR-220: one press dials once. A second press for the same customer while the server is being asked does
     nothing; cmd holds the button down meanwhile, and the server still refuses a call already in progress. */
  const p = getPolicy(no); if (!p || LC.starting[no]) return;
  const interactive = !!(S.live && S.live.simulator && S.ui.playCustomer);
  const lang = lcLangFor(p);
  LC.starting[no] = true;
  let r;
  try {
    r = await cmd('calls.start', { policyNo: no, lang, ...(interactive ? { interactive: true } : {}) }, { el: btn });
  } finally {
    delete LC.starting[no];
  }
  if (!r.ok) return;
  const c = lcCall(r.result.callId, no); c.interactive = interactive; c.lang = r.result.lang || lang; c.mine = true; c.accepted = true;
  c.lines.unshift({ who: 'note', text: 'Checks before dialling passed: not on the do-not-call list, inside calling hours, under the call limit' });
  LC.sel = c.id; S.ui.pick = no;
  if (from !== 'call') showTab('call'); else lcPaint();
  if (interactive) lcFetchView(c.id);
}
async function lcReply(id, reply, btn, extra) {
  const c = LC.calls[id]; if (!c) return;
  RV.stop(); // the customer speaks over her: she stops, as on a real call
  $$('#opts .opt, #clTray .cl-q').forEach(b => { b.disabled = true; });
  try {
    const body = typeof reply === 'string' ? Object.assign({ callId: id, reply }, extra || {}) : Object.assign({ callId: id }, reply);
    const r = await api('POST', '/api/live/reply', body);
    const v = r.view || r.result || null;
    LC.views[id] = v && v.expect ? v : null;
    lcFromView(id, v);
    if (!LC.views[id]) lcFetchView(id);
    else lcPaintTray();
  } catch (e) {
    liveShowError(btn, e.message);
    $$('#opts .opt, #clTray .cl-q').forEach(b => { b.disabled = false; });
  }
}
async function lcStop(id, btn) {
  /* RR-224: End pressed again while the call is already ending asks nothing more */
  const cur = LC.calls[id];
  if (cur && cur.ending) return true;
  if (btn) btn.disabled = true;
  RV.stop();
  if (cur) cur.ending = true;
  try {
    try { await api('POST', '/api/live/stop', { callId: id }); }
    catch (e) { if (e.status !== 404) throw e; await api('POST', '/api/cmd/calls.stop', { callId: id }); }
    const c = LC.calls[id]; if (c && lcActive(c)) { c.stage = 'Ending the call'; lcPaint(); }
    return true;
  } catch (e) { if (cur) cur.ending = false; liveShowError(btn, e.message); if (btn && btn.isConnected) btn.disabled = false; return false; }
}

/* ---------- drawing ---------- */
function renderCallView() { lcSyncFromState(); lcPaint(); }
function lcPaint() {
  const v = $('#view-call'); if (!v || !S) return;
  const list = S.policies.slice().sort((a, b) => daysLeft(a) - daysLeft(b));
  const c = LC.sel ? LC.calls[LC.sel] : null;
  const active = lcActive(c);
  const p = c ? getPolicy(c.policyNo) : getPolicy(S.ui.pick) || list.find(x => !noCallWord(x)) || list[0] || null;
  if (!c && p) S.ui.pick = p.no;
  const st = !c ? 'idle' : c.status === 'ended' ? 'ended' : c.status === 'connected' ? 'connected' : 'ringing';
  const sim = !!(S.live && S.live.simulator);
  const langs = liveLangs();
  const lang = p ? lcLangFor(p) : '';
  const hoursOk = inCallingWindow();
  const block = liveCallBlock();
  v.classList.toggle('cl-on', active);
  if (!p) { v.innerHTML = '<div class="view-head cl-head"><h1>Live call</h1></div><p class="empty-note"><b>No customers to call.</b> Load a renewal list in Rules, and the customers due appear here.</p>'; return; }
  const snapTr = $('#transcript'); const nearEnd = !snapTr || snapTr.scrollHeight - snapTr.scrollTop - snapTr.clientHeight < 40;
  v.innerHTML =
    '<div class="view-head cl-head"><h1>Live call</h1></div>' +
    '<div class="cl-setup">' +
      '<div class="cl-field cl-f-cust"><label for="cPick">Customer</label><select id="cPick" data-keep="1"' + (active ? ' disabled' : '') + '>' + list.map(x => '<option value="' + esc(x.no) + '"' + (x.no === p.no ? ' selected' : '') + (noCallWord(x) ? ' disabled' : '') + '>' + esc(x.name) + ', ' + esc(x.reg) + ', ' + clDaysText(daysLeft(x)) + (noCallWord(x) ? ' (' + esc(noCallWord(x).toLowerCase()) + ')' : '') + '</option>').join('') + '</select></div>' +
      '<div class="cl-field cl-f-start" data-errhost><button type="button" class="btn btn-primary cl-start" id="btnStart"' + (active || noCallWord(p) || block || !liveLangApproved(lang) ? ' disabled' : '') + (block && !active ? ' aria-describedby="clBlock"' : '') + '>Start AI call</button></div>' +
      '<div class="cl-field cl-f-lang"><span class="cl-lbl" id="clLangLbl">Call language</span><div class="seg" role="group" aria-labelledby="clLangLbl">' + langs.map(l => '<button type="button" data-lang="' + esc(l.code) + '" lang="' + esc(l.code) + '" aria-pressed="' + (lang === l.code) + '"' + (active ? ' disabled' : '') + (liveLangApproved(l.code) ? '' : ' title="Script not approved" aria-label="' + esc(l.name + ', script not approved') + '"') + '>' + esc(l.nativeName) + '</button>').join('') + '</div></div>' +
      (sim ? '<div class="cl-field cl-f-play"><label class="lv-toggle"><input type="checkbox" id="clPlay"' + (S.ui.playCustomer ? ' checked' : '') + (active ? ' disabled' : '') + '> Play the customer yourself</label></div>' : '') +
      RV.toggleHtml(c ? c.lang : lang) +
      (typeof RV.devicesHtml === 'function' ? RV.devicesHtml() : '') +
    '</div>' + (block && !active ? liveCallBlockNote().replace('<p class="lv-block"', '<p class="lv-block" id="clBlock"') : !active ? liveUnapprovedNote() : '') + lcListHtml() + '<div id="lcInvite">' + lcInviteHtml() + '</div>' +
    '<div class="cl-grid' + (typeof cbLeadHtml === 'function' ? ' cb-grid' : '') + '">' +
      (typeof cbLeadHtml === 'function' ? '<aside class="cb-left" id="clLead" aria-label="Lead">' + cbLeadHtml(p, c) + '</aside>' : '') +
      '<section class="card cl-call is-' + st + '" id="clCall" aria-label="Call">' +
        /* RR-311/RR-312: Start, Mute, End, the call time, the microphone level and the agent state, at the top of the call */
        (typeof CC !== 'undefined' ? CC.barHtml(c, { active, connected: st === 'connected', simulated: sim, startOff: noCallWord(p) || !!block || !liveLangApproved(lang), startDescribedBy: block && !active ? 'clBlock' : '' }) : '') +
        '<div class="cl-stage">' +
          '<div class="cl-top"><div class="cl-top-l"><span class="cl-status ' + (st === 'ringing' ? 'ringing' : st) + '" id="cstatus">' + (st === 'ended' ? 'Call ended' : st === 'connected' ? (c.voicemail ? 'Voicemail' : c.fromState && !c.lines.length ? 'In progress' : 'Connected') : st === 'ringing' ? (c.status === 'dialling' ? 'Dialling' : 'Ringing') : 'Ready to call') + '</span><span class="cl-stagetxt" id="cstage">' + esc(c ? c.stage : 'Not started') + '</span>' + lcRecBadge(c) + '</div>' +
            '<div class="cl-env">' + (CONFIG.callingPaused && CONFIG.callingPaused.on && !active ? '<span class="cl-env-w">All calling is stopped</span>' : '') + (!hoursOk && !active ? (typeof lkBrowser === 'function' && lkBrowser() && S.demo ? '<span title="Demo calls taken in this browser dial nobody, so the calling hours do not stop them; the call record says it was outside the hours.">Outside calling hours (' + esc(clHours()) + '): allowed for demo calls in this browser</span>' : '<span class="cl-env-w" title="' + esc((S.rulesInfo && S.rulesInfo.hoursReason) || '') + '">Outside calling hours, ' + esc(clHours()) + '</span>') : '') + (sim ? '<span>Simulated: nobody is dialled</span>' : '') + (c && typeof cbAvgHtml === 'function' ? cbAvgHtml(c) : '') + '</div></div>' +
          '<div class="cl-mid"><div class="cl-who"><div class="cl-name">' + esc(p.name) + '</div>' +
            '<div class="cl-meta"><span class="mono" title="Number hidden">' + esc(p.phone) + '</span><span>' + esc(p.vehicle) + '</span><span class="mono">' + esc(p.reg) + '</span></div></div>' +
            (typeof CC !== 'undefined' ? '' : '<div class="cl-timer fig" id="ctimer" aria-label="Call time">' + lcTimer(c) + '</div>') + '</div>' +
          (c ? '' : lcIdleStage(p, lang)) +
          '<div class="cl-voice" aria-hidden="true"><div class="cl-wave' + (c && c.speakUntil > Date.now() && active ? ' on' : '') + '" id="wave">' + clWave(CL_BARS) + '</div>' +
            '<div class="cl-wavelbl"><span class="cl-wl-spk">' + esc(CONFIG.agentVoiceName) + ' is speaking</span><span class="cl-wl-other" id="clWaveLbl">' + (active && st === 'connected' && !(c.speakUntil > Date.now()) ? 'Listening' : '') + '</span></div></div>' +
          '<div id="sumBox">' + (c && c.status === 'ended' ? lcSummary(c) : '') + '</div>' +
        '</div>' +
        '<div class="transcript cl-tr" id="transcript" aria-live="polite" aria-label="Call transcript">' + (c ? lcTranscript(c) : lcIdle(p, lang)) + '</div>' +
        '<div class="cl-tray" id="clTray">' + lcTrayHtml(c, p) + '</div>' +
      '</section>' +
      '<aside class="card cl-side" id="callSide" aria-label="Call record">' + lcSide(p, c) + '</aside>' +
    '</div>' + (typeof cbTodayHtml === 'function' ? cbTodayHtml() : '');
  const tr = $('#transcript'); if (tr && nearEnd) tr.scrollTop = tr.scrollHeight;
  if (c) c.painted = c.lines.length;
  lcRecMount();
  lcWave(c);
  if (typeof CC !== 'undefined') CC.sync(c, active);
  clearInterval(LC.timer);
  if (active) LC.timer = setInterval(() => {
    const t = $('#ctimer'); const cc = LC.calls[LC.sel]; if (t && cc) t.textContent = lcTimer(cc); lcWave(cc);
    if (typeof CC !== 'undefined') CC.paintAgent(cc);
    /* a call still waiting for a line after a few seconds says so */
    if (cc && cc.status === 'dialling' && !cc.lines.length && !cc.waitSaid && Date.now() - cc.started > 8000) { cc.waitSaid = true; const tr = $('#transcript'); if (tr) tr.innerHTML = lcTranscript(cc); }
  }, 500);
}
function lcTimer(c) {
  if (!c || !c.answered) return '0:00';
  const end = c.status === 'ended' ? (c.endedAt || Date.now()) : Date.now();
  return mmss(Math.max(0, Math.floor((end - c.answered) / 1000)));
}
/* the waveform moves while Ria says a line (for about as long as the line takes to say) and rests while she listens */
function lcWave(c) {
  const w = $('#wave'); if (!w) return;
  const on = !!(c && lcActive(c) && c.speakUntil > Date.now());
  w.classList.toggle('on', on);
  const bars = w.children, H = w.clientHeight || 40;
  for (let i = 0; i < bars.length; i++) {
    const v = on ? 0.25 + 0.6 * Math.abs(Math.sin((Date.now() / 180) + i * 0.7)) * (0.6 + 0.4 * Math.cos(i * 1.3)) : 0;
    bars[i].style.height = (on ? Math.max(6, Math.round(v * H)) : 2) + 'px';
    bars[i].style.opacity = on ? '1' : '0';
  }
  const lbl = $('#clWaveLbl'); if (lbl) lbl.textContent = c && lcActive(c) && c.status === 'connected' && !on ? 'Listening' : '';
}
/* ---------- RR-227 recording: on-screen notice while the call runs, replay and download after ---------- */
/* The notice on the call header, from dialling (before the greeting) until the call ends. Shown only
   when this server records calls (S.live.recording): with recording off there is no notice. */
function lcRecBadge(c) {
  if (!c || !lcActive(c) || !(S.live && S.live.recording)) return '';
  return '<span class="cl-rec">\u25CF This demo call is recorded</span>';
}
/* The recording kept for an ended call, with Listen (replay here) and Download. */
function lcRecSection(rec) {
  if (!rec || !rec.recordingRef) return '';
  return '<section class="cl-sec cl-rec-sec" aria-label="Call recording"><h3>Call recording</h3>' +
    '<p class="sub2">The mixed audio of this call, as kept on the server. Only people who may see this customer can open it.</p>' +
    '<div class="cl-rec-a" data-errhost><button type="button" class="btn btn-sm" data-replay="' + esc(rec.id) + '">Listen</button>' +
    '<button type="button" class="btn btn-sm" data-dlrec="' + esc(rec.id) + '">Download</button></div>' +
    '<div id="clRecPlay" data-rec="' + esc(rec.id) + '"></div></section>';
}
/* The player is kept outside the markup: a re-draw of the screen puts the same element back, so
   playback goes on; when another call is shown it is stopped and its blob address released. */
let lcRecAudio = null;
function lcRecRelease() {
  if (!lcRecAudio) return;
  lcRecAudio.el.pause(); URL.revokeObjectURL(lcRecAudio.url); lcRecAudio = null;
}
function lcRecMount() {
  if (!lcRecAudio) return;
  const host = $('#clRecPlay');
  if (host && host.dataset.rec === lcRecAudio.id) host.appendChild(lcRecAudio.el); else lcRecRelease();
}
async function lcRecFetch(id) {
  const r = await fetch('/api/calls/' + encodeURIComponent(id) + '/recording', { headers: { 'X-Requested-With': 'fetch' }, credentials: 'same-origin' });
  if (!r.ok) {
    let msg = 'The recording is not available.';
    try { const j = await r.json(); if (j && j.error && j.error.message) msg = j.error.message; } catch (e) { /* keep the fallback */ }
    throw new Error(msg);
  }
  return await r.blob();
}
async function lcRecPlay(id, btn) {
  if (btn) btn.disabled = true;
  try {
    const blob = await lcRecFetch(id);
    const host = $('#clRecPlay');
    if (!host || host.dataset.rec !== id) return; // another call is on screen by now
    lcRecRelease();
    const el = document.createElement('audio'); el.controls = true;
    lcRecAudio = { id, url: URL.createObjectURL(blob), el };
    el.src = lcRecAudio.url;
    host.appendChild(el);
    if (typeof cbReplay === 'function') cbReplay(el); // RR-317: the transcript follows the audio
  } catch (e) { liveShowError(btn, e.message); if (btn && btn.isConnected) btn.disabled = false; }
}
async function lcRecDl(id, btn) {
  if (btn) btn.disabled = true;
  try {
    const url = URL.createObjectURL(await lcRecFetch(id));
    const a = document.createElement('a');
    a.href = url; a.download = 'call-' + id + '.wav'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
  } catch (e) { liveShowError(btn, e.message); }
  if (btn && btn.isConnected) btn.disabled = false;
}
function lcListHtml() {
  const all = Object.values(LC.calls).filter(c => lcActive(c) || c.id === LC.sel).sort((a, b) => b.started - a.started);
  if (all.length < 2 && !(all.length === 1 && all[0].id !== LC.sel)) return '<div id="lcList"></div>';
  return '<div id="lcList" class="lc-list" role="group" aria-label="Calls in progress"><span class="lc-list-k">Calls in progress</span>' + all.map(c => '<button type="button" class="lc-item" data-lcsel="' + esc(c.id) + '" aria-pressed="' + (c.id === LC.sel) + '"><span class="pill ' + (lcActive(c) ? 'p-warm' : 'p-neutral') + '">' + (lcActive(c) ? esc(c.stage) : 'Ended') + '</span>' + esc(c.name) + '</button>').join('') + '</div>';
}
function lcPaintList() { const l = $('#lcList'); if (l) l.outerHTML = lcListHtml(); }

/* ---------- RR-222 incoming calls: accept or decline ---------- */
/* Only where the server says calls are simulated and nobody is dialled. A call a carrier places to a customer
   gets no card, so Decline can never cancel it. Unknown counts as real. */
function lcSimulated() { return !!(S && S.live && S.live.simulator); }
/* the server may report a call this screen asked for before it has answered the request */
function lcAskedHere(c) {
  if (typeof LIVE === 'undefined') return false;
  const no = '"policyNo":' + JSON.stringify(c.policyNo);
  return Object.keys(LIVE.inflight).some(k => k.startsWith('calls.start:') && k.includes(no));
}
/* a call that arrived (the schedule, another screen) and is still live, not yet accepted or declined */
function lcInvited() {
  if (!lcSimulated()) return [];
  return Object.values(LC.calls).filter(c => lcActive(c) && !c.mine && !c.accepted && !c.declined && !lcAskedHere(c)).sort((a, b) => b.started - a.started);
}
function lcInviteHtml() {
  const inv = lcInvited();
  if (!inv.length) return '';
  return '<div class="cl-invite" role="group" aria-label="Incoming calls">' + inv.map(c =>
    '<div class="cl-inv" role="alert"><div class="cl-inv-t"><b>Incoming call</b><span>' + esc(c.name) + '</span><span class="cl-inv-s">' + esc(c.stage) + '</span></div>' +
    '<div class="cl-inv-a" data-errhost><button type="button" class="btn btn-primary" data-invite-accept="' + esc(c.id) + '">Accept</button>' +
    '<button type="button" class="btn" data-invite-decline="' + esc(c.id) + '">Decline</button></div></div>').join('') + '</div>';
}
/* a call that is not the one on screen arrives, moves on or ends: redraw only the cards, and only when they change */
function lcPaintInvite() {
  const el = $('#lcInvite'); if (!el) return;
  const html = lcInviteHtml();
  if (el.lcDrawn !== html) { el.innerHTML = html; el.lcDrawn = html; }
}
/* Accept watches the call here; Decline drops it from this screen, stopping it first while it still rings */
function lcAccept(id) {
  const c = LC.calls[id]; if (!c || !lcActive(c)) return;
  c.accepted = true; c.declined = false; LC.sel = id;
  if (c.interactive) lcFetchView(id);
  lcPaint();
}
async function lcDecline(id, btn) {
  const c = LC.calls[id]; if (!c || !lcSimulated()) return;
  c.declined = true;
  const stop = lcActive(c) && (c.status === 'dialling' || c.status === 'ringing');
  const stopped = stop ? lcStop(id, btn) : null;
  lcPaint();
  /* the call could not be stopped: it is still ringing, so the card comes back and says so */
  if (stopped && !(await stopped)) {
    c.declined = false;
    lcPaintInvite();
    toast('The call could not be stopped. It is still ringing.');
  }
}
function lcIdleStage(p, lang) {
  const d = daysLeft(p), n = CONFIG.agentVoiceName;
  return '<div class="cl-plan">' +
    '<dl class="cl-facts">' +
      '<div><dt>Expires ' + esc(fmtShort(p.expiry)) + '</dt><dd class="fig' + (d <= 7 ? ' cl-soon' : '') + '">' + clDaysText(d).replace(/^due today$/, 'Due today') + '</dd></div>' +
      '<div><dt>Renewal premium' + (p.ncb ? ', NCB ' + p.ncb + '%' : '') + '</dt><dd class="fig">' + inr(p.renewal) + '</dd></div>' +
      '<div><dt>Prefers ' + esc(langName(p.lang)) + '</dt><dd class="fig">Opens in ' + esc(langName(lang)) + '</dd></div>' +
    '</dl>' +
    '<p class="cl-will">' + esc(n) + ' will say she is an AI assistant, say the call may be recorded and confirm she is speaking to ' + esc(p.first || p.name) + ' before she mentions the policy. Then she offers the renewal and sends a payment link.' +
      (noCallWord(p) && p.noCall ? ' ' + esc(p.noCall.explain) : '') + '</p>' +
  '</div>';
}
function lcIdle(p, lang) {
  const n = CONFIG.agentVoiceName, sim = !!(S.live && S.live.simulator);
  return '<div class="cl-idle"><p class="cl-idle-h">How a call runs</p>' +
    '<ol class="cl-steps">' +
      '<li><span class="fig">1</span><span><b>Press Start AI call.</b> ' + esc(n) + ' opens in ' + esc(langName(lang)) + '. Pick the call language before you start.</span></li>' +
      '<li><span class="fig">2</span><span>' + (sim ? '<b>Follow the call here.</b> With Play the customer yourself, you answer as ' + esc(p.first || 'the customer') + ' with the reply buttons or the number keys.' : '<b>Follow the call here</b> as it happens: what ' + esc(n) + ' says and what the customer was heard to say.') + '</span></li>' +
      '<li><span class="fig">3</span><span><b>See the result here</b> when the call ends: the outcome, the next action and who owns it.</span></li>' +
    '</ol>' +
    /* RR-232: output is level-normalised; a headset keeps it clear */
    '<p class="sub2">Her voice plays at a fixed level. For the clearest call, use a wired headset and keep speakerphone off.</p></div>';
}
function lcTranscript(c) {
  if (!c.lines.length && !(c.partial && c.partial.text)) {
    const waited = c.status === 'dialling' && Date.now() - c.started > 8000;
    const words = c.fromState ? 'This call was started on another screen or by the schedule. Its lines show here from the next thing said.'
      : c.status !== 'dialling' ? 'Ringing'
      : waited ? 'Waiting for a free line: every line is busy with another call. It is dialled as soon as one is free; Stop the call cancels it.'
      : 'Asking the server to dial';
    return '<div class="sys"><span class="cl-note-m">' + esc(words) + '</span></div>';
  }
  const first = c.name.split(' ')[0] || 'Customer';
  const seen = c.painted || 0;
  return c.lines.map((l, i) => {
    const old = i < seen ? ' cl-old' : '';
    if (l.who === 'note') return '<div class="sys' + old + (l.kind ? ' ' + l.kind : '') + '"><span class="cl-note-m">' + esc(l.text) + '</span></div>';
    const agent = l.who === 'agent';
    return '<div class="line ' + (agent ? 'agent' : 'cust') + old + (l.cut ? ' cb-cutline' : '') + '"' + (l.at != null ? ' data-at="' + Number(l.at) + '"' : '') + '><div class="cl-spk"><span class="who">' + esc(agent ? CONFIG.agentVoiceName : first) + '</span><span class="cl-role sr-only">, ' + (agent ? 'AI agent' : 'customer') + '</span>' + (l.at != null ? '<span class="cl-ts num">' + mmss(Math.round(l.at)) + '</span>' : '') + '</div>' +
      '<div class="cl-body"><span class="txt" lang="' + esc(l.lang || c.lang || 'en') + '">' + (agent ? esc(l.text) : lcHeardText(l)) + '</span>' + (!agent && l.heard ? '<span class="intent">Heard as <b>' + esc(l.heard) + '</b></span>' : '') + (typeof cbLineExtra === 'function' ? cbLineExtra(c, l) : '') + '</div></div>';
  }).join('') + (c.partial && c.partial.text ? '<div class="line cust cl-partial"><div class="cl-spk"><span class="who">' + esc(first) + '</span><span class="cl-role sr-only">, customer, live transcript</span></div><div class="cl-body"><span class="txt" lang="' + esc(c.partial.lang || c.lang || 'en') + '">' + esc(c.partial.text) + '</span></div></div>' : '') + (c.status === 'ended' ? '<div class="sys cl-out"><span class="cl-note-m">Call ended' + (c.outcome && OUTCOMES[c.outcome] ? ': ' + esc(OUTCOMES[c.outcome].label) : '') + '</span></div>' : '');
}
function lcHeardText(line) {
  const words = line.text.match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  const confidence = line.wordConfidence;
  if (!Array.isArray(confidence) || confidence.length !== words.length || !words.length) return esc(line.text);
  for (let i = 0; i < words.length; i++) {
    if (typeof confidence[i]?.text !== 'string' || confidence[i].text.normalize('NFC').toLowerCase() !== words[i].normalize('NFC').toLowerCase()) return esc(line.text);
  }
  let html = '', from = 0, wordIndex = 0;
  const re = /[\p{L}\p{M}\p{N}]+/gu;
  for (let m = re.exec(line.text); m; m = re.exec(line.text)) {
    html += esc(line.text.slice(from, m.index));
    const word = m[0], score = confidence[wordIndex++]?.confidence;
    html += typeof score === 'number' && Number.isFinite(score) && score >= 0 && score < 0.5
      ? '<span class="cl-low-recognition" title="Low recognition confidence">' + esc(word) + '</span>'
      : esc(word);
    from = m.index + word.length;
  }
  return html + esc(line.text.slice(from));
}
function lcTrayHtml(c, p) {
  const first = p.first || 'the customer';
  if (!c) return '<div class="cl-tray-h"><div class="cl-tray-t"><b>' + (S.live && S.live.simulator && S.ui.playCustomer ? 'You play ' + esc(first) : esc(CONFIG.agentVoiceName) + ' talks to ' + esc(first)) + '</b><span class="cl-keys" id="clKeys">' + (S.live && S.live.simulator && S.ui.playCustomer ? 'Replies appear once ' + esc(first) + ' picks up' : 'The call shows here as it happens') + '</span></div></div><div class="opts cl-opts" id="opts" role="group" aria-label="Customer replies"></div>';
  const active = lcActive(c), view = LC.views[c.id];
  /* the customer's questions and soft objections are on offer at almost every point; the reply buttons keep to the
     answers of the question asked */
  const opts = c.interactive && active && view && view.expect ? view.expect.filter(o => o.takes !== 'time' && !/^faq_/.test(o.id) && ['think', 'ask_family', 'salary', 'lastdate', 'dealer', 'agent'].indexOf(o.id) < 0) : [];
  const keys = opts.length ? 'Press <kbd>1</kbd>' + (opts.length > 1 ? ' to <kbd>' + Math.min(9, opts.length) + '</kbd>' : '') + ' or click' : c.interactive && active ? (c.status === 'connected' ? esc(CONFIG.agentVoiceName) + ' is talking. Replies appear as soon as she asks something.' : 'Replies appear once ' + esc(first) + ' picks up.') : active ? 'The call shows here as it happens' : '';
  return '<div class="cl-tray-h"><div class="cl-tray-t"><b>' + (c.interactive ? 'You play ' + esc(first) : esc(CONFIG.agentVoiceName) + ' talks to ' + esc(first)) + '</b><span class="cl-keys" id="clKeys">' + keys + '</span></div>' +
    '<div class="cl-tray-a" data-errhost>' + (active ? '<button type="button" class="btn btn-sm btn-danger" id="btnStop">Stop the call</button>' : '') + '</div></div>' +
    (view && view.unavailable ? '<p class="sub2 lv-conn">' + esc(view.unavailable) + '</p>' : '') +
    '<div class="opts cl-opts" id="opts" role="group" aria-label="Customer replies" data-errhost>' + opts.map((o, i) => '<button type="button" class="opt" data-reply="' + esc(o.id) + '">' + (i < 9 ? '<kbd class="k" aria-hidden="true">' + (i + 1) + '</kbd>' : '') + '<span class="cl-ot"><b>' + esc(o.label) + '</b></span></button>').join('') + '</div>' +
    (opts.length ? lcOtherReplies(view, first) : '');
}
/* What a real customer also does: names a time of their own, says nothing, says something Ria cannot place, hangs up. */
/* times a customer can name: every half hour inside the calling hours, up to half an hour before they close
   (a time already past today means tomorrow) */
function lcTimeChoices() {
  const a = parseHM(CONFIG.callingWindow.start), b = parseHM(CONFIG.callingWindow.end) - 30, now = istNow().mins;
  let out = '';
  for (let m = Math.ceil(a / 30) * 30; m <= b; m += 30) {
    const hm = String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
    out += '<option value="' + hm + '">' + (m <= now ? 'Tomorrow, ' : 'Today, ') + fmtTime(Math.floor(m / 60), m % 60) + '</option>';
  }
  return out;
}
function lcOtherReplies(view, first) {
  const timeOpt = (view.expect || []).find(o => o.takes === 'time');
  return '<div class="cl-more" data-errhost>' +
    (timeOpt ? '<div class="cl-time"><label for="clTime">' + esc(first) + ' names another time</label><select id="clTime">' + lcTimeChoices() + '</select>' +
      '<button type="button" class="btn btn-sm cl-q" id="clTimeGo" data-qreply="' + esc(timeOpt.id) + '">Say this time</button></div>' +
      '<div class="cl-time"><label for="clTimeWords">Or in ' + esc(first) + '\'s own words</label><input id="clTimeWords" class="search" type="text" maxlength="80" autocomplete="off" placeholder="tomorrow after six">' +
      '<button type="button" class="btn btn-sm cl-q" id="clTimeSay" data-qwords="' + esc(timeOpt.id) + '">Say it</button></div>' : '') +
    '<div class="cl-qs" role="group" aria-label="Other things the customer does"><span class="sub2">Or ' + esc(first) + '</span>' +
      '<button type="button" class="ld-link cl-q" data-qaction="silence">says nothing</button>' +
      '<button type="button" class="ld-link cl-q" data-qaction="unclear">says something unclear</button>' +
      '<button type="button" class="ld-link cl-q" data-qaction="hangup">hangs up</button></div>' +
    '<div class="cl-say"><label for="clSayText">Or type what ' + esc(first) + ' says, instead of speaking</label>' +
      '<div class="cl-say-row"><input id="clSayText" class="search" type="text" maxlength="500" autocomplete="off" placeholder="in their own words">' +
      '<button type="button" class="btn btn-sm cl-q" data-qunclear>Send as unclear</button></div></div></div>';
}
function lcPaintTray() {
  const t = $('#clTray'); const c = LC.calls[LC.sel]; if (!t || !c) return;
  const p = getPolicy(c.policyNo) || { first: c.name };
  t.innerHTML = lcTrayHtml(c, p);
  const f = $('#opts .opt'); const a = document.activeElement;
  if (f && (!a || a === document.body || (a.closest && a.closest('#opts')))) { try { f.focus({ preventScroll: true }); } catch (e) { /* ignore */ } }
}
/* the checks: before dialling from the server's own checks, the rest as the lines are said; after the call, the record */
function lcGuards(c) {
  const rec = c && c.status === 'ended' ? (S.calls || []).find(r => r.id === c.id) : null;
  if (rec && rec.checks) {
    const W = { dnc: 'Do-not-call list checked before dialling', hours: 'Dialled inside calling hours', ai: 'Says she is an AI in the first sentence', rec: 'Recording disclosed before any personal detail', id: 'Identity confirmed before policy details', card: 'No card, OTP or password taken; payment by link only' };
    return Object.keys(W).map(k => { const m = rec.checks[k]; const s = m.s === 'ok' ? 'on' : m.s === 'bad' ? 'warn' : 'na'; return { state: s, txt: k === 'hours' && m.s === 'bad' ? 'Started outside calling hours' : W[k], note: m.s === 'ok' ? '' : m.w }; });
  }
  const f = c ? c.flags : {}, started = !!c, wait = 'wait';
  return [
    { state: started ? 'on' : wait, txt: 'Do-not-call list checked before dialling' },
    c && c.outsideHours ? { state: 'warn', txt: 'Started outside calling hours', note: 'Allowed for a demo call in this browser: nobody is dialled' }
      : { state: started ? 'on' : wait, txt: started ? 'Dialled inside calling hours' : 'Dials only inside calling hours, ' + clHours() },
    { state: f.ai ? 'on' : wait, txt: c && c.voicemail ? 'Said she is an AI assistant in the voicemail' : 'Says she is an AI in the first sentence' },
    { state: f.rec ? 'on' : wait, txt: 'Recording disclosed before any personal detail' },
    { state: f.id ? 'on' : wait, txt: 'Identity confirmed before policy details' },
    { state: started ? 'on' : wait, txt: 'No card, OTP or password asked; payment by link only' }
  ];
}
function lcSide(p, c) {
  const d = daysLeft(p);
  const items = lcGuards(c);
  const n = k => items.filter(i => i.state === k).length;
  const SRW = { on: ' (done)', warn: ' (exception)', wait: ' (not yet)', na: '' };
  const rec = c && c.status === 'ended' ? (S.calls || []).find(r => r.id === c.id) : null;
  return (typeof cbQualHtml === 'function' ? cbQualHtml(c) : '') + '<section class="cl-sec cl-data"><h3>Call data</h3>' +
      '<dl class="cl-kv cl-money">' +
        '<dt>Renewal premium</dt><dd class="num">' + inr(p.renewal) + '</dd>' +
        '<dt>Last year</dt><dd class="num">' + (p.last ? inr(p.last) : 'Not supplied') + '</dd>' +
        '<dt>No-claim bonus</dt><dd class="num">' + (p.ncb ? p.ncb + '%' : 'None') + '</dd>' +
        (p.idv ? '<dt>Insured value (IDV)</dt><dd class="num">' + inr(p.idv) + '</dd>' : '') +
        (p.agreed ? '<dt>Chosen quote</dt><dd class="num">' + inr(p.agreed.premium) + '<span>' + esc(CONFIG.insurers[p.agreed.ins] || '') + '</span></dd>' : '') +
      '</dl>' +
      '<dl class="cl-kv">' +
        '<dt>Policy</dt><dd class="mono">' + esc(p.no) + '</dd>' +
        '<dt>Insurer</dt><dd>' + esc(CONFIG.insurers[p.ins] || p.ins) + '</dd>' +
        '<dt>Expiry</dt><dd>' + esc(fmtDate(p.expiry)) + '<span class="' + (d <= 7 ? 'cl-urg' : '') + '">' + clDaysText(d) + '</span></dd>' +
        '<dt>Other quotes</dt><dd>' + (p.quotes && p.quotes.length ? p.quotes.map(q => '<span class="cl-q1"><span>' + esc(CONFIG.insurers[q.ins] || q.ins) + '</span><span class="num">' + inr(q.premium) + '</span></span>').join('') : 'None supplied') + '</dd>' +
        '<dt>Messages by</dt><dd>' + (p.wa ? 'WhatsApp<span>Consent on file</span>' : 'SMS<span>No WhatsApp consent</span>') + '</dd>' +
        '<dt>Owner</dt><dd>' + esc(p.agent) + '</dd>' +
      '</dl></section>' +
    '<section class="cl-sec cl-gsec"><details class="cl-gd" id="clGd" open><summary><h3>Guardrails</h3><span class="cl-gd-n" id="clGdN">' + (!c ? items.length + ' checks on every call' : c.status === 'ended' ? n('on') + ' passed' + (n('warn') ? ', ' + n('warn') + ' exceptions' : '') + (n('na') ? ', ' + n('na') + ' not needed' : '') : n('on') + ' of ' + items.length + ' done') + '</span></summary>' +
      '<ul class="cl-checks" id="guards">' + items.map(i => '<li class="is-' + i.state + '"><span class="cl-ck" aria-hidden="true"></span><span>' + esc(i.txt) + (i.note ? '<span class="cl-na">' + esc(i.note) + '</span>' : '') + '<span class="sr-only">' + SRW[i.state] + '</span></span></li>').join('') + '</ul></details></section>' +
    lcRecSection(rec) +
    (rec && rec.messages && rec.messages.length ? '<section class="cl-sec" id="msgs"><h3>Messages sent</h3><div class="cl-msgs" id="msgList"><div class="cl-msghead"><span>From ' + esc(CONFIG.brokerName) + '</span><span class="mono">To ' + esc(p.phone) + '</span></div>' +
      rec.messages.map(m => '<div class="cl-msg"><div class="cl-msg-c"><span class="cl-chan">' + (m.channel === 'sms' ? 'SMS' : 'WhatsApp') + '</span><span>' + esc(TEMPLATES[m.kind] ? TEMPLATES[m.kind].name : '') + '</span></div>' +
        '<div class="bubble cl-bub" lang="' + esc(m.lang || rec.lang) + '">' + msgHtml(m.text) + '</div><div class="cl-msg-m"><span class="num">' + esc(m.time || '') + '</span></div></div>').join('') + liveMsgNote() + '</div></section>' : '');
}
/* The payoff: when the call ends the stage shows the result, as the server recorded it. */
function lcSummary(c) {
  const rec = (S.calls || []).find(r => r.id === c.id);
  const lead = (S.leads || []).find(l => l.policyNo === c.policyNo);
  if (!rec) return '<section class="cl-sum" aria-label="Call summary"><div class="cl-sum-top"><h2 class="cl-sum-out">' + esc(c.outcome && OUTCOMES[c.outcome] ? OUTCOMES[c.outcome].label : c.endStatus === 'no_answer' ? 'No answer' : 'Call ended') + '</h2></div><p class="cl-sum-what">Saving the outcome…</p></section>' + (typeof cbPostHtml === 'function' ? cbPostHtml(c) : '');
  const meta = OUTCOMES[rec.outcome] || { label: rec.outcome };
  const tone = lead ? leadTone(lead) : outcomeTone(rec.outcome);
  const tempTxt = lead ? (lead.temp === 'closed' ? (tone === 'stop' ? 'Do not call' : 'Closed') : lead.temp.charAt(0).toUpperCase() + lead.temp.slice(1) + ' lead') : '';
  const nextP = S.policies.filter(x => !noCallWord(x) && x.no !== c.policyNo && !x.callbackAt && !liveCallOn(x.no)).sort((a, b) => daysLeft(a) - daysLeft(b))[0];
  const role = lead ? (CONFIG.team[lead.agent] || {}).role || '' : '';
  const old = c.sumPainted ? ' cl-old' : '';
  c.sumPainted = true;
  return '<section class="cl-sum' + old + '" aria-label="Call summary">' +
    '<div class="cl-sum-top"><h2 class="cl-sum-out">' + esc(meta.label) + '</h2>' + (tempTxt ? '<span class="pill ' + toneClass(tone) + '">' + esc(tempTxt) + '</span>' : '') + '</div>' +
    '<p class="cl-sum-what">' + esc(rec.summary) + '</p>' +
    '<dl class="cl-sum-kv">' +
      (lead ? '<div class="cl-sk-prem"><dt>Premium</dt><dd class="fig">' + inr(lead.premium) + '</dd></div>' : '') +
      '<div class="cl-sk-next"><dt>Next action</dt><dd>' + esc(rec.next) + '</dd></div>' +
      '<div class="cl-sk-own"><dt>Owner</dt><dd>' + esc(rec.agent) + (role ? '<span>' + esc(role) + '</span>' : '') + '</dd></div>' +
    '</dl>' +
    '<div class="cl-sum-act" data-errhost>' + (lead ? '<button type="button" class="btn cl-b1" data-goto="leads">View on lead board</button>' : '') + '<button type="button" class="btn cl-b2" data-logopen="' + esc(rec.policyNo) + '" data-cpcall="' + esc(rec.id) + '">Open in call log</button>' +
      (nextP ? '<button type="button" class="btn cl-b2" data-callnext="' + esc(nextP.no) + '">Call next: ' + esc(nextP.first) + '</button>' : '') + '</div></section>' +
    (typeof cbPostHtml === 'function' ? cbPostHtml(c) : '');
}

/* ---------- events ---------- */
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button'); if (!t || t.disabled || !S) return;
  if (t.dataset.call) { lcStart(t.dataset.call, t, 'list'); return; }
  if (!t.closest('#view-call')) return;
  if (t.id === 'btnStart') { lcStart(lcPolicyPick(), t, 'call'); return; }
  if (t.dataset.callnext) { LC.sel = null; S.ui.pick = t.dataset.callnext; lcPaint(); return; }
  if (t.id === 'btnStop') { if (LC.sel) lcStop(LC.sel, t); return; }
  if (t.dataset.replay) { lcRecPlay(t.dataset.replay, t); return; }
  if (t.dataset.dlrec) { lcRecDl(t.dataset.dlrec, t); return; }
  if (t.dataset.qunclear !== undefined) {
    /* RR-229 text test mode: what the customer would have said, typed instead of spoken */
    const inp = $('#clSayText'); const v = inp ? inp.value.trim().slice(0, 500) : '';
    if (LC.sel) lcReply(LC.sel, v ? { action: 'unclear', text: v } : { action: 'unclear' }, t);
    return;
  }
  if (t.dataset.inviteAccept) { lcAccept(t.dataset.inviteAccept); return; }
  if (t.dataset.inviteDecline) { lcDecline(t.dataset.inviteDecline, t); return; }
  if (t.dataset.reply) { if (LC.sel) lcReply(LC.sel, t.dataset.reply, t); return; }
  if (t.dataset.qaction) { if (LC.sel) lcReply(LC.sel, { action: t.dataset.qaction }, t); return; }
  if (t.dataset.qreply) {
    const inp = $('#clTime'); const v = inp ? inp.value : '';
    if (!v) return;
    const words = inp.options[inp.selectedIndex].textContent;
    if (LC.sel) lcReply(LC.sel, t.dataset.qreply, t, { time: v, text: 'Call me ' + lowerFirst(words.replace(', ', ' at ')) });
    return;
  }
  if (t.dataset.qwords) {
    /* the server reads the time from the words, as it does on a real call; words it cannot read are unclear to Ria */
    const inp = $('#clTimeWords'); const v = inp ? inp.value.trim() : '';
    if (!v) { liveShowError(t, 'Write the time as the customer would say it, for example: tomorrow after six.'); if (inp) inp.focus(); return; }
    if (LC.sel) lcReply(LC.sel, t.dataset.qwords, t, { time: v, text: v });
    return;
  }
  if (t.dataset.lcsel) { if (LC.sel !== t.dataset.lcsel) RV.stop(); LC.sel = t.dataset.lcsel; lcPaint(); return; }
  if (t.dataset.lang) { S.ui.lang = t.dataset.lang; S.ui.langFor = lcPolicyPick(); lcPaint(); return; }
});
document.addEventListener('change', e => {
  if (!S) return;
  if (e.target.id === 'cPick') { S.ui.pick = e.target.value; S.ui.lang = null; const c = LC.calls[LC.sel]; if (c && !lcActive(c)) LC.sel = null; lcPaint(); const s = $('#cPick'); if (s) s.focus(); }
  if (e.target.id === 'clPlay') { S.ui.playCustomer = !!e.target.checked; lcPaint(); const s = $('#clPlay'); if (s) s.focus(); }
  if (e.target.id === 'clSound') { RV.setOn(!!e.target.checked); lcPaint(); const s = $('#clSound'); if (s) s.focus(); }
});
document.addEventListener('keydown', e => {
  /* RR-229: Enter in the typed-customer box sends it, like the Send button; the Enter that only
     finishes an input-method composition (typing in an Indian language) sends nothing */
  if (e.key === 'Enter' && !e.isComposing && e.target && e.target.id === 'clSayText') {
    const b = document.querySelector('[data-qunclear]'); if (b && !b.disabled) { e.preventDefault(); b.click(); }
    return;
  }
  if (!S || S.ui.tab !== 'call' || !/^[1-9]$/.test(e.key) || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName || '')) return;
  const b = $$('#opts .opt')[Number(e.key) - 1]; if (b && !b.disabled) { e.preventDefault(); b.click(); }
});
window.addEventListener('resize', () => { if (S && S.ui.tab === 'call') lcWave(LC.calls[LC.sel]); });
