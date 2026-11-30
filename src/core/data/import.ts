/* Reading a renewal list (CSV) strictly. Pure: the file text, the time and the rules in; the
   policies to store (masked phones only), the full numbers for the server to encrypt, the
   rejected rows with reasons, warnings and a summary out. Nothing is guessed: do not call
   fails closed, a row whose columns have shifted is rejected, amounts are read strictly. */
import type { LangCode } from '../kernel.js';
import type { Channel, PaymentLink, Policy, PolicyStatus, Quote, Rules } from '../types.js';
import type { ConsentEntry, PolicyConsent } from '../types.people.js';
import type { ScoreColumns } from '../types.data.js';
import { addDays, diffDays, istDate, istIso } from '../time.js';
import { fmtDate, inr } from '../format.js';
import { csvFile, parseCsv } from './csv.js';
import { contractColumns, REQUIRED_WORDS, SCORE_COLUMN_KEYS, type Column } from './contract.js';
import { parseRupees } from './money.js';
import { maskNumbersIn, readPhone } from './phone.js';
import { readLanguage } from './languages.js';
import { dncRule as dncRuleOf } from '../people/common.js';

export const DEFAULT_MAX_ROWS = 5000;
export const PREMIUM_MIN = 100;
export const PREMIUM_MAX = 5_000_000;
/** the demo loads policies expiring in the next 30 days; a reminder day further out widens the window */
export const MIN_WINDOW_DAYS = 30;

export interface ImportOptions {
  now: Date;
  rules: Rules;
  /** most policies one file may load */
  maxRows?: number;
  fileName?: string;
  /** languages Ria may speak (each has a pack); defaults to the enabled list in Rules */
  langs?: readonly LangCode[];
  /** names on the team; defaults to the names in Rules */
  team?: readonly string[];
  /** how each language may be written in a list, from the packs: { ta: ['Tamil', 'தமிழ்'] } */
  langNames?: Readonly<Record<LangCode, readonly string[]>>;
}

export interface RejectedRow {
  /** row number in the file, counting the heading row */
  line: number;
  no: string;
  why: string;
  /** the row's cells with every full phone number masked */
  cells: string[];
  /** true for rows left out on purpose (outside the window, over the limit), not broken rows */
  left?: boolean;
}
export interface RowWarning { line: number; no: string; why: string }
export interface PhoneSecret { policyNo: string; phoneE164: string }

export interface ImportCounts {
  outside: number; over: number; paise: number; maskedPhones: number;
  dncFile: number; dncUnclear: number; dncBlank: number; dncNoColumn: number; dncConsent: number; dncStatus: number;
  noPhone: number; badPhone: number; history: number; otherLang: number;
}
export interface ImportSummary {
  file: string;
  loaded: number;
  /** broken rows (not counting the ones left out on purpose) */
  rejected: number;
  outside: number;
  over: number;
  warnings: number;
  dnc: number;
  /** policies with no number Ria can dial */
  blocked: number;
  noQuotes: number;
  hasDnc: boolean;
  /** 1-based row of the headings */
  headerRow: number;
  windowDays: number;
  maxRows: number;
  counts: ImportCounts;
  newOwners: string[];
  /** the notes the Rules screen shows under the figures */
  notes: string[];
}

export interface ImportResult {
  ok: true;
  policies: Policy[];
  secrets: PhoneSecret[];
  rejected: RejectedRow[];
  rejectsCsv: string;
  warnings: RowWarning[];
  summary: ImportSummary;
  /** insurer names from the file that Rules does not have yet: key to name */
  newInsurers: Record<string, string>;
  headCells: string[];
}
export interface ImportRefusal {
  ok: false;
  file: string;
  error: string;
  rejected: RejectedRow[];
  rejectsCsv: string;
  headCells: string[];
}

/* ---------- reading cells ---------- */

const STATUS_IN: Record<string, PolicyStatus> = {
  notcontacted: 'Not contacted', new: 'Not contacted', remindersent: 'Reminder sent', noanswer: 'Reminder sent', noanswerremindersent: 'Reminder sent',
  callbackbooked: 'Callback requested', callbackrequested: 'Callback requested', paymentlinksent: 'Link sent', linksent: 'Link sent',
  renewed: 'Renewed', renewedpaid: 'Renewed', paid: 'Renewed', notinterested: 'Not interested', donotcall: 'Do not call', dnc: 'Do not call',
};
const VEHICLE_TYPES = ['Sedan', 'Hatchback', 'MPV', 'Motorcycle', 'Scooter', 'Compact SUV'];
const MONTHS3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

export function cleanName(s: unknown, fallback: string): string {
  // a file name is kept with the import and written to the Activity log: a number in it is kept only masked
  const v = maskNumbersIn(String(s ?? '').replace(/\s+/g, ' ').trim()).slice(0, 48);
  return v || fallback;
}
export function isClearNo(s: string): boolean { return /^(n|no|false|0)$/i.test(String(s ?? '').trim()); }
export function isClearYes(s: string): boolean { return /^(y|yes|true|1)$/i.test(String(s ?? '').trim()); }
/** a text cell a spreadsheet would run as a formula */
export function looksLikeFormula(s: string): boolean { return /^[=+@\t\r]/.test(s) || /^-[^\d\s]/.test(s); }

/** 2026-12-01, 01/12/2026 (day first), 1-Dec-2026. Returns the India date or null. */
export function parseImportDate(raw: string): string | null {
  const s = String(raw ?? '').trim();
  let m: RegExpMatchArray | null;
  let y: number, mo: number, d: number;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
  else if ((m = s.match(/^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/,]+(\d{4})$/))) { d = +m[1]; y = +m[3]; mo = MONTHS3.indexOf(m[2].slice(0, 3).toLowerCase()) + 1; }
  else return null;
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100)) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return y + '-' + String(mo).padStart(2, '0') + '-' + String(d).padStart(2, '0');
}


function normHead(h: string): string { return String(h).toLowerCase().replace(/[^a-z0-9]/g, ''); }

/** The heading row may sit below title lines: take the row among the first ten that names most columns. */
function findHeader(rows: string[][], cols: Column[]): { at: number; head: string[] } {
  let best = 0, bestHits = -1;
  rows.slice(0, 10).forEach((r, i) => {
    const h = r.map(normHead);
    const hits = cols.filter((c) => h.some((x) => c.alias.includes(x))).length;
    if (hits > bestHits) { best = i; bestHits = hits; }
  });
  return { at: best, head: (rows[best] ?? []).map(normHead) };
}

export function windowDaysOf(rules: Rules): number {
  return Math.max(MIN_WINDOW_DAYS, ...rules.cadenceDays.filter((d) => Number.isFinite(d)));
}

function rowsWord(n: number): string { return n + (n === 1 ? ' row' : ' rows'); }

/** The rejected-rows file: the file's own headings, then the row number and the reason. */
export function rejectsCsvOf(headCells: string[], rejected: RejectedRow[]): string {
  const head = [...headCells, 'row', 'reason'];
  const rows = rejected.map((x) => {
    const cells = headCells.map((_h, i) => x.cells[i] ?? '');
    const extra = x.cells.length > cells.length ? x.cells.slice(cells.length).join(' | ') : '';
    return [...cells, x.line, x.why + (extra ? ' (extra values: ' + extra + ')' : '')];
  });
  return csvFile(head, rows);
}

/* ---------- the parse ---------- */

export function parseRenewalList(csvText: string, opts: ImportOptions): ImportResult | ImportRefusal {
  const { now, rules } = opts;
  const maxRows = opts.maxRows ?? DEFAULT_MAX_ROWS;
  const file = cleanName(opts.fileName, 'renewal list');
  const langs = opts.langs ?? rules.languages.enabled;
  const fallbackLang = langs.includes(rules.languages.default) ? rules.languages.default : (langs[0] ?? 'en');
  const windowDays = windowDaysOf(rules);
  const cols = contractColumns(windowDays);
  const today = istDate(now);
  const desk = rules.transferDesk;
  const team = new Set(opts.team ?? Object.keys(rules.team));
  const dncRule = (agent: string): string => dncRuleOf(agent, rules.agentName || 'Ria');
  const refuse = (error: string, rejected: RejectedRow[] = [], headCells: string[] = []): ImportRefusal =>
    ({ ok: false, file, error, rejected, headCells, rejectsCsv: rejected.length ? rejectsCsvOf(headCells, rejected) : '' });

  const parsed = parseCsv(csvText);
  if (parsed.unclosed) return refuse('A quote mark in the file is opened and never closed, so the rows cannot be read. Open the file in a spreadsheet and save it as CSV again.');
  const rows = parsed.rows;
  if (!rows.length) return refuse('The file is empty.');
  const hdr = findHeader(rows, cols);
  if (rows.length - hdr.at < 2) return refuse('The file has no data rows. It needs a heading row and at least one policy.');
  const col: Record<string, number> = {};
  for (const c of cols) col[c.k] = hdr.head.findIndex((h) => c.alias.includes(h));
  const missing = Object.keys(REQUIRED_WORDS).filter((k) => col[k] < 0).map((k) => REQUIRED_WORDS[k]);
  if (missing.length) {
    return refuse('The file is missing ' + (missing.length === 1 ? 'a required column: ' : 'required columns: ') + missing.join(', ') + '. Download the template to see the expected headings.');
  }

  const headCells = rows[hdr.at].map((h) => String(h).trim());
  const get = (r: string[], k: string): string => (col[k] >= 0 && r[col[k]] != null ? String(r[col[k]]).trim() : '');
  const hasDnc = col.dnc >= 0, hasCallConsent = col.cCall >= 0;
  const out: Policy[] = [];
  const secrets: PhoneSecret[] = [];
  const rejected: RejectedRow[] = [];
  const warnings: RowWarning[] = [];
  const seen: Record<string, number> = {};
  const regSeen: Record<string, number> = {};
  const phoneRows: Record<string, Array<{ line: number; no: string }>> = {};
  const newOwners = new Set<string>();
  const insurers: Record<string, string> = { ...rules.insurers };
  const newInsurers: Record<string, string> = {};
  const counts: ImportCounts = { outside: 0, over: 0, paise: 0, maskedPhones: 0, dncFile: 0, dncUnclear: 0, dncBlank: 0, dncNoColumn: 0, dncConsent: 0, dncStatus: 0, noPhone: 0, badPhone: 0, history: 0, otherLang: 0 };

  const insurerKey = (name: string): string => {
    const hit = Object.keys(insurers).find((k) => insurers[k].toLowerCase() === name.toLowerCase());
    if (hit) return hit;
    let n = 1;
    while (insurers['I' + n]) n++;
    insurers['I' + n] = name; newInsurers['I' + n] = name;
    return 'I' + n;
  };

  rows.slice(hdr.at + 1).forEach((r, i) => {
    const line = hdr.at + i + 2;
    const why: string[] = [];
    const warn: string[] = [];
    const no = get(r, 'no');
    const cells = r.map((x) => maskNumbersIn(x)); // a rejected row is kept without any full phone number
    const reject = (reason: string): void => { rejected.push({ line, no, why: reason, cells }); };

    /* shifted columns: more values than headings (a comma inside an unquoted value) */
    const extra = r.slice(headCells.length).filter((x) => String(x).trim() !== '');
    if (extra.length) {
      reject('has ' + r.length + ' values but the file has ' + headCells.length + ' headings, so the columns have shifted (often an unquoted comma, as in Rs. 1,23,456)');
      if (no) seen[no.toUpperCase()] = seen[no.toUpperCase()] || line;
      return;
    }
    const rawName = get(r, 'name'), rawReg = get(r, 'reg'), insName = get(r, 'insurer'), agentRaw = get(r, 'agent');
    const name = cleanName(rawName, '');
    const reg = rawReg.toUpperCase().replace(/\s+/g, ' ');
    const expiry = parseImportDate(get(r, 'expiry'));
    if (expiry) {
      const dd = diffDays(today, expiry);
      if (dd < 0 || dd > windowDays) {
        counts.outside++;
        rejected.push({ line, no, why: 'Not loaded: expires ' + (dd < 0 ? 'before today' : 'more than ' + windowDays + ' days from today'), cells, left: true });
        return;
      }
    }
    if (!no) why.push('no policy number');
    else if (no.length > 64) why.push('policy number is ' + no.length + ' characters long; the most is 64');
    else if (seen[no.toUpperCase()]) why.push('policy number repeated (first seen on row ' + seen[no.toUpperCase()] + ')');
    else if (looksLikeFormula(no)) why.push('policy number starts with "' + no.charAt(0) + '", which a spreadsheet would run as a formula');
    if (no && !seen[no.toUpperCase()]) seen[no.toUpperCase()] = line;
    if (!name) why.push('no customer name');
    else if (looksLikeFormula(name)) why.push('customer name starts with "' + name.charAt(0) + '", which a spreadsheet would run as a formula');
    else if (!/[A-Za-z\u0080-￿]/.test(name)) why.push('customer name is a number, so the columns have shifted');
    if (!reg) why.push('no registration number');
    else if (reg.length > 20) why.push('registration number is ' + reg.length + ' characters long; the most is 20');
    else if (looksLikeFormula(reg)) why.push('registration number starts with "' + reg.charAt(0) + '", which a spreadsheet would run as a formula');
    else if (!/[A-Z]/.test(reg)) why.push('registration number has no letters, so the columns may have shifted');
    if (!insName) why.push('no insurer');
    else if (looksLikeFormula(insName)) why.push('insurer starts with "' + insName.charAt(0) + '", which a spreadsheet would run as a formula');
    else if (!/[A-Za-z\u0080-￿]/.test(insName)) why.push('insurer is a number, so the columns have shifted');
    if (agentRaw && looksLikeFormula(agentRaw)) why.push('owner starts with "' + agentRaw.charAt(0) + '", which a spreadsheet would run as a formula');
    else if (agentRaw && !/[A-Za-z\u0080-￿]/.test(agentRaw)) why.push('owner is "' + agentRaw.slice(0, 12) + '", a number, so the columns have shifted');
    if (!expiry) why.push('expiry date not understood (' + (get(r, 'expiry') || 'blank') + ')');
    const last = parseRupees(get(r, 'last'), PREMIUM_MIN, PREMIUM_MAX);
    const renewal = parseRupees(get(r, 'renewal'), PREMIUM_MIN, PREMIUM_MAX);
    if (!last.ok) why.push('last-year premium ' + last.err);
    if (!renewal.ok) why.push('renewal premium ' + renewal.err);
    const stRaw = get(r, 'status');
    const status: PolicyStatus | undefined = stRaw ? STATUS_IN[stRaw.toLowerCase().replace(/[^a-z]/g, '')] : 'Not contacted';
    if (stRaw && !status) why.push('status "' + stRaw.slice(0, 24) + '" not recognised');
    if (why.length || !last.ok || !renewal.ok || !status || !expiry) { reject(why.join('; ')); return; }
    if (out.length >= maxRows) {
      counts.over++;
      rejected.push({ line, no, why: 'Not loaded: one file loads at most ' + maxRows + ' policies', cells, left: true });
      return;
    }
    if (last.paise || renewal.paise) { counts.paise++; warn.push('premium in paise rounded to the rupee'); }
    if (renewal.value > last.value * 2) warn.push('renewal premium ' + inr(renewal.value) + ' is more than double last year\'s ' + inr(last.value));
    else if (renewal.value * 2 < last.value) warn.push('renewal premium ' + inr(renewal.value) + ' is less than half of last year\'s ' + inr(last.value));
    const lg = readLanguage(get(r, 'lang'), langs, fallbackLang, opts.langNames);
    if (lg.warn) { warn.push(lg.warn); counts.otherLang++; }
    const ph = readPhone(get(r, 'phone'));
    if (ph.issue) {
      warn.push(ph.issue + ': Ria will not call');
      if (ph.alreadyMasked) counts.maskedPhones++;
      else if (!get(r, 'phone')) counts.noPhone++;
      else counts.badPhone++;
    }
    const ncbRaw = get(r, 'ncb');
    let ncb = 0;
    if (ncbRaw) {
      const nm = /^(\d{1,2})(\.0+)?\s*%?$/.exec(ncbRaw);
      if (nm && Number(nm[1]) <= 50) ncb = Number(nm[1]);
      else warn.push('NCB "' + ncbRaw.slice(0, 10) + '" not understood, so Ria will not mention it');
    }
    let idv: number | null = null;
    const idvRaw = get(r, 'idv');
    if (idvRaw) {
      const iv = parseRupees(idvRaw, 1000, 100_000_000);
      if (!iv.ok) warn.push('insured value ' + iv.err + ', left out'); else idv = iv.value;
    }
    const regKey = reg.replace(/\s/g, '');
    if (regSeen[regKey]) warn.push('same registration as row ' + regSeen[regKey]); else regSeen[regKey] = line;
    let lastContact: string | null = null;
    const lcRaw = get(r, 'lastContact');
    if (lcRaw) {
      lastContact = parseImportDate(lcRaw);
      if (!lastContact) warn.push('last contact date not understood');
      else if (diffDays(today, lastContact) > 0) { warn.push('last contact date is in the future, left out'); lastContact = null; }
    }

    /* do not call: anything other than a clear "no" */
    const dncRaw = get(r, 'dnc');
    let dnc = false, dncReason = '';
    let dncListCause: Policy['dncListCause'] = null;
    const agent = cleanName(agentRaw, desk);
    if (!agentRaw) warn.push('no owner in the file, given to ' + desk);
    if (!team.has(agent)) newOwners.add(agent);
    if (!hasDnc) { dnc = true; dncListCause = 'no_column'; counts.dncNoColumn++; dncReason = 'The file has no do-not-call column, so Ria treats this customer as do not call. ' + dncRule(agent); }
    else if (!isClearNo(dncRaw)) {
      dnc = true;
      if (!dncRaw) { dncListCause = 'blank'; counts.dncBlank++; dncReason = 'Do-not-call cell left blank in the list, so Ria treats it as do not call. ' + dncRule(agent); }
      else if (isClearYes(dncRaw)) { dncListCause = 'marked'; counts.dncFile++; dncReason = 'Marked do not call in the imported list. ' + dncRule(agent); }
      else { dncListCause = 'unclear'; counts.dncUnclear++; dncReason = 'Do-not-call cell says "' + dncRaw.slice(0, 20) + '", so Ria treats it as do not call. ' + dncRule(agent); }
    }
    if (!dnc && hasCallConsent && !isClearYes(get(r, 'cCall'))) { dnc = true; dncListCause = 'no_consent'; counts.dncConsent++; dncReason = 'No call consent in the imported list. ' + dncRule(agent); }
    if (!dnc && status === 'Do not call') { dnc = true; dncListCause = 'status'; counts.dncStatus++; dncReason = 'Status in the imported list is do not call. ' + dncRule(agent); }

    /* consent per channel, with where it came from and when */
    const wa = isClearYes(get(r, 'wa'));
    const smsOk = col.cSms < 0 ? true : isClearYes(get(r, 'cSms'));
    if (!wa && !smsOk && !dnc) warn.push('no WhatsApp or SMS consent, so no payment link can be sent');
    const consent: PolicyConsent = {};
    const entry = (state: boolean, srcKey: string, dateKey: string, column: string): ConsentEntry => {
      const src = get(r, srcKey);
      const dRaw = get(r, dateKey);
      return {
        state: state ? 'y' : 'n',
        source: src && !looksLikeFormula(src) ? cleanName(src, '') : 'Renewal list, ' + column + ' column',
        at: dRaw ? parseImportDate(dRaw) : null,
      };
    };
    if (hasCallConsent) consent.call = entry(isClearYes(get(r, 'cCall')), 'cCallSrc', 'cCallDate', 'consent_call');
    if (col.wa >= 0) consent.whatsapp = entry(wa, 'waSrc', 'waDate', 'consent_whatsapp');
    if (col.cSms >= 0) consent.sms = entry(smsOk, 'cSmsSrc', 'cSmsDate', 'consent_sms');
    for (const k of ['cCallDate', 'waDate', 'cSmsDate']) {
      const d = get(r, k);
      if (d && !parseImportDate(d)) warn.push('consent date "' + d.slice(0, 20) + '" not understood, left out');
    }

    let vehicle = cleanName(get(r, 'vehicle'), 'Vehicle');
    if (looksLikeFormula(vehicle)) { warn.push('vehicle starts with "' + vehicle.charAt(0) + '", which a spreadsheet would run as a formula, so it was left out'); vehicle = 'Vehicle'; }
    const vtype = VEHICLE_TYPES.find((k) => vehicle.toLowerCase().includes(k.toLowerCase())) ?? 'vehicle';
    const ins = insurerKey(cleanName(insName, ''));
    const quotes: Quote[] = [];
    for (const [qiK, qpK, id] of [['q1ins', 'q1prem', 'Q1'], ['q2ins', 'q2prem', 'Q2']] as const) {
      const qi = get(r, qiK), qr = get(r, qpK);
      if (!qi && !qr) continue;
      const qp = parseRupees(qr, PREMIUM_MIN, PREMIUM_MAX);
      if (qi && !looksLikeFormula(qi) && qp.ok) quotes.push({ id, ins: insurerKey(cleanName(qi, '')), premium: qp.value, cover: '', hl: 'Quote supplied in the list', hlTa: 'பட்டியலில் வழங்கப்பட்ட விலை' });
      else warn.push('other quote ' + id.slice(1) + ' left out (' + (!qp.ok ? qp.err : qi ? 'insurer looks like a formula' : 'no insurer') + ')');
    }
    if (quotes.length === 1) quotes.length = 0; // the call script reads two options or none
    const scoreColumns: ScoreColumns = {};
    for (const k of SCORE_COLUMN_KEYS) { const v = get(r, k); if (v !== '' && !looksLikeFormula(v)) scoreColumns[k] = v.slice(0, 40); }
    const t = get(r, 'title').toLowerCase().replace(/\./g, '');
    const g: Policy['g'] = /^(ms|mrs|miss|f|female)$/.test(t) ? 'F' : /^(mr|m|male)$/.test(t) ? 'M' : '';
    const st: PolicyStatus = dnc ? 'Do not call' : status === 'Do not call' ? 'Not contacted' : status;
    if (status !== 'Not contacted' || lastContact) counts.history++;
    const closed = st === 'Link sent' ? 'Payment link sent' : st === 'Renewed' ? 'Renewed' : st === 'Not interested' ? 'Not interested (this cycle)' : null;
    const channel: Channel = wa ? 'whatsapp' : 'sms';
    const link: PaymentLink | null = st === 'Link sent'
      ? { id: '', amount: renewal.value, ins, sentAt: lastContact ? istIso(lastContact + 'T12:00:00+05:30') : istIso(now), status: 'open', channel, by: 'Your list' }
      : null;
    const daysLeft = diffDays(today, expiry);
    const policy: Policy = {
      no, name, nameTa: name, first: name.split(' ')[0], g, lang: lg.lang,
      vehicle, vtype, reg, last4: reg.replace(/\s/g, '').slice(-4), ins, expiry,
      last: last.value, renewal: renewal.value, ncb, agent, idv,
      dnc, dncReason: dnc ? dncReason : '', dncFromList: dnc, dncListCause: dnc ? dncListCause : null, status: st, wa,
      phone: ph.masked, phoneIssue: dnc ? '' : ph.issue,
      quotes, agreed: null, events: [], closed, leadId: null, callbackAt: null,
      urgent: daysLeft < 7 && !dnc && st === 'Not contacted',
      link, links: link ? [link] : [], holdout: false,
      counted: { reached: /^(Callback requested|Link sent|Renewed|Not interested)$/.test(st), positive: /^(Callback requested|Link sent)$/.test(st), link: st === 'Link sent' },
      paused: null, consent, lastContact, scoreColumns, source: 'your_list',
    };
    out.push(policy);
    if (ph.e164) { secrets.push({ policyNo: no, phoneE164: ph.e164 }); (phoneRows[ph.e164] ??= []).push({ line, no }); }
    if (warn.length) warnings.push({ line, no, why: warn.join('; ') });
  });

  /* one number on several policies is one person as far as contact goes: a do-not-call request on one stops them all */
  const byNo = new Map(out.map((p) => [p.no, p]));
  for (const rows of Object.values(phoneRows)) {
    if (rows.length < 2) continue;
    for (const r of rows) {
      const others = rows.filter((x) => x.no !== r.no);
      const pol = byNo.get(r.no);
      if (pol) pol.phoneShared = others.map((x) => x.no);
      warnings.push({ line: r.line, no: r.no, why: 'same phone number as ' + others.map((x) => 'row ' + x.line + ' (' + x.no + ')').join(', ') + ': a do-not-call request on one stops calls and messages on all of them' });
    }
  }
  warnings.sort((a, b) => a.line - b.line);
  const problems = rejected.filter((x) => !x.left);
  if (!out.length) {
    return refuse('No policy in the file could be loaded' +
      (problems.length ? ': ' + problems.length + (problems.length === 1 ? ' row was' : ' rows were') + ' rejected (first: row ' + problems[0].line + ', ' + problems[0].why + ')'
        : counts.outside ? ': none expires in the next ' + windowDays + ' days' : '') + '. Nothing was loaded.', rejected, headCells);
  }
  out.sort((a, b) => (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : 0));
  const summary: ImportSummary = {
    file, loaded: out.length, rejected: problems.length, outside: counts.outside, over: counts.over, warnings: warnings.length,
    dnc: out.filter((p) => p.dnc).length, blocked: out.filter((p) => p.phoneIssue).length, noQuotes: out.filter((p) => !p.quotes.length).length,
    hasDnc, headerRow: hdr.at + 1, windowDays, maxRows, counts, newOwners: [...newOwners], notes: [],
  };
  summary.notes = importNotes(summary);
  return { ok: true, policies: out, secrets, rejected, rejectsCsv: rejected.length ? rejectsCsvOf(headCells, rejected) : '', warnings, summary, newInsurers, headCells };
}

/** The notes under the import figures on the Rules screen, in the demo's words. */
export function importNotes(r: ImportSummary): string[] {
  const c = r.counts;
  const notes: string[] = [];
  if (!r.hasDnc) notes.push('The file has no do-not-call column, so every customer loaded as do not call and Ria will call nobody. Add a do_not_call column with n for customers she may call and load the list again: the new answers replace these marks.');
  else {
    const bits: string[] = [];
    if (c.dncFile) bits.push(c.dncFile + ' marked do not call');
    if (c.dncBlank) bits.push(c.dncBlank + ' left blank');
    if (c.dncUnclear) bits.push(c.dncUnclear + ' with other words such as DND or blocked');
    if (bits.length) notes.push('Do not call: ' + bits.join(', ') + '. Only n, no, false or 0 lets Ria call.');
  }
  if (c.dncConsent) notes.push(c.dncConsent + (c.dncConsent === 1 ? ' customer has' : ' customers have') + ' no call consent in the file and will not be called.');
  if (c.dncStatus) notes.push(c.dncStatus + (c.dncStatus === 1 ? ' customer has' : ' customers have') + ' the status do not call.');
  if (r.blocked) notes.push(r.blocked + (r.blocked === 1 ? ' policy has' : ' policies have') + ' no valid phone number. They are on the list, and Ria will not call them until the number is corrected.');
  if (c.maskedPhones) notes.push(c.maskedPhones + ' phone numbers arrived already hidden. Ria needs the full number from your system to call them.');
  if (c.paise) notes.push(rowsWord(c.paise) + ' had premiums in paise, rounded to the nearest rupee (₹12,000.50 becomes ₹12,001). Ria speaks and sends the rounded figure.');
  if (c.otherLang) notes.push(rowsWord(c.otherLang) + ' asked for a language Ria does not speak yet. They load in the default language.');
  if (c.history) notes.push(c.history + (c.history === 1 ? ' policy has' : ' policies have') + ' earlier contact in the file. Their status is kept, and the call queue skips anyone with a booked callback, an open payment link or a contact today.');
  if (r.newOwners.length) notes.push((r.newOwners.length === 1 ? 'One owner is' : r.newOwners.length + ' owners are') + ' not on your team list and were added as renewal owners: ' + r.newOwners.slice(0, 4).join(', ') + (r.newOwners.length > 4 ? ' and ' + (r.newOwners.length - 4) + ' more' : '') + '.');
  if (r.headerRow > 1) notes.push('Headings found on row ' + r.headerRow + '; the ' + (r.headerRow - 1 === 1 ? 'line' : r.headerRow - 1 + ' lines') + ' above were skipped.');
  if (r.over) notes.push(r.over + ' more left out because one file loads at most ' + r.maxRows + ' policies.');
  if (r.noQuotes) notes.push((r.noQuotes === r.loaded ? 'No policy has' : r.noQuotes + ' policies have no') + ' alternative quotes' + (r.noQuotes === r.loaded ? ' in the file' : '') + '. If a customer says the price is high, Ria offers a call from an advisor instead.');
  return notes;
}

/* ---------- the file's bytes ---------- */

/** Read the raw bytes first, so a spreadsheet file or the wrong text encoding gets a plain answer. */
export function decodeImport(b: Uint8Array): { text: string; error?: undefined } | { error: string; text?: undefined } {
  const has = (...sig: number[]): boolean => sig.every((x, i) => b[i] === x);
  if (!b.length) return { error: 'The file is empty.' };
  if (has(0x50, 0x4b, 0x03, 0x04)) return { error: 'This is an Excel workbook (.xlsx), not a CSV file. In Excel choose File, Save As, and pick "CSV UTF-8 (Comma delimited)", then load that file.' };
  if (has(0xd0, 0xcf, 0x11, 0xe0)) return { error: 'This is an older Excel workbook (.xls), not a CSV file. In Excel choose File, Save As, and pick "CSV UTF-8 (Comma delimited)", then load that file.' };
  if (has(0x25, 0x50, 0x44, 0x46)) return { error: 'This is a PDF, not a CSV file. Export the renewal list from your policy system as CSV.' };
  let enc = 'utf-8', start = 0;
  if (has(0xef, 0xbb, 0xbf)) start = 3;
  else if (has(0xff, 0xfe)) { enc = 'utf-16le'; start = 2; }
  else if (has(0xfe, 0xff)) { enc = 'utf-16be'; start = 2; }
  else {
    const n = Math.min(b.length, 4096);
    let nul = 0, ctl = 0, nulOdd = 0;
    for (let i = 0; i < n; i++) { const x = b[i]; if (x === 0) { nul++; if (i % 2) nulOdd++; } else if (x < 9 || (x > 13 && x < 32)) ctl++; }
    if (nul && nulOdd > n * 0.3) enc = 'utf-16le';
    else if (nul || ctl > n * 0.01) return { error: 'This file is not text, so it cannot be a CSV file. Export the renewal list from your policy system as CSV and load that file.' };
  }
  try { return { text: new TextDecoder(enc, { fatal: true }).decode(b.subarray(start)) }; }
  catch { return { error: 'The file is not saved as UTF-8 text (it looks like an older Windows encoding), so names with accents or Tamil letters would come out wrong. In Excel choose Save As, "CSV UTF-8 (Comma delimited)", and load that file.' }; }
}

/* ---------- the template ---------- */

/** The template file: every column, with two example rows dated from `now` (India time). */
export function templateCsv(now: Date, rules?: Rules): string {
  const today = istDate(now);
  const cols = contractColumns(rules ? windowDaysOf(rules) : MIN_WINDOW_DAYS);
  const ex: Record<string, [string, string]> = {
    no: ['EXAMPLE-0001', 'EXAMPLE-0002'], name: ['Example Customer One', 'Example Customer Two'], title: ['Ms', 'Mr'], phone: ['9000000001', '90000 00002'], lang: ['Tamil', 'English'],
    vehicle: ['Hatchback 1.2L Petrol', 'Motorcycle 125cc'], reg: ['TN 00 XX 0001', 'TN 00 XX 0002'], insurer: ['Insurer A', 'Insurer B'], expiry: [addDays(today, 6), addDays(today, 19)],
    last: ['18500', '1500'], renewal: ['19200', '1650'], ncb: ['35', '20'], idv: ['420000', '58000'], agent: ['Example Agent', 'Example Agent'], dnc: ['N', 'N'],
    status: ['not contacted', 'reminder sent'], lastContact: ['', addDays(today, -8)], cCall: ['y', 'y'], wa: ['y', 'n'], cSms: ['y', 'y'],
    q1ins: ['Insurer B', ''], q1prem: ['18400', ''], q2ins: ['Insurer C', ''], q2prem: ['17900', ''],
    cCallSrc: ['Proposal form', 'Proposal form'], cCallDate: [addDays(today, -340), addDays(today, -700)], waSrc: ['WhatsApp opt-in message', ''], waDate: [addDays(today, -330), ''],
    cSmsSrc: ['Proposal form', 'Proposal form'], cSmsDate: [addDays(today, -340), addDays(today, -700)],
    years_with_us: ['4', '1'], claim_last_year: ['n', 'n'], paid_days_before_expiry_last_year: ['6', '0'], other_policies: ['1', '0'], vehicle_age: ['5', '2'],
    on_loan: ['n', 'y'], cover_type: ['comprehensive', 'third party'], advisor_renewal_rate: ['78', '64'], complaint_last_year: ['n', 'n'],
  };
  return csvFile(cols.map((c) => c.head), [0, 1].map((i) => cols.map((c) => (ex[c.k] ?? ['', ''])[i])));
}

/** For the consent register and messages: a consent date in words. */
export function consentDateWords(d: string | null | undefined): string { return d ? fmtDate(d) : ''; }
