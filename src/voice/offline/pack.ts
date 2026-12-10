/* The recorded voice pack (web-src/voice, made by tools/voice-pack.mjs) read on the server:
     index.json   { v: 1, langs: { <lang>: { mime, voice, clips: { "<line as shown>": ["<file>.ogg", <ms>] } } } }
     <lang>/<file>.ogg

   A line is found by its words. The pack is keyed by the line as the transcript shows it, while the voice
   facade hands a provider the line as it is spoken (numbers spelled out), so both renderings of every
   recorded line are indexed. A pack that is missing or unreadable is "not available", never an error:
   the demo still runs and the transcript still shows every line. */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { LangCode } from '../../core/kernel.js';
import { displayText } from '../../core/format.js';
import { speechText, stripMarkup } from '../text/index.js';

export interface PackClip {
  /** path of the recording relative to the pack folder, e.g. 'en/a805a9b1ba4c29e7.ogg' */
  file: string;
  /** length of the recording as the pack states it */
  ms: number;
  /** the line as the pack has it */
  text: string;
}

export interface PackLang {
  lang: LangCode;
  voice: string;
  mime: string;
  /** normalised shown line -> recording */
  clips: Map<string, PackClip>;
}

export interface VoicePack {
  dir: string;
  /** short hash of index.json: a changed pack must not be served from audio cached for the old one */
  hash: string;
  langs: Map<string, PackLang>;
}

export type PackLoad = { ok: true; pack: VoicePack } | { ok: false; reason: string };

/** clip names as tools/voice-pack.mjs writes them; anything else (a path, '..') is ignored */
const CLIP_FILE = /^[0-9a-f]{8,40}\.ogg$/;
const LANG_CODE = /^[a-z]{2,3}$/;

/** the base language of a code: 'en-IN' -> 'en' */
export function baseLang(lang: string): string {
  return String(lang).toLowerCase().split(/[-_]/)[0] ?? '';
}

/**
 * The same words written slightly differently compare equal: Unicode composition, curly and straight
 * quotes, dashes, the ellipsis character, non-breaking and repeated spaces, zero-width spaces.
 * Zero-width joiners stay: Tamil spelling can depend on them.
 */
export function normaliseLine(s: string): string {
  return String(s)
    .normalize('NFC')
    .replace(/[‘’‚‛′`´]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[‐‑‒–—−]/g, '-')
    .replace(/…/g, '...')
    .replace(/[​﻿]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** the shown form of a line, whatever form it was handed over in (shown text, or speak text with markers) */
function shownKey(text: string): string {
  return normaliseLine(displayText(stripMarkup(text)));
}

export function loadPack(packDir: string): PackLoad {
  let raw: Buffer;
  try {
    raw = readFileSync(join(packDir, 'index.json'));
  } catch {
    return { ok: false, reason: 'no voice pack at ' + join(packDir, 'index.json') };
  }
  let json: unknown;
  try { json = JSON.parse(raw.toString('utf8')); } catch { return { ok: false, reason: 'the voice pack index is not JSON' }; }
  const langsIn = isObject(json) && isObject(json.langs) ? json.langs : null;
  if (!langsIn) return { ok: false, reason: 'the voice pack index has no languages' };

  const langs = new Map<string, PackLang>();
  for (const [code, entry] of Object.entries(langsIn)) {
    const lang = code.toLowerCase();
    if (!LANG_CODE.test(lang) || !isObject(entry) || !isObject(entry.clips)) continue;
    const mime = typeof entry.mime === 'string' ? entry.mime : 'audio/ogg; codecs=opus';
    // only Ogg Opus can be decoded here; a pack in another format is not usable for that language
    if (!/^audio\/ogg\b/i.test(mime)) continue;
    const clips = new Map<string, PackClip>();
    for (const [text, clip] of Object.entries(entry.clips)) {
      if (!Array.isArray(clip) || typeof clip[0] !== 'string' || !CLIP_FILE.test(clip[0])) continue;
      const ms = Number(clip[1]);
      if (!Number.isFinite(ms) || ms <= 0) continue;
      const key = shownKey(text);
      if (key && !clips.has(key)) clips.set(key, { file: lang + '/' + clip[0], ms: Math.round(ms), text });
    }
    if (clips.size) langs.set(lang, { lang, voice: typeof entry.voice === 'string' ? entry.voice : '', mime, clips });
  }
  if (!langs.size) return { ok: false, reason: 'the voice pack has no usable recordings' };
  const hash = createHash('sha256').update(raw).digest('hex').slice(0, 10);
  return { ok: true, pack: { dir: packDir, hash, langs } };
}

/** the pack's entry for a language ('en-IN' finds 'en') */
export function packLang(pack: VoicePack, lang: LangCode): PackLang | undefined {
  return pack.langs.get(String(lang).toLowerCase()) ?? pack.langs.get(baseLang(lang));
}

/**
 * Finds recordings by their words. Lines handed over as spoken text (numbers spelled out by speechText) are
 * matched through a second index built the first time it is needed.
 */
export class PackIndex {
  private readonly spoken = new Map<string, Map<string, PackClip>>();

  constructor(readonly pack: VoicePack) {}

  find(lang: LangCode, text: string): PackClip | undefined {
    const pl = packLang(this.pack, lang);
    if (!pl) return undefined;
    const direct = pl.clips.get(normaliseLine(text)) ?? pl.clips.get(shownKey(text));
    if (direct) return direct;
    return this.spokenIndex(pl).get(normaliseLine(text));
  }

  private spokenIndex(pl: PackLang): Map<string, PackClip> {
    const have = this.spoken.get(pl.lang);
    if (have) return have;
    const m = new Map<string, PackClip>();
    for (const clip of pl.clips.values()) {
      // the script marks only a registration's last four digits to be read one by one ([[d:2291]]), so a line
      // with a four-digit number may have been spoken either way
      const forms = [clip.text, clip.text.replace(/(?<![₹\d,.:])\b(\d{4})\b(?![\d,]|[.:]\d)/g, '[[d:$1]]')];
      for (const form of forms) {
        let spoken: string;
        try { spoken = normaliseLine(speechText(form, pl.lang)); } catch { continue; }
        if (spoken && !m.has(spoken)) m.set(spoken, clip);
      }
    }
    this.spoken.set(pl.lang, m);
    return m;
  }
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
