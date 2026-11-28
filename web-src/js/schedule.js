/* Local helpers for the schedule screen (sc- prefix). */
function scBefore(d) { return d === 1 ? '1 day before expiry' : d + ' days before expiry'; }
function scList(a) { a = a.map(String); return a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; }
function scHour(hm) { const m = parseHM(hm); return fmtTime(Math.floor(m / 60), m % 60).replace(':00', '').replace(/ (AM|PM)/, '\u00a0$1'); }
function scWindow() { return scHour(CONFIG.callingWindow.start) + ' and ' + scHour(CONFIG.callingWindow.end) + ' ' + CONFIG.callingWindow.tzLabel; }
function scItem(kind, st, what, when, note, tag) { return { kind: kind, st: st, what: what, when: when || '', note: note, tag: tag || '', title: what + (when ? ', ' + when : '') }; }

/* The steps of one policy's reminder line, as the server worked them out (src/core/calls/cadence.js): each step has
   a kind, what it is, when it happens (words), and a plain note. */
function buildTimeline(p) { return (p.timeline || []).slice(); }

/* Step state: label, shared tone, glyph in the node. Done is green, due today ochre, upcoming and skipped grey. */
const SC_STATE = { done: ['Done', 'won', '✓'], live: ['Done today', 'won', '✓'], due: ['Due today', 'warm', '!'], upcoming: ['Upcoming', 'none', ''], skipped: ['Skipped', 'none', ''] };

/* Template text: variables become plain words with a plum underline; with real values, no marking at all. */
function scTplHtml(text, vars, linkValues) {
  return text.split(/(\{\{\w+\}\})/).map(part => {
    const m = part.match(/^\{\{(\w+)\}\}$/);
    if (!m) return esc(part);
    if (!vars) return '<span class="var">' + esc(varWords(m[1])) + '</span>';
    const val = vars[m[1]] != null ? String(vars[m[1]]) : varWords(m[1]);
    return linkValues && m[1] === 'payment_link' ? scLink(val) : esc(val);
  }).join('');
}

/* The payment link is plain text; it may wrap only after a slash in its path, never inside its code. */
function scLink(url) {
  const m = String(url).match(/^(\w+:\/\/[^/]+\/)(.*)$/);
  if (!m) return '<span class="lnk">' + esc(url) + '</span>';
  return '<span class="lnk">' + esc(m[1]) + '<wbr>' + m[2].split('/').map(esc).join('/<wbr>') + '</span>';
}

function scAxis(p, items, L) {
  const N = Math.max.apply(null, CONFIG.cadenceDays);
  const pos = d => Math.min(1, Math.max(0, (N - diffDays(d, p.expiry)) / N));
  const todayX = Math.min(1, Math.max(0, (N - L) / N));
  const pct = x => (Math.round(x * 1000) / 10) + '%';
  const drawn = items.filter(it => it.kind !== 'none');
  /* On a phone the line stands up and steps are spaced evenly, one slot per date. */
  const ts = Array.from(new Set(drawn.map(it => it.date.getTime()))).sort((a, b) => a - b);
  const nn = Math.max(1, ts.length - 1);
  const tt = TODAY.getTime(); let ty = 0;
  if (tt >= ts[ts.length - 1]) ty = 1;
  else if (tt > ts[0]) { let i = 0; while (ts[i + 1] <= tt) i++; ty = (i + (tt - ts[i]) / (ts[i + 1] - ts[i])) / nn; }
  let steps = '';
  /* Two steps on the same side of the line that sit close together (a call today a few days before the next
     reminder) would print their labels on top of each other: the earlier label then leans left, the later right. */
  const side = it => it.kind === 'msg' ? 'b' : 't';
  const crowd = {};
  drawn.forEach((it, i) => { const nx = drawn.slice(i + 1).find(o => side(o) === side(it) && o.date.getTime() !== it.date.getTime()); if (nx && pos(nx.date) - pos(it.date) < 0.2) { crowd[i] = (crowd[i] || '') + ' sc-crowd-l'; crowd[drawn.indexOf(nx)] = (crowd[drawn.indexOf(nx)] || '') + ' sc-crowd-r'; } });
  drawn.forEach((it, di) => {
    const st = SC_STATE[it.st];
    const x = pos(it.date), y = ts.indexOf(it.date.getTime()) / nn;
    let l1, l2 = fmtShort(it.date);
    if (it.kind === 'end') l1 = 'Expiry';
    else if (it.kind === 'cb') l1 = 'Callback';
    else if (it.kind === 'msg') { l1 = /^SMS/.test(it.what) ? 'SMS' : 'WhatsApp'; l2 = st[0]; }
    else l1 = it.tag ? 'Call' : 'Call today';
    const kcls = it.kind === 'end' ? 'sc-end' : it.kind === 'msg' ? 'sc-msg' : it.kind === 'cb' ? 'sc-cb' : 'sc-call';
    steps += '<li class="sc-step ' + kcls + ' sc-' + it.st + (crowd[di] || '') + '" style="--x:' + pct(x) + ';--y:' + pct(y) + '" title="' + esc(it.title + ': ' + st[0]) + '">' +
      '<span class="sc-node" aria-hidden="true">' + (it.kind === 'end' ? '' : st[2]) + '</span>' +
      '<span class="sc-lab"><span class="sc-l1"><b>' + esc(l1) + '</b>' + (it.tag && it.kind === 'call' ? '<i class="sc-tag">' + esc(it.tag) + '</i>' : '') + '</span><span class="sc-l2">' + esc(l2) + '</span></span>' +
      '<span class="sr-only">' + esc(it.title + ', ' + fmtDate(it.date) + ', ' + st[0]) + '</span></li>';
  });
  const todayTxt = L <= 0 ? ', expires today' : L > N ? ', ' + L + ' days to expiry' : ', ' + scDays(L) + ' left';
  return '<div class="sc-axis" role="group" aria-label="Reminder line, ' + N + ' days before expiry" style="--n:' + ts.length + '">' +
    '<div class="sc-plot"><div class="sc-track"></div><div class="sc-run" style="--x:' + pct(todayX) + ';--y:' + pct(ty) + '"></div>' +
    '<div class="sc-today' + (L > N ? ' sc-before' : '') + '" style="--x:' + pct(todayX) + ';--y:' + pct(ty) + '"><span><i>Today</i><i class="sc-t2">' + esc(todayTxt) + '</i></span></div>' +
    '<ol class="sc-steps">' + steps + '</ol></div></div>';
}
function scDays(n) { return n <= 0 ? 'Today' : n === 1 ? '1 day' : n + ' days'; }

function renderSchedule() {
  const v = $('#view-schedule');
  const list = S.policies.filter(x => seesPolicy(x)).sort((a, b) => daysLeft(a) - daysLeft(b));
  if (!list.length) { v.innerHTML = '<div class="view-head"><div><h1>Reminder schedule</h1></div></div><p class="empty-note"><b>No customers to show.</b> None of the customers on the list are yours. Your own customers appear here with their reminder line.</p>'; return; }
  const sel = getPolicy(S.ui.selected);
  const p = sel && list.indexOf(sel) >= 0 ? sel : list[0]; S.ui.selected = p.no;
  const items = buildTimeline(p);
  const L = daysLeft(p);
  const kind = S.ui.tplKind, tl = S.ui.tplLang;
  const tplText = (TEMPLATES[kind] || {})[tl] || '';
  const hiTpl = scTplHtml(tplText, null);
  const preview = scTplHtml(tplText, tplVars(p, { lang: tl }), true);
  const chan = p.wa ? 'WhatsApp' : 'SMS';
  const days = CONFIG.cadenceDays.slice().sort((a, b) => b - a);
  v.innerHTML =
    '<div class="view-head"><div><h1>Reminder schedule</h1><div class="muted">' + esc(CONFIG.agentVoiceName) + ' calls ' + scList(days) + ' days before expiry, and each call is followed by a WhatsApp or SMS message. Calls go out between ' + esc(scWindow()) + '.' + (can('seeAll') ? '' : ' You see your own customers only.') + '</div></div></div>' +
    '<div class="sched"><div class="sc-pick"><label for="scPickSel">Customer</label><select id="scPickSel">' +
      list.map(x => '<option value="' + esc(x.no) + '"' + (x === p ? ' selected' : '') + '>' + esc(x.name + ', ' + x.reg + ', ' + scDays(daysLeft(x)) + (daysLeft(x) > 0 ? ' left' : '')) + '</option>').join('') +
    '</select></div><nav class="sc-index" aria-label="Customers"><div class="plist" role="list">' +
      list.map(x => '<button type="button" role="listitem" class="pitem" data-pick="' + esc(x.no) + '" aria-current="' + (x === p) + '"><span class="nm">' + esc(x.name) + '</span><span class="sc-sub"><span class="sub2">' + esc(x.reg) + '</span>' + daysPill(daysLeft(x)) + '</span></button>').join('') +
    '</div></nav>' +
    '<div class="sc-main">' +
      '<header class="sc-cust"><div><h2>' + esc(p.name) + '</h2>' +
        '<dl class="sc-facts"><div><dt>Vehicle</dt><dd>' + esc(p.vehicle) + '</dd></div><div><dt>Registration</dt><dd>' + esc(p.reg) + '</dd></div><div><dt>Insurer</dt><dd>' + esc(CONFIG.insurers[p.ins]) + '</dd></div><div><dt>Expires</dt><dd>' + esc(fmtDate(p.expiry)) + '</dd></div><div><dt>Messages go by</dt><dd>' + (p.wa ? 'WhatsApp' : 'SMS, no WhatsApp consent') + '</dd></div></dl></div>' +
        '<div class="sc-acts" data-errhost>' + (p.dnc ? statusPill('Do not call') : noCallWord(p) ? statusPill(p.status) : '<button type="button" class="btn btn-sm btn-primary" data-call="' + esc(p.no) + '"' + (liveCallOn(p.no) ? ' disabled' : liveCallBlock() || !liveLangApproved(rnCallLang(p)) ? ' disabled title="' + esc(liveCallBlock() || 'Script not approved for this language') + '"' : '') + '>Start AI call</button>') +
          (!p.dnc ? '<button type="button" class="btn btn-sm btn-ghost" data-scdnc="' + esc(p.no) + '" aria-expanded="' + (S.ui.scDnc === p.no) + '">Do not call</button>' : '') + '</div></header>' +
      (S.ui.scDnc === p.no && !p.dnc ? '<div class="lv-form sc-dncform" data-errhost><p class="lv-fh">Record that ' + esc(p.first) + ' asked not to be contacted</p><p class="sub2">' + esc(dncRule(p.agent)) + '</p>' +
        '<label for="scDncNote">What the customer said</label><input id="scDncNote" class="search" type="text" maxlength="300" placeholder="Optional">' +
        '<div class="lv-fa"><button type="button" class="btn btn-sm btn-danger" data-scdncsave="' + esc(p.no) + '">Record do not call</button><button type="button" class="ld-link" data-scdnccancel="1">Cancel</button></div></div>' : '') +
      (p.dnc ? '<div class="banner warn">' + esc(p.dncReason) + '</div>' : '') +
      scAxis(p, items, L) +
      '<ol class="timeline">' + items.map(it => { const st = SC_STATE[it.st]; return '<li class="tl ' + it.st + '"><span class="tl-date mono">' + esc(fmtShort(it.date)) + '</span><span class="tl-what"><b>' + esc(it.what) + '</b>' + (it.when ? '<span class="tl-when">' + esc(it.when) + '</span>' : '') + '</span><span class="pill tl-st ' + toneClass(st[1]) + '">' + st[0] + '</span><span class="tl-note">' + esc(it.note) + '</span></li>'; }).join('') + '</ol>' +
      '<section class="sc-tpls" aria-label="Follow-up message templates"><div class="sc-tpl-head"><h2>Follow-up messages</h2><div class="seg" role="group" aria-label="Template language">' + liveLangs().map(l => '<button type="button" data-tpllang="' + esc(l.code) + '" lang="' + esc(l.code) + '" aria-pressed="' + (tl === l.code) + '">' + esc(l.nativeName) + '</button>').join('') + '</div></div>' +
      '<div class="tpl-tabs">' + Object.keys(TEMPLATES).map(k => '<button type="button" class="sc-tab" data-tpl="' + k + '" aria-pressed="' + (k === kind) + '">' + esc(TEMPLATES[k].name) + '</button>').join('') + '</div>' +
      '<div class="sc-tpl-grid"><div><h3>Template</h3><div class="tpl" lang="' + tl + '">' + hiTpl + '</div><p class="sub2 sc-note">Underlined words are filled in for each customer. WhatsApp business templates may need provider approval.' + (liveLangDraft(tl) ? ' This translation is a draft until a native speaker reviews it.' : '') + '</p>' + liveMsgNote() + '</div>' +
      '<div><h3>What ' + esc(p.first) + ' receives</h3><div class="msgphone"><div class="msghead"><span>' + esc(CONFIG.brokerName) + '</span><span class="muted">' + chan + '</span></div><div class="bubble" lang="' + tl + '">' + preview + '<span class="meta">' + esc(nowTime()) + '</span></div></div></div></div></section>' +
    '</div></div>';
  const pl = v.querySelector('.plist'), cur = pl && pl.querySelector('[aria-current="true"]');
  if (pl && cur && pl.scrollWidth > pl.clientWidth && getComputedStyle(pl).flexDirection === 'row') pl.scrollLeft = Math.max(0, cur.offsetLeft - 16);
}

/* Phone: the customer is picked from a select. */
document.addEventListener('change', e => {
  if (e.target.id !== 'scPickSel') return;
  S.ui.selected = e.target.value; renderSchedule();
  const sel = $('#scPickSel'); if (sel) sel.focus();
});
document.addEventListener('click', e => {
  const t = e.target.closest && e.target.closest('#view-schedule button'); if (!t || t.disabled || !S) return;
  if (t.dataset.scdnc) { S.ui.scDnc = S.ui.scDnc === t.dataset.scdnc ? null : t.dataset.scdnc; renderSchedule(); const n = $('#scDncNote'); if (n) n.focus(); return; }
  if (t.dataset.scdnccancel) { S.ui.scDnc = null; renderSchedule(); return; }
  if (t.dataset.scdncsave) { const n = $('#scDncNote'); cmd('dnc.add', { policyNo: t.dataset.scdncsave, note: n && n.value.trim() ? n.value.trim() : undefined }, { el: t, keepTyped: 'scDncNote', then: () => { S.ui.scDnc = null; } }); }
});
