/* API connections screen, the Tools section of the builder and the test-call panel. Owner: UI part 2.
   A connection is saved with connections.create / connections.update / connections.remove; a test goes to
   POST /api/connections/test. Keys are write-only: the screen knows only whether one is saved (secretSet) and
   never shows it; a key typed here is sent once, with Save or Test, and kept only in this page until then. */

/* ====================================================================================================
   6 · Tools (prompted agents)
   ==================================================================================================== */
function adRenderTools(agent, draft, ro) {
  const prompted = draft.overview && draft.overview.mode === 'prompted';
  if (!prompted) {
    return adWrap('tools', agent, ro, '<section class="ad-card">' + adCardHead('Tools', 'Tools are used by prompted agents. This agent is scripted: it says only the approved lines and fetches nothing during the call. Facts it needs come from Inputs.') + '</section>');
  }
  const t = draft.tools || { connectionIds: [], allowTransfer: true };
  const ids = t.connectionIds || [];
  const http = adHttpConns();
  const gone = ids.filter(id => !http.some(c => c.id === id));
  const html =
    adServerIssues(agent, 'tools') +
    '<section class="ad-card" aria-labelledby="adToolH">' + adCardHead('<span id="adToolH">Tools · API connections the model may call</span>', 'The model sees each connection\'s name, description and parameters, and calls one when the description says it helps. It cannot call anything not ticked here.',
        '<button type="button" class="btn btn-sm" data-ad="goto-integrations">' + (adAdmin() ? 'Add or change connections' : 'Open API connections') + '</button>') +
      (http.length ? '<ul class="ad-tools">' + http.map(c => {
        const on = ids.indexOf(c.id) >= 0, id = 'adTool-' + c.id.replace(/[^a-zA-Z0-9_-]/g, '');
        return '<li><input type="checkbox" id="' + id + '" data-adtool="' + esc(c.id) + '"' + (on ? ' checked' : '') + adDis(ro) + '>' +
          '<label for="' + id + '"><span class="ad-tool-n">' + esc(c.name) + '</span><span class="ad-muted ad-mono">' + esc(c.method) + ' ' + esc(adHost(c.url)) + '</span>' +
          (c.description ? '<span class="ad-tool-d">' + esc(c.description.length > 160 ? c.description.slice(0, 157) + '...' : c.description) + '</span>' : '<span class="ad-warnt">No description: the model will not know when to use it. Add one on API connections.</span>') +
          '<span class="ad-tool-t">Last test: ' + adTestWords(c.lastTest) + '</span></label></li>';
      }).join('') + '</ul>'
        : '<p class="empty-note"><b>No API connections yet.</b> ' + (adAdmin() ? 'Add one on the API connections screen, then tick it here.' : 'An administrator adds them on the API connections screen.') + '</p>') +
      gone.map(id => '<p class="ad-bad">This agent lists a connection that no longer exists (' + esc(id) + ').' + (ro ? '' : ' <button type="button" class="btn btn-sm" data-adtoolgone="' + esc(id) + '">Remove it from this agent</button>') + '</p>').join('') +
    '</section>' +
    '<section class="ad-card" aria-labelledby="adXferH">' + adCardHead('<span id="adXferH">Handing over</span>') +
      '<div class="ad-switchrow"><label class="ad-switch"><input type="checkbox" role="switch" id="adAllowXfer" data-adxfer="1"' + (t.allowTransfer !== false ? ' checked' : '') + adDis(ro) + '><span class="ad-sw" aria-hidden="true"></span>' +
        '<span><b>Allow handing over to a person</b> <span class="ad-ok">Always recommended</span></span></label>' +
      '<p class="ad-hint">The model can end its part of the call and hand the customer to your team, as set on Transfer. ' + (t.allowTransfer !== false ? '' : '<span class="ad-warnt">Off: the model cannot hand over by itself. A customer who asks for a person is still handed over, because that rule is fixed.</span>') + '</p></div>' +
    '</section>';
  return adWrap('tools', agent, ro, html);
}
AD_DEFS.tools = { key: 'tools', order: 60, label: () => 'Tools', render: adRenderTools };
if (typeof abSection === 'function') abSection(AD_DEFS.tools);
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  const root = adRoot(t); if (!root || root.dataset.adro === '1') return;
  if (t.dataset.adtool) { const id = t.dataset.adtool, on = t.checked; adSet('tools', v => { v.connectionIds = (v.connectionIds || []).filter(x => x !== id); if (on) v.connectionIds.push(id); }, false); return; }
  if (t.dataset.adxfer) { adSet('tools', v => { v.allowTransfer = t.checked; }, 'tools'); return; }
});
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button[data-adtoolgone]'); if (!t || t.disabled) return;
  const id = t.dataset.adtoolgone;
  adSet('tools', v => { v.connectionIds = (v.connectionIds || []).filter(x => x !== id); }, 'tools');
});

/* ====================================================================================================
   API connections screen
   ==================================================================================================== */
const CN = { form: null, test: null, testing: false, confirmDel: false };
const CN_AUTH = { none: 'None', bearer: 'Bearer token', header: 'Key in a header', basic: 'User name and password' };
const CN_TIMEOUTS = [1000, 2000, 3000, 5000, 8000, 10000, 15000];
const CN_PARAM_TYPES = { string: 'Text', number: 'Number', boolean: 'Yes or no' };

function cnBlank(kind) {
  return { id: null, dirty: false, kind: kind || 'http', name: '', description: '', method: 'POST', url: '', headers: [], authType: 'none', headerName: '', timeoutMs: 3000, params: [], model: '', secret: { action: 'keep', value: '' } };
}
function cnFromView(c) {
  return { id: c.id, dirty: false, kind: c.kind, name: c.name, description: c.description || '', method: c.method || 'POST', url: c.url, headers: Object.keys(c.headers || {}).map(k => [k, c.headers[k]]),
    authType: (c.auth && c.auth.type) || 'none', headerName: (c.auth && c.auth.headerName) || '', timeoutMs: c.timeoutMs || 3000, params: adClone(c.params || []), model: c.model || '', secret: { action: 'keep', value: '' } };
}
/** the fields as the commands take them (connectionFieldsSchema) */
function cnFields(f) {
  const headers = {}; f.headers.forEach(h => { if (String(h[0]).trim()) headers[String(h[0]).trim()] = String(h[1]); });
  return { name: f.name.trim(), kind: f.kind, description: f.description, method: f.kind === 'llm' ? 'POST' : f.method, url: f.url.trim(), headers,
    auth: { type: f.authType, headerName: f.authType === 'header' ? f.headerName.trim() : '' }, timeoutMs: Number(f.timeoutMs),
    params: f.kind === 'llm' ? [] : f.params.map(p => ({ key: p.key.trim(), type: p.type, required: !!p.required, description: p.description || '' })), model: f.kind === 'llm' ? f.model.trim() : '' };
}
/** what stops a save, in plain words, by field */
function cnProblems(f) {
  const out = {};
  if (!f.name.trim()) out.name = 'Give it a name.';
  let u = null; try { u = new URL(f.url.trim()); } catch (e) { u = null; }
  if (!f.url.trim()) out.url = f.kind === 'llm' ? 'Write the base URL, for example https://api.sarvam.ai/v1.' : 'Write the full address, starting with https://.';
  else if (!u || !/^https?:$/.test(u.protocol)) out.url = 'This is not a web address. Write it in full, starting with https://.';
  if (f.authType === 'header' && !f.headerName.trim()) out.headerName = 'Name the header the key goes in, for example api-subscription-key.';
  if (f.headers.some(h => !String(h[0]).trim() && String(h[1]).trim())) out.headers = 'A header has a value but no name.';
  const seen = {};
  f.params.forEach((p, i) => {
    if (!AD_KEY_RE.test(p.key || '')) out['p' + i] = 'Parameter ' + (i + 1) + ': ' + AD_KEY_WORDS;
    else if (seen[p.key]) out['p' + i] = 'Parameter ' + p.key + ' is listed twice.';
    seen[p.key] = true;
  });
  if (f.kind === 'llm' && !f.model.trim()) out.model = 'Name the model, for example sarvam-m.';
  return out;
}
function cnMsg(problems, k) { return problems[k] ? '<p class="ad-bad ad-fmsg" id="cnMsg-' + k + '">' + esc(problems[k]) + '</p>' : ''; }

function cnListRow(c, admin) {
  const auth = (c.auth && c.auth.type) || 'none';
  return '<tr data-cnrow="' + esc(c.id) + '">' +
    '<td data-label="Name"><span class="nm">' + esc(c.name) + '</span>' + (c.description ? '<span class="sub2 ad-clip">' + esc(c.description) + '</span>' : '') + '</td>' +
    '<td data-label="Kind">' + (c.kind === 'llm' ? 'Language model' : 'HTTP') + '</td>' +
    '<td data-label="Address"><span class="ad-mono">' + (c.kind === 'llm' ? esc(c.model || '') + ' at ' : esc(c.method) + ' ') + esc(adHost(c.url)) + '</span></td>' +
    '<td data-label="Sign-in">' + esc(CN_AUTH[auth] || auth) + (auth === 'none' ? '' : '<span class="sub2">' + (c.secretSet ? '<span class="ad-ok">Key saved</span>' : '<span class="ad-warnt">No key</span>') + '</span>') + '</td>' +
    '<td data-label="Last test">' + adTestWords(c.lastTest) + (c.lastTest && c.lastTest.at ? '<span class="sub2">' + esc(typeof istLong === 'function' ? istLong(c.lastTest.at) : c.lastTest.at) + '</span>' : '') + '</td>' +
    '<td data-label="Used by">' + ((c.usedBy || []).length ? c.usedBy.map(u => esc(u.name)).join(', ') : '<span class="ad-muted">No agent</span>') + '</td>' +
    '<td class="ad-rowact" data-label=""><button type="button" class="btn btn-sm" data-cnedit="' + esc(c.id) + '">' + (admin ? 'Edit' : 'View') + '</button></td></tr>';
}
function cnSecretBlock(f, saved, ro) {
  if (f.authType === 'none') return '';
  const what = f.authType === 'bearer' ? 'Token' : f.authType === 'basic' ? 'User name and password' : 'Key';
  const ph = f.authType === 'basic' ? 'user:password' : 'Paste the ' + what.toLowerCase();
  const input = '<label class="sr-only" for="cnSecret">' + what + '</label><input type="password" id="cnSecret" class="ad-in" autocomplete="new-password" spellcheck="false" placeholder="' + esc(ph) + '" maxlength="2000"' + adDis(ro) + '>';
  let body;
  if (ro) body = saved ? '<span class="ad-ok">Key saved</span><span class="ad-muted">It is stored sealed on the server and never shown.</span>' : '<span class="ad-warnt">No key</span>';
  else if (saved && f.secret.action === 'keep') body = '<span class="ad-ok">Key saved</span><span class="ad-muted">It is stored sealed on the server and never shown.</span>' +
    (ro ? '' : '<button type="button" class="btn btn-sm" data-cn="secret-replace">Replace</button><button type="button" class="btn btn-sm btn-danger" data-cn="secret-clear">Remove</button>');
  else if (saved && f.secret.action === 'clear') body = '<span class="ad-warnt">The saved key is removed when you save.</span><button type="button" class="btn btn-sm" data-cn="secret-keep">Keep the saved key</button>';
  else body = (saved ? '' : '<span class="ad-warnt">No key</span>') + input + (saved ? '<button type="button" class="btn btn-sm" data-cn="secret-keep">Keep the saved key</button>' : '') +
    '<span class="ad-hint ad-wide">' + (f.authType === 'basic' ? 'Write it as user:password. ' : '') + 'Sent to the server when you save or test, and never shown again.</span>';
  return '<div class="ad-field"><span class="ad-flabel">' + what + '</span><div class="ad-secret" data-errhost>' + body + '</div></div>';
}
function cnTestHtml() {
  if (CN.testing) return '<p class="ad-muted" role="status">Testing…</p>';
  const t = CN.test; if (!t) return '';
  if (t.error) return '<p class="ad-bad" role="alert">' + esc(t.error) + '</p>';
  return '<div class="ad-testres ' + (t.ok ? 'is-ok' : 'is-bad') + '" role="status"><p><b>' + (t.ok ? 'It answered' : 'It did not work') + '</b> · ' +
    (t.status != null ? 'status ' + esc(String(t.status)) + ' · ' : '') + esc(String(t.ms)) + ' ms' + (t.saved ? '' : ' · unsaved settings, so this result is not kept') + '</p>' +
    (t.detail ? '<pre class="ad-pre">' + esc(String(t.detail).slice(0, 600)) + '</pre>' : '') + '</div>';
}
function cnEditor(admin) {
  const f = CN.form, ro = !admin;
  const view = f.id ? adConn(f.id) : null, saved = !!(view && view.secretSet);
  const p = cnProblems(f);
  const llm = f.kind === 'llm';
  const timeouts = CN_TIMEOUTS.indexOf(Number(f.timeoutMs)) >= 0 ? CN_TIMEOUTS : CN_TIMEOUTS.concat([Number(f.timeoutMs)]).sort((a, b) => a - b);
  return '<section class="ad-card cn-editor" aria-labelledby="cnEdH">' +
    '<div class="ad-card-h"><div><h2 id="cnEdH" class="cn-h2">' + (f.id ? esc(f.name || 'Connection') : 'New connection') + (f.dirty ? ' <span class="ad-warnt cn-unsaved">Unsaved changes</span>' : '') + '</h2>' +
'</div>' +
      '<button type="button" class="btn btn-sm btn-ghost" data-cn="close">Close</button></div>' +
    '<div class="cn-grid">' +
      '<div class="ad-field"><label class="ad-flabel" for="cnName">Name</label><input id="cnName" class="ad-in" data-cnf="name" maxlength="60" value="' + esc(f.name) + '" placeholder="Policy lookup"' + adDis(ro) + '>' + cnMsg(p, 'name') + '</div>' +
      '<fieldset class="ad-field ad-fs"' + adDis(ro || !!f.id) + '><legend class="ad-flabel">Kind</legend><div class="seg" role="radiogroup" aria-label="Kind">' +
        '<label class="cn-seg"><input type="radio" name="cnKind" value="http" data-cnf="kind"' + (!llm ? ' checked' : '') + '><span>HTTP endpoint</span></label>' +
        '<label class="cn-seg"><input type="radio" name="cnKind" value="llm" data-cnf="kind"' + (llm ? ' checked' : '') + '><span>Language model</span></label></div>' +
        (f.id ? '<p class="ad-hint">The kind is fixed once saved.</p>' : '') + '</fieldset>' +
    '</div>' +
    '<div class="ad-field"><label class="ad-flabel" for="cnDesc">' + (llm ? 'Notes' : 'What it does and when to use it') + '</label><textarea id="cnDesc" class="ad-ta" data-cnf="description" rows="3" maxlength="600"' + adDis(ro) + ' placeholder="' + (llm ? 'Which account this is, and what it is used for' : 'Looks up a motor policy by its number. Use it when the customer asks about their policy, premium or expiry date.') + '">' + esc(f.description) + '</textarea>' +
      (llm ? '' : '<p class="ad-hint">Shown to the language model when this connection is a tool of a prompted agent: it decides from these words when to call it.</p>') + '</div>' +
    '<div class="cn-grid">' +
      (llm ? '' : '<div class="ad-field cn-method"><label class="ad-flabel" for="cnMethod">Method</label><select id="cnMethod" data-cnf="method"' + adDis(ro) + '>' + ['GET', 'POST', 'PUT', 'PATCH'].map(m => '<option' + (m === f.method ? ' selected' : '') + '>' + m + '</option>').join('') + '</select></div>') +
      '<div class="ad-field cn-url"><label class="ad-flabel" for="cnUrl">' + (llm ? 'Base URL' : 'URL') + '</label><input id="cnUrl" class="ad-in ad-mono" data-cnf="url" type="url" maxlength="500" value="' + esc(f.url) + '" placeholder="' + (llm ? 'https://api.sarvam.ai/v1' : 'https://crm.example.in/api/policy') + '" spellcheck="false"' + adDis(ro) + '>' + cnMsg(p, 'url') +
        '<p class="ad-hint">Outside demo mode only https:// addresses are allowed.</p></div>' +
      (llm ? '<div class="ad-field"><label class="ad-flabel" for="cnModel">Model</label><input id="cnModel" class="ad-in ad-mono" data-cnf="model" maxlength="80" value="' + esc(f.model) + '" placeholder="sarvam-m"' + adDis(ro) + '>' + cnMsg(p, 'model') + '<p class="ad-hint">An OpenAI-compatible chat endpoint.</p></div>' : '') +
      '<div class="ad-field"><label class="ad-flabel" for="cnTimeout">Wait at most</label><select id="cnTimeout" data-cnf="timeoutMs"' + adDis(ro) + '>' + timeouts.map(m => '<option value="' + m + '"' + (m === Number(f.timeoutMs) ? ' selected' : '') + '>' + adMsDur(m) + '</option>').join('') + '</select></div>' +
    '</div>' +
    '<div class="cn-grid">' +
      '<div class="ad-field"><label class="ad-flabel" for="cnAuth">Sign-in</label><select id="cnAuth" data-cnf="authType"' + adDis(ro) + '>' + adOpts(CN_AUTH, f.authType) + '</select></div>' +
      (f.authType === 'header' ? '<div class="ad-field"><label class="ad-flabel" for="cnHeaderName">Header name</label><input id="cnHeaderName" class="ad-in ad-mono" data-cnf="headerName" maxlength="60" value="' + esc(f.headerName) + '" placeholder="api-subscription-key"' + adDis(ro) + '>' + cnMsg(p, 'headerName') + '</div>' : '') +
    '</div>' +
    cnSecretBlock(f, saved, ro) +
    '<fieldset class="ad-field ad-fs"><legend class="ad-flabel">Headers</legend><p class="ad-hint">Sent with every request. Not for keys: put a key in Sign-in, where it is stored sealed.</p>' +
      (f.headers.length ? '<div class="cn-rows">' + f.headers.map((h, i) => '<div class="cn-hrow"><input id="cnH' + i + 'k" class="ad-in ad-mono" data-cnh="0" data-cni="' + i + '" value="' + esc(h[0]) + '" maxlength="60" placeholder="Header" aria-label="Header ' + (i + 1) + ' name"' + adDis(ro) + '>' +
        '<input id="cnH' + i + 'v" class="ad-in ad-mono" data-cnh="1" data-cni="' + i + '" value="' + esc(h[1]) + '" maxlength="300" placeholder="Value" aria-label="Header ' + (i + 1) + ' value"' + adDis(ro) + '>' +
        (ro ? '' : '<button type="button" class="ad-ico ad-ico-x" data-cn="h-del" data-cni="' + i + '" aria-label="Remove header ' + (i + 1) + '">×</button>') + '</div>').join('') + '</div>' : '') +
      (ro && !f.headers.length ? '<p class="ad-muted">None</p>' : '') + cnMsg(p, 'headers') + (ro ? '' : '<button type="button" class="btn btn-sm" data-cn="h-add">Add header</button>') + '</fieldset>' +
    (llm ? '' : '<fieldset class="ad-field ad-fs"><legend class="ad-flabel">Parameters</legend><p class="ad-hint">What the caller fills in: the model when it is a tool, or the inputs sent at call start. A test sends sample values.</p>' +
      (f.params.length ? '<div class="table-wrap"><table class="ad-table cn-ptable"><thead><tr><th scope="col">Key</th><th scope="col">Type</th><th scope="col">Required</th><th scope="col">Description</th>' + (ro ? '' : '<th scope="col"><span class="sr-only">Remove</span></th>') + '</tr></thead><tbody>' +
        f.params.map((x, i) => '<tr><td data-label="Key"><input id="cnP' + i + 'k" class="ad-in ad-mono" data-cnp="key" data-cni="' + i + '" value="' + esc(x.key) + '" maxlength="40" spellcheck="false" aria-label="Key of parameter ' + (i + 1) + '"' + adDis(ro) + '>' + cnMsg(p, 'p' + i) + '</td>' +
          '<td data-label="Type"><select id="cnP' + i + 't" data-cnp="type" data-cni="' + i + '" aria-label="Type of parameter ' + (i + 1) + '"' + adDis(ro) + '>' + adOpts(CN_PARAM_TYPES, x.type) + '</select></td>' +
          '<td data-label="Required"><label class="ad-check"><input type="checkbox" id="cnP' + i + 'r" data-cnp="required" data-cni="' + i + '"' + (x.required ? ' checked' : '') + adDis(ro) + '><span>Required</span></label></td>' +
          '<td data-label="Description"><input id="cnP' + i + 'd" class="ad-in" data-cnp="description" data-cni="' + i + '" value="' + esc(x.description || '') + '" maxlength="200" placeholder="What to put here" aria-label="Description of parameter ' + (i + 1) + '"' + adDis(ro) + '></td>' +
          (ro ? '' : '<td class="ad-rowact" data-label=""><button type="button" class="ad-ico ad-ico-x" data-cn="p-del" data-cni="' + i + '" aria-label="Remove parameter ' + (i + 1) + '">×</button></td>') + '</tr>').join('') + '</tbody></table></div>' : '') +
      (ro && !f.params.length ? '<p class="ad-muted">None</p>' : '') + (ro ? '' : '<button type="button" class="btn btn-sm" data-cn="p-add">Add parameter</button>') + '</fieldset>') +
    (ro ? '' : '<div class="cn-actions" data-errhost><button type="button" class="btn btn-primary" id="cnSave" data-cn="save">' + (f.id ? 'Save changes' : 'Save connection') + '</button>' +
      '<button type="button" class="btn" id="cnTest" data-cn="test"' + (CN.testing ? ' disabled' : '') + '>Test</button>' +
      (f.id ? (CN.confirmDel ? '<span class="cn-del"><span>Delete ' + esc(view ? view.name : f.name) + '?</span><button type="button" class="btn btn-sm btn-danger" id="cnDelYes" data-cn="del-yes">Yes, delete</button><button type="button" class="btn btn-sm" data-cn="del-no">Keep it</button></span>'
        : '<button type="button" class="btn btn-danger cn-delbtn" data-cn="del">Delete</button>') : '') + '</div>') +
    '<div id="cnTestOut" aria-live="polite">' + cnTestHtml() + '</div>' +
    (view && view.lastTest && !CN.test ? '<p class="ad-hint">Last saved test: ' + adTestWords(view.lastTest) + '</p>' : '') +
  '</section>';
}
function renderIntegrations() {
  const v = $('#view-integrations'); if (!v || typeof S === 'undefined' || !S) return;
  const admin = adAdmin(), list = adConns();
  if (CN.form && CN.form.id && !list.some(c => c.id === CN.form.id)) { CN.form = null; CN.test = null; }
  const a = document.activeElement, fid = a && v.contains(a) && a.id ? a.id : null;
  const sel = fid && typeof a.selectionStart === 'number' ? [a.selectionStart, a.selectionEnd] : null;
  v.innerHTML =
    '<div class="view-head"><div><h1>API connections</h1><div class="muted">Your systems that voice agents use: as a tool during a prompted call, to fetch figures at call start, or to receive the results after a call. A language model endpoint is kept here too. Keys are stored sealed on the server and never shown again.</div></div>' +
      (admin ? '<div class="row"><button type="button" class="btn btn-primary" data-cn="new">New connection</button></div>' : '') + '</div>' +
    (admin ? '' : '<p class="ad-ro">Read only. Only an administrator can add, change or test API connections.</p>') +
    (CN.form ? cnEditor(admin) : '') +
    (list.length ? '<section class="ad-card" aria-label="All connections"><div class="table-wrap"><table class="ad-table cn-table"><thead><tr><th scope="col">Name</th><th scope="col">Kind</th><th scope="col">Address</th><th scope="col">Sign-in</th><th scope="col">Last test</th><th scope="col">Used by</th><th scope="col"><span class="sr-only">Open</span></th></tr></thead><tbody>' +
        list.map(c => cnListRow(c, admin)).join('') + '</tbody></table></div></section>'
      : '<p class="empty-note"><b>No API connections yet.</b> ' + (admin ? 'Press New connection to add the first one: its address, how it signs in, and what it does.' : 'An administrator adds them.') + '</p>');
  const s = $('#cnSecret'); if (s && CN.form) s.value = CN.form.secret.value;
  if (fid) { const f = document.getElementById(fid); if (f) { try { f.focus({ preventScroll: true }); if (sel && f.setSelectionRange) f.setSelectionRange(sel[0], sel[1]); } catch (e) { /* not focusable */ } } }
}
function cnDirty() { if (!CN.form) return; CN.form.dirty = true; CN.test = null; const h = $('#cnEdH'); if (h && !h.querySelector('.cn-unsaved')) h.insertAdjacentHTML('beforeend', ' <span class="ad-warnt cn-unsaved">Unsaved changes</span>'); }
function cnRecheck() {
  /* the messages under the fields, worked out again as the person types (the fields themselves are not drawn again) */
  const p = cnProblems(CN.form);
  $$('#view-integrations .ad-fmsg').forEach(m => { const k = m.id.replace('cnMsg-', ''); if (!p[k]) m.remove(); else m.textContent = p[k]; });
}
/* POST /api/connections/test. Read directly, not through api(): the answer itself has an `ok` (false when the
   endpoint failed), which api() would take for a refused request. */
async function cnPostTest(body) {
  let res;
  try { res = await fetch('/api/connections/test', { method: 'POST', credentials: 'same-origin', cache: 'no-store', headers: { 'X-Requested-With': 'fetch', Accept: 'application/json', 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
  catch (e) { throw new Error('The server cannot be reached. Check the connection and try again.'); }
  let data = null; try { data = await res.json(); } catch (e) { data = null; }
  if (!res.ok) {
    const err = (data && data.error) || {};
    if (err.code === 'signed_out' || res.status === 401) { if (typeof liveSignedOut === 'function') liveSignedOut(); }
    throw new Error(err.message || (res.status === 403 ? 'Only an administrator can test a connection.' : res.status === 404 ? 'That connection no longer exists.' : 'The test could not be run just now. Try again.'));
  }
  const t = data && (data.test || data.result || data);
  if (!t || typeof t.ms !== 'number') throw new Error('The server answered in a way this page does not understand. Reload the page and try again.');
  return t;
}
async function cnTest(btn) {
  const f = CN.form; if (!f || CN.testing) return;
  const p = cnProblems(f);
  if (Object.keys(p).length) { liveShowError(btn, 'Fix the fields marked above first.'); return; }
  const view = f.id ? adConn(f.id) : null;
  let body, saved = false;
  if (f.id && !f.dirty && f.secret.action === 'keep') { body = { id: f.id }; saved = true; }
  else {
    if (view && view.secretSet && f.secret.action === 'keep' && f.authType !== 'none') { liveShowError(btn, 'Save your changes first: the saved key is used only with the saved settings. Or type the key again to test with it.'); return; }
    body = { fields: cnFields(f) };
    if (f.secret.action === 'replace' && f.secret.value) body.secret = f.secret.value;
  }
  CN.testing = true; CN.test = null; renderIntegrations();
  try { const t = await cnPostTest(body); CN.test = Object.assign({}, t, { saved }); }
  catch (e) { CN.test = { error: e.message }; }
  finally { CN.testing = false; }
  if (saved && typeof liveSync === 'function') { try { await liveSync(); } catch (e) { /* the bar says so */ } }
  renderIntegrations();
}
async function cnSave(btn) {
  const f = CN.form; if (!f) return;
  const p = cnProblems(f);
  if (Object.keys(p).length) { renderIntegrations(); liveShowError($('#cnSave'), 'Fix the fields marked above first.'); return; }
  const args = { fields: cnFields(f) };
  if (f.secret.action === 'replace' && f.secret.value) args.secret = f.secret.value;
  if (f.id && f.secret.action === 'clear') args.secret = null;
  if (f.authType === 'none' && f.id && (adConn(f.id) || {}).secretSet) args.secret = null;
  if (f.id) args.id = f.id;
  const r = await cmd(f.id ? 'connections.update' : 'connections.create', args, { el: btn, key: 'cn-save', then: res => {
    if (!f.id && res && res.id) f.id = res.id;
    f.dirty = false; f.secret = { action: 'keep', value: '' }; CN.test = null;
  }, ok: f.id ? 'Connection saved.' : 'Connection added.' });
  if (r.ok) renderIntegrations();
}
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('#view-integrations button'); if (!t || t.disabled || typeof S === 'undefined' || !S) return;
  const d = t.dataset, admin = adAdmin();
  if (d.cnedit) { const c = adConn(d.cnedit); if (!c) return; CN.form = cnFromView(c); CN.test = null; CN.confirmDel = false; renderIntegrations(); const n = $('#cnName'); if (n) { n.scrollIntoView({ block: 'center' }); n.focus({ preventScroll: true }); } return; }
  if (d.cn === 'close') { CN.form = null; CN.test = null; CN.confirmDel = false; renderIntegrations(); return; }
  if (!admin) return;
  const f = CN.form, i = Number(d.cni);
  switch (d.cn) {
    case 'new': CN.form = cnBlank('http'); CN.test = null; CN.confirmDel = false; renderIntegrations(); { const n = $('#cnName'); if (n) n.focus(); } return;
    case 'save': cnSave(t); return;
    case 'test': cnTest(t); return;
    case 'del': CN.confirmDel = true; renderIntegrations(); { const y = $('#cnDelYes'); if (y) y.focus(); } return;
    case 'del-no': CN.confirmDel = false; renderIntegrations(); return;
    case 'del-yes': cmd('connections.remove', { id: f.id }, { el: t, ok: 'Connection deleted.', then: () => { CN.form = null; CN.test = null; CN.confirmDel = false; } }).then(r => { if (r.ok) renderIntegrations(); }); return;
    case 'secret-replace': f.secret = { action: 'replace', value: '' }; renderIntegrations(); { const s = $('#cnSecret'); if (s) s.focus(); } return;
    case 'secret-clear': f.secret = { action: 'clear', value: '' }; cnDirty(); renderIntegrations(); return;
    case 'secret-keep': f.secret = { action: 'keep', value: '' }; renderIntegrations(); return;
    case 'h-add': f.headers.push(['', '']); cnDirty(); renderIntegrations(); { const k = $('#cnH' + (f.headers.length - 1) + 'k'); if (k) k.focus(); } return;
    case 'h-del': f.headers.splice(i, 1); cnDirty(); renderIntegrations(); return;
    case 'p-add': f.params.push({ key: '', type: 'string', required: false, description: '' }); cnDirty(); renderIntegrations(); { const k = $('#cnP' + (f.params.length - 1) + 'k'); if (k) k.focus(); } return;
    case 'p-del': f.params.splice(i, 1); cnDirty(); renderIntegrations(); return;
  }
});
function cnOnField(t, typing) {
  const f = CN.form; if (!f || !adAdmin() || !t.closest('#view-integrations')) return false;
  const d = t.dataset, i = Number(d.cni);
  if (t.id === 'cnSecret') { f.secret = { action: 'replace', value: t.value }; cnDirty(); return false; }
  if (d.cnf) {
    const k = d.cnf;
    f[k] = k === 'timeoutMs' ? Number(t.value) : t.value;
    cnDirty();
    /* a different kind or sign-in shows different fields */
    if (!typing && (k === 'kind' || k === 'authType')) { if (k === 'kind' && t.value === 'llm' && !f.authType) f.authType = 'bearer'; renderIntegrations(); }
    else cnRecheck();
    return true;
  }
  if (d.cnh) { f.headers[i][Number(d.cnh)] = t.value; cnDirty(); cnRecheck(); return true; }
  if (d.cnp) { const p = f.params[i]; if (!p) return true; p[d.cnp] = t.type === 'checkbox' ? t.checked : t.value; cnDirty(); cnRecheck(); return true; }
  return false;
}
document.addEventListener('input', e => { const t = e.target; if (t && t.tagName !== 'SELECT' && t.type !== 'checkbox' && t.type !== 'radio' && t.closest && t.closest('#view-integrations')) { if (cnOnField(t, true)) adTyped(t); } });
document.addEventListener('change', e => { const t = e.target; if (t && (t.tagName === 'SELECT' || t.type === 'checkbox' || t.type === 'radio') && t.closest && t.closest('#view-integrations')) cnOnField(t, false); });

/* ====================================================================================================
   Test call: from the builder's header and the agents list
   ==================================================================================================== */
const TC = { agentId: null, useDraft: false, policyNo: '', lang: '', ack: false };
function adTestConfig(agent, useDraft) { return useDraft ? agent.draft : (agent.live || null); }
function adTestDialog() {
  let d = document.getElementById('adTestDlg');
  if (!d) { d = document.createElement('dialog'); d.id = 'adTestDlg'; d.className = 'ad-dlg'; d.setAttribute('aria-labelledby', 'adTestH'); document.body.appendChild(d); }
  return d;
}
function adTestCustomers(langs) {
  const all = (S && S.policies) || [];
  const fit = all.filter(p => langs.indexOf(p.lang) >= 0);
  return (fit.length ? fit : all).slice().sort((a, b) => (noCallWord(a) ? 1 : 0) - (noCallWord(b) ? 1 : 0) || String(a.name).localeCompare(String(b.name)));
}
function adTestBody() {
  const agent = typeof abAgentById === 'function' ? abAgentById(TC.agentId) : null;
  const close = '<button type="button" class="btn" data-tc="close">Close</button>';
  const shell = (title, body, actions) => '<form method="dialog" class="ad-dlg-in" data-errhost><h2 id="adTestH">' + title + '</h2>' + body + '<div class="ad-dlg-act">' + actions + '</div></form>';
  if (!agent) return shell('Test call', '<p>This agent is no longer listed. Close this and open it again.</p>', close);
  const name = (agent.draft && agent.draft.overview && agent.draft.overview.name) || 'Agent';
  const label = name + (TC.useDraft ? ', draft' : ', live v' + agent.liveVersion);
  const title = 'Test call · ' + esc(name);
  if (TC.useDraft && !adAdmin()) return shell(title, '<p>Only an administrator can test the draft. You can test the live version' + (agent.liveVersion ? ' (v' + agent.liveVersion + ')' : '') + ' from the agents list.</p>', close);
  const cfg = adTestConfig(agent, TC.useDraft);
  if (!cfg) return shell(title, '<p>This agent has no live version yet, so there is nothing to test for real calls. An administrator can test the draft, then publish it.</p>', close);
  if (typeof LK !== 'undefined' && LK.settings === undefined) return shell(title, '<p class="ad-muted" role="status">Checking how calls run on this server…</p>', close);
  if (typeof lkBrowser !== 'function' || !lkBrowser()) {
    return shell(title, '<p><b>Test calls run in this browser</b>: you answer as the customer over your microphone, and nobody is dialled.</p>' +
      '<p>This server is not set up for browser calls. It needs a LiveKit server and these settings: <code>CARRIER=livekit</code>, <code>LIVEKIT_MODE=browser</code> and <code>DEMO=true</code>. Whoever looks after the server can follow "LiveKit: browser calls on this computer" in docs/LIVEKIT.md.</p>', close);
  }
  if (typeof LK !== 'undefined' && LK.s && !LK.s.ended) return shell(title, '<p>A call is already open in this browser. Hang up on the Live call screen first, then start the test call.</p>', '<button type="button" class="btn" data-tc="tocall">Go to the call</button>' + close);
  const langs = (cfg.voice && cfg.voice.langs) || ['en'];
  const people = adTestCustomers(langs);
  if (!people.length) return shell(title, '<p><b>No customers to call.</b> A test call uses one of the customers on your renewal list; load the list on Rules first.</p>', close);
  if (!people.some(p => p.no === TC.policyNo && !noCallWord(p))) { const first = people.find(p => !noCallWord(p)); TC.policyNo = first ? first.no : ''; }
  const pick = getPolicy(TC.policyNo);
  if (langs.indexOf(TC.lang) < 0) TC.lang = pick && langs.indexOf(pick.lang) >= 0 ? pick.lang : (cfg.voice && cfg.voice.defaultLang) || langs[0];
  const cat = adCatalog();
  const noModel = cfg.overview && cfg.overview.mode === 'prompted' && !cat.serverLlm && !(cfg.voice && cfg.voice.llm && cfg.voice.llm.connectionId);
  const enabled = typeof liveLangs === 'function' ? liveLangs().map(l => l.code) : langs;
  const off = enabled.indexOf(TC.lang) < 0;
  /* an administrator chooses the version when the agent has both a live version and a draft; others test the live one */
  const both = adAdmin() && agent.liveVersion && agent.status !== 'archived';
  const same = both && !(agent.changed || []).length && !(typeof AB !== 'undefined' && AB.works[agent.id] && abHasUnsaved(AB.works[agent.id]));
  const which = both
    ? '<fieldset class="ad-field ad-fs"><legend class="ad-flabel">Version</legend>' +
        '<label class="ad-radio"><input type="radio" name="tcVer" value="live" data-tc="ver"' + (TC.useDraft ? '' : ' checked') + '><span><b>Live v' + agent.liveVersion + '</b><span class="ad-hint">What real calls use now.</span></span></label>' +
        '<label class="ad-radio"><input type="radio" name="tcVer" value="draft" data-tc="ver"' + (TC.useDraft ? ' checked' : '') + '><span><b>Draft</b><span class="ad-hint">' + (same ? 'The same as live v' + agent.liveVersion + ' just now.' : 'Your changes, saved or not, not yet published.') + '</span></span></label></fieldset>'
    : '<p class="ad-hint"><b>Version: ' + esc(TC.useDraft ? 'draft' : 'live v' + agent.liveVersion) + '.</b> ' + (TC.useDraft ? 'Your changes as they are now, saved or not, not yet published.' : 'What real calls use now.') + '</p>';
  return shell(title,
    '<p class="ad-hint">The call runs in this browser: you answer as the customer, nobody is dialled.</p>' + which +
    '<div class="ad-field"><label class="ad-flabel" for="tcWho">Sample customer</label><select id="tcWho" data-tc="who">' +
      people.map(p => { const no = noCallWord(p); return '<option value="' + esc(p.no) + '"' + (p.no === TC.policyNo ? ' selected' : '') + (no ? ' disabled' : '') + '>' + esc(p.name) + ' · ' + esc(p.no) + (p.lang ? ' · ' + esc(langName(p.lang)) : '') + (no ? ' · ' + esc(no) : '') + '</option>'; }).join('') + '</select>' +
      '<p class="ad-hint">One of your customers: the call uses their details, and what you answer is recorded for them, as on any call in demo mode.</p></div>' +
    '<div class="ad-field"><label class="ad-flabel" for="tcLang">Language</label><select id="tcLang" data-tc="lang">' + langs.map(l => '<option value="' + esc(l) + '"' + (l === TC.lang ? ' selected' : '') + '>' + esc(langName(l)) + '</option>').join('') + '</select>' +
      (off ? '<p class="ad-warnt">' + esc(langName(TC.lang)) + ' is not switched on in Rules, so the call opens in ' + esc(langName((CONFIG.languages && CONFIG.languages.default) || 'en')) + '.</p>' : '') + '</div>' +
    (noModel ? '<div class="ad-warnbox" role="alert"><p><b>No language model is set up for this agent.</b> A prompted agent writes its replies with a language model. This server has none of its own (LLM settings), and the agent names no language model connection on Voice and models. The server will stop the call before anything is said, and the call stage will show why.</p>' +
      '<label class="ad-check"><input type="checkbox" id="tcAck" data-tc="ack"' + (TC.ack ? ' checked' : '') + '><span>Start it anyway</span></label></div>' : ''),
    '<button type="button" class="btn btn-primary" id="tcStart" data-tc="start"' + (noModel && !TC.ack ? ' disabled' : '') + '>Start test call</button>' + close);
}
function adTestPaint() { const d = adTestDialog(); d.innerHTML = adTestBody(); }
/** open the test-call panel for one agent; `useDraft` tests the draft (administrators), otherwise the live version */
function abTestCall(agent, o) {
  if (!agent) return;
  const useDraft = !!(o && o.useDraft);
  if (TC.agentId !== agent.id) { TC.policyNo = ''; TC.lang = ''; }
  TC.agentId = agent.id; TC.ack = false;
  /* the draft only when asked for and it differs from live (or nothing is live yet); the version can be changed in the panel */
  const same = agent.liveVersion && !(agent.changed || []).length && !(typeof AB !== 'undefined' && AB.works[agent.id] && abHasUnsaved(AB.works[agent.id]));
  TC.useDraft = useDraft && !same;
  const d = adTestDialog();
  adTestPaint();
  try { if (!d.open) d.showModal(); } catch (e) { d.setAttribute('open', ''); }
  const first = d.querySelector('#tcWho') || d.querySelector('button');
  if (first) first.focus();
  if (typeof LK !== 'undefined' && LK.settings === undefined && typeof lkLoadSettings === 'function') {
    lkLoadSettings().then(() => { if (d.open) { adTestPaint(); const f = d.querySelector('#tcWho') || d.querySelector('button'); if (f) f.focus(); } });
  }
}
function adTestStart(btn) {
  const agent = typeof abAgentById === 'function' ? abAgentById(TC.agentId) : null; if (!agent) return;
  const p = getPolicy(TC.policyNo);
  if (!p) { liveShowError(btn, 'Choose a customer.'); return; }
  const name = (agent.draft && agent.draft.overview && agent.draft.overview.name) || 'Agent';
  S.ui.lkAgent = { agentId: agent.id, useDraft: TC.useDraft, label: name + (TC.useDraft ? ', draft' : ', live v' + agent.liveVersion) };
  S.ui.pick = p.no; S.ui.lang = TC.lang; S.ui.langFor = p.no;
  if (typeof LC !== 'undefined' && LC.sel && !(typeof lcActive === 'function' && lcActive(LC.calls[LC.sel]))) LC.sel = null;
  /* the draft is saved first, so the call runs with what is on screen */
  if (TC.useDraft && typeof abSaveNow === 'function') { try { abSaveNow(); } catch (e) { /* the builder shows its own save error */ } }
  const d = adTestDialog(); try { d.close(); } catch (e) { d.removeAttribute('open'); }
  showTab('call');
  /* the same button a person presses on the Live call screen, pressed while this click still counts as theirs
     (the browser lets the microphone and the sound start only from a person's own action) */
  const start = $('#lkStart');
  if (start && !start.disabled) start.click();
  else toast('Press Start AI call in this browser to begin the test call.');
}
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('#adTestDlg button'); if (!t || t.disabled) return;
  const d = t.dataset;
  if (d.tc === 'close') { e.preventDefault(); const dl = adTestDialog(); try { dl.close(); } catch (er) { dl.removeAttribute('open'); } return; }
  if (d.tc === 'tocall') { e.preventDefault(); const dl = adTestDialog(); try { dl.close(); } catch (er) { dl.removeAttribute('open'); } showTab('call'); return; }
  if (d.tc === 'start') { e.preventDefault(); adTestStart(t); }
});
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.closest || !t.closest('#adTestDlg')) return;
  if (t.dataset.tc === 'who') { TC.policyNo = t.value; const p = getPolicy(t.value), l = $('#tcLang'); if (p && l && Array.from(l.options).some(o => o.value === p.lang)) TC.lang = p.lang; adTestPaint(); const w = $('#tcWho'); if (w) w.focus(); return; }
  if (t.dataset.tc === 'lang') { TC.lang = t.value; adTestPaint(); const l = $('#tcLang'); if (l) l.focus(); return; }
  if (t.dataset.tc === 'ack') { TC.ack = t.checked; const s = $('#tcStart'); if (s) s.disabled = !t.checked; }
  if (t.dataset.tc === 'ver') { TC.useDraft = t.value === 'draft' && adAdmin(); TC.ack = false; adTestPaint(); const r = $('input[name="tcVer"]:checked'); if (r) r.focus(); }
});
