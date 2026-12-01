// End-to-end demo of a browser call, with nothing faked in the page: the real app (DEMO, VOICE_MODE=native,
// CARRIER=livekit browser mode, SPEECH=offline), the real LiveKit dev server, Chrome with a fake microphone that
// sends silence. A desk person starts a call to an English-speaking customer and plays the customer by typing,
// following what Ria asks, until the call ends; a second call is hung up part way.
// Optional tool: Playwright is not a dependency of the repository. Once: `npm i --no-save playwright` and
// `npx playwright install chromium`.
// Usage: start the LiveKit dev server and the demo (docs/LIVEKIT.md) with the product's output saved to a file, then
//   BASE=http://localhost:8080 SERVER_LOG=./data/demo-server.log node tools/livekit/browser-demo-e2e.mjs
// It writes screenshots and result.json to E2E_OUT (default ./data/e2e). Calling hours apply (9 AM to 9 PM India
// time). Each run calls two sample customers; after many runs reset the demo data (stop the server, delete data/demo).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const { chromium } = await import('playwright');

const BASE = process.env.BASE || 'http://localhost:8080';
const DIR = resolve(process.env.E2E_OUT || './data/e2e');
const SHOTS = DIR + '/shots';
const LOG = process.env.SERVER_LOG ? resolve(process.env.SERVER_LOG) : '';
if (!LOG || !existsSync(LOG)) {
  console.error('Set SERVER_LOG to the file the product writes its output to (some checks read it), for example:\n' +
    '  npx tsx --env-file=.env deploy/demo.ts > data/demo-server.log 2>&1   (PowerShell: ... *> data\\demo-server.log)');
  process.exit(2);
}
const USER = { email: 'deepa@demo.invalid', pass: 'DemoPass12345' };
mkdirSync(SHOTS, { recursive: true });

const result = { at: new Date().toISOString(), base: BASE, user: USER.email, checks: {}, timings: {}, calls: [], shots: [], notes: [] };
const check = (name, pass, detail) => { result.checks[name] = { pass: !!pass, detail }; console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail ? ': ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); };
const note = (m) => { result.notes.push(m); console.log('note: ' + m); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* the fake microphone sends silence, so the server hears only what is typed */
function silenceWav(path, sec = 30, rate = 16000) {
  const n = sec * rate, b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVE', 8); b.write('fmt ', 12); b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  writeFileSync(path, b);
}
silenceWav(DIR + '/silence.wav');

/* the server's clock is moved for this verification (shift.mjs); the page must agree on calling hours */
const shiftMin = [...readFileSync(LOG, 'utf8').matchAll(/server clock moved by (-?\d+) min/g)].map((m) => Number(m[1])).pop() ?? 0;
const logStart = readFileSync(LOG, 'utf8').length;

/* what the customer answers to each question Ria asks (keys of her lines in the English pack) */
const ANSWER = {
  open2: { text: 'Yes, speaking.' },
  robot: { text: 'Yes, speaking.' },
  confirmed: { text: 'Yes, go ahead.' },
  confirmedCallback: { text: 'Yes, go ahead.' },
  offer2: { quick: 'Yes, please renew it' },
  offer2Ask: { quick: 'Yes, please renew it' },
  renew2: { text: 'WhatsApp is fine.' },
  cardStop: { text: 'WhatsApp is fine.' },
};
const AGAIN = new Set(['unclear1', 'silence1']);

const browser = await chromium.launch({
  executablePath: '/usr/bin/google-chrome',
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + DIR + '/silence.wav'],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
await ctx.clock.install({ time: Date.now() + shiftMin * 60_000 });
const page = await ctx.newPage();
const consoleMsgs = [], badResponses = [];
const evLog = []; const T0 = Date.now();
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { consoleMsgs.push(m.type() + ': ' + m.text()); evLog.push([Date.now() - T0, 'console ' + m.text().slice(0, 70)]); } });
await page.exposeFunction('e2eEv', (what) => evLog.push([Date.now() - T0, what]));
page.on('pageerror', (e) => consoleMsgs.push('pageerror: ' + e.message));
page.on('response', (r) => { if (r.status() >= 400) badResponses.push(r.status() + ' ' + r.url().replace(BASE, '')); });
let shotN = 0;
const shot = async (name) => { if (/summary/.test(name)) await page.evaluate(() => { window.scrollTo(0, 0); const v = document.querySelector('#view-call'); if (v) v.scrollIntoView(); }); const p = SHOTS + '/' + String(++shotN).padStart(2, '0') + '-' + name + '.png'; await page.screenshot({ path: p }); result.shots.push(p); };

try {
  /* ---- sign in, Renewals due ---- */
  await page.goto(BASE + '/');
  await ctx.clock.resume();
  await page.fill('#siEmail', USER.email); await page.fill('#siPass', USER.pass); await page.click('#siGo');
  await page.waitForSelector('#userBox .lv-who', { timeout: 20000 });
  await page.evaluate(() => showTab('renewals'));
  await page.waitForTimeout(500);
  await shot('renewals-due');
  await page.waitForFunction(() => LK.settings !== undefined, null, { timeout: 10000 });
  const settings = await page.evaluate(() => LK.settings);
  check('server runs browser calls with offline speech', settings && settings.livekit.mode === 'browser' && settings.speech === 'offline', settings);

  // customers who prefer English first; every call is made in English (the only approved script here)
  const english = await page.evaluate(() => S.policies.filter((p) => !noCallWord(p) && !liveCallOn(p.no)).sort((a, b) => (a.lang === 'en' ? 0 : 1) - (b.lang === 'en' ? 0 : 1) || daysLeft(a) - daysLeft(b)).map((p) => ({ no: p.no, name: p.name, lang: p.lang })));
  if (english.length < 2) throw new Error('fewer than two customers can be called: ' + JSON.stringify(english));
  note('customers that can be called (preferred language): ' + english.map((p) => p.name + ' (' + p.lang + ')').join(', '));

  /* ---- one call: start it, follow Ria, answer by typing ---- */
  async function runCall(customer, o) {
    const call = { customer: customer.name, policyNo: customer.no, states: [], answers: [], lines: [] };
    result.calls.push(call);
    await page.evaluate(() => showTab('call'));
    await page.selectOption('#cPick', customer.no);
    await page.waitForSelector('#lkStart');
    const langOn = await page.getAttribute('[data-lang="en"]', 'aria-pressed');
    if (langOn !== 'true') await page.click('[data-lang="en"]');
    const label = await page.textContent('#lkStart');
    await shot(o.tag + '-call-stage');
    if (await page.isDisabled('#lkStart')) throw new Error('start button disabled: ' + await page.evaluate(() => (document.querySelector('.lv-block') || {}).textContent));

    // timings are taken from the page's clock (the page runs on the server's shifted clock)
    const pnow = () => page.evaluate(() => Date.now());
    const t0 = await pnow();
    await page.click('#lkStart');
    await page.waitForSelector('#lkState', { timeout: 15000 });
    call.callId = await page.evaluate(() => LK.s.callId);
    // state changes and Ria's audio level, measured in the page from the <audio> element's own stream
    await page.evaluate(() => {
      window.e2e = { states: [{ t: Date.now(), s: document.querySelector('#lkState').dataset.state }], levels: [], probe: null };
      new MutationObserver(() => { const el = document.querySelector('#lkState'); if (el) window.e2e.states.push({ t: Date.now(), s: el.dataset.state }); })
        .observe(document.querySelector('#lkBar'), { attributes: true, subtree: true, attributeFilter: ['data-state'] });
      const poll = setInterval(() => {
        const a = document.querySelector('#lkAudio');
        if (!window.e2e.probe && a && a.srcObject && LK.ctx) {
          const src = LK.ctx.createMediaStreamSource(a.srcObject); const an = LK.ctx.createAnalyser(); an.fftSize = 1024; src.connect(an);
          window.e2e.probe = { an, buf: new Float32Array(an.fftSize), ctxState: LK.ctx.state, paused: a.paused };
        }
        const p = window.e2e.probe; if (!p) return;
        p.an.getFloatTimeDomainData(p.buf);
        let sum = 0; for (let i = 0; i < p.buf.length; i++) sum += p.buf[i] * p.buf[i];
        window.e2e.levels.push([Date.now(), Math.sqrt(sum / p.buf.length)]);
        if (LK.s && LK.s.ended) clearInterval(poll);
      }, 50);
    });
    await page.evaluate(() => {
      if (window.e2eHooked) return; window.e2eHooked = true; window.e2eLines = [];
      const base = liveCallEvent;
      liveCallEvent = function (e) { if (e && e.event === 'line') window.e2eLines.push({ id: e.callId, t: Date.now(), key: e.data && e.data.key }); return base.apply(this, arguments); };
    });
    await page.waitForFunction(() => LK.s && LK.s.room, null, { timeout: 20000 });
    await page.evaluate(() => {
      const r = LK.s.room;
      r.on('participantDisconnected', (p) => window.e2eEv('participantDisconnected ' + p.identity));
      r.on('disconnected', (why) => window.e2eEv('disconnected reason=' + why));
      const base = liveCallEvent; liveCallEvent = function (e) { if (e && e.event === 'ended') window.e2eEv('server event ended'); return base.apply(this, arguments); };
    });
    await shot(o.tag + '-connecting');

    const view = () => page.evaluate((id) => {
      const c = LC.calls[id] || { lines: [], status: 'missing' };
      return { status: c.status, outcome: c.outcome, lines: c.lines.map((l) => ({ who: l.who, key: l.key || '', text: l.text })),
        lk: (document.querySelector('#lkState') || {}).dataset?.state, play: !!(document.querySelector('#lkPlay') && !document.querySelector('#lkPlay').hidden),
        loud: window.e2e.levels.length ? window.e2e.levels[window.e2e.levels.length - 1][1] : 0, now: Date.now() };
    }, call.callId);

    let answered = -1, lastAnswer = null, firstAudioShot = false, deadline = Date.now() + (o.maxMs || 240000), quietSince = 0, hungUp = false;
    for (;;) {
      if (Date.now() > deadline) throw new Error('the call did not end within ' + (o.maxMs || 240000) / 1000 + ' s');
      const v = await view();
      if (v.play) { note('the browser held back the sound; pressing Play'); await page.click('#lkPlay'); }
      if (v.status === 'ended') break;
      if (!firstAudioShot && v.lk === 'speaking') { firstAudioShot = true; await shot(o.tag + '-ria-speaking'); }
      quietSince = v.loud > 0.01 ? 0 : (quietSince || Date.now());
      v.tPage = v.now;
      const agent = v.lines.map((l, i) => ({ ...l, i })).filter((l) => l.who === 'agent');
      const last = agent[agent.length - 1];
      if (o.hangUpAfter && last && last.key === o.hangUpAfter && !hungUp && quietSince && Date.now() - quietSince > 300) {
        await shot(o.tag + '-before-hang-up');
        call.hangUpAt = v.now - t0;
        await page.click('#lkHangup'); hungUp = true;
        note(o.tag + ': hung up after Ria said ' + JSON.stringify(last.text));
      }
      // answer once Ria has finished her question (her audio quiet for 600 ms) and nothing was answered to it yet
      if (!hungUp && last && last.i > answered && (ANSWER[last.key] || AGAIN.has(last.key)) && quietSince && Date.now() - quietSince > 600 && v.lk === 'listening') {
        // "Sorry, could you say that again?" / "Are you still there?": the answer to the question before it, again
        const a = ANSWER[last.key] || lastAnswer;
        if (a) {
          const sentAt = await pnow();
          if (a.quick) await page.click('.lk-q[data-lkq="' + a.quick + '"]');
          else { await page.fill('#lkText', a.text); await page.click('#lkSend'); }
          call.answers.push({ to: last.key, ria: last.text, said: a.text || a.quick, t: sentAt - t0, sentAt, linesBefore: v.lines.length });
          answered = last.i; lastAnswer = a;
          if (call.answers.length === 2) await shot(o.tag + '-mid-call');
        }
      }
      await sleep(100);
    }
    call.notMade = await page.evaluate((id) => (LC.calls[id] && LC.calls[id].notMade) || null, call.callId);
    if (call.notMade) { await shot(o.tag + '-not-made'); throw new Error('the server did not make the call: ' + call.notMade); }
    const e2e = await page.evaluate(() => ({ states: window.e2e.states, levels: window.e2e.levels, probe: window.e2e.probe && { ctxState: window.e2e.probe.ctxState, paused: window.e2e.probe.paused } }));
    call.lines = (await view()).lines;
    call.states = e2e.states.map((x) => ({ t: x.t - t0, s: x.s })).filter((x, i, a) => i === 0 || a[i - 1].s !== x.s);
    const loud = e2e.levels.filter(([, l]) => l > 0.01);
    call.audio = { samples: e2e.levels.length, loudSamples: loud.length, peak: Math.max(0, ...e2e.levels.map(([, l]) => l)), firstLoudMs: loud.length ? loud[0][0] - t0 : null, probe: e2e.probe };
    // typed answer -> the next time Ria's audio starts
    for (const a of call.answers) {
      // Ria's audio after the answer: the first loud sample after at least 300 ms of quiet following the send
      let quiet = 0, hit = null;
      for (const [t, l] of e2e.levels) { if (t <= a.sentAt) continue; if (l <= 0.01) quiet = quiet || t; else if (quiet && t - quiet >= 300) { hit = t; break; } else quiet = 0; }
      a.replyAudioMs = hit ? hit - a.sentAt : null;
      delete a.sentAt; delete a.linesBefore;
    }
    // typed answer -> the next line of Ria's on screen
    const lineTimes = await page.evaluate((id) => (window.e2eLines || []).filter((x) => x.id === id), call.callId);
    for (const a of call.answers) { const nl = lineTimes.find((x) => x.t > a.t + t0); a.replyLineMs = nl ? nl.t - (a.t + t0) : null; }
    call.label = label; call.durationMs = (await pnow()) - t0;
    return call;
  }

  /* ---- call 1: all the way to a renewal ---- */
  const c1 = await runCall(english[0], { tag: 'call1' });
  check('a) start button wording', c1.label === 'Start AI call in this browser', c1.label);
  const seq = c1.states.map((x) => x.s);
  check('a) room joined: connecting, then listening/speaking', seq[0] === 'connecting' && seq.includes('listening') && seq.includes('speaking'), seq.join(' > '));
  check('b) Ria\'s audio arrives and is not silent', c1.audio.loudSamples > 20 && c1.audio.peak > 0.02, c1.audio);
  const firstAgent = c1.lines.find((l) => l.who === 'agent');
  check('c) first line is the AI disclosure', firstAgent && firstAgent.key === 'open1' && /AI assistant/.test(firstAgent.text), firstAgent && firstAgent.text);
  // the summary is drawn once the server has saved the result
  await page.waitForFunction((id) => (S.calls || []).some((r) => r.id === id), c1.callId, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(500);
  const sum1 = await page.evaluate((id) => ({ ui: (document.querySelector('#sumBox .cl-sum-out') || {}).textContent || '', rec: (S.calls || []).find((r) => r.id === id) || null }), c1.callId);
  c1.outcome = sum1.rec && sum1.rec.outcome; c1.summaryShown = sum1.ui;
  await shot('call1-ended-summary');
  const log1 = readFileSync(LOG, 'utf8').slice(logStart).split('\n');
  // the server log has no line naming the outcome; a renewal agreed is seen by the payment-link message it sends
  const inLog1 = log1.filter((l) => l.includes('"policyNo":"' + c1.policyNo + '"') && /"template":"payment"/.test(l));
  const outcomeLines = log1.filter((l) => l.includes(c1.callId) && /renewal_agreed/.test(l));
  if (!outcomeLines.length) note('the server log has no line naming the outcome of ' + c1.callId + ' (only room open/answered/closed); the payment-link message is the trace');
  // Ria's Activity entry for the call ("Called <name> in English, 0:52. Renewal agreed.") names the policy, not the call id
  await page.waitForFunction((no) => (S.audit || []).some((a) => a.policyNo === no && a.who === 'Ria'), c1.policyNo, { timeout: 15000 }).catch(() => {});
  const act1 = await page.evaluate((no) => (S.audit || []).filter((a) => a.policyNo === no).slice(0, 3).map((a) => a.who + ': ' + a.text), c1.policyNo);
  c1.activity = act1;
  check('d) outcome Renewal agreed, on screen and recorded', sum1.ui === 'Renewal agreed' && c1.outcome === 'renewal_agreed', { ui: sum1.ui, record: c1.outcome, summary: sum1.rec && sum1.rec.summary });
  check('d) server side: payment link message in the server log, and the Activity entry', inLog1.length > 0 && act1.some((t) => /^Ria: Called .*Renewal agreed/.test(t)),
    { log: inLog1.length ? JSON.parse(inLog1[0]).msg || inLog1[0].slice(0, 200) : 'none', logTemplate: inLog1.length ? 'payment' : null, activity: act1 });
  result.timings.startToFirstRiaAudioMs = c1.audio.firstLoudMs;
  result.timings.startToJoinedMs = (c1.states.find((x) => x.s !== 'connecting') || {}).t ?? null;
  result.timings.typedAnswerToRiaAudioMs = c1.answers.map((a) => ({ to: a.to, ms: a.replyAudioMs }));
  result.timings.call1DurationMs = c1.durationMs;

  /* ---- call 2: hang up part way ---- */
  await page.evaluate(() => { LC.sel = null; });
  const c2 = await runCall(english[1], { tag: 'call2', hangUpAfter: 'confirmed', maxMs: 90000 });
  await page.waitForFunction((id) => (S.calls || []).some((r) => r.id === id), c2.callId, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(500);
  const sum2 = await page.evaluate((id) => {
    const rec = (S.calls || []).find((r) => r.id === id) || null;
    return { ui: (document.querySelector('#sumBox .cl-sum-out') || {}).textContent || '', state: (document.querySelector('#lkState') || {}).textContent, rec: rec && { outcome: rec.outcome, summary: rec.summary, log: (rec.log || []).map((x) => x.text) } };
  }, c2.callId);
  c2.outcome = sum2.rec && sum2.rec.outcome; c2.summaryShown = sum2.ui;
  await shot('call2-ended-summary');
  const hungNote = sum2.rec && sum2.rec.log.some((t) => /Customer hung up/.test(t));
  check('hang up mid-call recorded as the customer hanging up', sum2.state === 'Call ended' && c2.outcome === 'call_failed' && hungNote, sum2);
  const log2 = readFileSync(LOG, 'utf8').slice(logStart).split('\n').filter((l) => l.includes(c2.callId));
  check('hang up seen by the server (customer left the LiveKit call)', log2.some((l) => /customer left the LiveKit call/.test(l)), log2.filter((l) => /customer left/.test(l)).map((l) => l.slice(0, 200)));
  c2.serverLog = log2.map((l) => { try { const j = JSON.parse(l); return j.msg + (j.reason ? ' (' + JSON.stringify(j.reason) + ')' : ''); } catch { return l.slice(0, 160); } }).slice(-8);

  /* ---- e) console ---- */
  const known = (m) => /^warning: [^{]*\{room: /.test(m) || /Failed to load resource/.test(m);
  const unexpectedResponses = badResponses.filter((r) => !/^404 \/api\/voice\/livekit\/join\?/.test(r) && !/^401 \/api\/me$/.test(r));
  const unknown = consoleMsgs.filter((m) => !known(m));
  result.console = { all: consoleMsgs, failedRequests: badResponses };
  check('e) no console errors or warnings (other than LiveKit\'s own warnings)', unknown.length === 0, { unknown, livekitWarnings: consoleMsgs.filter((m) => /\{room: /.test(m)) });
  check('e) no failed request other than the join polls (404 until the room is ready)', unexpectedResponses.length === 0, { unexpectedResponses, joinPolls404: badResponses.filter((r) => /livekit\/join/.test(r)).length });

  /* ---- f) server log: no tokens, no phone numbers ---- */
  const logAll = readFileSync(LOG, 'utf8');
  const tokens = logAll.match(/eyJ[A-Za-z0-9_-]{10,}/g) || [];
  // 10+ digit runs that stand alone: not part of a request id (hex with dashes), a decimal, or a log timestamp ("time":1796…)
  const longRuns = [...logAll.matchAll(/(?<![\w.\-])\d{10,}(?![\w\-.])/g)].filter((m) => !/"time":$/.test(logAll.slice(m.index - 7, m.index)))
    .map((m) => logAll.slice(Math.max(0, m.index - 40), m.index + m[0].length + 10));
  const phones = [...logAll.matchAll(/(?<![\w.])(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?!\d)/g)].map((m) => m[0]);
  check('f) server log holds no token and no phone number', tokens.length === 0 && longRuns.length === 0 && phones.length === 0, { tokens: tokens.length, digitRuns: longRuns.slice(0, 5), phones: phones.slice(0, 5) });
} catch (err) {
  check('run finished', false, String(err && err.stack || err).slice(0, 1500));
  try { await shot('error'); } catch { /* page gone */ }
} finally {
  await browser.close();
  result.events = evLog;
  result.pass = Object.values(result.checks).every((c) => c.pass);
  writeFileSync(DIR + '/result.json', JSON.stringify(result, null, 2));
  console.log((result.pass ? 'ALL PASSED' : 'SOME CHECKS FAILED') + ' -> ' + DIR + '/result.json');
  process.exitCode = result.pass ? 0 : 1;
}
