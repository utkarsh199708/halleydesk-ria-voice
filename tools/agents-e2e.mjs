// End-to-end check of the agent builder, API connections and builder test calls, in a real browser against a running
// demo server (DEMO=true, VOICE_MODE=native, CARRIER=livekit browser mode, SPEECH=offline) and a LiveKit dev server.
// Nothing in the page is faked: Chrome runs with a fake microphone that sends silence, and the customer's answers
// are typed, as on the Live call screen.
//
// Optional tool: Playwright is not a dependency of the repository. Once: `npm i --no-save playwright` and
// `npx playwright install chromium` (or point NODE_PATH at an existing install).
// Usage: start the LiveKit dev server and the demo with its output saved to a file, then
//   BASE=http://localhost:8080 SERVER_LOG=./data/demo-server.log node tools/agents-e2e.mjs
// Settings (environment):
//   BASE            the demo server (default http://localhost:8080)
//   SERVER_LOG      the file the server writes its output to: the administrator's one-time password is read from it
//   ADMIN_PASSWORD  the administrator's password, when it is no longer the one in the log
//   ADMIN_EMAIL     default admin@demo.invalid
//   STEPS           which steps to run, for example 1,2,3 (default all: 1 to 8)
//   E2E_OUT         where screenshots and result.json go (default ./data/e2e-agents)
// The first sign-in as administrator asks for a new password: the script chooses one and keeps it in
// E2E_OUT/admin-password.txt for later runs (a local test file; delete it with the demo data).
// Calls use sample customers who have not been called yet; after a few runs reset the demo data (stop the server,
// delete its data folder). Run it at any time of day: demo calls taken in the browser ignore the calling hours.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);
let pw;
try { pw = await import('playwright'); } catch { pw = require('/opt/npm-tools/node_modules/playwright'); }
const { chromium } = pw;

const BASE = (process.env.BASE || 'http://localhost:8080').replace(/\/$/, '');
const DIR = resolve(process.env.E2E_OUT || './data/e2e-agents');
const SHOTS = DIR + '/shots';
const LOG = process.env.SERVER_LOG ? resolve(process.env.SERVER_LOG) : '';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@demo.invalid';
const DESK = { email: 'deepa@demo.invalid', pass: process.env.DESK_PASSWORD || 'DemoPass12345' };
const STEPS = new Set((process.env.STEPS || '1,2,3,4,5,6,7,8').split(',').map((s) => Number(s.trim())).filter(Boolean));
rmSync(SHOTS, { recursive: true, force: true });
mkdirSync(SHOTS, { recursive: true });

const result = { at: new Date().toISOString(), base: BASE, steps: {}, checks: [], shots: [], notes: [], console: {} };
let STEP = 0;
function check(name, pass, detail) {
  const c = { step: STEP, name, pass: !!pass };
  if (detail !== undefined) c.detail = detail;
  result.checks.push(c);
  const s = result.steps[STEP] || (result.steps[STEP] = { pass: true, checks: 0, failed: [] });
  s.checks++; if (!pass) { s.pass = false; s.failed.push(name); }
  console.log((pass ? 'PASS ' : 'FAIL ') + '[' + STEP + '] ' + name + (detail !== undefined && !pass ? ': ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)).slice(0, 600) : ''));
  return !!pass;
}
const note = (m) => { result.notes.push('[' + STEP + '] ' + m); console.log('note [' + STEP + ']: ' + m); };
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

/* ---------- the administrator's password ---------- */
const PWFILE = DIR + '/admin-password.txt';
function adminPasswords() {
  const out = [];
  if (process.env.ADMIN_PASSWORD) out.push(process.env.ADMIN_PASSWORD);
  if (existsSync(PWFILE)) out.push(readFileSync(PWFILE, 'utf8').trim());
  if (LOG && existsSync(LOG)) {
    const m = [...readFileSync(LOG, 'utf8').matchAll(/Password, shown only this once: (\S+) \./g)].map((x) => x[1]).pop();
    if (m) out.push(m);
  }
  return [...new Set(out.filter(Boolean))];
}

const browser = await chromium.launch({
  args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + DIR + '/silence.wav', '--autoplay-policy=no-user-gesture-required'],
});
let shotN = 0;
async function shot(page, name, o) {
  const p = SHOTS + '/' + String(++shotN).padStart(2, '0') + '-' + name + '.png';
  /* the rail and the builder header stay in place while the page scrolls, so a "full page" picture is taken with a
     window as tall as the page instead */
  const vp = page.viewportSize();
  if (o && o.full) {
    const h = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, document.body.scrollHeight));
    if (h > vp.height) { await page.setViewportSize({ width: vp.width, height: Math.min(h, 6000) }); await page.waitForTimeout(150); }
  }
  await page.screenshot({ path: p });
  if (o && o.full) await page.setViewportSize(vp);
  result.shots.push(p);
  return p;
}
/** a page with its console errors, page errors and failed requests collected */
async function newPage(who, viewport) {
  const ctx = await browser.newContext({ viewport: viewport || { width: 1440, height: 900 }, deviceScaleFactor: 1, permissions: ['microphone'] });
  const page = await ctx.newPage();
  const log = { errors: [], failed: [] };
  result.console[who] = log;
  page.on('console', (m) => { if (m.type() === 'error') log.errors.push(m.text()); });
  page.on('pageerror', (e) => log.errors.push('pageerror: ' + e.message));
  page.on('response', (r) => { if (r.status() >= 400) log.failed.push(r.status() + ' ' + r.url().replace(BASE, '')); });
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  return { ctx, page, log };
}
/* failures that are expected: the first /api/me before sign-in, LiveKit's join polls before the room is ready,
   and requests a check makes on purpose (refusals) */
function unexpected(log, allow) {
  const ok = (m) => /^401 \/api\/me$/.test(m) || /\/api\/voice\/livekit\/join\?/.test(m) || /Failed to load resource/.test(m) || (allow || []).some((re) => re.test(m));
  return { errors: log.errors.filter((m) => !ok(m)), failed: log.failed.filter((m) => !ok(m)) };
}

async function signIn(page, who) {
  await page.goto(BASE + '/');
  await page.waitForSelector('#siEmail', { timeout: 20000 });
  if (who === 'desk') {
    await page.fill('#siEmail', DESK.email); await page.fill('#siPass', DESK.pass); await page.click('#siGo');
  } else {
    const tries = adminPasswords();
    if (!tries.length) throw new Error('No administrator password: set ADMIN_PASSWORD or SERVER_LOG');
    let done = false;
    for (const pass of tries) {
      await page.fill('#siEmail', ADMIN_EMAIL); await page.fill('#siPass', pass); await page.click('#siGo');
      const r = await Promise.race([
        page.waitForSelector('#userBox .lv-who', { timeout: 20000 }).then(() => 'in'),
        page.waitForSelector('#siPwForm', { timeout: 20000 }).then(() => 'pw'),
        page.waitForSelector('#siForm .lv-err', { timeout: 20000 }).then(() => 'bad'),
      ]).catch(() => 'timeout');
      if (r === 'bad') continue;
      if (r === 'pw') {
        const next = 'E2e-admin-' + Math.random().toString(36).slice(2, 12);
        await page.fill('#siCur', pass); await page.fill('#siNew', next); await page.fill('#siNew2', next); await page.click('#siPwGo');
        await page.waitForSelector('#userBox .lv-who', { timeout: 20000 });
        writeFileSync(PWFILE, next + '\n');
        note('administrator password changed on first sign-in; kept in ' + PWFILE);
      }
      done = r === 'in' || r === 'pw'; break;
    }
    if (!done) throw new Error('The administrator could not sign in with any known password');
  }
  await page.waitForSelector('#userBox .lv-who', { timeout: 20000 });
  await page.waitForFunction(() => typeof LK !== 'undefined' && LK.settings !== undefined && S && S.agents, null, { timeout: 15000 });
}
const tab = async (page, t) => { await page.click('#tab-' + t); await page.waitForTimeout(400); };
/** the agents list (closing the builder when it is open), then one agent in the builder */
async function agentsList(page) { await tab(page, 'agents'); if (await page.$('#abBack')) { await page.click('#abBack'); } await page.waitForSelector('.ab-table'); }
async function openAgent(page, id) { await agentsList(page); await page.click('[data-abopen="' + id + '"]'); await page.waitForSelector('#abName'); }
const st = (page) => page.evaluate(() => ({ agents: S.agents, integrations: S.integrations }));
/** the agent's draft as the server holds it */
async function serverAgent(page, id) { return page.evaluate(async (id) => { await liveRefresh(); return (S.agents || []).find((a) => a.id === id); }, id); }
/** wait until the builder has saved every edit */
async function saved(page) {
  await page.waitForFunction(() => Object.values(AB.works).every((w) => !w.saving && !Object.keys(w.pending).length && !Object.keys(w.inflight).length), null, { timeout: 15000 });
  await page.evaluate(async () => { await liveRefresh(); abRender(); });
}
async function section(page, key) { await page.click('[data-absec="' + key + '"]'); await page.waitForSelector('#abBody[data-absection="' + key + '"]'); }
async function noOverflow(page) {
  return page.evaluate(() => {
    const w = document.documentElement.clientWidth;
    const wide = [...document.querySelectorAll('#app *')].filter((el) => {
      if (!el.offsetParent && getComputedStyle(el).position !== 'fixed') return false;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.right <= w + 1) return false;
      /* inside a box that scrolls sideways on purpose (tables, the tab strip) */
      for (let p = el.parentElement; p; p = p.parentElement) { const s = getComputedStyle(p); if ((s.overflowX === 'auto' || s.overflowX === 'scroll' || s.overflowX === 'hidden') && p.getBoundingClientRect().right <= w + 1) return false; }
      return true;
    }).slice(0, 5).map((el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.className && typeof el.className === 'string' ? '.' + el.className.split(' ').join('.') : '') + ' right=' + Math.round(el.getBoundingClientRect().right));
    return { pageScroll: document.documentElement.scrollWidth - w, wide };
  });
}

/* ---------- a browser call, answered by typing (the same approach as tools/livekit/browser-demo-e2e.mjs) ---------- */
const ANSWER = {
  open2: { text: 'Yes, speaking.' }, robot: { text: 'Yes, speaking.' },
  confirmed: { text: 'Yes, go ahead.' }, confirmedCallback: { text: 'Yes, go ahead.' },
  offer2: { quick: 'Yes, please renew it' }, offer2Ask: { quick: 'Yes, please renew it' }, offer2Premium: { quick: 'Yes, please renew it' }, offer2Ncb: { quick: 'Yes, please renew it' },
  renew2: { text: 'WhatsApp is fine.' }, cardStop: { text: 'WhatsApp is fine.' },
};
const AGAIN = new Set(['unclear1', 'silence1']);
async function followCall(page, o) {
  await page.waitForFunction(() => LK.s && LK.s.callId, null, { timeout: 20000 });
  const callId = await page.evaluate(() => LK.s.callId);
  let answered = -1, lastAnswer = null; const deadline = Date.now() + (o.maxMs || 180000); const answers = [];
  for (;;) {
    if (Date.now() > deadline) throw new Error('the call did not end within ' + (o.maxMs || 180000) / 1000 + ' s');
    const v = await page.evaluate((id) => {
      const c = LC.calls[id] || { lines: [], status: 'missing' };
      return { status: c.status, notMade: c.notMade || null, lines: c.lines.map((l) => ({ who: l.who, key: l.key || '', text: l.text })),
        lk: (document.querySelector('#lkState') || {}).dataset?.state, play: !!(document.querySelector('#lkPlay') && !document.querySelector('#lkPlay').hidden),
        speaking: !!(LK.s && LK.s.speaking) };
    }, callId);
    if (v.play) await page.click('#lkPlay').catch(() => {});
    if (v.status === 'ended') return { callId, answers, lines: v.lines, notMade: v.notMade };
    const agent = v.lines.map((l, i) => ({ ...l, i })).filter((l) => l.who === 'agent');
    const last = agent[agent.length - 1];
    if (o.hangUpAfter && last && last.key === o.hangUpAfter) { await page.click('#lkHangup'); o.hangUpAfter = null; }
    if (last && last.i > answered && (ANSWER[last.key] || AGAIN.has(last.key)) && v.lk === 'listening') {
      await sleep(700);
      const a = ANSWER[last.key] || lastAnswer;
      if (a) {
        if (a.quick && await page.$('.lk-q[data-lkq="' + a.quick + '"]')) await page.click('.lk-q[data-lkq="' + a.quick + '"]');
        else { await page.fill('#lkText', a.text || a.quick); await page.click('#lkSend'); }
        answers.push({ to: last.key, said: a.text || a.quick }); answered = last.i; lastAnswer = a;
        if (answers.length === 2 && o.midShot) await shot(page, o.midShot);
      }
    }
    await sleep(150);
  }
}
/** customers who can be called and were not called yet, English speakers first */
async function freshCustomers(page) {
  return page.evaluate(() => {
    const called = new Set((S.calls || []).map((c) => c.policyNo));
    Object.values(LC.calls || {}).forEach((c) => called.add(c.policyNo));
    return S.policies.filter((p) => !noCallWord(p) && !called.has(p.no)).sort((a, b) => (a.lang === 'en' ? 0 : 1) - (b.lang === 'en' ? 0 : 1) || daysLeft(a) - daysLeft(b)).map((p) => ({ no: p.no, name: p.name, lang: p.lang }));
  });
}

const stamp = new Date().toISOString().slice(11, 19).replace(/:/g, '');
const NEW_NAME = 'E2E support ' + stamp;
let admin = null, newId = null;

async function step(n, title, fn) {
  if (!STEPS.has(n)) return;
  STEP = n; result.steps[n] = { title, pass: true, checks: 0, failed: [] };
  console.log('\n== ' + n + '. ' + title);
  try { await fn(); } catch (e) {
    check('step ran to the end', false, String(e && e.stack || e).slice(0, 1200));
    for (const p of [admin && admin.page].filter(Boolean)) { try { await shot(p, 'step' + n + '-error'); } catch { /* page gone */ } }
  }
}

try {
  admin = await newPage('admin');
  const page = admin.page;
  await signIn(page, 'admin');

  /* ======================= 1. The list of agents ======================= */
  await step(1, 'Voice agents list (administrator)', async () => {
    check('the left menu shows Voice agents and API connections', await page.isVisible('#tab-agents') && await page.isVisible('#tab-integrations'));
    await tab(page, 'agents');
    await page.waitForSelector('.ab-table');
    const rows = await page.$$eval('.ab-table tbody tr', (trs) => trs.map((tr) => ({ name: tr.querySelector('.ab-name').textContent, status: tr.children[1].textContent, langs: tr.children[2].textContent, tags: [...tr.querySelectorAll('.ab-tag')].map((t) => t.textContent) })));
    const mr = rows.find((r) => r.name === 'Motor renewals'), cs = rows.find((r) => r.name === 'Customer support');
    check('"Motor renewals" listed as Live v1, English and Tamil, scripted, default for renewals', mr && /Live v1/.test(mr.status) && /English/.test(mr.langs) && /Tamil/.test(mr.langs) && mr.tags.includes('Scripted') && mr.tags.some((t) => /Default/.test(t)), mr);
    check('"Customer support" listed as a draft only, English, prompted', cs && /Draft only/.test(cs.status) && /English/.test(cs.langs) && cs.tags.includes('Prompted'), cs);
    check('New agent is offered to the administrator', await page.isVisible('#abNewOpen'));
    await shot(page, 'agents-list-admin');
    await page.fill('#abQ', 'motor'); await page.waitForTimeout(200);
    const found = await page.$$eval('.ab-table tbody tr .ab-name', (t) => t.map((x) => x.textContent));
    check('search by name or tag narrows the list', found.includes('Motor renewals') && !found.includes('Customer support'), found);
    await page.fill('#abQ', ''); await page.waitForTimeout(200);
  });

  /* ======================= 2. A new agent, every section ======================= */
  await step(2, 'New agent: every section, autosave, publish, versions, roll back, discard, duplicate, archive', async () => {
    await agentsList(page);
    await page.click('#abNewOpen');
    await page.fill('#abNewName', NEW_NAME);
    await page.selectOption('#abNewPurpose', 'support');
    await page.check('input[name="abNewMode"][value="prompted"]');
    await page.click('#abNewGo');
    await page.waitForSelector('#abName');
    newId = await page.evaluate(() => S.ui.abAgent);
    check('the new agent opens in the builder', !!newId && (await page.textContent('#abName')) === NEW_NAME, newId);
    await shot(page, 'builder-new-overview');

    /* Overview */
    await page.fill('#ab-overview-description', 'Answers policy questions for the e2e check.');
    await page.fill('#ab-overview-tags', 'support, P2');
    await page.dispatchEvent('#ab-overview-tags', 'change');

    /* Voice and models */
    await section(page, 'voice');
    await page.check('#ab-lang-ta');
    await page.selectOption('#ab-voice-stt-provider', 'sarvam');
    await page.selectOption('#ab-voice-stt-model', 'saaras:v3');
    await page.check('input[name="ab-voice-stt-mode"][value="codemix"]');
    await page.fill('#ab-voice-stt-keyTerms', 'IDV, no-claim bonus');
    await page.dispatchEvent('#ab-voice-stt-keyTerms', 'change');
    const llms = await page.$$eval('#ab-llm-pick option', (o) => o.map((x) => x.value).filter((v) => v !== '__other'));
    if (llms.length) await page.selectOption('#ab-llm-pick', llms[llms.length - 1]);
    if (await page.$('#ab-voice-tts-speaker')) await page.selectOption('#ab-voice-tts-speaker', 'shreya').catch(() => note('speaker shreya not offered'));
    await page.$eval('#ab-voice-tts-pace', (r) => { r.value = '1.1'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
    await saved(page);
    await shot(page, 'builder-voice', { full: true });

    /* Inputs: one from the list, one fixed */
    await section(page, 'inputs');
    await page.click('[data-ad="in-add"]');
    await page.fill('#adIn0-key', 'dealer_name'); await page.fill('#adIn0-label', 'Dealer');
    await page.fill('#adIn0-field', 'dealer'); await page.fill('#adIn0-sample', 'Sri Motors');
    await page.click('[data-ad="in-add"]');
    await page.fill('#adIn1-key', 'helpline'); await page.fill('#adIn1-label', 'Helpline');
    await page.selectOption('#adIn1-src', 'fixed');
    await page.fill('#adIn1-field', '1800 000 000');
    await saved(page);
    await shot(page, 'builder-inputs', { full: true });

    /* Prompt */
    await section(page, 'script');
    await page.fill('#adOpening', 'Hello {{first_name}}.');
    check('an opening without the AI disclosure is flagged', /Fix: say that this is an AI assistant/.test(await page.textContent('#adOpenCheck')));
    await page.fill('#adOpening', 'Hello {{first_name}}, I am Ria, an AI assistant calling from {{company}} about your policy.');
    check('the opening with the AI disclosure passes its check', /Says it is an AI assistant/.test(await page.textContent('#adOpenCheck')));
    await page.fill('#adPrompt', 'You help {{customer_name}} with questions about policy {{policy_no}}. Their dealer is {{dealer_name}}; our helpline is {{helpline}}.\nIf {{Customer_name}} asks for a person, hand over.');
    await page.waitForSelector('#adPromptVars .ad-unkvar');
    const unk = await page.textContent('#adPromptVars');
    check('an unknown variable is warned with a suggestion', /Unknown variable \{\{Customer_name\}\}/.test(unk) && /customer_name/.test(unk), unk);
    await saved(page);
    const fixBefore = (await serverAgent(page, newId)).issues.filter((i) => i.level === 'fix').map((i) => i.text);
    check('the server lists the unknown variable as a Fix', fixBefore.some((t) => /Customer_name/.test(t)), fixBefore);
    await shot(page, 'builder-prompt-unknown-var', { full: true });
    await page.click('#adPromptVars [data-adrepl]');
    check('Replace fixes the variable', !(await page.$('#adPromptVars .ad-unkvar')));
    await page.fill('#adClosing', 'Thank you {{first_name}}. Have a good day.');
    await saved(page);

    /* Conversation */
    await section(page, 'conversation');
    await page.$eval('#ab-conversation-endPauseMs', (r) => { r.value = '800'; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); });
    await page.selectOption('#ab-conversation-silencePromptSec', '10');
    await page.selectOption('#ab-conversation-maxCallMin', '8');
    await saved(page);
    await shot(page, 'builder-conversation', { full: true });

    /* Tools */
    await section(page, 'tools');
    const toolBox = await page.$('[data-adtool]');
    if (toolBox) { const id = await toolBox.getAttribute('data-adtool'); if (!(await toolBox.isChecked())) await toolBox.check(); note('ticked tool ' + id); }
    check('the sample connection can be ticked as a tool', !!toolBox);
    await saved(page);
    await shot(page, 'builder-tools', { full: true });

    /* Transfer: a bad number blocks publish */
    await section(page, 'transfer');
    if (await page.$('input[name="ab-transfer-to"][value="team"]')) await page.check('input[name="ab-transfer-to"][value="team"]');
    await page.fill('#ab-transfer-number', '98000');
    check('a bad team number is flagged as it is typed', /Write the full number/.test(await page.textContent('#ab-transfer-number-h')));
    await saved(page);
    const block1 = await page.textContent('#abPubWhy').catch(() => '');
    check('Publish is blocked with the reason (Transfer)', (await page.isDisabled('#abPublish')) && /Transfer/.test(block1), block1);
    await shot(page, 'builder-transfer-bad-number', { full: true });
    await page.fill('#ab-transfer-number', '+919800000000');
    await saved(page);

    /* After call */
    await section(page, 'afterCall');
    await page.click('[data-ad="ac-add"][data-adgroup="said"]');
    await page.fill('#adAc0-key', 'renew_intent'); await page.fill('#adAc0-label', 'Wants to renew');
    await page.selectOption('#adAc0-type', 'choice');
    await page.fill('#adAc0-choices', 'Yes, No, Later');
    await page.fill('#adAc0-desc', 'Whether the customer said they will renew.');
    await page.click('[data-ad="ac-add"][data-adgroup="assessment"]');
    await page.fill('#adAc1-key', 'upset'); await page.fill('#adAc1-label', 'Customer upset');
    await page.selectOption('#adAc1-type', 'yesno');
    await page.fill('#adAc1-desc', 'Whether the customer sounded upset at any point.');
    const sendOpts = await page.$$eval('#adSendTo option', (o) => o.map((x) => x.value).filter(Boolean));
    if (sendOpts.length) await page.selectOption('#adSendTo', sendOpts[0]);
    await saved(page);
    await shot(page, 'builder-after-call', { full: true });

    /* Autosave: reload and the values are there */
    await page.reload();
    await page.waitForSelector('#userBox .lv-who', { timeout: 20000 });
    await page.waitForFunction(() => S && S.agents, null, { timeout: 15000 });
    await page.waitForSelector('#abName', { timeout: 10000 }).catch(() => {});
    const reopened = await page.evaluate(() => S.ui.tab === 'agents' && S.ui.abAgent);
    check('reload keeps the builder open on the same agent', reopened === newId, reopened);
    if (reopened !== newId) { await tab(page, 'agents'); await page.click('[data-abopen="' + newId + '"]'); }
    const d = (await serverAgent(page, newId)).draft;
    check('autosave kept every section', d.overview.description.startsWith('Answers policy') && d.overview.tags.join(',') === 'support,P2' &&
      d.voice.langs.join(',') === 'en,ta' && d.voice.stt.model === 'saaras:v3' && d.voice.stt.mode === 'codemix' && d.voice.stt.keyTerms.length === 2 && Math.abs(d.voice.tts.pace - 1.1) < 0.001 &&
      d.inputs.fields.length === 2 && d.inputs.fields[1].source === 'fixed' && d.inputs.fields[1].value === '1800 000 000' &&
      /\{\{customer_name\}\} asks/.test(d.script.prompt) && /AI assistant/.test(d.script.opening) && d.conversation.endPauseMs === 800 && d.conversation.maxCallMin === 8 &&
      d.tools.connectionIds.length === 1 && d.afterCall.fields.length === 2 && d.afterCall.fields[0].choices.length === 3, d);
    /* the team number comes back masked (the server masks anything that looks like a phone number in every reply) */
    check('the team number is kept (shown full or masked)', d.transfer.number === '+919800000000' || /^\+?98XXX XX000$|^\+91X+000$/.test(d.transfer.number), d.transfer.number);
    /* editing another Transfer field after a reload must not overwrite the saved number with its masked form */
    await section(page, 'transfer');
    await page.fill('#ab-transfer-beforeLine', 'I am connecting you to a colleague now.');
    await saved(page);
    const tIssues = (await serverAgent(page, newId)).issues.filter((i) => i.section === 'transfer' && i.level === 'fix');
    check('after a reload, editing a Transfer line keeps the saved team number (no new Fix)', tIssues.length === 0, tIssues);
    if (tIssues.length) { await shot(page, 'builder-transfer-masked-number'); await page.fill('#ab-transfer-number', '+919800000000'); await saved(page); }
    const after = await serverAgent(page, newId);
    check('no Fix left: Publish is allowed', !after.issues.some((i) => i.level === 'fix'), after.issues);
    note('checks left on the new agent: ' + JSON.stringify(after.issues));
    await page.evaluate(() => abRender());
    check('View changes is off before the first publish', await page.isDisabled('#abChanges'));

    /* Publish v1 with a note */
    await page.click('#abPublish');
    await page.waitForSelector('#abPubNote');
    await shot(page, 'publish-dialog');
    await page.fill('#abPubNote', 'First version from the e2e check');
    await page.click('#abPubGo');
    await page.waitForFunction((id) => (S.agents.find((a) => a.id === id) || {}).liveVersion === 1, newId, { timeout: 10000 });
    check('published as v1 and live', (await page.textContent('#abHead')).includes('Live v1'));

    /* edit again; View changes */
    await section(page, 'overview');
    await page.fill('#ab-overview-description', 'Changed after v1.');
    await section(page, 'conversation');
    await page.selectOption('#ab-conversation-maxCallMin', '5');
    await saved(page);
    await page.click('#abChanges'); await page.waitForSelector('#abModal .ab-diff');
    const diff = await page.textContent('#abModal');
    check('View changes lists what changed since live', /Description/.test(diff) && /Changed after v1/.test(diff) && /Longest call/.test(diff), diff.slice(0, 400));
    await shot(page, 'view-changes');
    await page.click('#abModal [data-abm="close"]');
    await page.click('#abPublish'); await page.waitForSelector('#abPubNote');
    await page.fill('#abPubNote', 'Shorter calls'); await page.click('#abPubGo');
    await page.waitForFunction((id) => (S.agents.find((a) => a.id === id) || {}).liveVersion === 2, newId, { timeout: 10000 });
    check('v2 published', true);

    /* Versions and roll back */
    await page.click('#abVersions'); await page.waitForSelector('#abModal .ab-vers');
    await page.click('#abModal [data-abask="1"]'); await page.click('#abRollGo');
    await page.waitForFunction((id) => (S.agents.find((a) => a.id === id) || {}).liveVersion === 1, newId, { timeout: 10000 });
    const vtext = await page.textContent('#abModal');
    check('roll back makes v1 live again; both versions listed with notes', /Version 2/.test(vtext) && /First version from the e2e check/.test(vtext) && /Shorter calls/.test(vtext), vtext.slice(0, 300));
    await shot(page, 'versions-after-rollback');
    await page.click('#abModal [data-abm="close"]');

    /* Discard: the draft goes back to the live version (v1 now) */
    await page.evaluate(() => abRender());
    if (await page.$('#abDiscard')) {
      await page.click('#abDiscard'); await page.click('#abDiscardGo');
      await page.waitForTimeout(800);
      const dd = (await serverAgent(page, newId)).draft;
      check('Discard draft puts the live version back in the draft', dd.conversation.maxCallMin === 8 && dd.overview.description.startsWith('Answers policy'), { maxCallMin: dd.conversation.maxCallMin, description: dd.overview.description });
    } else check('Discard draft is offered while the draft differs from live', false, 'no #abDiscard');

    /* Duplicate, Archive, Restore from the list */
    await page.click('#abBack');
    await page.waitForSelector('[data-abdup="' + newId + '"]');
    await page.click('[data-abdup="' + newId + '"]');
    await page.fill('#abDupName', NEW_NAME + ' copy'); await page.click('#abDupGo');
    await page.waitForFunction((n) => S.agents.some((a) => a.draft.overview.name === n), NEW_NAME + ' copy', { timeout: 10000 });
    const copy = await page.evaluate((n) => S.agents.find((a) => a.draft.overview.name === n), NEW_NAME + ' copy');
    check('Duplicate makes a draft copy with every setting', copy && !copy.liveVersion && copy.draft.afterCall.fields.length === 2 && copy.draft.inputs.fields.length === 2);
    await page.click('[data-abarch="' + copy.id + '"]');
    await page.waitForFunction((id) => S.agents.find((a) => a.id === id).status === 'archived', copy.id, { timeout: 10000 });
    check('Archive hides it from the default list', !(await page.$('[data-abrow="' + copy.id + '"]')));
    await page.selectOption('#abFStatus', 'archived');
    await page.waitForSelector('[data-abarch="' + copy.id + '"]');
    await shot(page, 'list-archived-filter');
    await page.click('[data-abarch="' + copy.id + '"]');
    await page.waitForFunction((id) => S.agents.find((a) => a.id === id).status === 'active', copy.id, { timeout: 10000 });
    check('Restore brings it back', true);
    await page.selectOption('#abFStatus', 'active');
    await shot(page, 'agents-list-after-builder');
  });

  /* ======================= 3. API connections ======================= */
  await step(3, 'API connections', async () => {
    await tab(page, 'integrations');
    const names = await page.$$eval('.cn-table tbody tr .nm', (n) => n.map((x) => x.textContent));
    check('the list shows "Policy lookup (sample)"', names.includes('Policy lookup (sample)'), names);
    await shot(page, 'connections-list');
    const sampleId = await page.evaluate(() => (S.integrations.find((c) => c.name === 'Policy lookup (sample)') || {}).id);
    await page.click('[data-cnedit="' + sampleId + '"]');
    await page.click('#cnTest');
    await page.waitForSelector('#cnTestOut .ad-testres, #cnTestOut .ad-bad', { timeout: 20000 });
    const t1 = await page.textContent('#cnTestOut');
    check('Test of the sample connection answers OK', /It answered/.test(t1) && /status 200/.test(t1), t1.slice(0, 300));
    await shot(page, 'connection-sample-test');
    await page.click('[data-cn="close"]');

    /* a private address is refused plainly */
    await page.click('[data-cn="new"]');
    await page.fill('#cnName', 'Private test ' + stamp);
    await page.selectOption('#cnMethod', 'GET');
    await page.fill('#cnUrl', 'http://10.0.0.5/x');
    await page.click('#cnTest');
    await page.waitForSelector('#cnTestOut .ad-testres, #cnTestOut .ad-bad', { timeout: 20000 });
    const t2 = await page.textContent('#cnTestOut');
    check('Test of a private address shows a plain refusal', /private|internal|not allowed|refus|local network/i.test(t2) && !/ECONN|ENOTFOUND|stack|undefined/.test(t2), t2.slice(0, 300));
    await shot(page, 'connection-private-refused');
    await page.click('#cnSave');
    await page.waitForTimeout(800);
    const savedPriv = await page.evaluate((n) => S.integrations.some((c) => c.name === n), 'Private test ' + stamp);
    note('saving a connection to a private address: ' + (savedPriv ? 'allowed (the call is refused when it runs)' : 'refused: ' + ((await page.textContent('.cn-actions')) || '').slice(0, 200)));
    if (await page.$('[data-cn="close"]')) await page.click('[data-cn="close"]');

    /* a language model connection: the key is saved, never shown */
    const KEY = 'sk-e2e-' + stamp + '-SECRETVALUE';
    await page.click('[data-cn="new"]');
    await page.check('input[name="cnKind"][value="llm"]');
    await page.fill('#cnName', 'E2E model ' + stamp);
    await page.fill('#cnUrl', 'https://api.example.invalid/v1');
    await page.fill('#cnModel', 'test-model');
    await page.selectOption('#cnAuth', 'bearer');
    await page.fill('#cnSecret', KEY);
    await page.click('#cnSave');
    await page.waitForFunction((n) => S.integrations.some((c) => c.name === n), 'E2E model ' + stamp, { timeout: 10000 });
    const llm = await page.evaluate((n) => S.integrations.find((c) => c.name === n), 'E2E model ' + stamp);
    check('the language model connection is saved with kind llm and secretSet', llm.kind === 'llm' && llm.secretSet === true, llm);
    await page.waitForTimeout(300);
    const html = await page.content();
    const stateText = await page.evaluate(async () => JSON.stringify(await (await fetch('/api/state', { headers: { 'X-Requested-With': 'fetch' } })).json()));
    check('"Key saved" is shown and the key itself never is (page and /api/state)', /Key saved/.test(html) && !html.includes(KEY) && !stateText.includes(KEY));
    await shot(page, 'connection-llm-key-saved');
    if (await page.$('[data-cn="close"]')) await page.click('[data-cn="close"]');

    /* the agent builder offers it as a language model */
    const offered = await page.evaluate((id) => { const d = (S.agents.find((a) => a.draft.overview.mode === 'prompted') || {}).id; return !!d && abConnections().some((c) => c.id === id && c.kind === 'llm'); }, llm.id);
    check('the language model connection is offered on Voice and models', offered);

    /* deleting a connection an agent uses is refused plainly */
    await page.click('[data-cnedit="' + sampleId + '"]');
    await page.click('[data-cn="del"]'); await page.click('#cnDelYes');
    await page.waitForSelector('.cn-actions .lv-err, #cnTestOut .lv-err, .lv-err', { timeout: 10000 });
    const err = await page.textContent('.lv-err');
    check('Delete of a connection in use is refused with a plain reason', /use|used/i.test(err) && (await page.evaluate((id) => S.integrations.some((c) => c.id === id), sampleId)), err);
    await shot(page, 'connection-delete-refused');
    if (await page.$('[data-cn="close"]')) await page.click('[data-cn="close"]');
    /* the private one, unused, can be deleted */
    const priv = await page.evaluate((n) => (S.integrations.find((c) => c.name === n) || {}).id, 'Private test ' + stamp);
    if (priv) {
      await page.click('[data-cnedit="' + priv + '"]'); await page.click('[data-cn="del"]'); await page.click('#cnDelYes');
      await page.waitForFunction((id) => !S.integrations.some((c) => c.id === id), priv, { timeout: 10000 });
      check('an unused connection can be deleted', true);
    }
  });

  /* ======================= 4. Test call from the builder: Motor renewals ======================= */
  await step(4, 'Test call from the builder (Motor renewals, live v1), outside calling hours', async () => {
    const hours = await page.evaluate(() => ({ open: inCallingWindow(), label: windowLabel() }));
    note('calling hours ' + hours.label + ', ' + (hours.open ? 'open now' : 'closed now'));
    const who = (await freshCustomers(page)).find((p) => p.lang === 'en') || (await freshCustomers(page))[0];
    if (!who) throw new Error('no customer left to call: reset the demo data');
    const mr = await page.evaluate(() => S.agents.find((a) => a.draft.overview.name === 'Motor renewals').id);
    await openAgent(page, mr);
    await page.waitForSelector('#abHead [data-abtest]');
    await page.click('#abHead [data-abtest]');
    await page.waitForSelector('#adTestDlg[open] #tcStart', { timeout: 10000 });
    check('an administrator chooses the version; live v1 is chosen while the draft is the same', (await page.isChecked('input[name="tcVer"][value="live"]').catch(() => false)));
    await page.selectOption('#tcWho', who.no);
    await page.selectOption('#tcLang', 'en');
    await shot(page, 'test-call-dialog');
    check('Start test call is enabled', !(await page.isDisabled('#tcStart')));
    await page.click('#tcStart');
    await page.waitForSelector('#lkState', { timeout: 20000 });
    const env = await page.textContent('#view-call .cl-env');
    check('the call stage says which agent is being tested', /Testing: Motor renewals/.test(env), env);
    await shot(page, 'test-call-connecting');
    const call = await followCall(page, { midShot: 'test-call-mid' });
    check('the call was made', !call.notMade, call.notMade);
    const first = call.lines.find((l) => l.who === 'agent');
    check('first line is the AI disclosure', first && /AI/.test(first.text), first && first.text);
    await page.waitForFunction((id) => (S.calls || []).some((r) => r.id === id), call.callId, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(600);
    const rec = await page.evaluate((id) => (S.calls || []).find((r) => r.id === id) || null, call.callId);
    const ui = await page.evaluate(() => (document.querySelector('#sumBox .cl-sum-out') || {}).textContent || '');
    check('outcome Renewal agreed, saved and on screen', rec && rec.outcome === 'renewal_agreed' && ui === 'Renewal agreed', { ui, outcome: rec && rec.outcome, answers: call.answers });
    check('the call record names the agent and version (live v1)', rec && rec.agentId === mr && rec.agentVersion === 1, rec && { agentId: rec.agentId, agentVersion: rec.agentVersion });
    const guards = await page.textContent('#guards');
    if (!hours.open) check('outside the hours the stage says so (no "inside calling hours" claim)', /Started outside calling hours/.test(guards) || /Outside hours/.test(guards), guards);
    await shot(page, 'test-call-ended');
    await tab(page, 'log');
    const logText = await page.textContent('#view-log');
    check('the call log lists the call', logText.includes(who.name), who.name);
    await shot(page, 'call-log-after-test');
  });

  /* ======================= 5. Prompted agent without a language model ======================= */
  await step(5, 'Test call of a prompted agent with no language model', async () => {
    const serverLlm = await page.evaluate(() => abCatalog().serverLlm);
    if (serverLlm) note('this server has its own language model (LLM settings): the no-model warning is not expected');
    const cs = await page.evaluate(() => S.agents.find((a) => a.draft.overview.name === 'Customer support'));
    await openAgent(page, cs.id);
    await section(page, 'voice');
    const hint = await page.textContent('#abBody');
    check('Voice and models warns that no language model is set up', serverLlm || /no language model set up/i.test(hint));
    await page.click('#abHead [data-abtest]');
    await page.waitForSelector('#adTestDlg[open]');
    const dlg = await page.textContent('#adTestDlg');
    check('the test dialog warns before the start', serverLlm || /No language model is set up for this agent/.test(dlg), dlg.slice(0, 400));
    check('Start stays off until "Start it anyway" is ticked', serverLlm || await page.isDisabled('#tcStart'));
    await shot(page, 'prompted-no-model-warning');
    const who = (await freshCustomers(page)).find((p) => p.lang === 'en');
    if (who) await page.selectOption('#tcWho', who.no);
    if (await page.$('#tcAck')) await page.check('#tcAck');
    await page.click('#tcStart');
    await page.waitForSelector('#lkState', { timeout: 20000 });
    const callId = await page.evaluate(() => LK.s && LK.s.callId);
    const t0 = Date.now();
    let v = null;
    while (Date.now() - t0 < 45000) {
      v = await page.evaluate((id) => { const c = LC.calls[id] || {}; return { status: c.status, stage: c.stage, notMade: c.notMade || null, lines: (c.lines || []).map((l) => l.who + ': ' + l.text), lk: (document.querySelector('#lkState') || {}).textContent, cstatus: (document.querySelector('#cstatus') || {}).textContent }; }, callId);
      if (v.status === 'ended') break;
      const agentLines = v.lines.filter((l) => l.startsWith('agent:'));
      if (agentLines.length >= 1 && Date.now() - t0 > 6000 && !v.notMade) {
        /* the opening was said: answer once and see that the call ends plainly instead of waiting */
        if (await page.$('#lkText')) { await page.fill('#lkText', 'What is my premium?'); await page.click('#lkSend').catch(() => {}); }
      }
      await sleep(1000);
    }
    await page.waitForTimeout(800);
    await shot(page, 'prompted-no-model-call');
    const stage = await page.textContent('#clCall');
    check('the call does not stay on "Connecting"', v && v.status === 'ended' && !/^Connecting$/.test(v.cstatus || ''), v);
    check('the stage shows the plain reason: no language model', /Call not made/.test(stage) && /language model/i.test(stage) && !/did not connect/.test(stage), stage.slice(0, 600));
    if (await page.$('#lkHangup:not([disabled])')) await page.click('#lkHangup').catch(() => {});
  });

  /* ======================= 6. Desk user ======================= */
  await step(6, 'Desk user: tabs visible, read only, live test allowed, draft test refused, Start AI call outside hours', async () => {
    const desk = await newPage('desk');
    const p = desk.page;
    try {
      await signIn(p, 'desk');
      check('the left menu shows Voice agents and API connections to desk', await p.isVisible('#tab-agents') && await p.isVisible('#tab-integrations'));
      await tab(p, 'agents');
      await p.waitForSelector('.ab-table');
      check('no New agent, Duplicate or Archive for desk', !(await p.$('#abNewOpen')) && !(await p.$('[data-abdup]')) && !(await p.$('[data-abarch]')));
      check('the list says it is read only', /Read only/.test(await p.textContent('#view-agents .view-head')));
      await shot(p, 'desk-agents-list');
      const ids = await p.evaluate(() => ({ mr: S.agents.find((a) => a.draft.overview.name === 'Motor renewals').id, cs: S.agents.find((a) => a.draft.overview.name === 'Customer support').id }));
      check('Test call of a draft-only agent is off for desk, with the reason', await p.isDisabled('[data-abtest="' + ids.cs + '"]') && /publish first/i.test(await p.getAttribute('[data-abtest="' + ids.cs + '"]', 'title') || ''));
      await p.click('[data-abopen="' + ids.mr + '"]');
      await p.waitForSelector('#abName');
      check('builder says read only; no Publish', /Read only/.test(await p.textContent('#view-agents')) && !(await p.$('#abPublish')));
      for (const k of ['overview', 'voice', 'inputs', 'script', 'conversation', 'transfer', 'afterCall']) {
        await section(p, k);
        const editable = await p.$$eval('#abBody input:not([type=hidden]), #abBody select, #abBody textarea', (els) => els.filter((e) => !e.matches(':disabled')).map((e) => e.id || e.name));
        const buttons = await p.$$eval('#abBody button', (els) => els.filter((b) => !b.disabled && /data-ad="(in-|ac-)|data-adrepl|data-adins/.test(b.outerHTML)).length);
        check('read only: ' + k, editable.length === 0 && buttons === 0, editable.slice(0, 5));
        if (k === 'voice' || k === 'script') await shot(p, 'desk-builder-' + k);
      }
      /* the draft test is refused plainly by the server */
      const refused = await p.evaluate(async (id) => { try { await api('POST', '/api/cmd/calls.start', { policyNo: S.policies[0].no, lang: 'en', agentId: id, useDraft: true }); return 'started'; } catch (e) { return e.message; } }, ids.mr);
      check('a draft test call by desk is refused plainly', refused !== 'started' && /administrator/i.test(refused), refused);
      await tab(p, 'integrations');
      check('API connections are read only for desk', /Read only/.test(await p.textContent('#view-integrations')) && !(await p.$('[data-cn="new"]')));
      await shot(p, 'desk-connections');
      /* Start AI call is on outside the calling hours */
      await tab(p, 'call');
      const callBtn = await p.evaluate(() => { const b = document.querySelector('#lkStart, #btnStart'); return { id: b && b.id, disabled: b && b.disabled, hoursOpen: inCallingWindow(), env: (document.querySelector('#view-call .cl-env') || {}).textContent }; });
      check('Live call: "Start AI call in this browser" is enabled outside calling hours', callBtn.id === 'lkStart' && !callBtn.disabled, callBtn);
      await shot(p, 'desk-live-call');
      await tab(p, 'renewals');
      const rn = await p.$$eval('#view-renewals button', (bs) => bs.filter((b) => /Start AI call/.test(b.textContent)).map((b) => b.disabled));
      check('Renewals due: Start AI call buttons are enabled', rn.length > 0 && rn.filter((x) => !x).length > 0, { total: rn.length, disabled: rn.filter(Boolean).length });
      /* a live test call by desk from the builder starts; it is hung up once Ria speaks */
      const who = (await freshCustomers(p)).find((x) => x.lang === 'en');
      if (who) {
        await agentsList(p);
        await p.click('[data-abtest="' + ids.mr + '"]');
        await p.waitForSelector('#adTestDlg[open] #tcStart');
        check('desk test dialog uses the live version', /Version: live v\d/.test(await p.textContent('#adTestDlg')) && !(await p.$('input[name="tcVer"]')));
        await p.selectOption('#tcWho', who.no); await p.selectOption('#tcLang', 'en');
        await p.click('#tcStart');
        await p.waitForSelector('#lkState', { timeout: 20000 });
        await p.waitForFunction(() => { const c = LK.s && LC.calls[LK.s.callId]; return c && (c.lines.some((l) => l.who === 'agent') || c.status === 'ended'); }, null, { timeout: 30000 });
        const v = await p.evaluate(() => { const c = LC.calls[LK.s.callId]; return { status: c.status, first: (c.lines.find((l) => l.who === 'agent') || {}).text, env: document.querySelector('#view-call .cl-env').textContent }; });
        check('desk live test call runs (Ria speaks first)', v.status !== 'ended' && /AI/.test(v.first || '') && /Testing: Motor renewals/.test(v.env), v);
        await shot(p, 'desk-test-call');
        await p.click('#lkHangup').catch(() => {});
        await p.waitForTimeout(1500);
      } else note('no fresh customer left for the desk test call');
      const u = unexpected(desk.log, [/\/api\/cmd\/calls\.start/]);
      check('desk: no console errors', u.errors.length === 0 && u.failed.length === 0, u);
    } finally { await desk.ctx.close(); }
  });

  /* ======================= 7. Older screens ======================= */
  await step(7, 'Regression: every older screen renders without console errors', async () => {
    const before = admin.log.errors.length;
    for (const t of ['renewals', 'score', 'schedule', 'call', 'leads', 'tasks', 'log', 'dashboard', 'rules', 'compliance', 'activity', 'agents', 'integrations']) {
      await tab(page, t);
      await page.waitForTimeout(300);
      const empty = await page.evaluate((t) => { const v = document.querySelector('#view-' + t); return !v || v.hidden || v.textContent.trim().length < 20; }, t);
      check('screen renders: ' + t, !empty);
      await shot(page, 'screen-' + t);
    }
    const u = unexpected({ errors: admin.log.errors.slice(before), failed: [] });
    check('no console errors on the screens', u.errors.length === 0, u.errors);
  });

  /* ======================= 8. Layouts ======================= */
  await step(8, 'Layouts at 390 px and 1024 px', async () => {
    for (const width of [390, 1024]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 768 });
      await agentsList(page);
      let o = await noOverflow(page); check(width + ' px: agents list, no sideways scroll', o.pageScroll <= 0 && !o.wide.length, o);
      await shot(page, 'w' + width + '-agents-list', { full: true });
      const id = newId || await page.evaluate(() => S.agents[0].id);
      await page.click('[data-abopen="' + id + '"]');
      for (const k of ['overview', 'voice', 'inputs', 'script', 'transfer', 'afterCall']) {
        await section(page, k);
        o = await noOverflow(page); check(width + ' px: builder ' + k + ', no sideways scroll', o.pageScroll <= 0 && !o.wide.length, o);
        await shot(page, 'w' + width + '-builder-' + k, { full: true });
      }
      await tab(page, 'integrations');
      o = await noOverflow(page); check(width + ' px: API connections, no sideways scroll', o.pageScroll <= 0 && !o.wide.length, o);
      await shot(page, 'w' + width + '-connections', { full: true });
      await tab(page, 'call');
      o = await noOverflow(page); check(width + ' px: Live call, no sideways scroll', o.pageScroll <= 0 && !o.wide.length, o);
      await shot(page, 'w' + width + '-live-call', { full: true });
    }
    await page.setViewportSize({ width: 1440, height: 900 });
  });

  const u = unexpected(admin.log, [/\/api\/cmd\/connections\.remove/, /\/api\/connections\/test/]);
  STEP = 0;
  check('administrator session: no console errors or failed requests other than the refusals checked on purpose', u.errors.length === 0 && u.failed.length === 0, u);
} catch (err) {
  STEP = 0; check('run finished', false, String(err && err.stack || err).slice(0, 1500));
  try { if (admin) await shot(admin.page, 'error'); } catch { /* page gone */ }
} finally {
  await browser.close();
  result.pass = result.checks.every((c) => c.pass);
  writeFileSync(DIR + '/result.json', JSON.stringify(result, null, 2));
  console.log('\nSteps: ' + Object.entries(result.steps).map(([n, s]) => n + (s.pass ? ' pass' : ' FAIL')).join(', '));
  console.log((result.pass ? 'ALL PASSED' : 'SOME CHECKS FAILED') + ' -> ' + DIR + '/result.json');
  process.exitCode = result.pass ? 0 : 1;
}
