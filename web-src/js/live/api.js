/* =====================================================================
   Live mode: talking to the server. Every change a person makes goes to the
   server as a command (POST /api/cmd/<name>); the screens re-draw from the state
   the server returns. Nothing about money, do not call or consent is changed on
   screen before the server has said yes.
   ===================================================================== */
const LIVE = { user: null, state: null, sync: null, source: null, refreshTimer: 0, refreshing: null, again: false, inflight: {}, booted: false, sso: null };

class ApiError extends Error {
  constructor(status, code, message) { super(message); this.name = 'ApiError'; this.status = status; this.code = code; }
}

/* One request. Changes carry X-Requested-With: fetch, which the server requires of every change. */
async function api(method, path, body) {
  const headers = { 'X-Requested-With': 'fetch', Accept: 'application/json' };
  const init = { method, headers, credentials: 'same-origin', cache: 'no-store' };
  if (body !== undefined) { headers['Content-Type'] = 'application/json'; init.body = JSON.stringify(body); }
  let res;
  try { res = await fetch(path, init); }
  catch (e) { liveOffline(); throw new ApiError(0, 'offline', 'The server cannot be reached. Check the connection and try again.'); }
  if (res.status >= 502 && res.status <= 504) liveOffline(); else liveOnline();
  /* the server says on every reply whether the Halley Desk shared sign-in is on here ('on'), is the only way in
     ('only'), or is off (no header) */
  LIVE.sso = res.headers.get('x-hd-sign-in') || null;
  let data = null;
  try { data = await res.json(); } catch (e) { data = null; }
  if (res.ok && data && data.ok !== false) return data;
  const err = (data && data.error) || {};
  const code = err.code || (res.status === 401 ? 'signed_out' : 'internal');
  const message = err.message || (res.status >= 500 ? 'The server could not do this just now. Try again in a minute.' : 'This did not work. Reload the page and try again.');
  if (code === 'signed_out' && path !== '/api/login') liveSignedOut();
  if (code === 'password_change_required') livePasswordNeeded();
  throw new ApiError(res.status, code, message);
}

/* Where a refusal is shown: next to the control that asked for it, in plain words, until the screen re-draws. */
function liveShowError(el, message) {
  if (!el || !el.isConnected) { toast(message); return; }
  const host = el.closest('[data-errhost]') || el.parentElement;
  if (!host) { toast(message); return; }
  const old = host.querySelector(':scope > .lv-err'); if (old) old.remove();
  const p = document.createElement('p'); p.className = 'lv-err'; p.setAttribute('role', 'alert'); p.textContent = message;
  host.appendChild(p);
}
function liveClearError(el) { const host = el && (el.closest('[data-errhost]') || el.parentElement); const old = host && host.querySelector(':scope > .lv-err'); if (old) old.remove(); }

/* Run one command. The control is disabled while the request is out; on success the state is fetched again
   before the promise settles, so the screen shows what the server now holds. Returns { ok, result } or
   { ok: false, error }. */
async function cmd(name, args, o) {
  o = o || {};
  const el = o.el || null, key = o.key || name + ':' + JSON.stringify(args || {});
  if (LIVE.inflight[key]) return { ok: false, error: new ApiError(0, 'busy', 'Already on its way.') };
  LIVE.inflight[key] = true;
  const was = el ? el.disabled : false;
  if (el) { el.disabled = true; el.setAttribute('aria-busy', 'true'); liveClearError(el); }
  try {
    const r = await api('POST', '/api/cmd/' + encodeURIComponent(name), args || {});
    if (o.keepTyped) liveForget(o.keepTyped);
    if (o.then) o.then(r.result);
    await liveSync();
    if (o.ok) toast(o.ok);
    return { ok: true, result: r.result };
  } catch (e) {
    if (e.code !== 'signed_out' && e.code !== 'password_change_required') {
      liveShowError(o.at || el, e.message);
      /* someone else changed it first: show what the server now holds, and keep the reason in view */
      if (e.status === 409 || e.status === 404) {
        const host = o.at || el, hostId = host && host.id;
        liveRefresh().then(() => {
          if (host && host.isConnected) return;
          const again = hostId && document.getElementById(hostId);
          if (again) liveShowError(again, e.message); else toast(e.message);
        }).catch(() => { /* the bar says the server cannot be reached */ });
      }
    }
    return { ok: false, error: e };
  } finally {
    delete LIVE.inflight[key];
    if (el && el.isConnected) { el.disabled = was; el.removeAttribute('aria-busy'); }
  }
}

/* A file from the server (GET /api/export/<name> and the import's rejected rows), saved under the name it gives. */
async function liveDownload(path, el, fallbackName) {
  if (el) { el.disabled = true; liveClearError(el); }
  try {
    let res;
    try { res = await fetch(path, { credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' }, cache: 'no-store' }); }
    catch (e) { throw new ApiError(0, 'offline', 'The server cannot be reached. Check the connection and try again.'); }
    if (!res.ok) {
      let msg = 'The file could not be made. Try again.';
      try { const d = await res.json(); if (d && d.error && d.error.message) msg = d.error.message; if (d && d.error && d.error.code === 'signed_out') liveSignedOut(); } catch (e) { /* not JSON */ }
      throw new ApiError(res.status, 'download', msg);
    }
    const cd = res.headers.get('content-disposition') || '';
    const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="([^"]+)"/i.exec(cd);
    const name = m ? decodeURIComponent(m[1]) : (fallbackName || 'download.csv');
    liveSaveBlob(await res.blob(), name);
    toast('Saved as ' + name + '.');
    return true;
  } catch (e) {
    liveShowError(el, e.message);
    return false;
  } finally { if (el && el.isConnected) el.disabled = false; }
}
function liveSaveBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.hidden = true; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch (e) { /* already gone */ } }, 4000);
}
function liveSaveText(text, name) { liveSaveBlob(new Blob([text], { type: 'text/csv;charset=utf-8' }), name); toast('Saved as ' + name + '.'); }

/* ---------- Live updates (server-sent events) ---------- */
function liveConnect() {
  if (LIVE.source) return;
  /* a new EventSource forgets the browser's Last-Event-ID, so the id is passed on to get the missed call events */
  const resume = LIVE.lastEventId ? '?lastEventId=' + encodeURIComponent(LIVE.lastEventId) : '';
  const es = new EventSource('/api/events' + resume, { withCredentials: true });
  const keepId = ev => { if (ev.lastEventId) LIVE.lastEventId = ev.lastEventId; };
  LIVE.source = es;
  es.addEventListener('changed', ev => { let d = null; try { d = JSON.parse(ev.data); } catch (e) { /* no number: catch up anyway */ } liveChanged(d); });
  es.addEventListener('call', ev => { keepId(ev); try { liveCallEvent(JSON.parse(ev.data)); } catch (e) { console.error(e); } });
  es.addEventListener('handover', ev => {
    try { const d = JSON.parse(ev.data); if (d && d.text) toast(d.text); } catch (e) { /* ignore a malformed event */ }
    liveSyncSoon();
  });
  es.addEventListener('signed_out', () => { liveDisconnect(); liveSignedOut(); });
  es.addEventListener('ready', ev => { keepId(ev); liveOnline(); if (LIVE.booted) liveSyncSoon(); });
  es.onerror = () => {
    liveOffline();
    if (es.readyState !== EventSource.CLOSED) return; // the browser reconnects by itself
    liveDisconnect();
    setTimeout(() => { api('GET', '/api/me').then(() => liveConnect()).catch(() => { /* signed out: the sign-in screen is showing */ }); }, 5000);
  };
}
/* The connection to the server: lost (the server restarts, the network drops) and back. A short drop is not
   shown; a longer one says plainly that the screen may be out of date, until the stream is back and the state
   has been fetched again. */
function liveOffline() {
  if (LIVE.offTimer || LIVE.offline) return;
  LIVE.offTimer = setTimeout(() => { LIVE.offTimer = 0; LIVE.offline = true; renderLiveBar(); }, 2500);
}
function liveOnline() {
  clearTimeout(LIVE.offTimer); LIVE.offTimer = 0;
  if (LIVE.offline) {
    LIVE.offline = false; renderLiveBar();
    /* the server answers again: the live updates come back now, not at the browser's next retry */
    if (LIVE.booted && LIVE.user && (!LIVE.source || LIVE.source.readyState !== 1)) { liveDisconnect(); liveConnect(); }
  }
}
/* One bar above every screen for what everyone must know: the server cannot be reached, or all calling is stopped. */
function renderLiveBar() {
  const bar = $('#liveBar'); if (!bar) return;
  let html = '';
  if (LIVE.offline) html = '<p class="lv-bar-t"><b>The server cannot be reached.</b> What you see may be out of date, and changes cannot be saved. This page reconnects by itself.</p>';
  else if (S && CONFIG.callingPaused && CONFIG.callingPaused.on) {
    const p = CONFIG.callingPaused;
    html = '<p class="lv-bar-t"><b>All calling is stopped.</b> ' + esc(CONFIG.agentVoiceName) + ' makes no calls and sends no messages' +
      (p.by ? ' since ' + esc(p.by) + ' stopped it' + (p.at ? ' ' + esc(tmWhenLower(p.at)) : '') : '') + '.' + (p.reason ? ' Reason: ' + esc(p.reason) + '.' : '') +
      (can('rules') ? '' : ' Only an administrator can start it again.') + '</p>' +
      (can('rules') ? '<button type="button" class="btn btn-sm" data-goto="rules" data-ruanchor="ruStop">Go to Stop all calling</button>' : '');
  }
  if (bar.innerHTML !== html) bar.innerHTML = html;
  bar.hidden = !html;
  bar.classList.toggle('lv-bar-off', !!LIVE.offline);
}
function liveDisconnect() { if (LIVE.source) { try { LIVE.source.close(); } catch (e) { /* closed */ } LIVE.source = null; } }
/* Several changes in a row are fetched once (a command writes one change; the scheduler may write a few together). */
function liveSyncSoon(always) {
  if (always !== false) LIVE.unnumbered = true;
  clearTimeout(LIVE.refreshTimer);
  LIVE.refreshTimer = setTimeout(() => {
    /* the page's own command may have caught up already in the meantime */
    if (!LIVE.unnumbered && LIVE.sync && !(LIVE.want > LIVE.sync.version)) return;
    /* a request is out: it checks the announced number when it comes back (liveCaughtUp) */
    if (LIVE.refreshing) { if (LIVE.unnumbered) LIVE.again = true; LIVE.unnumbered = false; return; }
    LIVE.unnumbered = false;
    liveSync().catch(e => console.error(e));
  }, 40);
}
