/* =====================================================================
   Live mode: the state from the server (GET /api/state) put where the screens
   read it. S keeps the collections the demo kept (policies, leads, calls, audit,
   handovers ...); CONFIG gets the broker's rules; TEMPLATES the message wording.
   S.ui (what the person is doing: tab, filters, open cards) survives every
   refresh, and so do the text being typed, focus and scroll position.
   ===================================================================== */
function liveFreshUi() {
  return { tab: 'renewals', bucket: 30, search: '', selected: null, tplLang: null, tplKind: 'payment', lang: null, pick: null, flashLead: null, bump: {},
    logSel: null, logFilter: 'all', rnOwner: 'all', ldOwner: 'all', taskOwner: 'all', acPerson: 'all', acKind: 'all', ldForm: null, ldOpen: {},
    cpPart: 'script', cpRec: null, cpConsF: 'all', cpForm: null, scSort: 'estimate', scOpen: null, ruForm: null };
}
/* An India date ('2026-11-22') as the local-midnight Date the screens count days with. */
function liveDay(d) { if (!d) return null; if (d instanceof Date) return d; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d)); return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null; }
function liveClock(at) { if (!at) return ''; const p = istParts(at); return fmtTime(p.h, p.mi); }
function liveDayWord(at) { const d = liveDay(istDateIso(at)); const n = diffDays(d, TODAY); return n <= 0 ? 'Today' : n === 1 ? 'Yesterday' : fmtShort(d); }
function langName(code) {
  const l = ((LIVE.state && LIVE.state.langs) || []).find(x => x.code === code);
  return l ? l.name : code === 'ta' ? 'Tamil' : code === 'en' ? 'English' : String(code || '');
}
function langNative(code) { const l = ((LIVE.state && LIVE.state.langs) || []).find(x => x.code === code); return l ? l.nativeName : langName(code); }
/* The languages Ria may speak: switched on in Rules and with a language pack. */
function liveLangs() { return ((LIVE.state && LIVE.state.langs) || []).filter(l => l.enabled); }

/* One record from the server in the shape the screens read: dates as the local-midnight Date the screens count
   days with, clock words, the demo's derived names. Used for the whole state and for each record of a delta. */
function livePolicy(p) {
  return Object.assign({}, p, {
    expiry: liveDay(p.expiry),
    callbackAt: p.callbackAt ? Object.assign({}, p.callbackAt, { date: liveDay(p.callbackAt.date) }) : null,
    events: (p.events || []).map(e => Object.assign({}, e, { time: liveClock(e.at), day: diffDays(liveDay(istDateIso(e.at)), TODAY) })),
    timeline: (p.timeline || []).map(t => Object.assign({}, t, { date: liveDay(t.date), title: t.what + (t.when ? ', ' + t.when : '') })),
    first: p.first || String(p.name || '').split(' ')[0],
    firstTa: p.nameTa ? p.nameTa.split(' ')[0] : '',
    nameTa: p.nameTa || p.name,
  });
}
function liveLead(l) {
  return Object.assign({}, l, {
    no: l.policyNo, days: l.at ? diffDays(liveDay(istDateIso(l.at)), TODAY) : 0, time: l.time || liveClock(l.at),
    notes: l.notes || [], history: l.history || [], lost: l.lost || null, payment: l.payment || null, handler: l.handler || null,
  });
}
function liveCall(x) {
  return Object.assign({}, x, {
    seed: false, day: liveDayWord(x.at), clock: x.clock || liveClock(x.at), time: liveDayWord(x.at) + ', ' + (x.clock || liveClock(x.at)),
    today: istDateIso(x.at) === LIVE.state.today, messages: (x.messages || []).map(m => Object.assign({}, m, { time: m.time || liveClock(m.at) })), log: x.log && x.log.length ? x.log : null,
  });
}
function liveAudit(e) { return Object.assign({}, e, { user: e.who, policy: e.policyNo || '' }); }
/* the people a customer can belong to, with the words shown under their name */
function liveTeamConfig(team) {
  CONFIG.team = {};
  (team || []).forEach(m => { CONFIG.team[m.name] = { role: m.title || tmRoleWord(m.role) }; });
}

function liveHydrate(st) {
  LIVE.state = st;
  TODAY = liveDay(st.today) || TODAY;
  const c = st.config;
  Object.assign(CONFIG, {
    brokerName: c.brokerName, agentVoiceName: c.agentVoiceName || 'Ria', agentVoiceNameTa: (c.agentNameByLang || {}).ta || c.agentVoiceName,
    insurers: c.insurers || {}, cadenceDays: (c.cadenceDays || []).slice().sort((a, b) => b - a), callingWindow: c.callingWindow,
    maxAttempts: c.maxAttempts, retryGapHours: c.retryGapHours, maxCallsPerCycle: c.maxCallsPerCycle,
    transferDesk: c.transferDesk, transferBackup: c.transferBackup, handoverWaitSecs: c.handoverWaitSecs, holdoutPct: c.holdoutPct,
    money: c.money || {}, languages: c.languages, callingPaused: c.callingPaused || { on: false, reason: '', by: '', at: null }, paymentLinkBase: c.paymentLinkBase || '', callerId: c.callerId || '', admin: c.admin || { name: '' },
  });
  liveTeamConfig(st.team);
  /* message wording, per enabled language */
  TEMPLATES = {};
  (st.messages.keys || []).forEach(k => {
    TEMPLATES[k] = { name: st.messages.names[k] || k };
    Object.keys(st.messages.byLang || {}).forEach(l => { TEMPLATES[k][l] = st.messages.byLang[l][k]; });
  });
  const ui = (S && S.ui) || liveFreshUi();
  S = {
    policies: st.policies.map(livePolicy), leads: st.leads.map(liveLead), calls: st.calls.map(liveCall),
    audit: st.audit.map(liveAudit),
    handovers: st.handovers, inbound: st.inbound, complaints: st.complaints, consentLog: st.consentLog,
    team: st.team, user: st.user, tasks: st.tasks, dashboard: st.dashboard, score: st.score, script: st.script,
    compliance: st.compliance, imports: st.imports, importContract: st.importContract, live: st.live,
    connections: st.connections, status: st.status, rulesInfo: st.rulesInfo, langs: st.langs,
    source: { kind: 'live' }, demo: !!st.demo, ui,
  };
  if (!ui.tplLang || !TEMPLATES.payment || TEMPLATES.payment[ui.tplLang] == null) ui.tplLang = (liveLangs()[0] || { code: 'en' }).code;
}

/* ---------- What the person was doing, kept across a re-draw ---------- */
const KEEP = { forget: {} };
function liveForget(ids) { (Array.isArray(ids) ? ids : [ids]).forEach(id => { KEEP.forget[id] = true; }); }
function liveSnapshot() {
  const main = $('#main'); if (!main) return null;
  const a = document.activeElement;
  const snap = { values: {}, focus: a && a.id && main.contains(a) ? a.id : null, sel: null, scrollY: window.scrollY, scrolls: {} };
  if (snap.focus && typeof a.selectionStart === 'number') { try { snap.sel = [a.selectionStart, a.selectionEnd]; } catch (e) { snap.sel = null; } }
  $$('#main input[id], #main textarea[id]').forEach(el => {
    if (el.type === 'file' || el.type === 'checkbox' || el.type === 'radio' || el.readOnly) return;
    if (el.value !== el.defaultValue) snap.values[el.id] = el.value;
  });
  $$('#main select[id]').forEach(el => { if (el.dataset.keep === '1' || el.closest('form, .ld-form, .ru-form, .lv-form')) snap.values[el.id] = el.value; });
  $$('#main .table-wrap[id], #main .transcript[id], #main [data-keepscroll]').forEach(el => { const k = el.id || el.dataset.keepscroll; if (k) snap.scrolls[k] = el.scrollTop; });
  return snap;
}
function liveRestore(snap) {
  if (!snap) return;
  Object.keys(snap.values).forEach(id => {
    if (KEEP.forget[id]) return;
    const el = document.getElementById(id); if (!el) return;
    if (el.tagName === 'SELECT') { if (Array.from(el.options).some(o => o.value === snap.values[id])) el.value = snap.values[id]; }
    else el.value = snap.values[id];
  });
  KEEP.forget = {};
  Object.keys(snap.scrolls).forEach(k => { const el = document.getElementById(k) || $('[data-keepscroll="' + k + '"]'); if (el) el.scrollTop = snap.scrolls[k]; });
  if (snap.focus) {
    const el = document.getElementById(snap.focus);
    if (el && document.activeElement !== el) { try { el.focus({ preventScroll: true }); if (snap.sel && typeof el.setSelectionRange === 'function') el.setSelectionRange(snap.sel[0], snap.sel[1]); } catch (e) { /* not focusable now */ } }
  }
  if (Math.abs(window.scrollY - snap.scrollY) > 2) { try { window.scrollTo(0, snap.scrollY); } catch (e) { /* ignore */ } }
}

/* ---------- Catching up with the server ----------
   The whole state is fetched once (and again only when the page cannot catch up otherwise). After that, every
   `changed` event carries a number; the page asks for what changed since the number it holds
   (GET /api/state/delta) and merges it: the records of each policy named in it are replaced by the ones sent,
   the whole-list figures (dashboard, counts, tasks, estimates) are replaced, new Activity entries are put on top.
   The server falls back to the whole state (full: true) when the page is too far behind, the server restarted or
   the change was to the whole list (the rules, a list import). */
const BY_NEWEST = (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
const BY_EXPIRY = (a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : a.no.localeCompare(b.no));
const GROUPS = [
  ['leads', liveLead, BY_NEWEST], ['calls', liveCall, BY_NEWEST], ['inbound', null, BY_NEWEST], ['complaints', null, BY_NEWEST],
  ['consentLog', null, BY_NEWEST], ['handovers', null, (a, b) => (a.raisedAt < b.raisedAt ? 1 : -1)],
];
function liveAuditTop() { const a = LIVE.state && LIVE.state.audit; let n = 0; (a || []).forEach(e => { const v = Number(e.id); if (v > n) n = v; }); return n; }

/** merge one delta into what the page holds; false when the page must fetch the whole state instead */
function liveMerge(d) {
  const st = LIVE.state;
  if (!st || d.today !== st.today) return false;
  const named = new Set(d.groups.map(g => g.policyNo));
  if (named.size) {
    const sent = d.groups.filter(g => g.policy);
    st.policies = st.policies.filter(p => !named.has(p.no)).concat(sent.map(g => g.policy)).sort(BY_EXPIRY);
    const kept = S.policies.filter(p => !named.has(p.no)).concat(sent.map(g => livePolicy(g.policy)));
    const byNo = new Map(st.policies.map((p, i) => [p.no, i]));
    kept.sort((a, b) => byNo.get(a.no) - byNo.get(b.no));
    kept.forEach((p, i) => { p.idx = i; });
    S.policies = kept;
    GROUPS.forEach(([k, map, order]) => {
      const fresh = [];
      d.groups.forEach(g => { (g[k] || []).forEach(x => fresh.push(x)); });
      st[k] = st[k].filter(x => !named.has(x.policyNo)).concat(fresh).sort(order);
      S[k] = map ? S[k].filter(x => !named.has(x.policyNo)).concat(fresh.map(map)).sort(order) : st[k];
    });
  }
  if (d.audit && d.audit.length) {
    const have = new Set(st.audit.map(e => e.id));
    const add = d.audit.filter(e => !have.has(e.id));
    st.audit = add.concat(st.audit).slice(0, 3000);
    S.audit = add.map(liveAudit).concat(S.audit).slice(0, 3000);
  }
  ['now', 'user', 'team', 'handoverRule', 'tasks', 'dashboard', 'score', 'compliance', 'imports', 'status'].forEach(k => { if (d[k] !== undefined) { st[k] = d[k]; if (k !== 'now') S[k] = d[k]; } });
  st.live = Object.assign({}, st.live, { calls: d.live.calls }); S.live = st.live;
  Object.assign(st.rulesInfo, d.rulesInfo); S.rulesInfo = st.rulesInfo;
  liveTeamConfig(st.team);
  return true;
}

/* a change announced while a request was out, and not in what came back, is fetched now */
function liveCaughtUp() { if (LIVE.sync && LIVE.want > LIVE.sync.version) liveSyncSoon(false); }

/* The whole state, drawn. Calls that overlap are joined into one more fetch. */
async function liveRefresh() {
  if (LIVE.refreshing) { LIVE.again = true; return LIVE.refreshing; }
  LIVE.refreshing = (async () => {
    try {
      do {
        LIVE.again = false;
        const r = await api('GET', '/api/state');
        const snap = LIVE.booted ? liveSnapshot() : null;
        LIVE.sync = r.sync || null;
        liveHydrate(r.state);
        if (LIVE.booted) { liveRenderAll(); liveRestore(snap); }
      } while (LIVE.again);
    } finally { LIVE.refreshing = null; liveCaughtUp(); }
  })();
  return LIVE.refreshing;
}

/* What changed since the version the page holds, merged and drawn; the whole state when that is not possible. */
async function liveSync() {
  if (!S) return; // signed out: the sign-in screen is showing
  if (!LIVE.sync || !LIVE.state) return liveRefresh();
  if (LIVE.refreshing) { LIVE.again = true; return LIVE.refreshing; }
  LIVE.refreshing = (async () => {
    let full = false;
    try {
      do {
        LIVE.again = false;
        const q = '?since=' + LIVE.sync.version + '&epoch=' + encodeURIComponent(LIVE.sync.epoch) + '&audit=' + liveAuditTop();
        const r = await api('GET', '/api/state/delta' + q);
        if (!S || !LIVE.state) break; // signed out while the request was out
        if (r.delta.full || !r.sync) { full = true; break; }
        const snap = LIVE.booted ? liveSnapshot() : null;
        if (!liveMerge(r.delta)) { full = true; break; }
        LIVE.sync = r.sync;
        if (LIVE.booted) { liveRenderAll(); liveRestore(snap); }
        /* a change announced while this request was out is in it already when its number is not above the one received */
        if (LIVE.want > LIVE.sync.version) LIVE.again = true;
      } while (LIVE.again);
    } finally { LIVE.refreshing = null; liveCaughtUp(); }
    if (full) await liveRefresh();
  })();
  return LIVE.refreshing;
}
/* a `changed` event: nothing to do when the page already holds that change (its own command, merged already) */
function liveChanged(e) {
  if (!e || typeof e.version !== 'number') { if (LIVE.refreshing) LIVE.again = true; liveSyncSoon(); return; }
  if (LIVE.sync && e.version <= LIVE.sync.version) return;
  LIVE.want = Math.max(LIVE.want || 0, e.version);
  if (!LIVE.refreshing) liveSyncSoon(false);
}
/* everything that depends on the state, the open screen included */
function liveRenderAll() {
  renderAll();
  renderUserBox(); renderConnChip(); renderHandovers(); tmRenderActivityCount(); renderTaskCount(); renderLiveBar();
}
