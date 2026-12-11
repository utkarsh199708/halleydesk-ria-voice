/* =====================================================================
   Live call board (RR-306 to RR-310, RR-313 to RR-318): the lead card with its score gauge on the
   left, the reply time of each of Ria's lines, the qualification answers on the right, the score
   changes, the post-call summary, replay of the recording with the transcript, and today's calls.

   Everything shown comes from the server: the side-channel events of the call (slot_updated,
   score_changed, turn_latency, partial_transcript, call_summary; src/server/http/call-events.ts)
   and the records in the state. Nothing is scored or decided in the browser: the score and the
   qualification are what the server last reported. call.js calls these functions where it draws.
   ===================================================================== */
/* the renewal slots RR-209 qualifies on (src/core/scoring/qualify.ts); the spec's lead-call names map onto them */
const CB_SLOTS = [
  ['right_person', 'Spoke to the policyholder'], ['wants_renewal', 'Wants to renew'], ['decision_maker', 'Decides on the renewal'],
  ['budget', 'Premium they accept'], ['callback_time', 'Time to call back'],
];
const CB_ALIAS = { preferred_contact_time: 'callback_time', time: 'callback_time', saw_lead: 'right_person', wants_more_leads: 'wants_renewal', wants_more: 'wants_renewal', is_decision_maker: 'decision_maker' };
const CB_LOW = 0.7;
const CB_OUTCOMES = { QUALIFIED_ADVISOR: 'Qualified, advisor offered', QUALIFIED_CALLBACK: 'Qualified, callback booked', CALLBACK_REQUESTED: 'Callback requested', NOT_QUALIFIED: 'Not qualified', NOT_INTERESTED: 'Not interested' };

function cbNum(x) { return typeof x === 'number' && isFinite(x) ? x : null; }
function cbLabel(score) { return score >= 70 ? 'Hot' : score >= 40 ? 'Warm' : 'Cold'; }
function cbTone(label) { return label === 'Hot' ? 'hot' : label === 'Warm' ? 'warm' : 'cold'; }
function cbValue(v) { return v === true ? 'Yes' : v === false ? 'No' : v == null ? '' : String(v).trim(); }
function cbPts(n) { return (n > 0 ? '+' : n < 0 ? '−' : '') + Math.abs(n); }
function cbMs(ms) { return Math.round(ms) + ' ms'; }
function cbSecs(s) { s = Math.max(0, Math.round(s || 0)); return s < 60 ? s + ' s' : Math.floor(s / 60) + ' min' + (s % 60 ? ' ' + (s % 60) + ' s' : ''); }
function cbOutcomeLabel(code) { return CB_OUTCOMES[code] || (typeof OUTCOMES !== 'undefined' && OUTCOMES[code] ? OUTCOMES[code].label : String(code || 'Call ended')); }

/* ---------- following the side channel ---------- */
function cbBoard(c) {
  if (!c.cb) c.cb = { slots: {}, slotOrder: [], score: null, changes: [], qual: null, latPending: null, post: null };
  return c.cb;
}
/* the reply time belongs to the agent line it measured: the last line of hers since the customer spoke */
function cbAttachLatency(c, lat) {
  const b = cbBoard(c);
  for (let i = c.lines.length - 1; i >= 0; i--) {
    const l = c.lines[i];
    if (l.who === 'cust') break;
    if (l.who === 'agent') { if (l.latencyMs == null) { l.latencyMs = lat.ms; l.cached = !!lat.cached; return; } break; }
  }
  b.latPending = lat;
}
function cbLatencyOf(d) {
  const direct = cbNum(d.latencyMs) != null ? d.latencyMs : cbNum(d.totalMs) != null ? d.totalMs : cbNum(d.ms);
  const cached = d.cached === true || d.greeting === true;
  if (direct != null) return { ms: direct, cached };
  const s = d.stages || d;
  if (cbNum(s.speech_end) != null && cbNum(s.tts_first_audio) != null && s.tts_first_audio >= s.speech_end) return { ms: s.tts_first_audio - s.speech_end, cached };
  return null;
}
/* called by liveCallEvent after its own handling of the event */
function cbAfterEvent(c, e) {
  const b = cbBoard(c), d = e.data || {};
  switch (e.event) {
    case 'line': {
      const l = c.lines[c.lines.length - 1];
      if (!l || l.who !== 'agent') break;
      if (cbNum(d.latencyMs) != null) { l.latencyMs = d.latencyMs; l.cached = !!d.cached; }
      else if (b.latPending) { l.latencyMs = b.latPending.ms; l.cached = !!b.latPending.cached; b.latPending = null; }
      break;
    }
    case 'turn_latency': { const lat = cbLatencyOf(d); if (lat) cbAttachLatency(c, lat); break; }
    case 'state':
      /* the caller cut in: the line shows only the words she got out */
      if (d.state === 'interrupted' && typeof d.spoken === 'string') {
        for (let i = c.lines.length - 1; i >= 0; i--) {
          const l = c.lines[i];
          if (l.who === 'agent' && (!d.key || l.key === d.key)) { l.full = l.full || l.text; l.text = typeof displayText === 'function' ? displayText(d.spoken) : d.spoken; l.cut = true; break; }
        }
      }
      break;
    case 'slot_updated': {
      const name = typeof d.slot === 'string' && d.slot ? d.slot : typeof d.key === 'string' && d.key ? d.key : '';
      if (!name) break;
      const key = CB_ALIAS[name] || name, value = cbValue(d.value), prev = b.slots[key];
      if (!value) { delete b.slots[key]; break; }
      b.slots[key] = { value, quote: typeof d.quote === 'string' && d.quote.trim() ? d.quote.trim() : null, confidence: cbNum(d.confidence),
        corrected: !!(prev && prev.value !== value), turn: d.turn != null ? d.turn : null };
      break;
    }
    case 'score_changed': {
      const before = b.score == null ? 0 : b.score;
      const score = cbNum(d.score);
      const delta = cbNum(d.delta) != null ? d.delta : score != null ? score - before : 0;
      if (delta) b.changes.push({ points: delta, reason: typeof d.reason === 'string' && d.reason.trim() ? d.reason.trim() : (delta > 0 ? 'Score raised' : 'Score lowered') });
      b.score = score != null ? score : Math.max(0, Math.min(100, before + delta));
      break;
    }
    case 'call_summary': b.post = d; break;
  }
  if (d.qualification && typeof d.qualification.status === 'string') b.qual = d.qualification;
}

/* ---------- the lead card and the gauge (left) ---------- */
function cbLeadOf(p) {
  if (!p) return null;
  return (S.leads || []).find(l => l.policyNo === p.no || l.id === p.no) || null;
}
function cbLastActivity(p, lead) {
  const words = lead && (lead.lastEvent || lead.last_event || lead.lastActivity);
  if (words && typeof words === 'string') return words;
  const call = (S.calls || []).filter(r => r.policyNo === p.no).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
  if (call) return 'Called ' + (call.time || call.clock || '') + ': ' + cbOutcomeLabel(call.outcome);
  return '';
}
function cbGauge(score) {
  /* a half circle from 0 to 100; the arc is drawn only as far as the score */
  const has = score != null, s = has ? Math.max(0, Math.min(100, score)) : 0;
  const a = Math.PI * (1 - s / 100), r = 52, cx = 64, cy = 64;
  const x = (cx + r * Math.cos(a)).toFixed(2), y = (cy - r * Math.sin(a)).toFixed(2);
  const label = has ? cbLabel(s) : '';
  return '<div class="cb-gauge ' + (has ? 'cb-' + cbTone(label) : 'cb-none') + '" role="img" aria-label="' + (has ? 'Lead score ' + s + ' of 100, ' + label : 'Not scored yet') + '">' +
    '<svg viewBox="0 0 128 72" aria-hidden="true"><path class="cb-track" d="M12 64 A52 52 0 0 1 116 64"/>' +
    (has && s > 0 ? '<path class="cb-arc" d="M12 64 A52 52 0 0 1 ' + x + ' ' + y + '"/>' : '') + '</svg>' +
    '<div class="cb-gv"><span class="fig" id="cbScore">' + (has ? s : '–') + '</span>' +
    (has ? '<span class="pill ' + toneClass(cbTone(label)) + '" id="cbScoreLbl">' + label + '</span>' : '<span class="cb-ns">Not scored yet</span>') + '</div></div>';
}
function cbLeadHtml(p, c) {
  if (!p) return '';
  const lead = cbLeadOf(p), b = c ? cbBoard(c) : null;
  const pick = k => (lead && lead[k]) || p[k] || '';
  const live = b && b.score != null ? b.score : null;
  const post = c ? cbPost(c) : null;
  const score = post && post.score ? post.score.score : live != null ? live : cbNum(lead && lead.score);
  const rows = [
    ['Business', pick('business')], ['City', pick('city')], ['Category', pick('category')],
    ['Language', p.lang ? langName(p.lang) : ''], ['Source', pick('source')], ['Last activity', cbLastActivity(p, lead)],
  ].filter(r => r[1]);
  return '<section class="cb-lead" aria-label="Lead">' +
    '<div class="cb-id"><h2 class="cb-name">' + esc(p.name) + '</h2>' +
    (rows.length ? '<dl class="cb-kv">' + rows.map(r => '<dt>' + r[0] + '</dt><dd>' + esc(r[1]) + '</dd>').join('') + '</dl>' : '') + '</div>' +
    '<div class="cb-score"><h3>Lead score</h3>' + cbGauge(score) + '</div>' +
    cbChangesHtml(c) + '</section>';
}
/* RR-310: each change in the order it came, adding up to the score */
function cbChangesHtml(c) {
  const b = c ? cbBoard(c) : null;
  if (!b || !b.changes.length) return c && lcActive(c) ? '<p class="cb-quiet">Score changes appear here as the answers come in.</p>' : '';
  return '<ol class="cb-changes" id="cbChanges" aria-label="Score changes">' + b.changes.map(ch =>
    '<li class="' + (ch.points < 0 ? 'cb-neg' : '') + '"><span class="num">' + cbPts(ch.points) + '</span><span>' + esc(ch.reason) + '</span></li>').join('') + '</ol>';
}

/* ---------- qualification (right) ---------- */
function cbQualHtml(c) {
  const b = c ? cbBoard(c) : null;
  const post = c ? cbPost(c) : null;
  const slots = {};
  if (post && Array.isArray(post.slots)) post.slots.forEach(s => { slots[s.slot] = { value: s.value, quote: s.quote, confidence: s.confidence, corrected: s.corrected }; });
  if (b) Object.keys(b.slots).forEach(k => { if (!slots[k]) slots[k] = b.slots[k]; });
  const known = CB_SLOTS.map(s => s[0]);
  const list = CB_SLOTS.concat(Object.keys(slots).filter(k => known.indexOf(k) < 0).map(k => [k, k.replace(/_/g, ' ').replace(/^./, x => x.toUpperCase())]));
  const filled = list.filter(s => slots[s[0]]).length;
  return '<section class="cl-sec cb-qual" id="cbQual" aria-label="Qualification"><h3>Qualification<span class="cb-n">' + filled + ' of ' + CB_SLOTS.length + ' answered</span></h3>' +
    '<ul class="cb-slots">' + list.map(s => {
      const v = slots[s[0]];
      const low = v && v.confidence != null && v.confidence < CB_LOW;
      return '<li class="' + (v ? 'is-on' : 'is-wait') + '" data-slot="' + esc(s[0]) + '"><span class="cl-ck" aria-hidden="true"></span><span class="cb-sl">' +
        '<span class="cb-sk">' + esc(s[1]) + '</span>' + (v ? '<b class="cb-sv">' + esc(v.value) + '</b>' : '<span class="cb-sv cb-wait">Not answered yet</span>') +
        (v && v.quote ? '<q class="cb-quote">' + esc(v.quote) + '</q>' : '') +
        (v && (v.corrected || low) ? '<span class="cb-flag">' + [v.corrected ? 'Corrected' : '', low ? 'Not sure, confidence ' + Math.round(v.confidence * 100) + '%' : ''].filter(Boolean).join('. ') + '</span>' : '') +
        '<span class="sr-only">' + (v ? ' (answered)' : ' (not yet)') + '</span></span></li>';
    }).join('') + '</ul>' + cbDecisionHtml(b, post) + '</section>';
}
function cbDecisionHtml(b, post) {
  const q = (b && b.qual) || null;
  const o = post && post.outcome;
  if (o && (o.rule || o.reason)) {
    return '<p class="cb-dec"><b>' + esc(o.label) + '</b>' + (o.reason ? '<span>Reason: ' + esc(o.reason) + '</span>' : '') + '<span>' + esc(o.rule) + '</span></p>';
  }
  if (!q) return '<p class="cb-dec cb-quiet">Not decided yet.</p>';
  const head = q.status === 'qualified' ? 'Qualified' : q.status === 'not_qualified' ? 'Not qualified' : 'Not decided yet';
  return '<p class="cb-dec"><b>' + head + '</b>' + (q.reason && q.status === 'not_qualified' ? '<span>Reason: ' + esc(q.reason) + '</span>' : '') +
    (q.rule ? '<span>Rule: ' + esc(q.rule) + '</span>' : '') + '</p>';
}

/* ---------- reply times (RR-308) ---------- */
function cbLineExtra(c, l) {
  if (l.who !== 'agent') return '';
  return (l.cut ? '<span class="cb-cut">Cut off by the customer</span>' : '') +
    (l.latencyMs != null ? '<span class="cb-lat num" title="Time from the customer stopping to her first word' + (l.cached ? '; from the audio cache, left out of the average' : '') + '">' + cbMs(l.latencyMs) + (l.cached ? ', cached' : '') + '</span>' : '');
}
/* the average leaves out cached lines and the greeting (her lines before the customer first speaks) */
function cbAvgLatency(c) {
  if (!c) return null;
  let spoke = false; const ms = [];
  c.lines.forEach(l => {
    if (l.who === 'cust') spoke = true;
    else if (l.who === 'agent' && spoke && l.latencyMs != null && !l.cached) ms.push(l.latencyMs);
  });
  return ms.length ? { avg: Math.round(ms.reduce((a, x) => a + x, 0) / ms.length), n: ms.length } : null;
}
function cbAvgHtml(c) {
  const a = cbAvgLatency(c);
  return a ? '<span id="cbAvg">Average reply ' + cbMs(a.avg) + ' over ' + a.n + (a.n === 1 ? ' turn' : ' turns') + '</span>' : '';
}

/* ---------- after the call (RR-313 to RR-316) ---------- */
function cbPost(c) {
  if (c.cb && c.cb.post) return c.cb.post;
  const rec = (S.calls || []).find(r => r.id === c.id);
  return rec && rec.postCall ? rec.postCall : null;
}
function cbPostHtml(c) {
  if (!c || c.status !== 'ended') return '';
  const post = cbPost(c);
  if (!post) return '<section class="cb-post" aria-label="Post-call summary"><p class="cb-wait-s">Writing the summary. It appears here within 10 seconds of the call ending.</p></section>';
  const o = post.outcome || {}, sc = post.score, st = post.stats || {};
  const stat = (k, v) => '<div><dt>' + k + '</dt><dd class="fig">' + v + '</dd></div>';
  return '<section class="cb-post" aria-label="Post-call summary">' +
    (post.notice ? '<p class="cb-notice">' + esc(post.notice) + '</p>' : '') +
    '<ul class="cb-lines">' + (post.lines || []).map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
    '<div class="cb-out"><h3>Outcome</h3><p><b>' + esc(o.label || cbOutcomeLabel(o.code)) + '</b>' + (o.timeText ? '<span class="cb-ttq">' + esc(o.timeText) + '</span>' : '') + '</p>' +
      (o.reason ? '<p>Reason: ' + esc(o.reason) + '</p>' : '') + (o.rule ? '<p class="cb-rule">' + esc(o.rule) + '</p>' : '') + '</div>' +
    (sc ? '<div class="cb-final"><h3>Final score</h3><p class="cb-fs"><span class="fig">' + sc.score + '</span><span class="cb-fl">' + esc(sc.label) + ' lead</span></p>' +
      '<table class="cb-reasons"><caption class="sr-only">Reasons for the final score</caption><tbody>' + (sc.reasons || []).map(r => '<tr><td class="num">' + cbPts(r.points) + '</td><td>' + esc(r.reason) + '</td></tr>').join('') +
      '</tbody><tfoot><tr><td class="num">' + sc.score + '</td><td>Final score</td></tr></tfoot></table></div>' : '') +
    '<dl class="cb-stats" aria-label="Call figures">' +
      stat('Duration', cbSecs(st.durationSec)) + stat('Turns', st.turns != null ? st.turns : 0) +
      stat('Average reply', st.avgLatencyMs != null ? cbMs(st.avgLatencyMs) : 'Not measured') +
      stat('Slowest 5% from', st.p95LatencyMs != null ? cbMs(st.p95LatencyMs) : 'Not measured') +
      stat('Interruptions handled', st.interruptions != null ? st.interruptions : 0) +
    '</dl></section>';
}

/* ---------- replay with the transcript (RR-317) ---------- */
function cbReplay(audio) {
  const tr = $('#transcript'); if (!tr || !audio) return;
  tr.classList.add('cb-replay');
  tr.querySelectorAll('.line[data-at]').forEach(el => { el.tabIndex = 0; el.setAttribute('title', 'Play from here'); });
  const mark = () => {
    const t = audio.currentTime; let cur = null;
    tr.querySelectorAll('.line[data-at]').forEach(el => { if (Number(el.dataset.at) <= t + 0.05) cur = el; });
    tr.querySelectorAll('.cb-now').forEach(el => { if (el !== cur) { el.classList.remove('cb-now'); el.removeAttribute('aria-current'); } });
    if (cur && !cur.classList.contains('cb-now')) {
      cur.classList.add('cb-now'); cur.setAttribute('aria-current', 'true');
      const top = cur.offsetTop - tr.offsetTop;
      if (top < tr.scrollTop || top > tr.scrollTop + tr.clientHeight - cur.offsetHeight) tr.scrollTop = Math.max(0, top - 24);
    }
  };
  audio.addEventListener('timeupdate', mark);
  audio.addEventListener('seeked', mark);
}
function cbSeek(el) {
  if (typeof lcRecAudio === 'undefined' || !lcRecAudio || !el || el.dataset.at == null) return false;
  lcRecAudio.el.currentTime = Number(el.dataset.at);
  if (lcRecAudio.el.paused) { const p = lcRecAudio.el.play(); if (p && p.catch) p.catch(() => {}); }
  return true;
}
document.addEventListener('click', e => {
  const line = e.target.closest && e.target.closest('#transcript.cb-replay .line[data-at]');
  if (line) cbSeek(line);
});
document.addEventListener('keydown', e => {
  if (e.key !== 'Enter' && e.key !== ' ') return;
  const line = e.target.closest && e.target.closest('#transcript.cb-replay .line[data-at]');
  if (line && cbSeek(line)) e.preventDefault();
});

/* ---------- today's calls (RR-318) ---------- */
function cbToday() {
  return (S.calls || []).filter(r => r.today).sort((a, b) => (a.at < b.at ? 1 : -1));
}
function cbCallAvg(r) {
  const st = r.postCall && r.postCall.stats;
  if (st && st.avgLatencyMs != null) return st.avgLatencyMs;
  const ms = (r.log || []).filter(t => t.t === 'line' && t.who === 'agent' && typeof t.latencyMs === 'number').map(t => t.latencyMs);
  return ms.length ? Math.round(ms.reduce((a, x) => a + x, 0) / ms.length) : null;
}
function cbQualified(r) { const o = r.postCall && r.postCall.outcome; return !!(o && /^QUALIFIED/.test(o.code || '')); }
function cbTodayHtml() {
  const list = cbToday();
  if (!list.length) return '<section class="cb-today" aria-label="Today\'s calls"><h2>Today\'s calls</h2><p class="empty-note"><b>No calls yet today.</b> Start a call above and it is listed here with its outcome.</p></section>';
  const avgs = list.map(cbCallAvg).filter(x => x != null);
  const avg = avgs.length ? Math.round(avgs.reduce((a, x) => a + x, 0) / avgs.length) : null;
  const q = list.filter(cbQualified).length;
  return '<section class="cb-today" aria-label="Today\'s calls"><h2>Today\'s calls</h2>' +
    '<dl class="cb-figs"><div><dt>Calls</dt><dd class="fig">' + list.length + '</dd></div><div><dt>Qualified</dt><dd class="fig" id="cbQualified">' + q + '</dd></div>' +
      '<div><dt>Average reply</dt><dd class="fig" id="cbTodayAvg">' + (avg != null ? cbMs(avg) : '–') + '</dd><dd class="cb-sub">' + (avg != null ? 'Mean of ' + avgs.length + (avgs.length === 1 ? ' call' : ' calls') + ' with reply times' : 'No reply times measured') + '</dd></div></dl>' +
    '<table class="cb-tt"><thead><tr><th scope="col">Time</th><th scope="col">Customer</th><th scope="col">Outcome</th><th scope="col" class="num">Length</th><th scope="col" class="num">Average reply</th></tr></thead><tbody>' +
    list.map(r => {
      const o = r.postCall && r.postCall.outcome && /^[A-Z_]+$/.test(r.postCall.outcome.code || '') ? r.postCall.outcome : null;
      const a = cbCallAvg(r);
      return '<tr><td class="num">' + esc(r.clock || '') + '</td><td>' + esc(r.name) + '</td><td>' + (o ? '<span class="pill ' + (cbQualified(r) ? 'p-hot' : 'p-neutral') + '">' + esc(o.label) + '</span>' : (OUTCOMES[r.outcome] ? outcomeMark(r.outcome) : esc(r.outcome))) + '</td>' +
        '<td class="num">' + esc(r.dur || '') + '</td><td class="num">' + (a != null ? cbMs(a) : '–') + '</td></tr>';
    }).join('') + '</tbody></table></section>';
}
