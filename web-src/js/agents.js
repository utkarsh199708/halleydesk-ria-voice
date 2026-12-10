/* =====================================================================
   Voice agents: the list of agents and the agent builder (shell, header, section menu, autosave, View changes,
   Versions, publish) and the sections Overview, Voice and models, Conversation and Transfer. Owner: UI part 1.
   Other sections (Inputs, Script, Tools, After call: agents-script.js / agents-tools.js) register with abSection().

   ---------- API for section files (globals; all names start with ab) ----------
   abSection({ key, order, label, render, bind })
       key     one of AGENT_SECTIONS: 'overview' 'voice' 'inputs' 'script' 'conversation' 'tools' 'transfer' 'afterCall'
       order   number; the menu is sorted by it (overview 10, voice 20, inputs 30, script 40, conversation 50,
               tools 60, transfer 70, afterCall 80). Registering a key again replaces the earlier one.
       label   string, or (agent, draft) => string (for example 'Approved script' / 'Prompt')
       render  (agent, draft, ro) => html string. draft = the working copy (abDraft()), ro = read only (not an admin,
               or the agent is archived, or someone else saved it first). The builder puts the section's issues above it.
       bind    optional (root, agent) => void, called after every render with the section's root element.
   abDraft()               the working copy of the open agent: a deep clone of agent.draft with every unsaved edit
                           applied. Safe to change; nothing is kept until abEdit is called.
   abEdit(section, value)  replace one whole section of the working copy, mark it unsaved, autosave ~800 ms after
                           the last edit. Does not re-draw; call abRender() when the screen must show the change.
   abSaveNow()             save the unsaved sections now (agents.update {id, rev, patch}); resolves true when saved.
   abRender()              re-draw the open builder (keeps focus and scroll).
   abOpenAgent()           the open AgentView (or null); abAgentById(id); abAgents(); abCatalog(); abConnections()
   abIssues(agent, section?)  the agent's issues, of one section when given ({section, level 'fix'|'warn', text})
   abIsAdmin()             whether the person may edit agents
   Field helpers (each returns an html string; `name` is the path in the config, 'section.a.b', and the field is
   saved by itself through data-ab: no bind needed. ids are 'ab-' + the path with dots as dashes):
     abToggle(name, label, checked, hint)                       a switch (role=switch)
     abSelect(name, options, value, {label, hint, type})       options [[value, label], ...] or [{value, label}]
     abNumber(name, value, {label, hint, min, max, step, suffix, int})
     abRange(name, value, {label, hint, min, max, step, unit, int})
     abText(name, value, {label, hint, max, placeholder, csv})    csv: a comma list kept as an array
     abTextarea(name, value, {label, hint, max, rows})
     abRadios(name, options, value, {label, hint, tiles})      options [[value, label, hint], ...]
     abCard(title, html, {hint, cls})                          a titled card
   Types for data-ab (data-abt): 'text' (default), 'int', 'num', 'csv', 'bool' (select of 'true'/'false').
   Every helper disables itself while the builder is read only.
   ===================================================================== */
const AB_SECTIONS = [];
function abSection(def) {
  const i = AB_SECTIONS.findIndex(s => s.key === def.key);
  if (i >= 0) AB_SECTIONS.splice(i, 1);
  AB_SECTIONS.push(def); AB_SECTIONS.sort((a, b) => a.order - b.order);
}
const AB_KEYS = ['overview', 'voice', 'inputs', 'script', 'conversation', 'tools', 'transfer', 'afterCall'];
const AB_KEY_LABEL = { overview: 'Overview', voice: 'Voice and models', inputs: 'Inputs', script: 'Script', conversation: 'Conversation', tools: 'Tools', transfer: 'Transfer', afterCall: 'After call' };
const AB_PURPOSE = { renewals: 'Renewals', support: 'Support', collections: 'Collections', other: 'Other' };
const AB_MODE = { scripted: 'Scripted (approved lines)', prompted: 'Prompted (language model)' };
const AB_EMPTY_CATALOG = { purposes: [], modes: [], langs: [], stt: [], tts: [], llm: [], inputTypes: [], builtinVars: [], serverLlm: false, speech: 'none' };
const AB_TARGET_MS = 1200;
/* what the builder holds in this browser: unsaved edits per agent, the open dialog, small screen choices */
const AB = { works: {}, modal: null, llmOther: {}, pubFocus: null, restored: false };

/* ---------- The state: S.agents, S.integrations, S.agentCatalog ----------
   live/state.js builds S from a fixed list of keys; the agent builder's three keys are copied on here, for the whole
   state and for a delta, without changing that file. */
if (typeof liveHydrate === 'function') {
  const abHydrate0 = liveHydrate;
  liveHydrate = function (st) { abHydrate0(st); abCopyState(st); };
}
if (typeof liveMerge === 'function') {
  const abMerge0 = liveMerge;
  liveMerge = function (d) {
    const ok = abMerge0(d);
    if (ok && LIVE.state) { ['agents', 'integrations', 'agentCatalog'].forEach(k => { if (d && d[k] !== undefined) LIVE.state[k] = d[k]; }); abCopyState(LIVE.state); }
    return ok;
  };
}
function abCopyState(st) { if (!S || !st) return; S.agents = st.agents || []; S.integrations = st.integrations || []; S.agentCatalog = st.agentCatalog || null; }
function abAgents() { return (S && S.agents) || (LIVE.state && LIVE.state.agents) || []; }
function abCatalog() { const c = (S && S.agentCatalog) || (LIVE.state && LIVE.state.agentCatalog); return c ? Object.assign({}, AB_EMPTY_CATALOG, c) : AB_EMPTY_CATALOG; }
function abConnections() { return (S && S.integrations) || (LIVE.state && LIVE.state.integrations) || []; }
function abAgentById(id) { return abAgents().find(a => a.id === id) || null; }
function abOpenAgent() { return S && S.ui && S.ui.abAgent ? abAgentById(S.ui.abAgent) : null; }
function abIssues(agent, section) { return ((agent && agent.issues) || []).filter(i => !section || i.section === section); }
function abIsAdmin() { return !!(S && S.user && S.user.role === 'admin'); }
function abClone(x) { return x == null ? x : JSON.parse(JSON.stringify(x)); }
function abLangName(code) { const l = abCatalog().langs.find(x => x.code === code); return l ? l.name : (typeof langName === 'function' ? langName(code) : code); }
function abPurposeLabel(id) { const p = abCatalog().purposes.find(x => x.id === id); return p ? p.label : AB_PURPOSE[id] || id; }
function abModeLabel(id) { const m = abCatalog().modes.find(x => x.id === id); return m ? m.label : AB_MODE[id] || id; }
function abModeHint(id) {
  const m = abCatalog().modes.find(x => x.id === id);
  return m ? m.hint : id === 'scripted' ? 'Ria says only the approved lines of the script.' : 'Ria talks from a prompt with a language model, inside fixed guardrails.';
}
function abConnName(id) { const c = abConnections().find(x => x.id === id); return c ? c.name : id ? id + ' (removed)' : ''; }
function abWhen(at) { return at ? (typeof tmWhen === 'function' ? tmWhen(at) : istLong(at)) : ''; }

/* ---------- The working copy: the server's draft with unsaved edits on top ----------
   A work per agent: pending (edited, not sent), inflight (sent, no answer yet), acked (saved; kept on top until the
   state from the server holds the revision it got). */
function abWork(id) {
  if (!AB.works[id]) AB.works[id] = { id, pending: {}, inflight: {}, acked: {}, rev: 0, timer: 0, saving: null, state: '', error: '', conflict: false };
  return AB.works[id];
}
function abHasUnsaved(w) { return !!w && (Object.keys(w.pending).length > 0 || Object.keys(w.inflight).length > 0); }
function abDraftOf(agent) {
  if (!agent) return null;
  const d = abClone(agent.draft), w = AB.works[agent.id];
  if (!w) return d;
  if (agent.draftRev < w.rev) Object.assign(d, abClone(w.acked)); else w.acked = {};
  Object.assign(d, abClone(w.inflight), abClone(w.pending));
  return d;
}
function abDraft() { return abDraftOf(abOpenAgent()); }
function abEdit(section, value) {
  const a = abOpenAgent(); if (!a || abReadOnly(a)) return;
  const w = abWork(a.id);
  w.pending[section] = abClone(value);
  w.error = ''; w.state = 'edited';
  clearTimeout(w.timer);
  w.timer = setTimeout(() => { abSave(a.id); }, 800);
  abPaintStatus();
}
function abSaveNow() { const a = abOpenAgent(); return a ? abSave(a.id) : Promise.resolve(true); }
/* every agent with unsaved edits, saved (leaving the builder, another screen, closing the page) */
function abSaveAll() { return Promise.all(Object.keys(AB.works).map(id => abSave(id))); }
async function abSave(id) {
  const w = AB.works[id]; if (!w) return true;
  clearTimeout(w.timer); w.timer = 0;
  if (w.conflict) return false;
  if (w.saving) { await w.saving; return abHasUnsaved(w) ? abSave(id) : !w.error && !w.conflict; }
  if (!Object.keys(w.pending).length) return !w.error;
  const agent = abAgentById(id); if (!agent) return false;
  const patch = w.pending; w.inflight = patch; w.pending = {};
  const rev = Math.max(agent.draftRev || 0, w.rev || 0);
  w.state = 'saving'; abPaintStatus();
  let ok = false;
  w.saving = (async () => {
    try {
      const r = await api('POST', '/api/cmd/agents.update', { id, rev, patch });
      const nrev = r && r.result && typeof r.result.rev === 'number' ? r.result.rev : rev + 1;
      w.rev = nrev; w.acked = Object.assign({}, w.acked, patch);
      /* what the page holds now matches what was saved, until the state from the server arrives */
      const a2 = abAgentById(id); if (a2) { Object.assign(a2.draft, abClone(patch)); a2.draftRev = nrev; }
      w.inflight = {}; w.error = ''; w.state = 'saved'; ok = true;
    } catch (e) {
      /* the edits come back as unsaved; anything typed since stays on top */
      w.pending = Object.assign({}, w.inflight, w.pending); w.inflight = {};
      if (e && (e.code === 'conflict' || e.status === 409)) { w.conflict = true; w.state = 'conflict'; }
      else { w.error = (e && e.message) || 'The server did not answer.'; w.state = 'error'; }
    }
  })();
  await w.saving; w.saving = null;
  if (ok && Object.keys(w.pending).length) return abSave(id);
  if (ok) abAfterSave();
  else abRenderIfOpen();
  abPaintStatus();
  return ok;
}
/* the checks and "edited since live" are worked out by the server: fetch them once saving is quiet */
let abRefreshTimer = 0;
function abAfterSave() {
  clearTimeout(abRefreshTimer);
  abRefreshTimer = setTimeout(() => {
    if (Object.values(AB.works).some(w => w.saving || Object.keys(w.pending).length)) return;
    if (typeof liveRefresh === 'function' && LIVE.booted) liveRefresh().catch(() => { /* the bar says the server cannot be reached */ });
  }, 250);
}
function abReload(id) {
  delete AB.works[id];
  if (typeof liveRefresh === 'function') liveRefresh().then(() => { abRender(); toast('Reloaded: you see what was saved last.'); }).catch(() => { /* offline bar */ });
}
function abReadOnly(agent) { const w = agent && AB.works[agent.id]; return !abIsAdmin() || !agent || agent.status === 'archived' || !!(w && w.conflict); }

/* ---------- Field helpers ---------- */
let AB_RO = false;
function abId(name) { return 'ab-' + String(name).replace(/[^a-zA-Z0-9_-]+/g, '-'); }
function abDis() { return AB_RO ? ' disabled' : ''; }
function abHint(h, id) { return h ? '<p class="ab-hint"' + (id ? ' id="' + id + '"' : '') + '>' + h + '</p>' : ''; }
function abDesc(h, id) { return h ? ' aria-describedby="' + id + '-h"' : ''; }
function abField(id, label, control, hint) {
  return '<div class="ab-field" data-errhost>' + (label ? '<label class="ab-label" for="' + id + '">' + esc(label) + '</label>' : '') + control + abHint(hint, id + '-h') + '</div>';
}
function abToggle(name, label, checked, hint) {
  const id = abId(name);
  return '<div class="ab-sw-row"><label class="ab-sw" for="' + id + '"><input type="checkbox" role="switch" id="' + id + '" data-ab="' + esc(name) + '"' + (checked ? ' checked' : '') + abDis() + abDesc(hint, id) + '>' +
    '<span class="ab-sw-track" aria-hidden="true"></span><span class="ab-sw-l">' + esc(label) + '<span class="ab-sw-st">' + (checked ? 'On' : 'Off') + '</span></span></label>' + abHint(hint, id + '-h') + '</div>';
}
function abOpts(options) { return (options || []).map(o => Array.isArray(o) ? { value: o[0], label: o[1], hint: o[2] } : o); }
function abSelect(name, options, value, o) {
  o = o || {}; const id = abId(name);
  const opts = abOpts(options);
  const has = opts.some(x => String(x.value) === String(value));
  const html = '<select id="' + id + '" data-ab="' + esc(name) + '"' + (o.type ? ' data-abt="' + o.type + '"' : '') + abDis() + abDesc(o.hint, id) + '>' +
    (has || value == null || value === '' ? '' : '<option value="' + esc(value) + '" selected>' + esc(value) + ' (not in the list)</option>') +
    opts.map(x => '<option value="' + esc(x.value) + '"' + (String(x.value) === String(value) ? ' selected' : '') + (x.disabled ? ' disabled' : '') + '>' + esc(x.label) + '</option>').join('') + '</select>';
  return abField(id, o.label, html, o.hint);
}
function abNumber(name, value, o) {
  o = o || {}; const id = abId(name);
  const html = '<span class="ab-num"><input type="number" id="' + id + '" data-ab="' + esc(name) + '" data-abt="' + (o.int ? 'int' : 'num') + '" value="' + esc(value == null ? '' : value) + '"' +
    (o.min != null ? ' min="' + o.min + '"' : '') + (o.max != null ? ' max="' + o.max + '"' : '') + ' step="' + (o.step || (o.int ? 1 : 'any')) + '" inputmode="decimal"' + abDis() + abDesc(o.hint, id) + '>' +
    (o.suffix ? '<span class="ab-suffix">' + esc(o.suffix) + '</span>' : '') + '</span>';
  return abField(id, o.label, html, o.hint);
}
function abRange(name, value, o) {
  o = o || {}; const id = abId(name);
  const show = v => (o.fmt ? o.fmt(v) : v + (o.unit ? ' ' + o.unit : ''));
  const html = '<div class="ab-range"><input type="range" id="' + id + '" data-ab="' + esc(name) + '" data-abt="' + (o.int ? 'int' : 'num') + '" min="' + o.min + '" max="' + o.max + '" step="' + (o.step || 1) + '" value="' + esc(value) + '"' +
    (o.unit ? ' data-abunit="' + esc(o.unit) + '"' : '') + ' aria-valuetext="' + esc(show(value)) + '"' + abDis() + abDesc(o.hint, id) + '><output for="' + id + '" class="ab-range-v" id="' + id + '-v">' + esc(show(value)) + '</output></div>';
  return abField(id, o.label, html, o.hint);
}
function abText(name, value, o) {
  o = o || {}; const id = abId(name);
  const v = Array.isArray(value) ? value.join(', ') : value == null ? '' : value;
  const html = '<input type="text" class="ab-in" id="' + id + '" data-ab="' + esc(name) + '"' + (o.csv ? ' data-abt="csv"' : '') + ' value="' + esc(v) + '"' + (o.max && !o.csv ? ' maxlength="' + o.max + '"' : '') +
    (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + (o.list ? ' list="' + o.list + '"' : '') + ' autocomplete="off"' + abDis() + abDesc(o.hint, id) + '>';
  return abField(id, o.label, html, o.hint);
}
function abTextarea(name, value, o) {
  o = o || {}; const id = abId(name);
  const html = '<textarea class="ab-in" id="' + id + '" data-ab="' + esc(name) + '" rows="' + (o.rows || 3) + '"' + (o.max ? ' maxlength="' + o.max + '"' : '') + (o.placeholder ? ' placeholder="' + esc(o.placeholder) + '"' : '') + abDis() + abDesc(o.hint, id) + '>' + esc(value || '') + '</textarea>';
  return abField(id, o.label, html, o.hint);
}
function abRadios(name, options, value, o) {
  o = o || {}; const id = abId(name);
  const opts = abOpts(options);
  return '<fieldset class="ab-radios' + (o.tiles ? ' ab-tiles2' : ' ab-seg') + '" id="' + id + '"' + abDesc(o.hint, id) + '>' + (o.label ? '<legend class="ab-label">' + esc(o.label) + '</legend>' : '') +
    '<div class="ab-radios-g">' + opts.map((x, i) => {
      const on = String(x.value) === String(value);
      return '<label class="ab-opt' + (on ? ' on' : '') + (x.disabled ? ' off' : '') + '"><input type="radio" name="' + id + '" id="' + id + '-' + i + '" value="' + esc(x.value) + '" data-ab="' + esc(name) + '"' + (o.type ? ' data-abt="' + o.type + '"' : '') + (on ? ' checked' : '') + (AB_RO || x.disabled ? ' disabled' : '') + '>' +
        '<span class="ab-opt-t">' + esc(x.label) + '</span>' + (o.tiles && x.hint ? '<span class="ab-opt-h">' + esc(x.hint) + '</span>' : '') + '</label>';
    }).join('') + '</div>' + abHint(o.hint, id + '-h') + '</fieldset>';
}
function abCard(title, html, o) {
  o = o || {};
  return '<section class="card ab-card' + (o.cls ? ' ' + o.cls : '') + '">' + (title || o.right ? '<div class="ab-card-h">' + (title ? '<h3 class="ab-card-t">' + esc(title) + '</h3>' : '<span></span>') + (o.right || '') + '</div>' : '') +
    (o.hint ? '<p class="ab-hint ab-card-hint">' + o.hint + '</p>' : '') + html + '</section>';
}
function abGetPath(obj, path) { return String(path).split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj); }
function abSetPath(obj, path, v) {
  const p = String(path).split('.'); let o = obj;
  for (let i = 0; i < p.length - 1; i++) { if (o[p[i]] == null || typeof o[p[i]] !== 'object') o[p[i]] = {}; o = o[p[i]]; }
  o[p[p.length - 1]] = v;
}
/* the value of a data-ab control, or undefined when it is not a value yet (an empty or out-of-range number) */
function abReadValue(el, final) {
  const t = el.dataset.abt || 'text';
  if (el.type === 'checkbox') return el.checked;
  if (t === 'int' || t === 'num') {
    if (String(el.value).trim() === '') return undefined;
    let n = Number(el.value); if (!isFinite(n)) return undefined;
    if (t === 'int') n = Math.round(n);
    const mn = el.min !== '' ? Number(el.min) : -Infinity, mx = el.max !== '' ? Number(el.max) : Infinity;
    if (n < mn || n > mx) { if (!final) return undefined; n = Math.min(mx, Math.max(mn, n)); el.value = String(n); }
    return n;
  }
  if (t === 'csv') return String(el.value).split(',').map(s => s.trim()).filter(Boolean);
  if (t === 'bool') return el.value === 'true';
  return el.value;
}

/* ---------- The list of agents ---------- */
function abStatusOf(a) { return a.status === 'archived' ? 'archived' : a.liveVersion ? 'live' : 'draft'; }
function abStatusChip(a) {
  const s = abStatusOf(a);
  return s === 'archived' ? '<span class="ab-chip ab-chip-off">Archived</span>' : s === 'live' ? '<span class="ab-chip ab-chip-live">Live v' + a.liveVersion + '</span>' : '<span class="ab-chip ab-chip-draft">Draft only</span>';
}
function abLookLine(a) {
  const fix = abIssues(a).filter(i => i.level === 'fix').length, warn = abIssues(a).filter(i => i.level === 'warn').length;
  const bits = [];
  if (fix) bits.push('<span class="ab-t-fix">' + fix + (fix === 1 ? ' item' : ' items') + ' to fix before publishing</span>');
  if (a.liveVersion && (a.changed || []).length) bits.push('<span class="ab-t-ed">Edited since live</span>');
  if (!a.liveVersion && a.status !== 'archived' && !fix) bits.push('Ready to publish');
  if (warn && !fix) bits.push('<span class="ab-t-warn">' + warn + ' to check</span>');
  return bits.length ? '<div class="ab-look">' + bits.join(' · ') + '</div>' : '';
}
function abTags(a, cfg) {
  const ov = cfg.overview || {};
  const t = ['<span class="ab-tag">' + esc(abPurposeLabel(ov.purpose)) + '</span>', '<span class="ab-tag">' + esc(ov.mode === 'prompted' ? 'Prompted' : 'Scripted') + '</span>'];
  if (ov.isDefault && ov.purpose === 'renewals') t.push('<span class="ab-tag ab-tag-def">Default for renewals</span>');
  (ov.tags || []).forEach(x => t.push('<span class="ab-tag ab-tag-own">' + esc(x) + '</span>'));
  return '<div class="ab-tags">' + t.join('') + '</div>';
}
function abPct(n, of) { return of ? Math.round((n / of) * 100) + '%' : '—'; }
function abTestBtn(a, useDraft, cls) {
  if (typeof abTestCall !== 'function') return '';
  const why = !useDraft && !a.liveVersion ? 'No live version yet: publish first' : a.status === 'archived' ? 'Archived agents take no calls' : '';
  return '<button type="button" class="btn ' + (cls || 'btn-sm') + '" data-abtest="' + esc(a.id) + '" data-abdraft="' + (useDraft ? '1' : '') + '"' + (why ? ' disabled title="' + esc(why) + '" aria-describedby="abtw-' + esc(a.id) + '"' : '') + '>Test call</button>' +
    (why ? '<span class="sr-only" id="abtw-' + esc(a.id) + '">' + esc(why) + '</span>' : '');
}
function abNewForm() {
  const f = S.ui.abNew || {}; const cat = abCatalog();
  const purposes = cat.purposes.length ? cat.purposes.map(p => [p.id, p.label]) : Object.keys(AB_PURPOSE).map(k => [k, AB_PURPOSE[k]]);
  const modes = ['scripted', 'prompted'];
  return '<section class="card ab-new" aria-labelledby="abNewH"><h2 id="abNewH">New agent</h2>' +
    '<div class="ab-new-g">' +
      '<div class="ab-field"><label class="ab-label" for="abNewName">Name</label><input class="ab-in" id="abNewName" type="text" maxlength="60" autocomplete="off" value="' + esc(f.name || '') + '" placeholder="For example: Health renewals"></div>' +
      '<div class="ab-field"><label class="ab-label" for="abNewPurpose">Purpose</label><select id="abNewPurpose">' + purposes.map(p => '<option value="' + esc(p[0]) + '"' + (p[0] === (f.purpose || 'renewals') ? ' selected' : '') + '>' + esc(p[1]) + '</option>').join('') + '</select></div>' +
    '</div>' +
    '<fieldset class="ab-radios ab-tiles2"><legend class="ab-label">How Ria talks</legend><div class="ab-radios-g">' +
      modes.map(m => '<label class="ab-opt' + ((f.mode || 'scripted') === m ? ' on' : '') + '"><input type="radio" name="abNewMode" value="' + m + '"' + ((f.mode || 'scripted') === m ? ' checked' : '') + '><span class="ab-opt-t">' + esc(abModeLabel(m)) + '</span><span class="ab-opt-h">' + esc(abModeHint(m)) + '</span></label>').join('') +
    '</div></fieldset>' +
    '<div class="lv-fa" data-errhost><button type="button" class="btn btn-primary" id="abNewGo">Create and open</button><button type="button" class="btn btn-ghost" id="abNewCancel">Cancel</button></div></section>';
}
function renderAgentList(v) {
  const all = abAgents(), admin = abIsAdmin();
  const q = String(S.ui.abQ || '').trim().toLowerCase(), fp = S.ui.abPurpose || 'all', fs = S.ui.abStatus || 'active';
  const rows = all.filter(a => {
    const ov = a.draft.overview, st = abStatusOf(a);
    if (fs === 'active' ? st === 'archived' : fs !== 'all' && st !== fs) return false;
    if (fp !== 'all' && ov.purpose !== fp) return false;
    if (q && (ov.name + ' ' + (ov.tags || []).join(' ') + ' ' + ov.description + ' ' + abPurposeLabel(ov.purpose)).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  const nLive = all.filter(a => abStatusOf(a) === 'live').length, nDraft = all.filter(a => abStatusOf(a) === 'draft').length, nArch = all.filter(a => abStatusOf(a) === 'archived').length;
  const cat = abCatalog();
  const purposes = cat.purposes.length ? cat.purposes.map(p => [p.id, p.label]) : Object.keys(AB_PURPOSE).map(k => [k, AB_PURPOSE[k]]);
  const sel = (id, label, val, opts) => '<label class="sr-only" for="' + id + '">' + label + '</label><select id="' + id + '" data-keep="1">' + opts.map(o => '<option value="' + o[0] + '"' + (o[0] === val ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>';
  const body = !all.length
    ? '<div class="empty-note"><b>No voice agents yet.</b> ' + (admin ? 'Add one with New agent: give it a name, a purpose and how Ria talks, then set it up section by section.' : 'An administrator adds them.') + '</div>'
    : !rows.length ? '<div class="empty-note"><b>No agents match.</b> Clear the search or pick another filter.</div>'
    : '<div class="table-wrap" id="abListWrap"><table class="ab-table"><thead><tr><th scope="col">Agent</th><th scope="col">Status</th><th scope="col">Languages</th><th scope="col" class="num">Calls</th><th scope="col" class="num">Connected</th><th scope="col" class="num">Transferred</th><th scope="col">Last edited</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead><tbody>' +
      rows.map(a => {
        const cfg = a.live || a.draft, st = a.stats || { calls: 0, connected: 0, transferred: 0 };
        return '<tr data-abrow="' + esc(a.id) + '"><td class="ab-c-name"><button type="button" class="ab-name" data-abopen="' + esc(a.id) + '">' + esc(a.draft.overview.name) + '</button>' + abTags(a, cfg) +
            '<div class="sub2 ab-ed-in">Edited by ' + esc(a.draftEditedBy || '') + ', ' + esc(abWhen(a.draftEditedAt)) + '</div></td>' +
          '<td>' + abStatusChip(a) + abLookLine(a) + '</td>' +
          '<td>' + esc((cfg.voice.langs || []).map(abLangName).join(', ')) + '</td>' +
          '<td class="num">' + (st.calls ? grp(st.calls) : '—') + '</td>' +
          '<td class="num">' + abPct(st.connected, st.calls) + (st.calls ? '<div class="sub2">' + grp(st.connected) + '</div>' : '') + '</td>' +
          '<td class="num">' + abPct(st.transferred, st.calls) + (st.calls ? '<div class="sub2">' + grp(st.transferred) + '</div>' : '') + '</td>' +
          '<td class="ab-c-ed">' + esc(a.draftEditedBy || '') + '<div class="sub2">' + esc(abWhen(a.draftEditedAt)) + '</div></td>' +
          '<td class="ab-c-act" data-errhost><div class="ab-acts"><button type="button" class="btn btn-sm" data-abopen="' + esc(a.id) + '" aria-label="' + esc('Open ' + a.draft.overview.name) + '">Open</button>' + abTestBtn(a, false) +
            (admin ? '<button type="button" class="btn btn-sm btn-ghost" data-abdup="' + esc(a.id) + '">Duplicate</button><button type="button" class="btn btn-sm btn-ghost" data-abarch="' + esc(a.id) + '" data-on="' + (a.status === 'archived' ? '' : '1') + '">' + (a.status === 'archived' ? 'Restore' : 'Archive') + '</button>' : '') +
          '</div></td></tr>';
      }).join('') + '</tbody></table></div>';
  v.innerHTML = '<div class="view-head"><div><h1>Voice agents</h1><div class="muted">' + nLive + ' live · ' + nDraft + ' draft only' + (nArch ? ' · ' + nArch + ' archived' : '') + '. Figures are for the last 7 days.' + (admin ? '' : ' Read only: only an administrator changes agents.') + '</div></div>' +
      (admin ? '<div class="row"><button type="button" class="btn btn-primary" id="abNewOpen"' + (S.ui.abNew ? ' aria-expanded="true"' : ' aria-expanded="false"') + '>New agent</button></div>' : '') + '</div>' +
    (S.ui.abNew && admin ? abNewForm() : '') +
    '<div class="card ab-list">' + (all.length ? '<div class="ab-filters"><label class="sr-only" for="abQ">Search agents</label><input class="search" id="abQ" type="search" placeholder="Search by name or tag" value="' + esc(S.ui.abQ || '') + '" autocomplete="off">' +
      sel('abFPurpose', 'Purpose', fp, [['all', 'Purpose: all']].concat(purposes)) +
      sel('abFStatus', 'Status', fs, [['active', 'Status: not archived'], ['live', 'Live'], ['draft', 'Draft only'], ['archived', 'Archived'], ['all', 'Status: all']]) + '</div>' : '') + body + '</div>' +
    '<p class="ab-foot">Purpose, mode and tags are not part of the name, so the list can be filtered by them. The line under each status says what needs a look. Duplicate copies every setting into a new draft.</p>';
}

/* ---------- The builder ---------- */
function abSectionDefs(agent) {
  const defs = AB_SECTIONS.slice();
  AB_KEYS.forEach((k, i) => { if (!defs.some(d => d.key === k)) defs.push({ key: k, order: (i + 1) * 10, label: AB_KEY_LABEL[k], placeholder: true, render: () => '<p class="empty-note">This section is not in this build yet.</p>' }); });
  return defs.sort((a, b) => a.order - b.order);
}
function abLabel(def, agent, draft) {
  /* the script section is named by the mode of the working copy, whoever draws it */
  if (def.key === 'script') return ((draft || agent.draft).overview.mode === 'prompted') ? 'Prompt' : 'Approved script';
  if (typeof def.label === 'function') return def.label(agent, draft || agent.draft);
  return def.label || AB_KEY_LABEL[def.key] || def.key;
}
function abPromptedOnly(key, draft) { return key === 'tools' && draft.overview.mode !== 'prompted'; }
function abDraftChip(a, w) {
  const next = (a.lastVersion || 0) + 1;
  if (abHasUnsaved(w)) return '<span class="ab-chip ab-chip-draft" id="abDraftChip">Draft · unsaved changes</span>';
  if (!a.liveVersion) return '<span class="ab-chip ab-chip-draft" id="abDraftChip">Draft v' + next + ' · not published yet</span>';
  if ((a.changed || []).length) return '<span class="ab-chip ab-chip-draft" id="abDraftChip">Draft v' + next + ' · edited since live</span>';
  return '<span class="ab-chip ab-chip-off" id="abDraftChip">Draft same as live</span>';
}
function abSaveWords(w) {
  if (!w) return '';
  if (w.conflict) return '';
  if (w.state === 'saving') return 'Saving…';
  if (w.state === 'error') return 'Not saved: ' + w.error;
  if (Object.keys(w.pending).length) return 'Unsaved changes';
  if (w.state === 'saved') return 'Saved';
  return '';
}
function abSaveHtml(w) {
  const t = abSaveWords(w); if (!t) return '';
  if (w.state === 'error') return '<span class="ab-t-fix">' + esc(t) + '</span> <button type="button" class="btn btn-sm" id="abRetry">Try again</button>';
  return '<span class="' + (w.state === 'saved' ? 'ab-t-ok' : '') + '">' + (w.state === 'saved' ? '✓ ' : '') + esc(t) + '</span>';
}
function abPublishBlock(a, draft) {
  if (!abIsAdmin()) return 'Only an administrator publishes';
  if (a.status === 'archived') return 'Restore the agent to publish it';
  const w = AB.works[a.id];
  if (w && w.conflict) return 'Reload first: someone else saved this agent';
  const fix = abIssues(a).filter(i => i.level === 'fix');
  if (fix.length) {
    const sec = abSectionDefs(a).find(d => d.key === fix[0].section);
    return 'Fix ' + fix.length + (fix.length === 1 ? ' item' : ' items') + ' to publish. ' + (sec ? abLabel(sec, a, draft) + ': ' : '') + fix[0].text;
  }
  if (a.liveVersion && !(a.changed || []).length && !abHasUnsaved(w)) return 'Nothing to publish: the draft is the same as live v' + a.liveVersion;
  return '';
}
function abMenuItem(def, a, draft, cur) {
  const k = def.key, fix = abIssues(a, k).filter(i => i.level === 'fix').length, warn = abIssues(a, k).filter(i => i.level === 'warn').length;
  const w = AB.works[a.id], unsaved = !!(w && (w.pending[k] || w.inflight[k]));
  const edited = (a.liveVersion && (a.changed || []).indexOf(k) >= 0) || (a.liveVersion && unsaved);
  const off = abPromptedOnly(k, draft);
  const marks = (edited ? '<span class="ab-ed" title="Edited since live"><span class="sr-only">Edited since live</span></span>' : '') +
    (off ? '' : fix ? '<span class="ab-fix">Fix ' + fix + '</span>' : warn ? '<span class="ab-warnc">' + warn + ' to check</span>' : '<span class="ab-ok" aria-hidden="true">✓</span><span class="sr-only">Ready</span>');
  return '<li><button type="button" class="ab-nav' + (cur ? ' on' : '') + (off ? ' ab-nav-off' : '') + '" data-absec="' + esc(k) + '"' + (cur ? ' aria-current="page"' : '') + '>' +
    '<span class="ab-nav-l">' + esc(abLabel(def, a, draft)) + (off ? '<span class="ab-nav-sub">Prompted agents only</span>' : '') + '</span><span class="ab-nav-m">' + marks + '</span></button></li>';
}
function abIssueBox(list) {
  if (!list.length) return '';
  const fix = list.filter(i => i.level === 'fix'), warn = list.filter(i => i.level === 'warn');
  return '<div class="ab-issues" role="status">' + fix.concat(warn).map(i => '<p class="ab-issue ' + (i.level === 'fix' ? 'ab-i-fix' : 'ab-i-warn') + '"><b>' + (i.level === 'fix' ? 'Fix' : 'Check') + '</b> ' + esc(i.text) + '</p>').join('') +
    (fix.length ? '<p class="ab-hint">Publishing waits until every Fix is done.</p>' : '') + '</div>';
}
function renderAgentBuilder(v, a) {
  const admin = abIsAdmin(), w = abWork(a.id), draft = abDraftOf(a);
  const ro = abReadOnly(a);
  const defs = abSectionDefs(a);
  let key = S.ui.abSection && defs.some(d => d.key === S.ui.abSection) ? S.ui.abSection : 'overview';
  S.ui.abSection = key;
  const def = defs.find(d => d.key === key);
  const block = abPublishBlock(a, draft);
  const next = (a.lastVersion || 0) + 1;
  const canDiscard = admin && a.liveVersion && ((a.changed || []).length || abHasUnsaved(w)) && a.status !== 'archived';
  let body;
  AB_RO = ro;
  try {
    body = abPromptedOnly(key, draft)
      ? '<p class="empty-note"><b>Tools are for prompted agents.</b> A scripted agent says only the approved lines, so it calls no API while it talks. Switch the mode in Overview to give the language model tools.</p>'
      : def.render(a, draft, ro);
  } catch (e) { console.error(e); body = '<p class="lv-err">This section could not be drawn: ' + esc(e.message) + '</p>'; }
  AB_RO = false;
  const fixAll = abIssues(a).filter(i => i.level === 'fix').length;
  v.innerHTML =
    '<div class="ab-head" id="abHead">' +
      '<div class="ab-head-l"><button type="button" class="ab-back" id="abBack"><span aria-hidden="true">←</span> All agents</button>' +
        '<div class="ab-title"><h1 id="abName">' + esc(draft.overview.name) + '</h1>' +
          (a.status === 'archived' ? '<span class="ab-chip ab-chip-off">Archived</span>' : '') +
          (a.liveVersion ? '<span class="ab-chip ab-chip-live">Live v' + a.liveVersion + '</span>' : '') + abDraftChip(a, w) + '</div>' +
        '<p class="ab-save" id="abSave" role="status" aria-live="polite">' + abSaveHtml(w) + '</p></div>' +
      '<div class="ab-head-r" data-errhost>' +
        '<button type="button" class="btn btn-ghost" id="abChanges"' + (a.liveVersion ? '' : ' disabled title="Nothing is live yet to compare with"') + '>View changes</button>' +
        '<button type="button" class="btn btn-ghost" id="abVersions">Versions' + (a.versions && a.versions.length ? ' (' + a.versions.length + ')' : '') + '</button>' +
        (canDiscard ? '<button type="button" class="btn btn-ghost" id="abDiscard">Discard draft</button>' : '') +
        abTestBtn(a, admin, 'btn') +
        (admin ? '<button type="button" class="btn btn-primary" id="abPublish"' + (block ? ' disabled aria-describedby="abPubWhy"' : '') + '>Publish v' + next + '</button>' : '') +
        (admin && block ? '<p class="ab-pubwhy' + (fixAll ? ' ab-t-fix' : '') + '" id="abPubWhy">' + esc(block) + '</p>' : '') +
      '</div></div>' +
    (w.conflict ? '<div class="ab-conflict" role="alert" data-errhost><p><b>Someone else saved this agent.</b> Reload to see their changes. Your edits since then are not saved.</p><button type="button" class="btn btn-sm btn-primary" id="abReload">Reload</button></div>' : '') +
    (!admin ? '<p class="ab-ro"><b>Read only.</b> Only an administrator changes agents.' + (a.liveVersion && typeof abTestCall === 'function' ? ' You can start a test call with the live version.' : '') + '</p>' : a.status === 'archived' ? '<p class="ab-ro"><b>Archived.</b> Restore it from the list to change it.</p>' : '') +
    '<div class="ab-builder">' +
      '<nav class="ab-menu" aria-label="Sections of the agent"><p class="ab-menu-h">In call order</p><ol>' + defs.map(d => abMenuItem(d, a, draft, d.key === key)).join('') + '</ol>' +
        '<div class="ab-legend"><p><span class="ab-ed" aria-hidden="true"></span> Edited since live' + (a.liveVersion ? ' v' + a.liveVersion : '') + '</p><p><span class="ab-fix">Fix n</span> Blocks publish</p></div></nav>' +
      '<div class="ab-body" id="abBody" data-absection="' + esc(key) + '"><h2 class="ab-sec-h">' + esc(abLabel(def, a, draft)) + '</h2>' + (body.indexOf('class="ad-issues"') >= 0 ? '' : abIssueBox(abIssues(a, key))) + body + '</div>' +
    '</div>';
  if (def.bind && !abPromptedOnly(key, draft)) { try { def.bind($('#abBody'), a); } catch (e) { console.error(e); } }
}
function renderAgents() {
  const v = $('#view-agents'); if (!v || !S) return;
  if (!AB.restored) {
    AB.restored = true;
    try { const s = JSON.parse(sessionStorage.getItem('ab.open') || 'null'); if (s && S.ui.abAgent === undefined) { S.ui.abAgent = s.agent; S.ui.abSection = s.section; } } catch (e) { /* no storage */ }
  }
  const a = abOpenAgent();
  if (S.ui.abAgent && !a) S.ui.abAgent = null;
  const cnt = $('#cnt-agents'); if (cnt) cnt.textContent = abAgents().filter(x => x.status !== 'archived').length || '';
  if (a) renderAgentBuilder(v, a); else renderAgentList(v);
  abPaintModal();
}
function abRemember() { try { sessionStorage.setItem('ab.open', JSON.stringify({ agent: S.ui.abAgent || null, section: S.ui.abSection || null })); } catch (e) { /* no storage */ } }
/* re-draw keeping what the person typed, the focus and the scroll */
function abRender() {
  if (!S || S.ui.tab !== 'agents') return;
  const snap = typeof liveSnapshot === 'function' ? liveSnapshot() : null;
  renderAgents();
  if (snap && typeof liveRestore === 'function') liveRestore(snap);
}
function abRenderIfOpen() { if (S && S.ui.tab === 'agents' && S.ui.abAgent) abRender(); }
/* the header and the menu marks after an edit, without re-drawing the section being typed in */
function abPaintStatus() {
  const a = abOpenAgent(); if (!a || !S || S.ui.tab !== 'agents') return;
  const w = AB.works[a.id];
  const s = $('#abSave'); if (s) { const h = abSaveHtml(w); if (s.innerHTML !== h) s.innerHTML = h; }
  const c = $('#abDraftChip'); if (c) c.outerHTML = abDraftChip(a, w);
  const draft = abDraftOf(a);
  const nm = $('#abName'); if (nm && nm.textContent !== draft.overview.name) nm.textContent = draft.overview.name;
  const defs = abSectionDefs(a);
  $$('.ab-menu [data-absec]').forEach(b => { const d = defs.find(x => x.key === b.dataset.absec); if (d) b.parentElement.outerHTML = abMenuItem(d, a, draft, d.key === S.ui.abSection); });
  const p = $('#abPublish'); if (p && w && w.state === 'saving') p.setAttribute('aria-busy', 'true'); else if (p) p.removeAttribute('aria-busy');
  if (w && (w.conflict || w.state === 'error') && !$('.ab-conflict') && w.conflict) abRender();
}
async function abOpen(id, section) {
  const cur = abOpenAgent(); if (cur && cur.id !== id) abSave(cur.id);
  S.ui.abAgent = id; S.ui.abSection = section || 'overview'; S.ui.abNew = null;
  abRemember();
  renderAgents();
  try { window.scrollTo(0, 0); } catch (e) { /* ignore */ }
  const h = $('#abName'); if (h) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
}
async function abClose() {
  const a = abOpenAgent();
  S.ui.abAgent = null; abRemember();
  if (a) abSave(a.id).then(ok => { if (!ok && AB.works[a.id] && (AB.works[a.id].error || AB.works[a.id].conflict)) toast('Changes to ' + a.draft.overview.name + ' are not saved. Open it to see why.'); });
  renderAgents();
  const b = a && $('[data-abopen="' + a.id + '"]'); if (b) b.focus();
}

/* ---------- Dialogs: View changes, Versions, publish, discard, duplicate, mode switch ---------- */
function abModalOpen(m, opener) { AB.modal = Object.assign({ opener: opener && opener.id ? opener.id : null, openerSel: opener && opener.dataset ? abOpenerSel(opener) : null }, m); abPaintModal(true); }
function abOpenerSel(el) { const k = Object.keys(el.dataset || {})[0]; return k ? '[data-' + k.replace(/[A-Z]/g, c => '-' + c.toLowerCase()) + '="' + el.dataset[k] + '"]' : null; }
function abModalClose() {
  const m = AB.modal; AB.modal = null; abPaintModal();
  const back = m && ((m.opener && document.getElementById(m.opener)) || (m.openerSel && $(m.openerSel)));
  if (back) { try { back.focus(); } catch (e) { /* gone */ } }
}
function abPaintModal(first) {
  let host = $('#abModal');
  if (!AB.modal) { if (host) host.remove(); return; }
  if (!host) { host = document.createElement('div'); host.id = 'abModal'; host.className = 'ab-modal-bg'; document.body.appendChild(host); }
  const m = AB.modal;
  const a = m.agentId ? abAgentById(m.agentId) : null;
  if (m.agentId && !a) { AB.modal = null; host.remove(); return; }
  const keep = !first && typeof liveSnapshot === 'function' ? abModalSnap(host) : null;
  host.innerHTML = '<div class="ab-modal' + (m.wide ? ' ab-modal-wide' : '') + '" role="dialog" aria-modal="true" aria-labelledby="abModalH"><div class="ab-modal-h"><h2 id="abModalH">' + esc(m.title(a)) + '</h2><button type="button" class="ab-x" data-abm="close" aria-label="Close">×</button></div>' +
    '<div class="ab-modal-b" data-errhost>' + m.body(a) + '</div>' + (m.actions ? '<div class="ab-modal-a" data-errhost>' + m.actions(a) + '</div>' : '') + '</div>';
  if (keep) abModalRestore(host, keep);
  if (first) { const f = host.querySelector('input, textarea, .ab-modal-a .btn-primary, .ab-modal-a .btn, .ab-x'); if (f) f.focus(); }
}
function abModalSnap(host) { const out = { vals: {}, focus: document.activeElement && host.contains(document.activeElement) ? document.activeElement.id : null }; host.querySelectorAll('input[id], textarea[id]').forEach(el => { out.vals[el.id] = el.value; }); return out; }
function abModalRestore(host, k) { Object.keys(k.vals).forEach(id => { const el = document.getElementById(id); if (el && host.contains(el)) el.value = k.vals[id]; }); if (k.focus) { const el = document.getElementById(k.focus); if (el) el.focus(); } }

const AB_FIELD_LABELS = {
  overview: { name: 'Name', purpose: 'Purpose', mode: 'How Ria talks', description: 'Description', tags: 'Tags', isDefault: 'Default agent for renewal calls' },
  voice: { langs: 'Languages', defaultLang: 'First language', approvedOnly: 'Call only in approved scripts', 'stt.provider': 'Speech to text: provider', 'stt.model': 'Speech to text: model',
    'stt.mode': 'Speech to text: transcript', 'stt.keyTerms': 'Words to listen for', 'understanding.rulesFirst': 'Rules first, model when unsure', 'understanding.minConfidence': 'Lowest confidence accepted',
    'llm.connectionId': 'Language model: connection', 'llm.model': 'Language model', 'llm.temperature': 'Temperature', 'llm.maxTokens': 'Longest reply (tokens)', 'tts.provider': 'Voice: provider',
    'tts.model': 'Voice model', 'tts.speaker': 'Voice', 'tts.pace': 'Speaking pace' },
  inputs: { fields: 'Inputs', 'callStartApi.connectionId': 'Call-start API', 'callStartApi.timeoutMs': 'Call-start API: wait (ms)', 'callStartApi.onFail': 'If the call-start API fails' },
  script: { pack: 'Script', opening: 'Opening line', prompt: 'Prompt', closing: 'Closing line', feedbackQuestion: 'Feedback question' },
  conversation: { endPauseMs: 'Wait after the customer stops (ms)', allowInterrupt: 'Customer can interrupt', interruptMs: 'Speech needed to interrupt (ms)', silencePromptSec: 'Check after silence (s)',
    silenceEndAfter: 'End after checks', maxCallMin: 'Longest call (min)', fillerWhileTool: 'Say something while a tool runs', fillerLine: 'Line while a tool runs',
    followLanguage: 'Follow the customer\'s language' },
  tools: { connectionIds: 'Tools (API connections)', allowTransfer: 'May hand over to a person' },
  transfer: { enabled: 'Transfer to a person', kind: 'Warm or cold', to: 'Who takes the call', number: 'Team number', rowField: 'Column with the number', beforeLine: 'Line before the transfer',
    noAnswerLine: 'Line if nobody answers', fallback: 'If nobody answers' },
  afterCall: { fields: 'Fields filled after the call', sendToConnectionId: 'Send results to' },
};
const AB_VALUE_WORDS = { scripted: 'Scripted (approved lines)', prompted: 'Prompted (language model)', warm: 'Warm', cold: 'Cold', team: 'The team number', row: 'A number from the customer\'s row',
  callback: 'Book a callback', end: 'End the call', skip: 'Skip the call', fallback: 'Call with the list\'s values', transcribe: 'Their own words', translate: 'English', codemix: 'Mixed, as spoken',
  after1: 'After 1 answer', after2: 'After 2 answers', never: 'Never' };
function abFlat(obj, pre, out) {
  out = out || {};
  Object.keys(obj || {}).forEach(k => { const v = obj[k], p = pre ? pre + '.' + k : k; if (v && typeof v === 'object' && !Array.isArray(v)) abFlat(v, p, out); else out[p] = v; });
  return out;
}
function abShow(section, path, v) {
  if (v === undefined || v === null || v === '') return '<span class="sub2">Empty</span>';
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (/connectionId$/.test(path) || path === 'sendToConnectionId') return esc(abConnName(v));
  if (path === 'connectionIds') return esc(v.map(abConnName).join(', ') || 'None');
  if (path === 'langs') return esc(v.map(abLangName).join(', '));
  if (path === 'defaultLang') return esc(abLangName(v));
  if (path === 'purpose') return esc(abPurposeLabel(v));
  if (Array.isArray(v)) return v.length ? esc(v.map(x => (x && typeof x === 'object' ? (x.label || x.key || JSON.stringify(x)) + (x.key && x.label ? ' (' + x.key + ')' : '') : x)).join(', ')) : '<span class="sub2">None</span>';
  if (typeof v === 'string' && AB_VALUE_WORDS[v] && /mode|kind|to|fallback|onFail/.test(path)) return esc(AB_VALUE_WORDS[v]);
  return '<span class="ab-pre">' + esc(v) + '</span>';
}
function abChangesBody(a) {
  const w = AB.works[a.id], draft = abDraftOf(a), live = a.live;
  if (!live) return '<p>Nothing is live yet, so there is nothing to compare with.</p>';
  const keys = AB_KEYS.filter(k => JSON.stringify(draft[k]) !== JSON.stringify(live[k]));
  if (!keys.length) return '<p>The draft is the same as live version ' + a.liveVersion + '.</p>';
  const defs = abSectionDefs(a);
  return '<p class="ab-hint">Draft compared with live version ' + a.liveVersion + '.' + (abHasUnsaved(w) ? ' Includes changes not saved yet.' : '') + '</p>' + keys.map(k => {
    const fd = abFlat(draft[k]), fl = abFlat(live[k]), labels = AB_FIELD_LABELS[k] || {};
    const paths = Object.keys(Object.assign({}, fl, fd)).filter(p => JSON.stringify(fd[p]) !== JSON.stringify(fl[p]));
    const d = defs.find(x => x.key === k);
    return '<section class="ab-diff"><h3>' + esc(d ? abLabel(d, a, draft) : AB_KEY_LABEL[k]) + ' <button type="button" class="btn btn-sm btn-ghost" data-abgo="' + k + '">Open</button></h3><div class="table-wrap"><table><thead><tr><th scope="col">Setting</th><th scope="col">Live v' + a.liveVersion + '</th><th scope="col">Draft</th></tr></thead><tbody>' +
      paths.map(p => '<tr><th scope="row" class="ab-diff-k">' + esc(labels[p] || p.replace(/\./g, ': ').replace(/([A-Z])/g, ' $1').toLowerCase()) + '</th><td>' + abShow(k, p.split('.').pop(), fl[p]) + '</td><td>' + abShow(k, p.split('.').pop(), fd[p]) + '</td></tr>').join('') +
      '</tbody></table></div></section>';
  }).join('');
}
function abVersionsBody(a) {
  const vs = (a.versions || []).slice().sort((x, y) => y.version - x.version);
  if (!vs.length) return '<p>No version published yet. Publish makes version 1 from the draft; real calls then use it.</p>';
  const admin = abIsAdmin() && a.status !== 'archived', ask = AB.modal && AB.modal.ask;
  return '<p class="ab-hint">Real calls use the live version. Rolling back makes an older version live again; the draft is not changed.</p><ol class="ab-vers">' + vs.map(v => {
    const live = v.version === a.liveVersion;
    return '<li class="ab-ver' + (live ? ' on' : '') + '"><div class="ab-ver-t"><b>Version ' + v.version + '</b>' + (live ? ' <span class="ab-chip ab-chip-live">Live</span>' : '') +
      '<div class="sub2">Published by ' + esc(v.publishedBy) + ', ' + esc(abWhen(v.publishedAt)) + '</div>' + (v.note ? '<p class="ab-ver-n">' + esc(v.note) + '</p>' : '') + '</div>' +
      (admin && !live ? (ask === v.version
        ? '<div class="ab-ver-ask" data-errhost><p>Real calls use version ' + v.version + ' again from now on.</p><button type="button" class="btn btn-sm btn-primary" data-abroll="' + v.version + '" id="abRollGo">Roll back</button><button type="button" class="btn btn-sm btn-ghost" data-abm="noroll">Cancel</button></div>'
        : '<button type="button" class="btn btn-sm" data-abask="' + v.version + '" aria-label="Roll back to version ' + v.version + '">Roll back to this</button>') : '') + '</li>';
  }).join('') + '</ol>';
}
function abOpenChanges(a, el) { abModalOpen({ kind: 'changes', agentId: a.id, wide: true, title: () => 'Changes since live', body: abChangesBody, actions: () => '<button type="button" class="btn" data-abm="close">Close</button>' }, el); }
function abOpenVersions(a, el) { abModalOpen({ kind: 'versions', agentId: a.id, title: () => 'Versions', body: abVersionsBody, actions: () => '<button type="button" class="btn" data-abm="close">Close</button>' }, el); }
function abOpenPublish(a, el) {
  abModalOpen({ kind: 'publish', agentId: a.id, title: x => 'Publish version ' + ((x.lastVersion || 0) + 1),
    body: x => {
      const warn = abIssues(x).filter(i => i.level === 'warn');
      return '<p>Real calls use version ' + ((x.lastVersion || 0) + 1) + ' from now on.' + (x.liveVersion ? ' Version ' + x.liveVersion + ' stays in Versions, and you can roll back to it.' : '') + '</p>' +
        (warn.length ? '<div class="ab-issues">' + warn.map(i => '<p class="ab-issue ab-i-warn"><b>Check</b> ' + esc(i.text) + '</p>').join('') + '</div>' : '') +
        '<div class="ab-field"><label class="ab-label" for="abPubNote">Note (optional)</label><input class="ab-in" id="abPubNote" type="text" maxlength="300" autocomplete="off" placeholder="What changed, for the version list"></div>';
    },
    actions: () => '<button type="button" class="btn btn-primary" data-abm="publish" id="abPubGo">Publish</button><button type="button" class="btn btn-ghost" data-abm="close">Cancel</button>' }, el);
}
function abOpenDiscard(a, el) {
  abModalOpen({ kind: 'discard', agentId: a.id, title: () => 'Discard the draft?',
    body: x => { const d = abDraftOf(x); const keys = AB_KEYS.filter(k => x.live && JSON.stringify(d[k]) !== JSON.stringify(x.live[k])); const defs = abSectionDefs(x);
      return '<p>The draft goes back to live version ' + x.liveVersion + '. ' + (keys.length ? 'Changes in ' + esc(keys.map(k => abLabel(defs.find(dd => dd.key === k), x, d)).join(', ')) + ' are lost.' : '') + ' This cannot be undone.</p>'; },
    actions: () => '<button type="button" class="btn btn-danger" data-abm="discard" id="abDiscardGo">Discard draft</button><button type="button" class="btn btn-ghost" data-abm="close">Keep editing</button>' }, el);
}
function abOpenDuplicate(a, el) {
  abModalOpen({ kind: 'dup', agentId: a.id, title: x => 'Duplicate ' + x.draft.overview.name,
    body: x => '<p>Every setting of the draft is copied into a new agent, as a draft. Nothing is published.</p><div class="ab-field"><label class="ab-label" for="abDupName">Name of the copy</label><input class="ab-in" id="abDupName" type="text" maxlength="60" autocomplete="off" value="' + esc(('Copy of ' + x.draft.overview.name).slice(0, 60)) + '"></div>',
    actions: () => '<button type="button" class="btn btn-primary" data-abm="dup" id="abDupGo">Duplicate</button><button type="button" class="btn btn-ghost" data-abm="close">Cancel</button>' }, el);
}
function abOpenMode(a, mode, el) {
  const to = mode === 'prompted';
  abModalOpen({ kind: 'mode', agentId: a.id, mode, title: () => 'Switch to ' + (to ? 'prompted' : 'scripted') + '?',
    body: () => '<p>' + (to
      ? 'Ria will talk from a prompt with a language model instead of saying only the approved lines. Write the opening line and the prompt in the Prompt section; Tools become available. The opening line with the AI disclosure is always said first, and every sentence is checked before it is spoken.'
      : 'Ria will say only the approved lines of the script. The prompt, the opening and closing lines and the tools are kept in the draft but not used.') + '</p><p class="ab-hint">Nothing changes on real calls until you publish.</p>',
    actions: () => '<button type="button" class="btn btn-primary" data-abm="mode" id="abModeGo">Switch to ' + (to ? 'prompted' : 'scripted') + '</button><button type="button" class="btn btn-ghost" data-abm="close">Cancel</button>' }, el);
}
/* a command, then the state again (the agents may not be in the quick update), and the screen */
async function abCmd(name, args, o) {
  const r = await cmd(name, args, o);
  if (r.ok && typeof liveRefresh === 'function') { try { await liveRefresh(); } catch (e) { /* offline bar */ } }
  return r;
}
async function abModalAction(key, btn) {
  const m = AB.modal; if (!m) return;
  const a = m.agentId ? abAgentById(m.agentId) : null;
  if (key === 'close') { abModalClose(); return; }
  if (key === 'noroll') { m.ask = null; abPaintModal(); return; }
  if (key === 'publish' && a) {
    const note = ($('#abPubNote') || {}).value || '';
    btn.disabled = true;
    if (!(await abSave(a.id))) { btn.disabled = false; liveShowError(btn, 'The draft could not be saved first, so it was not published. ' + (AB.works[a.id] && AB.works[a.id].error || '')); return; }
    const r = await abCmd('agents.publish', { id: a.id, note: note.trim() || undefined }, { el: btn });
    if (r.ok) { abModalClose(); toast('Published version ' + ((r.result && r.result.version) || ((a.lastVersion || 0) + 1)) + '.'); abRender(); }
    return;
  }
  if (key === 'discard' && a) {
    const w = AB.works[a.id]; if (w) { clearTimeout(w.timer); w.pending = {}; }
    const r = await abCmd('agents.discard', { id: a.id }, { el: btn });
    if (r.ok) { delete AB.works[a.id]; abModalClose(); toast('Draft discarded: it is the same as live version ' + a.liveVersion + ' again.'); abRender(); }
    return;
  }
  if (key === 'dup' && a) {
    const name = String(($('#abDupName') || {}).value || '').trim();
    if (!name) { liveShowError(btn, 'Give the copy a name.'); return; }
    const r = await abCmd('agents.duplicate', { id: a.id, name }, { el: btn });
    if (r.ok) { abModalClose(); toast('Copied as ' + name + ', a draft.'); abRender(); const id = r.result && r.result.id; const row = id && $('[data-abrow="' + id + '"]'); if (row) { row.classList.add('hl'); const b = row.querySelector('[data-abopen]'); if (b) b.focus(); } }
    return;
  }
  if (key === 'mode' && a) {
    const d = abDraftOf(a); d.overview.mode = m.mode;
    abModalClose(); abEdit('overview', d.overview); abRender();
    toast(m.mode === 'prompted' ? 'Switched to prompted. Write the prompt in the Prompt section.' : 'Switched to scripted.');
    return;
  }
}

/* ---------- Events ---------- */
document.addEventListener('click', e => {
  if (!S || !e.target.closest) return;
  const mb = e.target.closest('#abModal button');
  if (mb) {
    if (mb.disabled) return;
    if (mb.dataset.abm) { abModalAction(mb.dataset.abm, mb); return; }
    if (mb.dataset.abask) { AB.modal.ask = Number(mb.dataset.abask); abPaintModal(); const g = $('#abRollGo'); if (g) g.focus(); return; }
    if (mb.dataset.abroll) {
      const a = abAgentById(AB.modal.agentId), v = Number(mb.dataset.abroll);
      abCmd('agents.rollback', { id: a.id, version: v }, { el: mb }).then(r => { if (r.ok) { AB.modal.ask = null; abPaintModal(); abRender(); toast('Version ' + v + ' is live again.'); } });
      return;
    }
    if (mb.dataset.abgo) { const k = mb.dataset.abgo; abModalClose(); S.ui.abSection = k; abRemember(); abRender(); return; }
    return;
  }
  if (e.target === $('#abModal')) { abModalClose(); return; }
  /* leaving for another screen: unsaved edits are saved first */
  const tab = e.target.closest('button[data-tab]');
  if (tab && tab.dataset.tab !== 'agents') { abSaveAll(); return; }
  const t = e.target.closest('#view-agents button'); if (!t || t.disabled) return;
  const d = t.dataset;
  if (d.abopen) { abOpen(d.abopen); return; }
  if (d.absec) { const a = abOpenAgent(); if (a) abSave(a.id); S.ui.abSection = d.absec; abRemember(); renderAgents(); const b = $('[data-absec="' + d.absec + '"]'); if (b) b.focus(); return; }
  if (d.abtest) {
    const a = abAgentById(d.abtest); if (!a || typeof abTestCall !== 'function') return;
    const useDraft = !!d.abdraft && abIsAdmin();
    (useDraft ? abSave(a.id) : Promise.resolve(true)).then(() => abTestCall(abAgentById(a.id) || a, { useDraft }));
    return;
  }
  if (d.abdup) { const a = abAgentById(d.abdup); if (a) abOpenDuplicate(a, t); return; }
  if (d.abarch) {
    const a = abAgentById(d.abarch); if (!a) return; const on = !!d.on;
    abCmd('agents.archive', { id: a.id, archived: on }, { el: t }).then(r => { if (r.ok) toast(on ? a.draft.overview.name + ' is archived: it takes no calls. Restore it from the Archived filter.' : a.draft.overview.name + ' is restored.'); });
    return;
  }
  const a = abOpenAgent();
  switch (t.id) {
    case 'abNewOpen': S.ui.abNew = S.ui.abNew ? null : { name: '', purpose: 'renewals', mode: 'scripted' }; renderAgents(); { const n = $('#abNewName'); if (n) n.focus(); } break;
    case 'abNewCancel': S.ui.abNew = null; renderAgents(); { const n = $('#abNewOpen'); if (n) n.focus(); } break;
    case 'abNewGo': {
      const name = String($('#abNewName').value || '').trim(), purpose = $('#abNewPurpose').value, mode = (($('input[name="abNewMode"]:checked') || {}).value) || 'scripted';
      if (!name) { liveShowError(t, 'Give the agent a name.'); $('#abNewName').focus(); break; }
      abCmd('agents.create', { name, purpose, mode }, { el: t, keepTyped: 'abNewName' }).then(r => {
        if (!r.ok) return;
        S.ui.abNew = null;
        const id = r.result && r.result.id;
        if (id && abAgentById(id)) { abOpen(id, 'overview'); toast(name + ' is made, as a draft. Set it up section by section; it is saved as you go.'); }
        else { renderAgents(); toast(name + ' is made.'); }
      });
      break;
    }
    case 'abBack': abClose(); break;
    case 'abChanges': if (a) abOpenChanges(a, t); break;
    case 'abVersions': if (a) abOpenVersions(a, t); break;
    case 'abDiscard': if (a) abOpenDiscard(a, t); break;
    case 'abPublish': if (a) abOpenPublish(a, t); break;
    case 'abReload': if (a) abReload(a.id); break;
    case 'abRetry': if (a) abSave(a.id); break;
  }
});
/* the fields: data-ab="section.path" saves itself; a few need more than one value changed */
function abOnField(el, final) {
  const a = abOpenAgent(); if (!a || abReadOnly(a)) return;
  if (el.dataset.ablang) { abLangToggle(a, el.dataset.ablang, el.checked); return; }
  if (el.dataset.abmode) {
    const d = abDraftOf(a); if (el.value === d.overview.mode) return;
    const back = $('input[data-abmode][value="' + d.overview.mode + '"]'); if (back) back.checked = true;
    abOpenMode(a, el.value, el); return;
  }
  if (el.dataset.abllmsel) {
    const d = abDraftOf(a);
    if (el.value === '__other') { AB.llmOther[a.id] = true; abRender(); const o = $('#ab-voice-llm-model'); if (o) o.focus(); return; }
    AB.llmOther[a.id] = false; d.voice.llm.model = el.value; abEdit('voice', d.voice); abRender(); return;
  }
  const path = el.dataset.ab; if (!path) return;
  if (el.type === 'radio' && !el.checked) return;
  const v = abReadValue(el, final);
  if (v === undefined) return;
  const p = path.split('.'), section = p[0];
  const d = abDraftOf(a);
  const sec = d[section] == null ? {} : d[section];
  /* nothing new (a re-draw blurs the field being typed in, and the browser sends change again) */
  if (JSON.stringify(abGetPath(sec, p.slice(1).join('.'))) === JSON.stringify(v)) return;
  abSetPath(sec, p.slice(1).join('.'), v);
  const norm = AB_NORMALIZE[section]; if (norm) norm(sec, p.slice(1).join('.'), d);
  abEdit(section, sec);
  const out = document.getElementById(el.id + '-v');
  if (out && el.type === 'range') { const unit = el.dataset.abunit; out.textContent = (path === 'voice.tts.pace' ? Number(v).toFixed(2) + '×' : v + (unit ? ' ' + unit : '')); el.setAttribute('aria-valuetext', out.textContent); }
  const sw = el.closest('.ab-sw'); if (sw) { const st = sw.querySelector('.ab-sw-st'); if (st) st.textContent = el.checked ? 'On' : 'Off'; }
  /* choices that change what the section shows are drawn again; text being typed is not */
  const redraw = el.type === 'checkbox' || el.type === 'radio' || el.tagName === 'SELECT' || (el.type === 'range' && final);
  if (redraw) abRender();
  else if (section === 'transfer' && path === 'transfer.number') abPaintE164(el);
}
document.addEventListener('input', e => {
  const t = e.target; if (!S || !t || !t.closest) return;
  if (t.closest('#abBody') && (t.dataset.ab || t.dataset.ablang)) {
    if (t.type === 'checkbox' || t.type === 'radio' || t.tagName === 'SELECT') return; // handled on change
    abOnField(t, false); return;
  }
  if (t.id === 'abQ') {
    S.ui.abQ = t.value; const pos = t.selectionStart; renderAgents(); const s = $('#abQ'); if (s) { s.focus(); try { s.setSelectionRange(pos, pos); } catch (er) { /* type search */ } }
    return;
  }
  if (t.id === 'abNewName' && S.ui.abNew) S.ui.abNew.name = t.value;
});
document.addEventListener('change', e => {
  const t = e.target; if (!S || !t || !t.closest) return;
  if (t.closest('#abBody') && (t.dataset.ab || t.dataset.ablang || t.dataset.abmode || t.dataset.abllmsel)) { abOnField(t, true); return; }
  if (t.id === 'abFPurpose') { S.ui.abPurpose = t.value; renderAgents(); const s = $('#abFPurpose'); if (s) s.focus(); return; }
  if (t.id === 'abFStatus') { S.ui.abStatus = t.value; renderAgents(); const s = $('#abFStatus'); if (s) s.focus(); return; }
  if (t.id === 'abNewPurpose' && S.ui.abNew) S.ui.abNew.purpose = t.value;
  if (t.name === 'abNewMode' && S.ui.abNew) { S.ui.abNew.mode = t.value; $$('input[name="abNewMode"]').forEach(r => r.closest('.ab-opt').classList.toggle('on', r.checked)); }
});
document.addEventListener('keydown', e => {
  if (!AB.modal) {
    if (e.key === 'Enter' && e.target && e.target.id === 'abNewName') { e.preventDefault(); const b = $('#abNewGo'); if (b) b.click(); }
    if (e.key === 'Escape' && e.target && e.target.closest && e.target.closest('.ab-new')) { const c = $('#abNewCancel'); if (c) c.click(); }
    return;
  }
  if (e.key === 'Escape') { e.preventDefault(); abModalClose(); return; }
  if (e.key === 'Enter' && e.target && (e.target.id === 'abPubNote' || e.target.id === 'abDupName')) { e.preventDefault(); const b = $(e.target.id === 'abPubNote' ? '#abPubGo' : '#abDupGo'); if (b) b.click(); return; }
  if (e.key === 'Tab') { // keep the focus inside the dialog
    const f = $$('#abModal button:not([disabled]), #abModal input, #abModal textarea'); if (!f.length) return;
    const i = f.indexOf(document.activeElement);
    if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
  }
});
window.addEventListener('beforeunload', e => {
  const open = Object.values(AB.works).some(w => abHasUnsaved(w) && !w.conflict);
  if (!open) return;
  abSaveAll();
  e.preventDefault(); e.returnValue = '';
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') abSaveAll(); });

/* ---------- Keeping a section consistent after one value changes ---------- */
function abSttModels(cat, provider) { const p = cat.stt.find(x => x.provider === provider); return p ? p.models : []; }
function abTtsModels(cat, provider) { const p = cat.tts.find(x => x.provider === provider); return p ? p.models : []; }
function abSpeakersFor(model, langs) {
  const all = (model && model.speakers) || [];
  const fit = all.filter(s => (langs || []).every(l => (s.langs || []).indexOf(l) >= 0));
  return { all, fit };
}
const AB_NORMALIZE = {
  overview(ov) { if (ov.purpose !== 'renewals') ov.isDefault = false; },
  voice(v, path) {
    const cat = abCatalog();
    if (path === 'stt.provider' || path === 'stt.model') {
      const ms = abSttModels(cat, v.stt.provider);
      if (ms.length && !ms.some(m => m.id === v.stt.model)) v.stt.model = ms[0].id;
      const m = ms.find(x => x.id === v.stt.model);
      if (m && m.modes && m.modes.length && m.modes.indexOf(v.stt.mode) < 0) v.stt.mode = m.modes[0];
    }
    if (path === 'tts.provider' || path === 'tts.model' || path === 'langs') {
      const ms = abTtsModels(cat, v.tts.provider);
      if (ms.length && !ms.some(m => m.id === v.tts.model)) v.tts.model = ms[0].id;
      const m = ms.find(x => x.id === v.tts.model);
      if (m && path !== 'langs') { const sp = abSpeakersFor(m, v.langs); if (sp.all.length && !sp.all.some(s => s.id === v.tts.speaker)) v.tts.speaker = (sp.fit[0] || sp.all[0]).id; }
    }
    if (v.langs && v.langs.length && v.langs.indexOf(v.defaultLang) < 0) v.defaultLang = v.langs[0];
  },
  transfer(t) { if (t.to === 'team') t.rowField = t.rowField || ''; },
};
function abLangToggle(a, code, on) {
  const d = abDraftOf(a), v = d.voice;
  const has = v.langs.indexOf(code) >= 0;
  if (on && !has) v.langs.push(code);
  if (!on && has) { if (v.langs.length === 1) { abRender(); return; } v.langs.splice(v.langs.indexOf(code), 1); }
  AB_NORMALIZE.voice(v, 'langs', d);
  abEdit('voice', v); abRender();
}

/* ---------- Overview ---------- */
function abOverviewRender(a, d, ro) {
  const ov = d.overview, cat = abCatalog();
  const purposes = cat.purposes.length ? cat.purposes.map(p => [p.id, p.label]) : Object.keys(AB_PURPOSE).map(k => [k, AB_PURPOSE[k]]);
  const other = abAgents().find(x => x.id !== a.id && x.status !== 'archived' && ((x.live && x.live.overview.isDefault && x.live.overview.purpose === 'renewals')));
  const liveDef = !!(a.live && a.live.overview.isDefault);
  const defHint = 'Takes effect when published: from then on the scheduler uses this agent for renewal calls' + (other ? ' instead of ' + esc(other.draft.overview.name) : '') + '.' +
    (liveDef && !ov.isDefault ? ' <b>The live version is the default now</b>; publishing this draft stops that.' : liveDef ? ' The live version is the default now.' : '');
  const modes = ['scripted', 'prompted'].map(m => '<label class="ab-opt' + (ov.mode === m ? ' on' : '') + '"><input type="radio" name="ab-overview-mode" id="ab-overview-mode-' + m + '" value="' + m + '" data-abmode="1"' + (ov.mode === m ? ' checked' : '') + (ro ? ' disabled' : '') + '>' +
    '<span class="ab-opt-t">' + esc(abModeLabel(m)) + '</span><span class="ab-opt-h">' + esc(abModeHint(m)) + '</span></label>').join('');
  return '<div class="ab-grid2">' +
    abCard('Agent', abText('overview.name', ov.name, { label: 'Name', max: 60, hint: 'Shown in the list and in the call log. Customers do not hear it.' }) +
      abSelect('overview.purpose', purposes, ov.purpose, { label: 'Purpose' }) +
      abTextarea('overview.description', ov.description, { label: 'Description', max: 500, rows: 3, hint: 'For your team: what this agent is for.' }) +
      abText('overview.tags', ov.tags, { label: 'Tags', csv: true, placeholder: 'motor, P2', hint: 'A comma between tags. Up to 10; the list can be searched by them.' })) +
    '<div class="ab-col">' +
      abCard('How Ria talks', '<fieldset class="ab-radios ab-tiles2"><legend class="sr-only">How Ria talks</legend><div class="ab-radios-g ab-col1">' + modes + '</div></fieldset>' +
        '<p class="ab-hint">Switching changes which sections are used: scripted uses the approved script; prompted uses the prompt, the language model and tools. You are asked before it switches.</p>') +
      (ov.purpose === 'renewals' ? abCard('Renewal calls', abToggle('overview.isDefault', 'Default agent for renewal calls', ov.isDefault, defHint)) : '') +
    '</div></div>';
}

/* ---------- Voice and models ---------- */
function abSttWords(mode) {
  return { transcribe: ['Their own words', 'The transcript keeps the language the customer spoke.'], translate: ['English', 'What the customer says is written in English.'], codemix: ['Mixed, as spoken', 'Languages mixed in one sentence (for example Hindi with English) are kept as spoken.'] }[mode] || [mode, ''];
}
function abList(a) { return a.length < 2 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
function abPrice(n, unit) { return n ? '₹' + (Math.round(n * 1000) / 1000) + ' ' + unit : 'price not set'; }
/* a model's typical time from the catalog; 0 means nobody measured it, which is said as such, not as "0 ms" */
function abLatency(ms) { return ms > 0 ? 'About ' + grp(ms) + ' ms' : 'Time not measured yet'; }
function abVoiceRender(a, d, ro) {
  const cat = abCatalog(), v = d.voice, scripted = d.overview.mode === 'scripted';
  const off = cat.speech === 'offline' ? '<p class="ab-note">This server runs in offline speech mode: test calls use the recorded voice and your browser\'s speech recognition; these choices apply when Sarvam is connected.</p>' : '';
  /* languages */
  const known = cat.langs.slice();
  v.langs.forEach(c => { if (!known.some(l => l.code === c)) known.push({ code: c, name: c, script: 'none', voice: false, unknown: true }); });
  const word = l => l.unknown ? ['Not on this server', 'ab-t-fix'] : l.script === 'approved' ? ['Script approved', 'ab-t-ok'] : l.script === 'draft' ? ['Script in draft', 'ab-t-warn'] : ['No script yet', 'ab-t-mut'];
  const tiles = known.map(l => {
    const on = v.langs.indexOf(l.code) >= 0, only = on && v.langs.length === 1, w = word(l), id = 'ab-lang-' + l.code;
    return '<label class="ab-tile' + (on ? ' on' : '') + '" for="' + id + '"><input type="checkbox" id="' + id + '" data-ablang="' + esc(l.code) + '"' + (on ? ' checked' : '') + (ro || only ? ' disabled' : '') + (only ? ' title="An agent speaks at least one language"' : '') + '>' +
      '<span class="ab-tile-n">' + esc(l.name) + '</span><span class="ab-tile-s ' + w[1] + '">' + w[0] + '</span>' + (l.voice ? '' : '<span class="ab-tile-s ab-t-fix">No voice</span>') + '</label>';
  }).join('');
  const noApproval = typeof CONFIG !== 'undefined' && CONFIG.languages && CONFIG.languages.requireApproval === false;
  const notes = v.langs.map(c => known.find(l => l.code === c)).filter(Boolean).map(l => {
    const bits = [];
    if (l.script !== 'approved' && !l.unknown && !(noApproval && v.approvedOnly)) bits.push('<p><b class="ab-t-warn">' + esc(l.name) + (l.script === 'draft' ? ' is a draft.' : ' has no script yet.') + '</b> ' + (!v.approvedOnly ? 'Calls in ' + esc(l.name) + ' use wording nobody has approved.'
      : 'No calls in ' + esc(l.name) + ' until its script is approved on Script and consent.') + '</p>');
    if (!l.voice) bits.push('<p><b class="ab-t-fix">' + esc(l.name) + '</b> has no voice on this server. Pick another voice model or leave it off.</p>');
    return bits.join('');
  }).join('');
  /* demo mode asks for no approval: one plain line for every language not approved, instead of a claim that no calls are made */
  const notApproved = noApproval && v.approvedOnly ? v.langs.map(c => known.find(l => l.code === c)).filter(l => l && !l.unknown && l.script !== 'approved').map(l => l.name) : [];
  const demoNote = notApproved.length ? '<p><b class="ab-t-warn">' + esc(abList(notApproved)) + (notApproved.length === 1 ? ' is not approved.' : ' are not approved.') + '</b> This server does not ask for approved scripts (demo mode), so test calls go ahead. Where approval is required, no calls in a language until its script is approved on Script and consent.</p>' : '';
  const langCard = abCard('Languages', '<p class="ab-hint ab-card-hint">The call starts in the customer\'s language and follows them if they switch.</p><div class="ab-tiles" role="group" aria-label="Languages">' + (tiles || '<p class="ab-hint">No language packs on this server.</p>') + '</div>' +
    (notes || demoNote ? '<div class="ab-note">' + demoNote + notes + '</div>' : '') +
    '<div class="ab-grid2 ab-tight">' + abSelect('voice.defaultLang', v.langs.map(c => [c, abLangName(c)]), v.defaultLang, { label: 'First language', hint: 'Used when the customer\'s own language is not one of these.' }) + '</div>',
  { right: '<div class="ab-card-r">' + abToggle('voice.approvedOnly', 'Call only in approved scripts', v.approvedOnly) + '</div>' });
  /* reply time */
  const sttM = abSttModels(cat, v.stt.provider).find(m => m.id === v.stt.model);
  const ttsM = abTtsModels(cat, v.tts.provider).find(m => m.id === v.tts.model);
  const llmM = cat.llm.find(m => m.id === v.llm.model);
  const segs = [['Pause to be sure they stopped', d.conversation.endPauseMs, 'pause'], ['Speech to text', sttM ? sttM.latencyMs : null, 'stt']];
  if (!scripted) segs.push(['Language model', llmM ? llmM.latencyMs : null, 'llm']);
  segs.push(['Voice', ttsM ? ttsM.latencyMs : null, 'tts']);
  const knownSegs = segs.filter(s => typeof s[1] === 'number' && s[1] > 0), unknown = segs.filter(s => !(typeof s[1] === 'number' && s[1] > 0));
  const total = knownSegs.reduce((n, s) => n + s[1], 0), scale = Math.max(total, AB_TARGET_MS) * 1.1, over = total > AB_TARGET_MS;
  const secs = ms => (Math.round(ms / 100) / 10).toFixed(1) + ' s';
  const bar = '<div class="ab-bar" role="img" aria-label="' + esc('Estimated reply time ' + secs(total) + ': ' + knownSegs.map(s => s[0] + ' ' + s[1] + ' ms').join(', ') + '. Target ' + secs(AB_TARGET_MS) + '.') + '">' +
    knownSegs.map(s => '<span class="ab-bar-s ab-bar-' + s[2] + '" style="width:' + (s[1] / scale * 100).toFixed(2) + '%"><span class="ab-bar-l">' + esc(s[0]) + ' ' + grp(s[1]) + '</span></span>').join('') +
    '<span class="ab-bar-target" style="left:' + (AB_TARGET_MS / scale * 100).toFixed(2) + '%"><span class="ab-bar-tl">Target ' + secs(AB_TARGET_MS) + '</span></span></div>';
  const replyCard = abCard('Reply time after the customer stops', bar +
    '<ul class="ab-bar-key">' + knownSegs.map(s => '<li><span class="ab-key ab-bar-' + s[2] + '" aria-hidden="true"></span>' + esc(s[0]) + ': ' + grp(s[1]) + ' ms</li>').join('') + '</ul>' +
    '<p class="ab-hint">An estimate: the pause set in Conversation plus each model\'s typical time from the catalog, not measured on your calls.' + (unknown.length ? ' Not counted, time not known: ' + esc(unknown.map(s => s[0].toLowerCase()).join(', ')) + '.' : '') + '</p>',
  { right: '<p class="ab-reply ' + (over ? 'ab-t-warn' : 'ab-t-ok') + '">About ' + secs(total) + ' (estimate) · ' + (over ? 'over' : 'within') + ' the ' + secs(AB_TARGET_MS) + ' target</p>' });
  /* speech to text */
  const sttModels = abSttModels(cat, v.stt.provider);
  const modes = (sttM && sttM.modes && sttM.modes.length ? sttM.modes : ['transcribe', 'translate', 'codemix']);
  const sttCard = abCard('Speech to text',
    abSelect('voice.stt.provider', cat.stt.map(p => [p.provider, p.label]), v.stt.provider, { label: 'Provider' }) +
    abSelect('voice.stt.model', sttModels.map(m => [m.id, m.label]), v.stt.model, { label: 'Model', hint: sttM ? abLatency(sttM.latencyMs) + ' · ' + abPrice(sttM.costPerMin, 'per minute') : '' }) +
    abRadios('voice.stt.mode', modes.map(m => [m, abSttWords(m)[0]]), v.stt.mode, { label: 'Keep for the transcript', hint: esc(abSttWords(v.stt.mode)[1]) }) +
    abText('voice.stt.keyTerms', v.stt.keyTerms, { label: 'Words to listen for · ' + (v.stt.keyTerms || []).length + ' of 50', csv: true, placeholder: 'IDV, no-claim bonus, insurer names', hint: 'Names and terms the model should expect. A comma between them.' }));
  /* understanding and the language model */
  const llmConns = abConnections().filter(c => c.kind === 'llm');
  const connOpts = [['', 'Server\'s own model (LLM settings)' + (cat.serverLlm ? '' : ' · not set up')]].concat(llmConns.map(c => [c.id, c.name]));
  const inCat = cat.llm.some(m => m.id === v.llm.model);
  const other = AB.llmOther[a.id] || (!inCat && !!v.llm.model) || (!cat.llm.length);
  const conn = llmConns.find(c => c.id === v.llm.connectionId);
  const noModel = !v.llm.connectionId && !cat.serverLlm;
  const llmHtml = abSelect('voice.llm.connectionId', connOpts, v.llm.connectionId, { label: 'Connection', hint: noModel ? '<span class="ab-t-warn">The server has no language model set up.</span> Add an API connection of kind language model, or set LLM settings on the server.' + (scripted ? ' Until then the rules alone decide.' : ' Test calls say so and stop.') : conn && conn.model ? 'This connection\'s own model is ' + esc(conn.model) + '.' : '' }) +
    abField('ab-llm-pick', 'Model', '<select id="ab-llm-pick" data-abllmsel="1"' + (ro ? ' disabled' : '') + '>' + cat.llm.map(m => '<option value="' + esc(m.id) + '"' + (!other && m.id === v.llm.model ? ' selected' : '') + '>' + esc(m.label) + '</option>').join('') + '<option value="__other"' + (other ? ' selected' : '') + '>Other…</option></select>',
      llmM && !other ? esc(llmM.note || '') + (llmM.latencyMs ? ' About ' + grp(llmM.latencyMs) + ' ms.' : '') : '') +
    (other ? abText('voice.llm.model', v.llm.model, { label: 'Model name', max: 80, placeholder: 'as the provider names it, e.g. gpt-4o-mini', hint: 'Any model the connection serves (OpenAI-compatible).' }) : '') +
    '<div class="ab-grid2 ab-tight">' + abNumber('voice.llm.temperature', v.llm.temperature, { label: 'Temperature', min: 0, max: 1.5, step: 0.1, hint: 'Lower is steadier.' }) +
    abNumber('voice.llm.maxTokens', v.llm.maxTokens, { label: 'Longest reply', min: 32, max: 1024, step: 1, int: true, suffix: 'tokens', hint: '32 to 1,024.' }) + '</div>';
  const midCard = scripted
    ? abCard('Understanding', abToggle('voice.understanding.rulesFirst', 'Rules first, a model only when unsure', v.understanding.rulesFirst, 'Rules pick one of the answers the script expects; the language model is asked only when the rules cannot decide.') +
        abNumber('voice.understanding.minConfidence', v.understanding.minConfidence, { label: 'Lowest confidence accepted', min: 0, max: 1, step: 0.05, hint: '0 to 1. Below it, Ria asks again.' }) +
        '<h4 class="ab-sub">Language model when rules are unsure</h4>' + llmHtml)
    : abCard('Language model', '<p class="ab-hint ab-card-hint">Writes Ria\'s replies from the prompt. Every sentence is checked before it is spoken.</p>' + llmHtml);
  /* voice */
  const ttsModels = abTtsModels(cat, v.tts.provider);
  const sp = abSpeakersFor(ttsM, v.langs);
  const spOpts = (sp.fit.length ? sp.fit : sp.all).map(s => [s.id, s.label + (sp.fit.indexOf(s) < 0 ? ' (not in every language chosen)' : '')]);
  if (v.tts.speaker && !spOpts.some(o => o[0] === v.tts.speaker) && sp.all.some(s => s.id === v.tts.speaker)) { const s = sp.all.find(x => x.id === v.tts.speaker); spOpts.unshift([s.id, s.label + ' (not in every language chosen)']); }
  const voiceChanged = a.live && JSON.stringify(a.live.voice.tts) !== JSON.stringify(v.tts);
  const voiceCard = abCard('Voice',
    abSelect('voice.tts.provider', cat.tts.map(p => [p.provider, p.label]), v.tts.provider, { label: 'Provider' }) +
    (ttsModels.length ? abSelect('voice.tts.model', ttsModels.map(m => [m.id, m.label]), v.tts.model, { label: 'Model', hint: ttsM ? abLatency(ttsM.latencyMs) + ' · ' + abPrice(ttsM.costPer1kChars, 'per 1,000 characters') : '' }) : '<p class="ab-hint">No model to choose for this provider.</p>') +
    (sp.all.length ? abSelect('voice.tts.speaker', spOpts, v.tts.speaker, { label: 'Voice', hint: sp.fit.length ? '' : 'No voice of this model speaks every language chosen.' }) : '') +
    abRange('voice.tts.pace', v.tts.pace, { label: 'Speaking pace', min: 0.5, max: 2, step: 0.05, fmt: x => Number(x).toFixed(2) + '×', hint: '1.00× is normal speed.' }) +
    '<p class="ab-hint' + (voiceChanged ? ' ab-t-warn' : '') + '">' + (voiceChanged ? '<b>Changed since live.</b> ' : '') + 'Changing the voice, model or pace means the fixed lines are made again in the new voice (re-cached) before the next call.</p>');
  return off + langCard + replyCard + '<div class="ab-grid3">' + sttCard + midCard + voiceCard + '</div>';
}
function abVoiceBind(root) {
  /* the pace output reads 1.00× while the slider moves */
  const r = root.querySelector('#ab-voice-tts-pace'); if (r) { const o = root.querySelector('#ab-voice-tts-pace-v'); r.addEventListener('input', () => { if (o) o.textContent = Number(r.value).toFixed(2) + '×'; }); }
}

/* ---------- Conversation ---------- */
function abConversationRender(a, d, ro) {
  const c = d.conversation, prompted = d.overview.mode === 'prompted';
  const secs = []; for (let i = 3; i <= 30; i++) if (i <= 12 || i % 5 === 0) secs.push([i, i + ' seconds']);
  const mins = []; for (let i = 1; i <= 30; i++) if (i <= 10 || i % 5 === 0) mins.push([i, i + (i === 1 ? ' minute' : ' minutes')]);
  return '<div class="ab-grid2">' +
    abCard('Taking turns',
      abRange('conversation.endPauseMs', c.endPauseMs, { label: 'Wait after the customer stops talking', min: 300, max: 2000, step: 50, int: true, unit: 'ms', hint: 'Longer suits older customers and slow speakers; shorter feels quicker but can cut people off. 600 ms is usual.' }) +
      abToggle('conversation.allowInterrupt', 'Customer can interrupt', c.allowInterrupt, 'Ria stops talking when the customer speaks for as long as set below. Short sounds like "haan" do not count.') +
      (c.allowInterrupt ? abNumber('conversation.interruptMs', c.interruptMs, { label: 'How long the customer must speak', min: 500, max: 1500, step: 50, int: true, suffix: 'ms', hint: '500 to 1,500 ms. 500 ms is usual: a cough or a short sound does not stop her.' }) : '') +
      (prompted
        ? abToggle('conversation.fillerWhileTool', 'Say something while a tool runs', c.fillerWhileTool, 'Only when a tool takes longer than a second.') + (c.fillerWhileTool ? abText('conversation.fillerLine', c.fillerLine, { label: 'Line while a tool runs', max: 200 }) : '')
        : '<p class="ab-hint ab-muted-row"><b>Say something while a tool runs:</b> prompted agents only. A scripted agent calls no tools while it talks.</p>')) +
    '<div class="ab-col">' +
      abCard('Language',
        abRadios('conversation.followLanguage', [['after1', 'After 1 answer (recommended)'], ['after2', 'After 2 answers'], ['never', 'Never']], c.followLanguage || 'after1',
          { label: 'Follow the customer\'s language', hint: 'If the customer starts speaking Hindi, Hinglish or another call language, Ria switches with them.' })) +
      abCard('When the customer goes quiet', '<div class="ab-grid2 ab-tight">' +
        abSelect('conversation.silencePromptSec', secs, c.silencePromptSec, { label: 'Check they are there after', type: 'int' }) +
        abSelect('conversation.silenceEndAfter', [1, 2, 3, 4, 5].map(n => [n, n + (n === 1 ? ' check' : ' checks')]), c.silenceEndAfter, { label: 'End the call after', type: 'int' }) + '</div>' +
        '<p class="ab-hint">After ' + c.silencePromptSec + ' seconds of silence Ria asks if the customer can hear her; with no answer after ' + c.silenceEndAfter + (c.silenceEndAfter === 1 ? ' check' : ' checks') + ' she ends the call, and it is tried again later as the rules say.</p>') +
      abCard('Ending the call', '<p class="ab-hint ab-card-hint">Ria can always end the call: after the closing line, when the customer asks not to be called, or when they hang up. This cannot be switched off.</p>' +
        abSelect('conversation.maxCallMin', mins, c.maxCallMin, { label: 'Longest call', type: 'int', hint: 'Ria wraps up and ends the call at this length.' })) +
    '</div></div>';
}

/* ---------- Transfer ---------- */
const AB_E164 = /^\+\d{10,15}$/;
/* the server hides anything that looks like a phone number in what it sends to the page, the team number too: a
   saved number comes back as 98XXX XX000. It is shown as saved, not as a mistake. */
function abMaskedNo(n) { return /X/.test(n) && /\d/.test(n); }
function abE164Words(n) {
  return !n ? 'Empty: the server\'s own transfer number (TRANSFER_TO) is used.' : AB_E164.test(n) ? '✓ A full number with the country code.'
    : abMaskedNo(n) ? 'Saved. The number is hidden on screen, like every phone number. To change it, type the full number again, with + and the country code.'
    : 'Write the full number with + and the country code, 10 to 15 digits, for example +919800000000.';
}
function abE164Cls(n) { return !n || abMaskedNo(n) ? '' : AB_E164.test(n) ? 'ab-t-ok' : 'ab-t-fix'; }
function abPaintE164(el) { const h = document.getElementById(el.id + '-h'); if (h) { h.textContent = abE164Words(el.value.trim()); h.className = 'ab-hint ' + abE164Cls(el.value.trim()); } }
function abTransferRender(a, d, ro) {
  const t = d.transfer, off = !t.enabled;
  const cols = ((d.inputs && d.inputs.fields) || []).filter(f => f.source === 'list');
  const list = '<datalist id="abRowCols">' + cols.map(f => '<option value="' + esc(f.field || f.key) + '">' + esc(f.label) + (f.type === 'phone' ? ' (phone)' : '') + '</option>').join('') + '</datalist>';
  const warmNote = t.kind === 'warm' ? '<p class="ab-note">Warm transfer is not available yet on browser test calls: a test call says the transfer line and ends.</p>' : '';
  const n = (t.number || '').trim();
  /* a hidden number that the server now flags was saved in its hidden form (the page never has the full one) */
  const lost = abMaskedNo(n) && abIssues(a, 'transfer').some(i => i.level === 'fix' && /number/i.test(i.text));
  AB_RO = ro || off;
  const who = t.to === 'team'
    ? '<div class="ab-field" data-errhost><label class="ab-label" for="ab-transfer-number">Team number</label><input type="tel" class="ab-in" id="ab-transfer-number" data-ab="transfer.number" value="' + esc(t.number) + '" maxlength="20" autocomplete="off" placeholder="+91…" aria-describedby="ab-transfer-number-h"' + (ro || off ? ' disabled' : '') + '>' +
      '<p class="ab-hint ' + (lost ? 'ab-t-fix' : abE164Cls(n)) + '" id="ab-transfer-number-h">' + esc(lost ? 'The saved number was lost: this page only sees it hidden, and the hidden form was saved with your last change here. Type the full number again, with + and the country code.' : abE164Words(n)) + '</p></div>'
    : abText('transfer.rowField', t.rowField, { label: 'Column with the number', max: 80, list: 'abRowCols', placeholder: 'rm_phone', hint: 'The column of the uploaded list that holds the number, for example the customer\'s relationship manager.' + (t.rowField ? '' : ' <span class="ab-t-fix">Needed when the number comes from the row.</span>') }) + list;
  const body = '<div class="ab-dim' + (off ? ' is-off' : '') + '">' +
    abCard('Warm or cold', abRadios('transfer.kind', [['warm', 'Warm transfer', 'Ria tells the person about the customer first, then connects them.'], ['cold', 'Cold transfer', 'Connects straight away. Faster, but the person starts without a summary.']], t.kind, { tiles: true }) + warmNote) +
    abCard('Who takes the call', abRadios('transfer.to', [['team', 'The team number'], ['row', 'From the customer\'s row']], t.to, { label: 'Number' }) + who +
      abRadios('transfer.fallback', [['callback', 'Book a callback'], ['end', 'End the call']], t.fallback, { label: 'If nobody answers', hint: t.fallback === 'callback' ? 'A callback is booked and the customer is told when.' : 'Ria says the no-answer line and ends the call.' })) +
    abCard('Lines', '<div class="ab-grid2 ab-tight">' +
      abTextarea('transfer.beforeLine', t.beforeLine, { label: 'Before the transfer (to the customer)', max: 300, rows: 3, placeholder: 'I am connecting you to a colleague now, please stay on the line.' }) +
      abTextarea('transfer.noAnswerLine', t.noAnswerLine, { label: 'If nobody answers', max: 300, rows: 3, placeholder: 'Nobody is free just now. We will call you back.' }) + '</div>' +
      '<p class="ab-hint">Empty lines use the script\'s own wording.</p>') + '</div>';
  AB_RO = ro;
  return abCard('', abToggle('transfer.enabled', 'Transfer to a person when the customer asks, disputes a figure or is upset', t.enabled, t.enabled ? '' : 'Off: Ria offers a callback instead of a transfer.'), { cls: 'ab-card-switch' }) + body;
}

/* ---------- The sections of this file ---------- */
abSection({ key: 'overview', order: 10, label: 'Overview', render: abOverviewRender });
abSection({ key: 'voice', order: 20, label: 'Voice and models', render: abVoiceRender, bind: abVoiceBind });
abSection({ key: 'conversation', order: 50, label: 'Conversation', render: abConversationRender });
abSection({ key: 'transfer', order: 70, label: 'Transfer', render: abTransferRender });
