/* Agent builder sections: Inputs, Script (scripted and prompted), After call. Owner: UI part 2.
   Each section registers with abSection() (agents.js) and renders from the draft it is given. A change replaces
   the whole section through abEdit(section, value); the builder saves it. Rows are re-drawn here only when the
   shape changes (a row added, removed or moved); typing updates the checks beside the field and nothing else, so
   the cursor stays where it is. Every check here is worked out in the browser from the draft as typed; the
   server checks the saved draft again before it publishes. */

/* ---------- shared helpers (agents-tools.js uses them too) ---------- */
const AD = { lastField: null, preview: false };
const AD_KEY_RE = /^[a-z][a-zA-Z0-9_]{0,39}$/;
const AD_KEY_WORDS = 'Use letters, digits and _ only, starting with a small letter (for example policy_no).';
const AD_INPUT_TYPES = { text: 'Text', name: 'Name', vehicle: 'Vehicle number', date: 'Date', amount: 'Amount', phone: 'Phone', number: 'Number' };
const AD_SOURCES = { list: 'List column', api: 'Fetched at call start', fixed: 'Fixed value' };
const AD_SPOKEN = { as_is: 'As written', digits: 'Digit by digit', amount: 'As rupees', date: 'As a date' };
const AD_FIELD_TYPES = { text: 'Text', yesno: 'Yes or no', number: 'Number', date: 'Date', choice: 'Choice' };
const AD_FIELD_FORMAT = { text: 'Free text', yesno: 'Yes · No', number: 'A number', date: 'DD/MM/YYYY' };
/* the rules the server adds to every prompt; shown when the state does not carry the server's own text */
const AD_GUARDRAILS = [
  'Speak in short sentences, one to three per reply.',
  'Never ask for card numbers, OTPs or passwords, and stop the customer if they start to give one.',
  'Never promise a discount and never say a claim or a renewal is approved.',
  'Hand over to a person whenever the customer asks for one.',
  'Use the tools for facts; never make up policy details, prices or dates.',
  'Reply in the language of the call.',
];
const AD_FIXED_RULES = [
  ['Says it is an AI assistant first', 'The first sentence of every call.'],
  ['Recording notice before personal details', 'Said before any personal detail.'],
  ['Identity confirmed before policy details', 'No policy detail until the customer confirms who they are.'],
  ['Never takes card numbers or OTPs', 'Payment is only by a link sent to WhatsApp or SMS.'],
  ['No discounts', 'Every figure comes from the list or a tool; nothing is negotiated.'],
  ['Hands over when asked', 'A person takes the call whenever the customer asks for one.'],
];

function adClone(x) { return JSON.parse(JSON.stringify(x)); }
function adAdmin() { const u = typeof S !== 'undefined' && S && S.user; return !!(u && u.role === 'admin'); }
function adCatalog() {
  let c = null;
  try { if (typeof abCatalog === 'function') c = abCatalog(); } catch (e) { c = null; }
  return c || (typeof LIVE !== 'undefined' && LIVE.state && LIVE.state.agentCatalog) || { builtinVars: [], langs: [], inputTypes: Object.keys(AD_INPUT_TYPES), serverLlm: false };
}
function adConns() {
  let c = null;
  try { if (typeof abConnections === 'function') c = abConnections(); } catch (e) { c = null; }
  return c || (typeof LIVE !== 'undefined' && LIVE.state && LIVE.state.integrations) || [];
}
function adHttpConns() { return adConns().filter(c => c.kind === 'http'); }
function adConn(id) { return adConns().find(c => c.id === id) || null; }
function adHost(url) { try { return new URL(url).host; } catch (e) { return String(url || ''); } }
function adChip(key, cls) { return '<code class="ad-chip' + (cls ? ' ' + cls : '') + '">{{' + esc(key) + '}}</code>'; }
function adMsDur(ms) { return ms >= 1000 ? (Math.round(ms / 100) / 10) + ' s' : ms + ' ms'; }
/* the last test of a connection, in words: "OK · 200 in 340 ms" or "Failed: <detail>" */
function adTestWords(t) {
  if (!t) return '<span class="ad-muted">Not tested yet</span>';
  return t.ok ? '<span class="ad-ok">OK · ' + esc(t.status == null ? '' : String(t.status)) + ' in ' + esc(String(t.ms)) + ' ms</span>'
    : '<span class="ad-bad">Failed' + (t.status ? ' · ' + esc(String(t.status)) : '') + ': ' + esc(String(t.detail || 'no answer').slice(0, 120)) + '</span>';
}
function adConnLabel(c) { return c.name + ' · ' + (c.kind === 'llm' ? 'language model' : c.method + ' ' + adHost(c.url)); }
function adConnOptions(sel, noneWord) {
  const list = adHttpConns();
  const missing = sel && !list.some(c => c.id === sel);
  return '<option value=""' + (!sel ? ' selected' : '') + '>' + esc(noneWord) + '</option>' +
    list.map(c => '<option value="' + esc(c.id) + '"' + (c.id === sel ? ' selected' : '') + '>' + esc(adConnLabel(c)) + '</option>').join('') +
    (missing ? '<option value="' + esc(sel) + '" selected>A connection that no longer exists (' + esc(sel) + ')</option>' : '');
}

/* ---------- variables ---------- */
/** every {{name}} in a text, as written (spaces inside the braces are allowed, as the server allows them) */
function adFindVars(text) { const out = []; const re = /\{\{\s*([^{}]*?)\s*\}\}/g; let m; while ((m = re.exec(String(text || '')))) out.push({ name: m[1], at: m.index, raw: m[0] }); return out; }
function adVarList(draft) {
  const keys = new Set();
  /* only usable keys, each once: a key being typed or a duplicate is not offered until it is fixed */
  const ins = ((draft && draft.inputs && draft.inputs.fields) || []).filter(f => { if (!AD_KEY_RE.test(f.key || '') || keys.has(f.key)) return false; keys.add(f.key); return true; });
  return ins.map(f => ({ key: f.key, label: f.label, sample: f.sample || '', from: 'input' }))
    .concat((adCatalog().builtinVars || []).filter(b => !keys.has(b.key)).map(b => ({ key: b.key, label: b.label, sample: b.sample || '', from: 'builtin' })));
}
function adKnown(draft) { return new Set(adVarList(draft).map(v => v.key)); }
function adLev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = []; for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
function adSuggest(name, known) {
  const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');
  const n = norm(name); let best = null, bestD = 3;
  known.forEach(k => { const d = norm(k) === n ? 0 : adLev(n, norm(k)); if (d < bestD) { best = k; bestD = d; } });
  return best;
}
function adUnknown(text, draft) {
  const known = adKnown(draft), seen = new Set(), out = [];
  adFindVars(text).forEach(v => { if (!known.has(v.name) && !seen.has(v.raw)) { seen.add(v.raw); out.push({ name: v.name, raw: v.raw, hint: adSuggest(v.name, known) }); } });
  return out;
}
/** the text with every known variable replaced by its sample, as escaped HTML with the samples marked */
function adFill(text, draft) {
  const vars = {}; adVarList(draft).forEach(v => { vars[v.key] = v.sample; });
  let out = '', last = 0;
  adFindVars(text).forEach(v => {
    out += esc(text.slice(last, v.at));
    out += v.name in vars ? (vars[v.name] ? '<mark class="ad-fill">' + esc(vars[v.name]) + '</mark>' : '<mark class="ad-fill ad-nosample">no sample for ' + esc(v.name) + '</mark>') : '<mark class="ad-fill ad-unk">' + esc(v.raw) + '</mark>';
    last = v.at + v.raw.length;
  });
  return out + esc(String(text || '').slice(last));
}
function adUnknownHtml(text, draft, field, ro) {
  return adUnknown(text, draft).map(u => '<p class="ad-unkvar" role="alert"><b>Unknown variable ' + esc(u.raw) + '.</b>' +
    (u.hint ? ' Did you mean ' + adChip(u.hint) + '?' + (ro ? '' : ' <button type="button" class="btn btn-sm" data-adrepl="' + esc(field) + '" data-adfrom="' + esc(u.raw) + '" data-adto="' + esc(u.hint) + '">Replace</button>')
      : ' Add an input with this key on Inputs, or remove it.') + '</p>').join('');
}
function adChips(draft, ro, insertable) {
  return '<div class="ad-chips" role="group" aria-label="Variables" data-adchips="' + (insertable && !ro ? 'ins' : 'plain') + '">' + adVarList(draft).map(v => {
    const tip = v.label + (v.sample ? ', for example ' + v.sample : '') + (v.from === 'builtin' ? ' (built in)' : '');
    return insertable && !ro ? '<button type="button" class="ad-chip ad-chip-btn" data-adins="' + esc(v.key) + '" title="' + esc(tip) + '" aria-label="Insert ' + esc(v.key) + ': ' + esc(tip) + '">{{' + esc(v.key) + '}}</button>'
      : '<span class="ad-chip" title="' + esc(tip) + '">{{' + esc(v.key) + '}}</span>';
  }).join('') + '</div>';
}

/* ---------- the section wrapper, re-drawing and editing ---------- */
const AD_DEFS = {};
function adWrap(key, agent, ro, html) {
  return '<div class="ad-sec" data-adsec="' + key + '" data-adagent="' + esc(agent ? agent.id : '') + '" data-adro="' + (ro ? '1' : '0') + '">' + html + '</div>';
}
function adRoot(el) { return el && el.closest ? el.closest('.ad-sec') : null; }
function adAgent(root) { try { return typeof abAgentById === 'function' ? abAgentById(root.dataset.adagent) : null; } catch (e) { return null; } }
function adDraftNow() { try { return typeof abDraft === 'function' ? abDraft() : null; } catch (e) { return null; } }
/** a section drawn again in place from the current draft (the focus stays on the same field id) */
function adRepaint(key) {
  const el = document.querySelector('.ad-sec[data-adsec="' + key + '"]'); const def = AD_DEFS[key];
  if (!el || !def) return;
  const draft = adDraftNow(); if (!draft) return;
  const a = document.activeElement, fid = a && el.contains(a) && a.id ? a.id : null;
  const tmp = document.createElement('div'); tmp.innerHTML = def.render(adAgent(el), draft, el.dataset.adro === '1');
  const fresh = tmp.firstElementChild; if (!fresh) return;
  el.replaceWith(fresh);
  if (def.bind) { try { def.bind(fresh, adAgent(fresh)); } catch (e) { console.error(e); } }
  if (fid) { const f = document.getElementById(fid); if (f) try { f.focus({ preventScroll: true }); } catch (e) { /* gone */ } }
}
/** change one section of the draft: `fn` edits a copy; `repaint` draws the section again (rows added, removed, moved) */
function adSet(section, fn, repaint) {
  const d = adDraftNow(); if (!d) return;
  const v = adClone(d[section]); fn(v);
  if (typeof abEdit === 'function') abEdit(section, v);
  if (repaint) adRepaint(repaint === true ? section : repaint);
}
/* A typed value already in the draft is the field's own value from now on, so a re-draw of the builder (after a
   save, or a change from the server) does not put it back into a row that has moved since. */
function adTyped(el) { try { el.defaultValue = el.value; } catch (e) { /* not a text field */ } }
function adServerIssues(agent, section) {
  let list = [];
  try { if (typeof abIssues === 'function') list = abIssues(agent, section) || []; } catch (e) { list = []; }
  if (!list.length) return '';
  return '<div class="ad-issues" role="status"><p class="ad-lbl">Checks on the saved draft</p><ul>' + list.map(i => '<li class="' + (i.level === 'fix' ? 'ad-bad' : 'ad-warnt') + '"><b>' + (i.level === 'fix' ? 'Fix' : 'Check') + ':</b> ' + esc(i.text) + '</li>').join('') + '</ul></div>';
}
function adCardHead(title, hint, right) {
  return '<div class="ad-card-h"><div><h3 class="ad-lbl">' + title + '</h3>' + (hint ? '<p class="ad-hint">' + hint + '</p>' : '') + '</div>' + (right || '') + '</div>';
}
function adDis(ro) { return ro ? ' disabled' : ''; }
function adOpts(map, sel) { return Object.keys(map).map(k => '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(map[k]) + '</option>').join(''); }

/* ====================================================================================================
   3 · Inputs
   ==================================================================================================== */
function adInputChecks(draft) {
  const f = (draft.inputs && draft.inputs.fields) || [];
  const api = draft.inputs && draft.inputs.callStartApi && draft.inputs.callStartApi.connectionId;
  const builtin = new Set((adCatalog().builtinVars || []).map(b => b.key));
  const count = {}; f.forEach(x => { count[x.key] = (count[x.key] || 0) + 1; });
  return f.map(x => {
    const out = [];
    if (!AD_KEY_RE.test(x.key || '')) out.push(['fix', x.key ? 'The key ' + x.key + ' cannot be used. ' + AD_KEY_WORDS : 'Give it a key. ' + AD_KEY_WORDS]);
    else if (count[x.key] > 1) out.push(['fix', 'Another input already uses the key ' + x.key + '. Keys must be different.']);
    if (!String(x.label || '').trim()) out.push(['fix', 'Give it a label: the name people see.']);
    if (x.source === 'list' && !String(x.field || '').trim()) out.push(['warn', 'Name the list column it comes from.']);
    if (x.source === 'api' && !String(x.field || '').trim()) out.push(['warn', 'Name the field of the call-start answer it comes from.']);
    if (x.source === 'api' && !api) out.push(['warn', 'Choose the call-start API below; until then this input stays empty.']);
    if (x.source === 'fixed' && !String(x.value || '').trim()) out.push(['warn', 'Write the fixed value.']);
    if (AD_KEY_RE.test(x.key || '') && builtin.has(x.key)) out.push(['note', 'Same key as the built-in ' + x.key + ': this input is used instead.']);
    return out;
  });
}
function adMsgHtml(list) {
  return list.map(m => '<span class="' + (m[0] === 'fix' ? 'ad-bad' : m[0] === 'warn' ? 'ad-warnt' : 'ad-muted') + '">' + esc(m[1]) + '</span>').join('');
}
function adUsedIn(draft) {
  const s = draft.script || {};
  return [s.opening, s.prompt, s.closing, s.feedbackQuestion].join('\n');
}
function adInputRow(x, i, n, ro, msgs, prompted, used) {
  const id = 'adIn' + i + '-';
  const fieldPh = x.source === 'list' ? 'Column name in the list' : x.source === 'api' ? 'Field in the answer' : 'The value';
  const fieldVal = x.source === 'fixed' ? (x.value || '') : (x.field || '');
  const notUsed = prompted && x.key && used.indexOf('{{' + x.key + '}}') < 0 && !new RegExp('\\{\\{\\s*' + x.key + '\\s*\\}\\}').test(used);
  return '<tr data-adrow="' + i + '">' +
    '<td data-label="Input"><span class="ad-keyin"><span aria-hidden="true">{{</span><input id="' + id + 'key" class="ad-in ad-mono" data-adin="key" data-adi="' + i + '" value="' + esc(x.key) + '" maxlength="40" autocomplete="off" spellcheck="false" aria-label="Key of input ' + (i + 1) + '"' + adDis(ro) + '><span aria-hidden="true">}}</span></span>' +
      '<input id="' + id + 'label" class="ad-in ad-sub" data-adin="label" data-adi="' + i + '" value="' + esc(x.label) + '" maxlength="60" placeholder="Label" aria-label="Label of input ' + (i + 1) + '"' + adDis(ro) + '></td>' +
    '<td data-label="Type"><select id="' + id + 'type" data-adin="type" data-adi="' + i + '" aria-label="Type of input ' + (i + 1) + '"' + adDis(ro) + '>' + adOpts(AD_INPUT_TYPES, x.type) + '</select></td>' +
    '<td data-label="Required"><label class="ad-check"><input type="checkbox" id="' + id + 'req" data-adin="required" data-adi="' + i + '"' + (x.required ? ' checked' : '') + adDis(ro) + '><span>' + (x.required ? 'Yes' : 'No') + '</span></label></td>' +
    '<td data-label="Comes from"><select id="' + id + 'src" data-adin="source" data-adi="' + i + '" aria-label="Where input ' + (i + 1) + ' comes from"' + adDis(ro) + '>' + adOpts(AD_SOURCES, x.source) + '</select>' +
      '<input id="' + id + 'field" class="ad-in ad-sub" data-adin="' + (x.source === 'fixed' ? 'value' : 'field') + '" data-adi="' + i + '" value="' + esc(fieldVal) + '" maxlength="' + (x.source === 'fixed' ? 500 : 80) + '" placeholder="' + fieldPh + '" aria-label="' + fieldPh + ' for input ' + (i + 1) + '"' + adDis(ro) + '></td>' +
    '<td data-label="Sample"><input id="' + id + 'sample" class="ad-in" data-adin="sample" data-adi="' + i + '" value="' + esc(x.sample || '') + '" maxlength="200" placeholder="For previews" aria-label="Sample value of input ' + (i + 1) + '"' + adDis(ro) + '></td>' +
    '<td data-label="Spoken as"><select id="' + id + 'spoken" data-adin="spokenAs" data-adi="' + i + '" aria-label="How input ' + (i + 1) + ' is spoken"' + adDis(ro) + '>' + adOpts(AD_SPOKEN, x.spokenAs || 'as_is') + '</select>' +
      (notUsed ? '<span class="ad-warnt ad-sub">Not used in any line or prompt</span>' : '') + '</td>' +
    (ro ? '' : '<td class="ad-rowact" data-label="">' +
      '<button type="button" class="ad-ico" data-ad="in-up" data-adi="' + i + '" aria-label="Move input ' + (i + 1) + ' up"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
      '<button type="button" class="ad-ico" data-ad="in-down" data-adi="' + i + '" aria-label="Move input ' + (i + 1) + ' down"' + (i === n - 1 ? ' disabled' : '') + '>↓</button>' +
      '<button type="button" class="ad-ico ad-ico-x" data-ad="in-del" data-adi="' + i + '" aria-label="Remove input ' + (i + 1) + '">×</button></td>') +
    '</tr><tr class="ad-msgrow"' + (msgs.length ? '' : ' hidden') + ' data-admsgrow="' + i + '"><td colspan="' + (ro ? 6 : 7) + '"><p class="ad-msg" id="adInMsg' + i + '" aria-live="polite">' + adMsgHtml(msgs) + '</p></td></tr>';
}
function adRenderInputs(agent, draft, ro) {
  const inp = draft.inputs || { fields: [], callStartApi: { connectionId: '', timeoutMs: 2000, onFail: 'fallback' } };
  const f = inp.fields || [], api = inp.callStartApi || { connectionId: '', timeoutMs: 2000, onFail: 'fallback' };
  const checks = adInputChecks(draft), prompted = draft.overview && draft.overview.mode === 'prompted', used = adUsedIn(draft);
  const cat = adCatalog();
  const conn = adConn(api.connectionId);
  const fills = f.filter(x => x.source === 'api');
  const tmo = [500, 1000, 1500, 2000, 3000, 5000, 10000]; if (tmo.indexOf(api.timeoutMs) < 0) tmo.push(api.timeoutMs); tmo.sort((a, b) => a - b);
  const html =
    adServerIssues(agent, 'inputs') +
    '<section class="ad-card" aria-labelledby="adInH">' +
      adCardHead('<span id="adInH">Inputs · the facts each call starts with</span>', 'Each input has a type, so amounts, dates and numbers are read out the Indian way. Use an input in the prompt or lines as ' + adChip('key') + '.',
        ro ? '' : '<button type="button" class="btn btn-sm" data-ad="in-add">Add input</button>') +
      (f.length ? '<div class="table-wrap"><table class="ad-table ad-intable"><thead><tr><th scope="col">Input</th><th scope="col">Type</th><th scope="col">Required</th><th scope="col">Comes from</th><th scope="col">Sample</th><th scope="col">Spoken as</th>' + (ro ? '' : '<th scope="col"><span class="sr-only">Order and remove</span></th>') + '</tr></thead><tbody>' +
        f.map((x, i) => adInputRow(x, i, f.length, ro, checks[i], prompted, used)).join('') + '</tbody></table></div>'
        : '<p class="empty-note"><b>No inputs yet.</b> ' + (ro ? '' : 'Add one for each fact a call needs that is not built in, such as a dealer name or a policy end date.') + '</p>') +
      ((cat.builtinVars || []).length ? '<p class="ad-also"><span>Also available everywhere, filled by the server:</span> ' + cat.builtinVars.map(b => '<span class="ad-chip" title="' + esc(b.label + (b.sample ? ', for example ' + b.sample : '')) + '">{{' + esc(b.key) + '}}</span>').join(' ') + '</p>' : '') +
    '</section>' +
    '<div class="ad-grid2">' +
      '<section class="ad-card" aria-labelledby="adApiH">' + adCardHead('<span id="adApiH">Fetched at call start</span>', 'Figures that change daily can be fetched from your system just before the call, instead of from the uploaded list.') +
        '<div class="ad-field"><label for="adApiConn">Call</label><select id="adApiConn" data-adapi="connectionId"' + adDis(ro) + '>' + adConnOptions(api.connectionId, 'None: use the list only') + '</select>' +
          (!adHttpConns().length ? '<p class="ad-hint">No API connections yet. <button type="button" class="ad-link" data-ad="goto-integrations">Add one on API connections</button></p>' : '') + '</div>' +
        (conn ? '<div class="ad-field"><span class="ad-flabel">Sends</span><div class="ad-chips">' + ((conn.params || []).length ? conn.params.map(p => '<span class="ad-chip">' + esc(p.key) + '</span>').join('') : '<span class="ad-muted">No parameters</span>') + '</div></div>' : '') +
        '<div class="ad-field"><span class="ad-flabel">Fills</span><div class="ad-chips">' + (fills.length ? fills.map(x => adChip(x.key)).join('') : '<span class="ad-muted">No input is set to "Fetched at call start".</span>') + '</div>' +
          (fills.length && !conn ? '<p class="ad-warnt">Choose the call above, or these inputs stay empty.</p>' : '') + '</div>' +
        '<div class="ad-field"><label for="adApiTmo">Wait at most</label><select id="adApiTmo" data-adapi="timeoutMs"' + adDis(ro) + '>' + tmo.map(m => '<option value="' + m + '"' + (m === api.timeoutMs ? ' selected' : '') + '>' + adMsDur(m) + '</option>').join('') + '</select></div>' +
        '<fieldset class="ad-field ad-fs"' + adDis(ro) + '><legend class="ad-flabel">If it fails or takes longer than ' + adMsDur(api.timeoutMs) + '</legend>' +
          '<label class="ad-radio"><input type="radio" name="adApiFail" value="skip" data-adapi="onFail"' + (api.onFail === 'skip' ? ' checked' : '') + '><span><b>Skip the call</b><span class="ad-hint">The customer is not called this time. Use this when a call without fresh figures could mislead the customer.</span></span></label>' +
          '<label class="ad-radio"><input type="radio" name="adApiFail" value="fallback" data-adapi="onFail"' + (api.onFail !== 'skip' ? ' checked' : '') + '><span><b>Use the list\'s values</b><span class="ad-hint">The call goes ahead with what the uploaded list holds. An input that comes only from this call is empty.</span></span></label>' +
        '</fieldset>' +
        '<p class="ad-hint">The agent never says a figure it could not fetch or find in the list.</p>' +
      '</section>' +
      '<section class="ad-card" aria-labelledby="adVarH">' + adCardHead('<span id="adVarH">Variables you can use</span>', 'In the opening line, the prompt and the closing line, written as ' + adChip('key') + '. Hover a variable to see its sample.') +
        adChips(draft, true, false) +
      '</section>' +
    '</div>';
  return adWrap('inputs', agent, ro, html);
}
/* the checks beside each row, worked out again after a keystroke */
function adInputsRecheck(root) {
  const draft = adDraftNow(); if (!draft) return;
  adInputChecks(draft).forEach((m, i) => {
    const p = root.querySelector('#adInMsg' + i), row = root.querySelector('[data-admsgrow="' + i + '"]');
    if (p) p.innerHTML = adMsgHtml(m);
    if (row) row.hidden = !m.length;
  });
  /* the variables list follows the keys and samples as they are typed */
  document.querySelectorAll('.ad-sec [data-adchips]').forEach(c => { const r = adRoot(c); c.outerHTML = adChips(draft, r && r.dataset.adro === '1', c.dataset.adchips === 'ins'); });
}
function adNewKey(fields, base) { const have = new Set(fields.map(f => f.key)); let k = base, n = 2; while (have.has(k)) k = base + n++; return k; }

/* ====================================================================================================
   4 · Script
   ==================================================================================================== */
/* The call flow of the renewal script, by line key (src/core/langs/pack.ts), with the answers the dialogue
   understands at each step (src/core/script/intents.ts) and where each one leads. The server does not send
   this grouping; it is how the existing script is organised, shown here to read it in call order. */
const AD_FLOW = [
  { id: 'opening', name: 'Opening', keys: ['open1', 'open2', 'robot', 'voicemail'],
    answers: [['It is me', '"yes, speaking" · "that is me"', 'Got a minute?'], ['Someone else', '"he is not here right now"', 'Asks a good time, shares nothing'], ['Wrong number', '"no one by that name here"', 'Closing'], ['Are you a robot?', '"who is this?" · "is this a machine?"', 'Offers a person, asks again']] },
  { id: 'who', name: 'Who am I speaking to', keys: ['wrong1', 'unavailClose', 'wrongNum'], answers: [['A time to call', '"try tomorrow morning" · "after six"', 'Closing']] },
  { id: 'minute', name: 'Got a minute?', keys: ['confirmed', 'confirmedCallback'], answers: [['Go ahead', '"yes, go ahead" · "tell me"', 'The renewal'], ['Busy', '"I am driving" · "call me later"', 'Callback time']] },
  { id: 'renewal', name: 'The renewal', keys: ['offer1', 'offer2Premium', 'offer2Ncb', 'offer2Ask'],
    answers: [['Renew', '"yes, let us renew it" · "send me the link"', 'Payment link'], ['Price', '"too expensive" · "anything cheaper?"', 'Other quotes'], ['Later', '"call me tomorrow" · "I will think and tell you"', 'Callback time'], ['Renewed elsewhere', '"already done" · "done through my dealer"', 'Asks where, then closes'], ['Sold the vehicle', '"the car is sold"', 'Asks about a new vehicle'], ['Not interested', '"no thanks"', 'Closing, lead for the team']] },
  { id: 'pay', name: 'Payment link', keys: ['renew1', 'renew2', 'cardStop', 'linkDone'], answers: [['WhatsApp', '"WhatsApp is fine"', 'Link sent, closing'], ['SMS', '"SMS please"', 'Link sent, closing'], ['Offers card details', '"I will tell you the OTP"', 'Stops the customer at once']] },
  { id: 'quotes', name: 'Other quotes', keys: ['price1', 'quote', 'quoteNote', 'quotePlain', 'priceAsk', 'quoteChosen', 'discount'], answers: [['Option one or two', '"the first one"', 'Confirms it, payment link'], ['Send the details', '"send me the quotes"', 'Callback time'], ['Discount', '"reduce the price"', 'No discount; offers an advisor']] },
  { id: 'callback', name: 'Callback time', keys: ['later1', 'laterConfirm', 'laterClose'], answers: [['A time', '"tomorrow at 3 pm" · "after lunch"', 'Repeats it back, closing']] },
  { id: 'advisor', name: 'Advisor', keys: ['askTime', 'advisorBooked', 'sendDetails'], answers: [['A time', '"Saturday morning at 11"', 'Advisor call booked, closing']] },
  { id: 'elsewhere', name: 'Renewed elsewhere or sold', keys: ['else1', 'else2', 'elseClose', 'sold1', 'soldYes', 'soldNo'], answers: [['Insurer named', '"with another company"', 'When it ends, then closing'], ['Prefers not to say', '"skip it"', 'Closing']] },
  { id: 'closing', name: 'Closing and safety', keys: ['human1', 'notInt', 'dnc', 'unclear1', 'unclear2', 'silence1', 'silenceEnd', 'endEarly'], answers: [] },
];
const AD_ALWAYS = 'Heard at every point and always obeyed: "talk to a person", "don\'t call me", "are you a robot?", and any attempt to read out card details or an OTP.';
function adScriptLines(lang) { const x = S && S.script && S.script.lines && S.script.lines[lang]; return x ? x.lines : null; }
function adScriptState(lang) { return ((S && S.script && S.script.states) || []).find(s => s.lang === lang) || null; }
function adLangStatus(lang) {
  const st = adScriptState(lang);
  if (st) return st.approved ? { word: 'approved', cls: 'ad-ok', st } : { word: 'draft', cls: 'ad-warnt', st };
  const c = (adCatalog().langs || []).find(l => l.code === lang);
  if (c) return c.script === 'approved' ? { word: 'approved', cls: 'ad-ok', st: null } : c.script === 'draft' ? { word: 'draft', cls: 'ad-warnt', st: null } : { word: 'no script', cls: 'ad-bad', st: null };
  return { word: 'not switched on', cls: 'ad-muted', st: null };
}
function adFlowSteps(lines) {
  const by = {}; (lines || []).forEach(l => { by[l.key] = l; });
  const used = new Set();
  const steps = AD_FLOW.map(s => { const ls = s.keys.map(k => by[k]).filter(Boolean); ls.forEach(l => used.add(l.key)); return Object.assign({}, s, { lines: ls }); }).filter(s => s.lines.length);
  const rest = (lines || []).filter(l => !used.has(l.key));
  if (rest.length) steps.push({ id: 'other', name: 'Other lines', lines: rest, answers: [] });
  return steps;
}
function adRenderScripted(agent, draft, ro) {
  const langs = (draft.voice && draft.voice.langs) || [];
  const lang = langs.indexOf(S.ui.adScriptLang) >= 0 ? S.ui.adScriptLang : langs[0];
  const lines = lang ? adScriptLines(lang) : null;
  const steps = adFlowSteps(lines);
  const step = steps.find(s => s.id === S.ui.adStep) || steps.find(s => s.id === 'renewal') || steps[0];
  const sample = S.script && S.script.sample && typeof getPolicy === 'function' ? getPolicy(S.script.sample) : null;
  const tabs = '<div class="seg ad-langseg" role="group" aria-label="Language">' + langs.map(l => { const s = adLangStatus(l); return '<button type="button" data-adlang="' + esc(l) + '" aria-pressed="' + (l === lang) + '">' + esc(langName(l)) + ' · ' + esc(s.word) + '</button>'; }).join('') + '</div>';
  const linesHtml = !lang ? '<p class="empty-note"><b>No language chosen.</b> Choose the languages on Voice and models.</p>'
    : !lines ? '<p class="empty-note"><b>No lines to show in ' + esc(langName(lang)) + '.</b> ' + (((S.script && S.script.unlisted) || []).indexOf(lang) >= 0 ? 'The lines could not be worded for a customer on this server.' : 'This language is not switched on in Rules, or there is no customer on the list to word the lines for.') + '</p>'
    : !step ? '<p class="empty-note"><b>No lines.</b></p>'
    : '<ol class="ad-lines">' + step.lines.map(l => '<li><code class="ad-chip">' + esc(l.key) + '</code><span class="ad-about">' + esc(l.about) + '</span>' +
        (l.note ? '<p class="ad-line ad-muted">' + esc(l.note) + '</p>' : '<p class="ad-line" lang="' + esc(lang) + '">' + esc(displayText(l.text)) + '</p>') +
        (l.unreviewed ? '<span class="ad-warnt ad-sub">Not yet reviewed by a native speaker</span>' : '') + '</li>').join('') + '</ol>';
  const approvals = langs.map(l => {
    const s = adLangStatus(l);
    return '<li><b class="' + s.cls + '">' + esc(langName(l)) + '</b> ' + (s.st ? esc(s.st.approved ? s.st.words : 'draft, version ' + s.st.version + ', not yet approved by your compliance lead' + (s.st.packStatus === 'draft' ? '; the translation is not yet reviewed by a native speaker' : '')) : esc(s.word)) + '</li>';
  }).join('');
  const html =
    adServerIssues(agent, 'script') +
    '<section class="ad-card">' + adCardHead('How Ria speaks: scripted, approved lines only', 'Every sentence is approved in advance on the Script and consent screen, so this agent says nothing else. The mode is set on Overview.') + '</section>' +
    '<div class="ad-flowgrid">' +
      '<nav class="ad-card ad-flow" aria-label="Call flow"><h3 class="ad-lbl">Call flow</h3><ol>' + steps.map((s, i) => '<li><button type="button" data-adstep="' + esc(s.id) + '" aria-pressed="' + (step && s.id === step.id) + '"><span class="ad-n">' + (i + 1) + '</span><span class="ad-stepn">' + esc(s.name) + '</span><span class="ad-cnt">' + s.lines.length + (s.lines.length === 1 ? ' line' : ' lines') + '</span></button></li>').join('') + '</ol>' +
        (lines ? '' : '<p class="ad-hint">The steps show once the lines can be listed.</p>') + '</nav>' +
      '<div class="ad-col">' +
        '<section class="ad-card" aria-labelledby="adLinesH">' + adCardHead('<span id="adLinesH">' + (step ? esc(step.name) + ' · ' : '') + 'Lines Ria says</span>', sample ? 'Worded for ' + esc(sample.name) + ', one of your customers, exactly as they are spoken.' : '') + tabs + linesHtml +
          '<p class="ad-hint">Editing a line makes its language a draft again until it is approved. Amounts, dates and registration numbers are spoken the Indian way by the language pack.</p></section>' +
        (step && step.answers.length ? '<section class="ad-card" aria-labelledby="adAnsH">' + adCardHead('<span id="adAnsH">Answers Ria expects here</span>') +
          '<div class="table-wrap"><table class="ad-table"><thead><tr><th scope="col">Answer</th><th scope="col">Examples it understands</th><th scope="col">Goes to</th></tr></thead><tbody>' +
          step.answers.map(a => '<tr><td><b>' + esc(a[0]) + '</b></td><td>' + esc(a[1]) + '</td><td>→ ' + esc(a[2]) + '</td></tr>').join('') + '</tbody></table></div>' +
          '<p class="ad-hint">' + esc(AD_ALWAYS) + '</p></section>' : (step ? '<section class="ad-card"><p class="ad-hint">' + esc(AD_ALWAYS) + '</p></section>' : '')) +
      '</div>' +
    '</div>' +
    '<div class="ad-grid2">' +
      '<section class="ad-card" aria-labelledby="adApprH">' + adCardHead('<span id="adApprH">Approval</span>') + '<ul class="ad-plain">' + approvals + '</ul>' +
        '<p class="ad-hint">Lines are approved per language on the Script and consent screen.' + (draft.voice && draft.voice.approvedOnly ? ' This agent calls only in approved languages.' : ' This agent may call in languages that are not approved yet.') + '</p>' +
        '<button type="button" class="btn btn-sm" data-ad="goto-compliance">Open Script and consent</button></section>' +
      '<section class="ad-card" aria-labelledby="adFixH">' + adCardHead('<span id="adFixH">Fixed rules · not settings</span>') +
        '<ul class="ad-rules">' + AD_FIXED_RULES.map(r => '<li><b>' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span></li>').join('') + '</ul>' +
        '<p class="ad-hint">Every line is checked against these before it is spoken.</p></section>' +
    '</div>';
  return adWrap('script', agent, ro, html);
}

/* prompted */
function adDiscloses(text) { return /\b(AI|artificial intelligence|virtual assistant)\b/i.test(String(text || '')); }
function adOpeningCheck(text, draft) {
  const t = String(text || '').trim();
  if (!t) return '<span class="ad-bad">Required: the first thing the agent says on every call.</span>';
  const parts = [];
  parts.push(adDiscloses(t) ? '<span class="ad-ok">✓ Says it is an AI assistant</span>'
    : '<span class="ad-bad">Fix: say that this is an AI assistant, for example "I am Ria, an AI assistant calling from ' + esc((typeof CONFIG !== 'undefined' && CONFIG.brokerName) || 'your company') + '".</span>');
  if (adUnknown(t, draft).length) parts.push('<span class="ad-bad">Has an unknown variable</span>');
  return parts.join(' · ');
}
function adGuardrails() {
  const g = adCatalog().guardrails;
  if (Array.isArray(g) && g.length) return g.map(String);
  if (typeof g === 'string' && g.trim()) return g.split(/\n+/).map(s => s.replace(/^[-*•]\s*/, '').trim()).filter(Boolean);
  return AD_GUARDRAILS;
}
function adCount(n, max) { return grp(n) + ' / ' + grp(max) + ' characters'; }
function adPreviewHtml(draft) {
  const s = draft.script || {};
  const part = (label, text) => text ? '<div class="ad-prev-p"><p class="ad-lbl">' + label + '</p><div class="ad-prev-t">' + adFill(text, draft) + '</div></div>' : '';
  return part('Opening line', s.opening) + part('Prompt', s.prompt) + part('Closing line', s.closing) + part('Feedback question', s.feedbackQuestion) ||
    '<p class="ad-hint">Nothing written yet.</p>';
}
function adRenderPrompted(agent, draft, ro) {
  const s = draft.script || {};
  const tools = ((draft.tools && draft.tools.connectionIds) || []).map(adConn).filter(Boolean);
  const html =
    adServerIssues(agent, 'script') +
    '<section class="ad-card">' + adCardHead('How Ria speaks: prompted, the model writes replies', 'Each reply is checked against the fixed rules before it is spoken; prices and dates only from tools. The mode is set on Overview.') + '</section>' +
    '<section class="ad-card" aria-labelledby="adOpenH" data-errhost>' +
      '<div class="ad-card-h"><h3 class="ad-lbl"><label id="adOpenH" for="adOpening">Opening line · required</label></h3><p class="ad-check-line" id="adOpenCheck" aria-live="polite">' + adOpeningCheck(s.opening, draft) + '</p></div>' +
      '<textarea id="adOpening" class="ad-ta" data-adscript="opening" rows="3" maxlength="600" aria-describedby="adOpenCheck adOpenHelp"' + adDis(ro) + '>' + esc(s.opening || '') + '</textarea>' +
      '<p class="ad-hint" id="adOpenHelp">Said first on every call, exactly as written, before the model speaks.</p>' +
      '<div id="adOpenVars">' + adUnknownHtml(s.opening, draft, 'opening', ro) + '</div>' +
    '</section>' +
    '<section class="ad-card" aria-labelledby="adPromptH">' +
      '<div class="ad-card-h"><h3 class="ad-lbl"><label id="adPromptH" for="adPrompt">Prompt</label></h3><span class="ad-muted ad-count" id="adPromptCount" aria-live="polite">' + adCount((s.prompt || '').length, 12000) + '</span></div>' +
      '<textarea id="adPrompt" class="ad-ta ad-ta-code" data-adscript="prompt" rows="16" maxlength="12000" spellcheck="false" aria-describedby="adPromptHelp"' + adDis(ro) + '>' + esc(s.prompt || '') + '</textarea>' +
      '<p class="ad-hint" id="adPromptHelp">The role, the goal, what to say and what not to say. Use variables for the customer\'s details; ' + (ro ? '' : 'click one to put it where the cursor is.') + '</p>' +
      '<div id="adPromptVars">' + adUnknownHtml(s.prompt, draft, 'prompt', ro) + '</div>' +
      '<div class="ad-field"><span class="ad-flabel">Variables</span>' + adChips(draft, ro, true) + '</div>' +
    '</section>' +
    '<section class="ad-card" aria-labelledby="adAutoH">' + adCardHead('<span id="adAutoH">Added to every prompt automatically</span>', 'Read only. These rules are part of the server and are sent with every call, after your prompt.', '<span class="ad-muted">Read only</span>') +
      '<ul class="ad-auto">' + adGuardrails().map(g => '<li>' + esc(g) + '</li>').join('') + '</ul>' +
      '<p class="ad-hint">Also added: the agent\'s name and company from Overview, the call\'s language from Voice and models' + (tools.length ? ', and the tools it may call: ' + esc(tools.map(c => c.name).join(', ')) + ' (from Tools)' : '') + '. Nothing is added out of sight.</p>' +
    '</section>' +
    '<div class="ad-grid2">' +
      '<section class="ad-card"><div class="ad-field"><label class="ad-flabel" for="adClosing">Closing line</label><textarea id="adClosing" class="ad-ta" data-adscript="closing" rows="3" maxlength="400"' + adDis(ro) + '>' + esc(s.closing || '') + '</textarea>' +
        '<p class="ad-hint">Said when the call ends normally.</p><div id="adClosingVars">' + adUnknownHtml(s.closing, draft, 'closing', ro) + '</div></div></section>' +
      '<section class="ad-card"><div class="ad-field"><label class="ad-flabel" for="adFeedback">Feedback question</label><textarea id="adFeedback" class="ad-ta" data-adscript="feedbackQuestion" rows="3" maxlength="300"' + adDis(ro) + '>' + esc(s.feedbackQuestion || '') + '</textarea>' +
        '<p class="ad-hint">Asked before the closing line. Leave it empty to ask nothing.</p><div id="adFeedbackVars">' + adUnknownHtml(s.feedbackQuestion, draft, 'feedbackQuestion', ro) + '</div></div></section>' +
    '</div>' +
    '<section class="ad-card" aria-labelledby="adPrevH">' + adCardHead('<span id="adPrevH">Preview with sample values</span>', 'The opening line and the prompt with each variable replaced by its sample: from Inputs, or the built-in samples.',
        '<button type="button" class="btn btn-sm" data-ad="preview" aria-expanded="' + AD.preview + '" aria-controls="adPreview">' + (AD.preview ? 'Hide preview' : 'Show preview') + '</button>') +
      '<div id="adPreview" class="ad-preview"' + (AD.preview ? '' : ' hidden') + '>' + (AD.preview ? adPreviewHtml(draft) : '') + '</div>' +
    '</section>';
  return adWrap('script', agent, ro, html);
}
function adRenderScript(agent, draft, ro) { return draft.overview && draft.overview.mode === 'prompted' ? adRenderPrompted(agent, draft, ro) : adRenderScripted(agent, draft, ro); }
const AD_SCRIPT_IDS = { opening: 'adOpenVars', prompt: 'adPromptVars', closing: 'adClosingVars', feedbackQuestion: 'adFeedbackVars' };
function adScriptRecheck(root, field) {
  const draft = adDraftNow(); if (!draft) return;
  const s = draft.script || {}, ro = root.dataset.adro === '1';
  const box = root.querySelector('#' + AD_SCRIPT_IDS[field]); if (box) box.innerHTML = adUnknownHtml(s[field], draft, field, ro);
  if (field === 'opening') { const c = root.querySelector('#adOpenCheck'); if (c) c.innerHTML = adOpeningCheck(s.opening, draft); }
  if (field === 'prompt') { const c = root.querySelector('#adPromptCount'); if (c) c.textContent = adCount((s.prompt || '').length, 12000); }
  const pv = root.querySelector('#adPreview'); if (pv && !pv.hidden) pv.innerHTML = adPreviewHtml(draft);
}

/* ====================================================================================================
   8 · After call
   ==================================================================================================== */
function adFieldChecks(draft) {
  const f = (draft.afterCall && draft.afterCall.fields) || [];
  const count = {}; f.forEach(x => { count[x.key] = (count[x.key] || 0) + 1; });
  return f.map(x => {
    const out = [];
    if (!AD_KEY_RE.test(x.key || '')) out.push(['fix', x.key ? 'The key ' + x.key + ' cannot be used. ' + AD_KEY_WORDS : 'Give it a key. ' + AD_KEY_WORDS]);
    else if (count[x.key] > 1) out.push(['fix', 'Another field already uses the key ' + x.key + '. Keys must be different.']);
    if (!String(x.label || '').trim()) out.push(['fix', 'Give it a label.']);
    if (x.type === 'choice' && !(x.choices || []).length) out.push(['fix', 'A choice field needs its choices, separated by commas.']);
    if (!String(x.description || '').trim()) out.push(['warn', 'Say what it means: the model reads this to fill it.']);
    return out;
  });
}
function adFieldRow(x, i, ro, msgs) {
  const id = 'adAc' + i + '-';
  const fmt = x.type === 'choice'
    ? '<input id="' + id + 'choices" class="ad-in" data-adac="choices" data-adi="' + i + '" value="' + esc((x.choices || []).join(', ')) + '" maxlength="900" placeholder="Renew now, Later, Not renewing" aria-label="Choices of field ' + esc(x.key) + ', separated by commas"' + adDis(ro) + '>'
    : '<span class="ad-muted">' + esc(AD_FIELD_FORMAT[x.type] || '') + '</span>';
  return '<tr data-adrow="' + i + '">' +
    '<td data-label="Name"><input id="' + id + 'key" class="ad-in ad-mono" data-adac="key" data-adi="' + i + '" value="' + esc(x.key) + '" maxlength="40" spellcheck="false" autocomplete="off" aria-label="Key of field ' + (i + 1) + '"' + adDis(ro) + '>' +
      '<input id="' + id + 'label" class="ad-in ad-sub" data-adac="label" data-adi="' + i + '" value="' + esc(x.label) + '" maxlength="60" placeholder="Label" aria-label="Label of field ' + (i + 1) + '"' + adDis(ro) + '></td>' +
    '<td data-label="Type"><select id="' + id + 'type" data-adac="type" data-adi="' + i + '" aria-label="Type of field ' + (i + 1) + '"' + adDis(ro) + '>' + adOpts(AD_FIELD_TYPES, x.type) + '</select></td>' +
    '<td data-label="Allowed values or format">' + fmt + '</td>' +
    '<td data-label="What it means"><textarea id="' + id + 'desc" class="ad-in ad-ta-s" data-adac="description" data-adi="' + i + '" rows="2" maxlength="300" placeholder="What it means, so the model knows what to fill" aria-label="What field ' + (i + 1) + ' means"' + adDis(ro) + '>' + esc(x.description || '') + '</textarea></td>' +
    (ro ? '' : '<td class="ad-rowact" data-label=""><button type="button" class="ad-ico ad-ico-x" data-ad="ac-del" data-adi="' + i + '" aria-label="Remove field ' + esc(x.key || String(i + 1)) + '">×</button></td>') +
    '</tr><tr class="ad-msgrow"' + (msgs.length ? '' : ' hidden') + ' data-admsgrow="' + i + '"><td colspan="' + (ro ? 4 : 5) + '"><p class="ad-msg" id="adAcMsg' + i + '" aria-live="polite">' + adMsgHtml(msgs) + '</p></td></tr>';
}
function adRenderAfterCall(agent, draft, ro) {
  const ac = draft.afterCall || { fields: [], sendToConnectionId: '' };
  const f = ac.fields || [], checks = adFieldChecks(draft);
  const group = (g, title, hint) => {
    const rows = f.map((x, i) => [x, i]).filter(p => p[0].group === g);
    return '<tbody><tr class="ad-grouprow"><th scope="rowgroup" colspan="' + (ro ? 4 : 5) + '"><span>' + title + '</span><span class="ad-muted">' + hint + '</span>' +
      (ro ? '' : '<button type="button" class="btn btn-sm" data-ad="ac-add" data-adgroup="' + g + '">Add field</button>') + '</th></tr>' +
      (rows.length ? rows.map(p => adFieldRow(p[0], p[1], ro, checks[p[1]])).join('') : '<tr><td colspan="' + (ro ? 4 : 5) + '" class="ad-muted">No fields yet.</td></tr>') + '</tbody>';
  };
  const to = adConn(ac.sendToConnectionId);
  const html =
    adServerIssues(agent, 'afterCall') +
    '<section class="ad-card" aria-labelledby="adAcH">' + adCardHead('<span id="adAcH">Fields to pull from each call</span>', 'Filled after the call ends, from the transcript, by the language model. Each field has a type, so the results can be counted and sent on.') +
      '<div class="table-wrap"><table class="ad-table ad-actable"><thead><tr><th scope="col">Name</th><th scope="col">Type</th><th scope="col">Allowed values or format</th><th scope="col">What it means</th>' + (ro ? '' : '<th scope="col"><span class="sr-only">Remove</span></th>') + '</tr></thead>' +
        group('said', 'Customer said', 'What the customer said, in their words') + group('assessment', 'Model\'s assessment', 'The model\'s judgement of the call') + '</table></div>' +
    '</section>' +
    '<section class="ad-card ad-sendto" aria-labelledby="adSendH">' + adCardHead('<span id="adSendH">Send results to</span>') +
      '<div class="ad-field"><label class="sr-only" for="adSendTo">Send results to</label><select id="adSendTo" data-adsend="1"' + adDis(ro) + '>' + adConnOptions(ac.sendToConnectionId, 'Nowhere: keep them in the call log only') + '</select></div>' +
      (to ? '<p class="ad-hint">After every call of this agent, the server sends <b>' + esc(to.name) + '</b> (' + esc(adHost(to.url)) + ') one request with the call id, the agent and its version, the outcome and the fields above. It never sends the full phone number. Each request is signed, so your system can check that it came from this server.</p>' +
        '<p class="ad-hint">Last test of this connection: ' + adTestWords(to.lastTest) + '</p>'
        : ac.sendToConnectionId ? '<p class="ad-bad">This connection no longer exists. Choose another, or Nowhere.</p>'
        : '<p class="ad-hint">Choose an API connection to send each call\'s results to your system: the call id, the agent and its version, the outcome and the fields above, never the full phone number, in a signed request.</p>') +
      (!adHttpConns().length ? '<p class="ad-hint">No API connections yet. <button type="button" class="ad-link" data-ad="goto-integrations">Add one on API connections</button></p>' : '') +
    '</section>';
  return adWrap('afterCall', agent, ro, html);
}
function adAfterRecheck(root) {
  const draft = adDraftNow(); if (!draft) return;
  adFieldChecks(draft).forEach((m, i) => {
    const p = root.querySelector('#adAcMsg' + i), row = root.querySelector('tr[data-admsgrow="' + i + '"]');
    if (p) p.innerHTML = adMsgHtml(m);
    if (row) row.hidden = !m.length;
  });
}

/* ---------- registration ---------- */
AD_DEFS.inputs = { key: 'inputs', order: 30, label: () => 'Inputs', render: adRenderInputs };
AD_DEFS.script = { key: 'script', order: 40, label: (a) => (a && a.draft && a.draft.overview && a.draft.overview.mode === 'prompted' ? 'Prompt' : 'Script'), render: adRenderScript };
AD_DEFS.afterCall = { key: 'afterCall', order: 80, label: () => 'After call', render: adRenderAfterCall };
if (typeof abSection === 'function') { abSection(AD_DEFS.inputs); abSection(AD_DEFS.script); abSection(AD_DEFS.afterCall); }

/* ---------- events (one listener each, for every section drawn by this file and agents-tools.js) ---------- */
function adInsertVar(key) {
  const el = document.getElementById(AD.lastField || 'adPrompt');
  if (!el || el.disabled) return;
  const v = '{{' + key + '}}';
  const a = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length, b = typeof el.selectionEnd === 'number' ? el.selectionEnd : a;
  el.focus();
  el.setRangeText(v, a, b, 'end');
  el.dispatchEvent(new Event('input', { bubbles: true }));
}
document.addEventListener('focusin', e => {
  const t = e.target; if (t && t.dataset && t.dataset.adscript) AD.lastField = t.id;
});
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('button'); if (!t || t.disabled) return;
  const root = adRoot(t); if (!root) return;
  const ro = root.dataset.adro === '1', d = t.dataset;
  if (d.ad === 'goto-compliance') { if (typeof S !== 'undefined' && S) S.ui.cpPart = 'script'; showTab('compliance'); return; }
  if (d.ad === 'goto-integrations') { showTab('integrations'); return; }
  if (d.adlang) { S.ui.adScriptLang = d.adlang; adRepaint('script'); return; }
  if (d.adstep) { S.ui.adStep = d.adstep; adRepaint('script'); const b = document.querySelector('[data-adstep="' + d.adstep + '"]'); if (b) b.focus(); return; }
  if (d.ad === 'preview') {
    AD.preview = !AD.preview;
    const pv = root.querySelector('#adPreview'), dr = adDraftNow();
    if (pv) { pv.hidden = !AD.preview; pv.innerHTML = AD.preview && dr ? adPreviewHtml(dr) : ''; }
    t.setAttribute('aria-expanded', String(AD.preview)); t.textContent = AD.preview ? 'Hide preview' : 'Show preview';
    return;
  }
  if (ro) return;
  if (d.adins) { adInsertVar(d.adins); return; }
  if (d.adrepl) {
    const el = root.querySelector('[data-adscript="' + d.adrepl + '"]'); if (!el) return;
    el.value = el.value.split(d.adfrom).join('{{' + d.adto + '}}');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.focus();
    return;
  }
  const i = Number(d.adi);
  if (d.ad === 'in-add') {
    adSet('inputs', v => { v.fields.push({ key: adNewKey(v.fields, 'new_input'), label: 'New input', type: 'text', required: false, source: 'list', field: '', sample: '', spokenAs: 'as_is' }); }, true);
    const n = ((adDraftNow() || {}).inputs || { fields: [] }).fields.length - 1, k = document.getElementById('adIn' + n + '-key'); if (k) { k.focus(); k.select(); }
    return;
  }
  if (d.ad === 'in-del') { adSet('inputs', v => { v.fields.splice(i, 1); }, true); return; }
  if (d.ad === 'in-up' || d.ad === 'in-down') {
    const j = d.ad === 'in-up' ? i - 1 : i + 1;
    adSet('inputs', v => { if (j < 0 || j >= v.fields.length) return; const x = v.fields[i]; v.fields[i] = v.fields[j]; v.fields[j] = x; }, true);
    const b = document.querySelector('[data-ad="' + d.ad + '"][data-adi="' + j + '"]'); if (b && !b.disabled) b.focus(); else { const k = document.getElementById('adIn' + j + '-key'); if (k) k.focus(); }
    return;
  }
  if (d.ad === 'ac-add') {
    const g = d.adgroup === 'assessment' ? 'assessment' : 'said';
    adSet('afterCall', v => { v.fields.push({ key: adNewKey(v.fields, g === 'said' ? 'customer_answer' : 'assessment'), label: 'New field', type: 'text', group: g, description: '' }); }, true);
    const n = ((adDraftNow() || {}).afterCall || { fields: [] }).fields.length - 1, k = document.getElementById('adAc' + n + '-key'); if (k) { k.focus(); k.select(); }
    return;
  }
  if (d.ad === 'ac-del') { adSet('afterCall', v => { v.fields.splice(i, 1); }, true); return; }
});
function adOnField(t, typing) {
  const root = adRoot(t); if (!root || root.dataset.adro === '1') return;
  const d = t.dataset, i = Number(d.adi);
  if (d.adin) {
    const k = d.adin;
    const val = t.type === 'checkbox' ? t.checked : t.value;
    /* changing where a value comes from changes the field under it: the row is drawn again */
    const shape = !typing && (k === 'source');
    adSet('inputs', v => {
      const x = v.fields[i]; if (!x) return;
      if (k === 'required') x.required = !!val;
      else if (k === 'source') { x.source = val; if (val === 'fixed') { x.value = x.value || ''; } }
      else x[k] = val;
      if (k === 'type' && !typing) { if (val === 'amount' && x.spokenAs === 'as_is') x.spokenAs = 'amount'; if (val === 'date' && x.spokenAs === 'as_is') x.spokenAs = 'date'; if (val === 'vehicle' && x.spokenAs === 'as_is') x.spokenAs = 'digits'; }
    }, shape || (k === 'type' && !typing) || (k === 'required') ? 'inputs' : false);
    if (typing) adTyped(t);
    adInputsRecheck(document.querySelector('.ad-sec[data-adsec="inputs"]') || root);
    return;
  }
  if (d.adapi) {
    const k = d.adapi;
    adSet('inputs', v => { v.callStartApi[k] = k === 'timeoutMs' ? Number(t.value) : t.value; }, 'inputs');
    return;
  }
  if (d.adscript) {
    adSet('script', v => { v[d.adscript] = t.value; }, false);
    adTyped(t);
    adScriptRecheck(root, d.adscript);
    return;
  }
  if (d.adac) {
    const k = d.adac;
    adSet('afterCall', v => {
      const x = v.fields[i]; if (!x) return;
      if (k === 'choices') x.choices = t.value.split(',').map(s => s.trim().slice(0, 40)).filter(Boolean).slice(0, 20);
      else x[k] = t.value;
      if (k === 'type') { if (t.value === 'choice') x.choices = x.choices || []; else delete x.choices; }
    }, k === 'type' && !typing ? 'afterCall' : false);
    if (typing) adTyped(t);
    adAfterRecheck(document.querySelector('.ad-sec[data-adsec="afterCall"]') || root);
    return;
  }
  if (d.adsend) { adSet('afterCall', v => { v.sendToConnectionId = t.value; }, 'afterCall'); return; }
}
document.addEventListener('input', e => {
  const t = e.target; if (!t || !t.dataset || t.tagName === 'SELECT' || t.type === 'checkbox' || t.type === 'radio') return;
  if (t.dataset.adin || t.dataset.adscript || t.dataset.adac) adOnField(t, true);
});
document.addEventListener('change', e => {
  const t = e.target; if (!t || !t.dataset) return;
  if (t.tagName === 'SELECT' || t.type === 'checkbox' || t.type === 'radio') { if (t.dataset.adin || t.dataset.adapi || t.dataset.adac || t.dataset.adsend) adOnField(t, false); return; }
});
