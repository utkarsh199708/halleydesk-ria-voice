/* =====================================================================
   Ria's voice when this browser speaks a line itself (SPEECH=offline: a line with no recording, which today is
   every Hindi and Hinglish line and any English or Tamil line outside the recorded pack).

   Three things make the browser's voice sound less like a machine reading text:
   1. The voice. vhPickVoice ranks speechSynthesis.getVoices() for the language: natural (neural) voices first
      (Microsoft Edge's "Online (Natural)" voices such as Neerja, Swara, Pallavi; macOS "Premium"/"Enhanced"),
      then Google's network voices in Chrome, then the computer's own voices; a female voice for Ria; an Indian
      locale first. A man's voice is used only when there is no other. In practice:
        Hindi and Hinglish: Microsoft Swara Online (Natural) (Edge), other hi-IN natural voices, Google हिन्दी
          (Chrome, needs the internet), then Microsoft Kalpana (Windows, robotic), Microsoft Hemant last.
        English: Microsoft Neerja Online (Natural) (Edge, en-IN), Google UK English Female, Google US English,
          then Microsoft Heera (Windows, en-IN), Microsoft Ravi last.
      Once a voice has spoken for a language, Ria keeps it for that language on this page (a voice list that
      changes later does not change her voice mid-call); the person's own choice on the call stage wins.
   2. The words. Amounts are said the way a person says them ("16,600 rupees", "1 lakh 44 thousand 170 rupees"),
      a registration number or the last digits of one are read digit by digit, "AI" is read as the letters A.I.
   3. The rhythm. The line is spoken as ONE utterance, so the voice keeps its own sentence rhythm and an online
      voice (Edge's natural voices fetch their audio over the network for each utterance) is asked once per line.
      Only a line longer than VH_MAX_CHUNK characters is cut, at its sentence ends (a sentence that alone is too
      long at its commas), with no pause added between the pieces: Chrome stops some voices after about 15
      seconds of one utterance, and speechSynthesis.resume() is called while she speaks for the same reason.
      The pace is tuned to the kind of voice: natural voices at their own pace, older voices a little slower.
   4. The tone. Each line comes with the tone a person would say it in (ria.line `tone`, from
      src/core/langs/tone.ts): an apology a little slower and softer, amounts and dates slower so each figure is
      heard once, a question with a touch more lift (its rise comes from the question mark), a greeting or thanks
      a little quicker and brighter. The changes are small on purpose (rate within 0.85 to 1.1, pitch within 0.95
      to 1.05 of the voice's own): natural voices sound processed when pushed further. Lines said together in one
      utterance take the tone that matters most (an apology is never said brightly, figures never hurried).
      Pauses: nothing is added before her first line of a reply (the recognizer's final result already comes
      well after the person stops, longer than the gap people leave between turns), and between lines said back
      to back at most VH_GAP_MAX_MS (after an apology or a warm line, before figures); lines said in one
      utterance pause at their own full stops, which costs no time. No words are added: acknowledgements are the
      script's own approved lines (ack1..3, empathy1..2).
   5. The first word. vhWarm asks the voice for a silent utterance (volume 0, a lone full stop) when the call
      joins, so an online voice has its connection open before her first line; it says nothing and is not a line.

   Hinglish (hg): the caption is in Roman letters, but the server sends each script line's spoken form in
   Devanagari (ria.line `speak`, `speakLang` hi-IN), so Hinglish is spoken by the same Hindi voice as Hindi:
   Hindi and Hinglish are one voice family here (vhVoiceLang), with one choice of voice kept for both
   (localStorage 'ria.voice.hi'). Every browser voice reads Roman letters with English spelling rules, a Hindi
   voice too, which is why Roman Hinglish sounded wrong. Only when the browser has no Hindi voice at all is a
   Hinglish line read from its Roman caption by the English voice (vhSpeak's `caption`), and the call-stage note
   says so. Not listened to in this workspace (its headless browser has no voices); the person can pick another
   voice on the call stage.

   Everything above the "speaking" section is pure (no page, no speech), so test/web/voice-human.test.ts runs it
   in Node.
   ===================================================================== */
const VH_NAMES = { en: 'English', hg: 'Hinglish', hi: 'Hindi', ta: 'Tamil' };
const VH_RUPEES = { en: ['rupee', 'rupees'], hg: ['rupaya', 'rupaye'], hi: ['रुपया', 'रुपये'], ta: ['ரூபாய்', 'ரூபாய்'] };
/* a line longer than this is spoken in pieces cut at sentence ends (Chrome stops some voices after about 15
   seconds of one utterance); a line up to this length is one utterance */
const VH_MAX_CHUNK = 220;
/* the warm-up: what it says (a lone full stop, at volume 0: nothing to hear) and how long it may take at most */
const VH_WARM_TEXT = '.';
const VH_WARM_MAX_MS = 4000;
const VH_RESUME_MS = 4000;
const VH_VOICES_WAIT_MS = 1500;
const VH_ABBR = new Set(['mr', 'mrs', 'ms', 'dr', 'rs', 'no', 'st', 'vs', 'sr', 'jr', 'smt', 'shri', 'etc']);
/* female and male names of the voices browsers ship (Edge, Windows, macOS, Chrome); "female" is tested first,
   because it contains "male" */
const VH_FEMALE = /\b(female|woman|neerja|swara|kavya|aarti|ananya|aashi|heera|kalpana|pallavi|shruti|zira|jenny|aria|sonia|libby|hazel|susan|samantha|veena|lekha|vani|karen|moira|tessa|fiona|serena|emma|ava|allison|michelle|natasha|clara|maisie|sara|catherine|nicky|kanya)\b/i;
const VH_MALE = /\b(male|prabhat|madhur|ravi|hemant|valluvar|david|mark|guy|ryan|thomas|george|rishi|daniel|aarav|kunal|rehaan|arjun|aaron|christopher|eric|roger|steffan|brian|andrew|william|alex|fred|aditya|rahul|james|oliver|tom)\b/i;
/* Edge's natural Indian women's voices, named in the product owner's request */
const VH_PREFERRED = /\b(neerja|swara|kavya|aarti|ananya|pallavi)\b/i;

function vhLangName(lang) {
  if (VH_NAMES[lang]) return VH_NAMES[lang];
  try { if (typeof langName === 'function') return langName(lang); } catch (e) { /* not loaded */ }
  return String(lang || '');
}
/* the language whose voices speak a language's lines: Hinglish is spoken from Devanagari by a Hindi voice */
function vhVoiceLang(lang) { return lang === 'hg' ? 'hi' : (lang || 'en'); }
function vhLocale(lang) { return vhVoiceLang(lang) + '-IN'; }
function vhNormLocale(l) { return String(l || '').toLowerCase().replace(/_/g, '-'); }

/* 3 natural (neural), 2 a network voice (Google's in Chrome), 1 a voice of the computer, 0 eSpeak */
function vhQuality(v) {
  const n = String((v && v.name) || '');
  if (/\b(natural|neural|online|premium|enhanced|wavenet)\b/i.test(n)) return 3;
  if (/espeak/i.test(n)) return 0;
  if (/^google\b/i.test(n) || (v && v.localService === false)) return 2;
  return 1;
}
/* 1 female, -1 male, 0 not known */
function vhGender(v) {
  const n = String((v && v.name) || '');
  if (VH_FEMALE.test(n)) return 1;
  if (VH_MALE.test(n)) return -1;
  if (/^google (us english|हिन्दी|hindi)(\s|$)/i.test(n)) return 1;
  return 0;
}
/* how well the voice's locale fits the language; -1 when it cannot speak it */
function vhLocaleScore(voiceLang, lang) {
  const l = vhNormLocale(voiceLang), base = l.split('-')[0], vl = vhVoiceLang(lang);
  if (vl === 'en') return l === 'en-in' ? 40 : l === 'en-gb' ? 25 : l === 'en-us' ? 20 : base === 'en' ? 10 : -1;
  return l === vl + '-in' ? 40 : base === vl ? 35 : -1;
}
/* the voices that can speak the language, best first; each { voice, score, quality, gender } */
function vhRank(voices, lang) {
  const out = [];
  (voices || []).forEach((v, i) => {
    const loc = vhLocaleScore(v && v.lang, lang); if (loc < 0) return;
    const quality = vhQuality(v), gender = vhGender(v);
    const score = quality * 100 + loc + (gender > 0 ? 30 : gender < 0 ? -400 : 0) + (VH_PREFERRED.test(v.name || '') ? 10 : 0) + (v.default ? 1 : 0);
    out.push({ voice: v, score, quality, gender, i });
  });
  return out.sort((a, b) => b.score - a.score || a.i - b.i);
}
/* rate and pitch per kind of voice: natural voices at their own pace; older voices a little slower, which is
   what makes them sound less clipped */
function vhTune(v) {
  if (!v) return { rate: 0.95, pitch: 1 };
  const q = vhQuality(v), f = vhGender(v) > 0;
  /* natural and Google's voices at their own pace and pitch: changing either is what makes them sound synthetic */
  if (q >= 2) return { rate: 1, pitch: 1 };
  if (q === 1) return { rate: 0.93, pitch: f ? 1.03 : 1 };
  return { rate: 0.9, pitch: 1 };
}

/* ---------- the tone ---------- */
/* rate, pitch and volume per tone, multiplied with the voice's own (vhTune). Why these values:
   - natural voices (Edge "Online (Natural)", whose rate and pitch become the synthesizer's relative prosody, and
     Google's network voices in Chrome) keep their quality for small changes, a few per cent, and start to sound
     stretched or processed beyond about 10 % in rate and 5 % in pitch, so every tone stays inside that;
   - apology 0.93 / 0.97 / volume 0.9: slower, a little lower and softer is how a person sounds sorry, and a lower
     volume also gives the microphone less of her voice to hear back from laptop speakers;
   - important 0.92: about 8 % slower, so an amount, a date or the last digits are heard the first time; the pitch
     stays, as emphasis by pitch on a natural voice sounds put on;
   - warm 0.96 / 0.99: a shade slower and lower, unhurried;
   - question pitch 1.02: the rise itself comes from the question mark (natural voices model it); a touch of lift
     keeps a question from sounding like a statement on older voices;
   - bright 1.04 / 1.03: greetings and thanks a little quicker and higher, as people sound when they smile. */
const VH_TONE = {
  neutral: { rate: 1, pitch: 1, volume: 1 },
  warm: { rate: 0.96, pitch: 0.99, volume: 1 },
  apology: { rate: 0.93, pitch: 0.97, volume: 0.9 },
  important: { rate: 0.92, pitch: 1, volume: 1 },
  question: { rate: 1, pitch: 1.02, volume: 1 },
  bright: { rate: 1.04, pitch: 1.03, volume: 1 },
};
/* which tone carries lines said as one utterance: the one that matters most to the person hearing it (the same
   order as joinTones in src/core/langs/tone.ts) */
const VH_TONE_WEIGHT = { neutral: 0, bright: 1, question: 2, warm: 3, important: 4, apology: 5 };
const VH_RATE_MIN = 0.85, VH_RATE_MAX = 1.1, VH_PITCH_MIN = 0.95, VH_PITCH_MAX = 1.05;
/* the most silence ever added between two of her lines said back to back, and how soon after the last one ended a
   line counts as following it (later than that the person has spoken or time has passed: nothing is added) */
const VH_GAP_MAX_MS = 150;
const VH_BACK_TO_BACK_MS = 400;

function vhIsTone(t) { return typeof t === 'string' && Object.prototype.hasOwnProperty.call(VH_TONE, t); }
/* one tone for a line, or for lines said together (an array); neutral for anything not known */
function vhJoinTone(t) {
  const list = Array.isArray(t) ? t : [t];
  let best = 'neutral';
  list.forEach(x => { if (vhIsTone(x) && VH_TONE_WEIGHT[x] > VH_TONE_WEIGHT[best]) best = x; });
  return best;
}
function vhClamp(v, lo, hi) { return Math.round(Math.min(hi, Math.max(lo, v)) * 100) / 100; }
/* rate, pitch and volume for a voice saying a line in a tone */
function vhProsody(v, tone) {
  const base = vhTune(v), t = VH_TONE[vhJoinTone(tone)];
  return {
    rate: vhClamp(base.rate * t.rate, VH_RATE_MIN, VH_RATE_MAX),
    pitch: vhClamp(base.pitch * t.pitch, VH_PITCH_MIN, VH_PITCH_MAX),
    volume: t.volume,
  };
}
/* the text as the tone wants it said: a question that lost its question mark gets it back (the voice's rise
   comes from it); in a line of figures a semicolon or a colon becomes a comma, where every voice takes a breath.
   Words are never added or changed. */
function vhToneText(t, tone) {
  let s = String(t || '').trim();
  if (!s) return s;
  const k = vhJoinTone(tone);
  if (k === 'question' && !/[.?!।…"'”’)]$/.test(s)) s += '?';
  if (k === 'important') s = s.replace(/\s*;\s*/g, ', ').replace(/(\D):\s+/g, '$1, ');
  return s;
}
/* the silence before a line that follows another of hers said a moment ago (prev: that line's tone; null when
   nothing was said just before, which is the start of a reply: no pause, the person is waiting). After an apology
   or a warm line the words are given a moment to land; before figures a short breath. Never more than
   VH_GAP_MAX_MS. */
function vhGapMs(prev, next) {
  if (!prev) return 0;
  const p = vhJoinTone(prev), n = vhJoinTone(next);
  let ms = 0;
  if (p === 'apology' || p === 'warm') ms = 150;
  else if (n === 'important') ms = 120;
  return Math.min(VH_GAP_MAX_MS, ms);
}

/* ---------- the words ---------- */
function vhSpaceDigits(d) { return String(d).replace(/\D/g, '').split('').join(' '); }
/* "1,44,170" -> "1 lakh 44 thousand 170" in English and Hinglish (every English voice reads that right; Indian
   grouping read by a British or American voice is not); smaller amounts keep their digits. Hindi and Tamil
   voices read Indian grouping themselves. */
function vhAmount(n, lang) {
  const raw = String(n).replace(/,/g, '');
  const m = /^(\d+)(\.\d+)?$/.exec(raw); if (!m) return n;
  const v = Number(m[1]);
  if (m[2]) return n;
  /* grouped as written in India (for less than a lakh the same as everywhere), so it is read as an amount and
     never as a string of digits */
  if ((lang !== 'en' && lang !== 'hg') || v < 100000) return vhGroupIN(m[1]);
  const parts = [], crore = Math.floor(v / 1e7), lakh = Math.floor((v % 1e7) / 1e5), th = Math.floor((v % 1e5) / 1000), rest = v % 1000;
  if (crore) parts.push(crore + ' crore');
  if (lakh) parts.push(lakh + ' lakh');
  if (th) parts.push(th + ' thousand');
  if (rest) parts.push(String(rest));
  return parts.join(' ');
}
function vhGroupIN(d) {
  const s = String(d); if (s.length <= 3) return s;
  const last = s.slice(-3), head = s.slice(0, -3);
  return head.replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + last;
}
function vhRupees(n, lang) {
  const w = VH_RUPEES[lang] || VH_RUPEES.en;
  return vhAmount(n, lang) + ' ' + (String(n).replace(/,/g, '') === '1' ? w[0] : w[1]);
}
/* the line as this browser should say it: markers resolved, amounts, numbers to read digit by digit, "AI" */
function vhSpeechText(text, lang) {
  let t = String(text == null ? '' : text);
  /* a Hinglish line's spoken form is Devanagari: its words are Hindi words for the Hindi voice */
  if (lang === 'hg' && /[\u0900-\u097F]/.test(t)) lang = 'hi';
  t = t.replace(/\[\[d:([^\]]+)\]\]/g, (_m, d) => vhSpaceDigits(d));
  t = t.replace(/\[\[[a-z]+:([^\]]*)\]\]/gi, '$1');
  t = t.replace(/\[([^\]]+)\]\(\/[^)]*\/\)/g, '$1');
  /* ₹16,600 / Rs. 16,600 / INR 16600 / ₹16,600/- */
  t = t.replace(/(?:₹|\bRs\.?|\bINR)\s?(\d[\d,]*(?:\.\d+)?)(?:\s?\/-)?/g, (_m, n) => vhRupees(n, lang));
  /* a registration number: TN 09 AB 1234, MH12AB1234 -> letters and digits one by one, a pause between groups */
  t = t.replace(/\b([A-Z]{2})[ -]?(\d{1,2})[ -]?([A-Z]{1,3})[ -]?(\d{1,4})\b/g,
    (_m, a, b, c, d) => [a, b, c, d].map(g => g.split('').join(' ')).join(', '));
  /* the last digits of a registration or policy number */
  t = t.replace(/\b(ending(?: in| with)?|ends? (?:in|with)|last (?:four|4) digits?|number|no\.|aakhri|akhri)(\s+)(\d{2,})\b/gi, (_m, w, s, d) => w + s + vhSpaceDigits(d));
  t = t.replace(/(अंक|नंबर|नम्बर)(\s+)(\d{2,})/g, (_m, w, s, d) => w + s + vhSpaceDigits(d));
  /* a long number with no grouping (a policy or phone number) is never an amount */
  t = t.replace(/(^|[^\d,.])(\d{5,})(?![\d,])/g, (_m, p, d) => p + vhSpaceDigits(d));
  /* "AI" as the two letters, not as a word */
  const ai = lang === 'hi' ? 'एआई' : 'A.I.';
  t = t.replace(/(^|[^\p{L}\p{N}.])AI\.?(?![\p{L}\p{N}])/gu, (_m, p) => p + ai);
  t = t.replace(/\s&\s/g, lang === 'hi' ? ' और ' : lang === 'hg' ? ' aur ' : ' and ');
  t = t.replace(/\s+[—–]\s+/g, ', ').replace(/[—–]/g, ', ');
  return t.replace(/\s+/g, ' ').replace(/\s+([,.?!।])/g, '$1').trim();
}
/* sentences, keeping "Mr.", "Rs." and "A.I." inside theirs; each { text, end } where end is the closing mark */
function vhSentences(t) {
  const out = [], re = /([.?!।]+)(["'”’)]*)(\s+|$)/g;
  let start = 0, m;
  while ((m = re.exec(t))) {
    const before = t.slice(start, m.index), last = (/(\S+)$/.exec(before) || ['', ''])[1];
    const abbr = m[1] === '.' && m[3] && (VH_ABBR.has(last.toLowerCase()) || /^(?:[A-Za-z]\.)*[A-Za-z]$/.test(last) || /^(?:\S\.)+\S$/.test(last));
    if (abbr) continue;
    const text = t.slice(start, m.index + m[1].length + m[2].length).trim();
    if (text) out.push({ text, end: m[1].slice(-1) });
    start = re.lastIndex;
    if (re.lastIndex >= t.length) break;
  }
  const rest = t.slice(start).trim();
  if (rest) out.push({ text: rest, end: '' });
  return out;
}
/* a long sentence in pieces of at most `max` characters, cut after a comma, semicolon or colon where it can be */
function vhClauses(s, max) {
  if ([...s].length <= max) return [s];
  const bits = s.split(/(?<=[,;:])\s+/), out = [];
  let cur = '';
  bits.forEach(b => {
    const next = cur ? cur + ' ' + b : b;
    if ([...next].length <= max || !cur) cur = next;
    else { out.push(cur); cur = b; }
  });
  if (cur) out.push(cur);
  /* a piece still too long (no commas) is cut at the last space before the limit */
  const fin = [];
  out.forEach(p => {
    let r = p;
    while ([...r].length > max) {
      const head = [...r].slice(0, max).join('');
      let cut = head.lastIndexOf(' '); if (cut <= 0) cut = head.length;
      fin.push(r.slice(0, cut).trim()); r = r.slice(cut).trim();
    }
    if (r) fin.push(r);
  });
  return fin;
}
/* what is spoken: the whole line as one piece when it is up to `max` characters, else pieces of whole sentences
   of at most `max` characters (a sentence longer than that cut at its commas); no pause between pieces. `tone`
   (optional) as in vhToneText. */
function vhChunks(text, lang, max, tone) {
  const lim = max || VH_MAX_CHUNK, t = vhToneText(vhSpeechText(text, lang), tone);
  if (!t) return [];
  if ([...t].length <= lim) return [{ text: t }];
  const out = [];
  let cur = '';
  vhSentences(t).forEach(s => {
    vhClauses(s.text, lim).forEach(p => {
      const next = cur ? cur + ' ' + p : p;
      if ([...next].length <= lim) cur = next;
      else { if (cur) out.push({ text: cur }); cur = p; }
    });
  });
  if (cur) out.push({ text: cur });
  return out;
}
/* the one-line note on the call stage. used: [{ lang, name, quality, caption }] (name '' when the browser has no
   voice for the language; caption true when a Hinglish line was read from its Roman letters because the browser
   has no Hindi voice); edge: the page is open in Microsoft Edge; who: the assistant's name */
function vhNoteText(used, edge, who) {
  const n = who || 'Ria';
  if (!used || !used.length) return '';
  const langs = used.map(u => vhLangName(u.lang));
  const list = langs.length > 1 ? langs.slice(0, -1).join(', ') + ' and ' + langs[langs.length - 1] : langs[0];
  const same = used.every(u => u.name === used[0].name);
  const nameOf = u => u.name || 'none in this browser, so these lines may be silent';
  const head = same ? n + '\'s voice for ' + list + ' lines: ' + nameOf(used[0]) + '.'
    : n + '\'s voice for lines without a recording: ' + used.map(u => vhLangName(u.lang) + ', ' + nameOf(u)).join('; ') + '.';
  const hindi = used.some(u => vhVoiceLang(u.lang) === 'hi');
  const caption = used.some(u => u.caption) ? ' This browser has no Hindi voice, so Hinglish is read from its English letters.' : '';
  const voiced = used.filter(u => u.name);
  if (voiced.length && voiced.every(u => u.quality >= 3) && !caption) return head + ' This is one of the browser\'s natural voices; connect Sarvam to hear the same voice as her recorded lines.';
  const where = hindi
    ? 'Microsoft Edge (natural voices: Swara for Hindi, Neerja for English), or Chrome with an internet connection (Google हिन्दी)'
    : 'Microsoft Edge (natural voices: Neerja for English, Pallavi for Tamil)';
  /* the computer's own voices (Windows: Kalpana, Hemant, Heera, Ravi) are the robotic ones */
  const robotic = voiced.some(u => u.quality <= 1);
  if (robotic) {
    return head + caption + ' This is a voice installed on this computer and it sounds robotic. For a natural voice ' +
      (edge ? 'make sure this computer is online (Edge\'s natural voices need the internet), or connect Sarvam.' : 'open this page in ' + where + ', or connect Sarvam.');
  }
  const google = voiced.some(u => u.quality === 2) ? ' Google\'s voices need the internet.' : '';
  return head + caption + google + (edge ? ' For a more natural voice, connect Sarvam.' : ' For the most natural voice open this page in Microsoft Edge (it has natural Indian voices), or connect Sarvam.');
}

/* ---------- speaking (needs the page) ---------- */
/* last: { at, tone } of the line that ended last (not one that was cancelled), for the pause before the next */
const VH = { current: null, cancelledAt: 0, waiting: [], warm: null, last: null };
function vhApi() { return typeof window !== 'undefined' && window.speechSynthesis && window.SpeechSynthesisUtterance ? window.speechSynthesis : null; }
function vhVoices() { const t = vhApi(); try { return (t && t.getVoices()) || []; } catch (e) { return []; } }
function vhIsEdge() { return typeof navigator !== 'undefined' && /\bEdg\//.test(navigator.userAgent || ''); }
/* the choice is kept per voice family: one for Hindi and Hinglish, so both are said in the same voice */
function vhChoice(lang) { try { return localStorage.getItem('ria.voice.' + vhVoiceLang(lang)) || ''; } catch (e) { return ''; } }
function vhSetChoice(lang, name) {
  const vl = vhVoiceLang(lang);
  try { if (name) localStorage.setItem('ria.voice.' + vl, name); else localStorage.removeItem('ria.voice.' + vl); } catch (e) { /* kept for this page only */ }
  VH['pick:' + vl] = name || '';
  /* a new choice (or "most natural available") is used from her next line */
  delete VH['lock:' + vl];
}
/* the voice Ria uses for the language in this browser: the person's own choice when it is still there, else the
   best ranked; null when the browser has no voice for it */
function vhPickVoice(lang, voices) {
  const list = voices || vhVoices(), vl = vhVoiceLang(lang);
  const fits = (name) => { const v = name ? list.find(x => x.name === name) : null; return v && vhLocaleScore(v.lang, lang) >= 0 ? v : null; };
  const own = fits(VH['pick:' + vl] !== undefined ? VH['pick:' + vl] : vhChoice(lang));
  if (own) return own;
  /* the voice she has already spoken this language in on this page */
  const kept = fits(VH['lock:' + vl]);
  if (kept) return kept;
  const ranked = vhRank(list, lang);
  return ranked.length ? ranked[0].voice : null;
}
/* the voice for a Hinglish line when the browser has no Hindi voice: the English one, reading the Roman caption */
function vhFallbackVoice(lang, voices) { return lang === 'hg' ? vhPickVoice('en', voices) : null; }
/* Chrome fills its list of voices after the page loads and says so with 'voiceschanged' */
function vhWhenVoices(cb) {
  const t = vhApi();
  if (!t || vhVoices().length) { cb(); return; }
  let done = false;
  const go = () => { if (done) return; done = true; try { t.removeEventListener('voiceschanged', go); } catch (e) { /* old browser */ } cb(); };
  try { t.addEventListener('voiceschanged', go); } catch (e) { /* old browser: the timer below */ }
  setTimeout(go, VH_VOICES_WAIT_MS);
}
if (vhApi()) { try { vhVoices(); vhApi().addEventListener('voiceschanged', () => { VH.loaded = true; }); } catch (e) { /* listed later */ } }

function vhStop() {
  const h = VH.current; if (h) h.cancel();
  const t = vhApi(); if (!t) return;
  try { if (t.speaking || t.pending) { t.cancel(); VH.cancelledAt = Date.now(); } } catch (e) { /* nothing to stop */ }
}
/* The voice warmed up when a call joins: one silent utterance (volume 0, a lone full stop) in the voice her lines
   in `lang` will use, so an online voice (Edge's natural voices, Google's in Chrome) opens its connection before
   her first line instead of during it. It says nothing, so her first words are still her first line (the AI
   assistant sentence); it is not a line, so the server is not told about it and the microphone is not paused.
   Not done when something is already being said. A line that comes meanwhile is queued behind it by the browser
   (cancelling it could drop the connection being opened). Returns { done } or null. */
function vhWarm(lang) {
  const tts = vhApi(); if (!tts || VH.warm || VH.current) return null;
  try { if (tts.speaking || tts.pending) return null; } catch (e) { return null; }
  const w = { done: false, u: null, voice: null, timer: 0 };
  VH.warm = w;
  const end = () => { if (w.done) return; w.done = true; clearTimeout(w.timer); if (VH.warm === w) VH.warm = null; };
  vhWhenVoices(() => {
    if (w.done) return;
    /* a line began first: it opens the voice itself */
    if (VH.current) { end(); return; }
    const v = vhPickVoice(lang);
    if (!v) { end(); return; }
    const u = new window.SpeechSynthesisUtterance(VH_WARM_TEXT);
    u.voice = v; u.lang = v.lang; u.volume = 0; u.rate = 1; u.pitch = 1;
    u.onend = end; u.onerror = end;
    /* kept on the handle: Chrome drops the events of an utterance that is no longer referenced */
    w.u = u; w.voice = v;
    w.timer = setTimeout(end, VH_WARM_MAX_MS);
    try { tts.speak(u); } catch (e) { end(); }
  });
  return w;
}
/* Speaks the line, as one utterance (vhChunks). Returns a handle { cancel(), voice, done } at once (null without speech
   synthesis); onvoice(handle) once the voice is chosen (handle.voice, null when the browser has none for the
   language; handle.caption true when the caption is read instead, see below), onstart(handle) when the first
   piece starts, onend(handle) when the last one ends or speaking fails (handle.error), never after cancel().
   o.caption: the line as shown (Hinglish in Roman letters), read by the English voice when the browser has no
   voice for the spoken form's language. o.tone: the line's tone (ria.line `tone`), or the tones of the lines said
   together in this utterance (an array); neutral when absent. */
function vhSpeak(text, lang, o) {
  const tts = vhApi(); if (!tts) return null;
  const opts = o || {};
  const tone = vhJoinTone(opts.tone);
  let chunks = vhChunks(text, lang, 0, tone); if (!chunks.length) return null;
  if (VH.current) VH.current.cancel();
  const h = { voice: null, done: false, cancelled: false, started: false, caption: false, error: '', u: null, timer: 0, watch: 0, keep: 0, lang, tone, gapMs: 0 };
  const clear = () => { clearTimeout(h.timer); clearTimeout(h.watch); clearInterval(h.keep); };
  const finish = () => {
    if (h.done || h.cancelled) return;
    h.done = true; clear(); if (VH.current === h) VH.current = null;
    VH.last = { at: Date.now(), tone };
    if (opts.onend) opts.onend(h);
  };
  h.cancel = () => {
    if (h.cancelled || h.done) return;
    h.cancelled = true; clear();
    if (VH.current === h) {
      VH.current = null;
      try { tts.cancel(); VH.cancelledAt = Date.now(); } catch (e) { /* nothing to stop */ }
    }
  };
  VH.current = h;
  const next = (i) => {
    if (h.cancelled || h.done) return;
    if (i >= chunks.length) { finish(); return; }
    const c = chunks[i];
    const u = new window.SpeechSynthesisUtterance(c.text);
    const tune = vhProsody(h.voice, tone);
    u.lang = h.voice ? h.voice.lang : h.caption ? 'en-IN' : vhLocale(lang);
    if (h.voice) u.voice = h.voice;
    u.rate = tune.rate; u.pitch = tune.pitch; u.volume = tune.volume;
    let settled = false;
    const go = () => {
      if (settled) return; settled = true; clearTimeout(h.watch);
      if (h.cancelled || h.done) return;
      next(i + 1);
    };
    u.onstart = () => { if (!h.started && !h.cancelled) { h.started = true; if (opts.onstart) opts.onstart(h); } };
    u.onend = go;
    u.onerror = (e) => {
      if (h.cancelled) return;
      const err = (e && e.error) || 'failed';
      if (err === 'interrupted' || err === 'canceled') return;
      /* the browser will not speak at all: stop rather than try every piece */
      if (/not-allowed|unavailable/.test(err)) { settled = true; h.error = err; finish(); return; }
      go();
    };
    /* some voices never say they finished (Chrome's network voices): move on after a generous time */
    h.watch = setTimeout(go, Math.round(([...c.text].length * 110) / tune.rate) + 3000);
    /* the utterance is kept on the handle: Chrome drops the events of one that is no longer referenced */
    h.u = u;
    try { tts.speak(u); } catch (e) { go(); }
  };
  vhWhenVoices(() => {
    if (h.cancelled) return;
    h.voice = vhPickVoice(lang);
    if (!h.voice && opts.caption) {
      const alt = vhFallbackVoice(lang), said = alt ? vhChunks(opts.caption, lang, 0, tone) : [];
      if (alt && said.length) { h.voice = alt; h.caption = true; chunks = said; }
    }
    /* Ria keeps this voice for the language on this page */
    if (h.voice && !h.caption) VH['lock:' + vhVoiceLang(lang)] = h.voice.name;
    if (opts.onvoice) opts.onvoice(h);
    h.keep = setInterval(() => { try { if (!h.cancelled && !h.done) tts.resume(); } catch (e) { /* nothing paused */ } }, VH_RESUME_MS);
    /* Chrome can drop an utterance given in the same moment as a cancel; a line right after another of hers
       keeps the short pause its tones ask for (vhGapMs), counted from the end of that line */
    const now = Date.now(), last = VH.last, since = last ? now - last.at : Infinity;
    h.gapMs = since < VH_BACK_TO_BACK_MS ? Math.max(0, vhGapMs(last.tone, tone) - since) : 0;
    const wait = Math.max(h.gapMs, 60 - (now - VH.cancelledAt));
    if (wait > 0) h.timer = setTimeout(() => next(0), wait); else next(0);
  });
  return h;
}
