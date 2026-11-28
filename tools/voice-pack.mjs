#!/usr/bin/env node
/* Builds the recorded voice pack the simulator's Live call screen plays: web-src/voice/
     index.json          { v, langs: { <code>: { mime, voice, clips: { "<line as shown>": ["<file>", <ms>] } } } }
     <code>/<file>.ogg   one recording per line
   from the demo's recordings (a folder per language with manifest.json and the clips; by default
   ../premium/src/voice). A line is found by its exact words as the transcript shows them, so a
   recording is only ever played for the line it was made from. `npm run build:web` copies the pack
   into the web app when it is there; without it the Live call screen shows the call as text.
   Usage: node tools/voice-pack.mjs [--from <dir>] [--langs en,ta] */
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (name, def) => { const i = process.argv.indexOf(name); return i > 0 ? process.argv[i + 1] : def; };
const from = resolve(arg('--from', join(root, '..', 'premium', 'src', 'voice')));
const langs = arg('--langs', 'en,ta').split(',').map((s) => s.trim()).filter(Boolean);
const out = join(root, 'web-src', 'voice');
const shown = (text) => String(text).replace(/\[\[d:([^\]]+)\]\]/g, '$1'); // as displayText() in src/core/format.ts

rmSync(out, { recursive: true, force: true });
const index = { v: 1, langs: {} };
for (const lang of langs) {
  const mf = join(from, lang, 'manifest.json');
  if (!existsSync(mf)) { process.stderr.write('voice-pack: no recordings for ' + lang + ' (' + mf + ')\n'); continue; }
  const man = JSON.parse(readFileSync(mf, 'utf8'));
  mkdirSync(join(out, lang), { recursive: true });
  const clips = {};
  for (const c of man.clips) {
    const file = join(from, lang, c.file);
    if (!existsSync(file)) { process.stderr.write('voice-pack: missing clip ' + file + '\n'); process.exit(1); }
    if (!/^[0-9a-f]{8,40}\.ogg$/.test(c.file)) { process.stderr.write('voice-pack: unexpected clip name ' + c.file + '\n'); process.exit(1); }
    copyFileSync(file, join(out, lang, c.file));
    clips[shown(c.text)] = [c.file, Math.round(c.ms)];
  }
  index.langs[lang] = { mime: man.mime || 'audio/ogg; codecs=opus', voice: man.voice || '', clips };
  process.stdout.write('voice-pack: ' + lang + ' ' + Object.keys(clips).length + ' recordings (' + (man.voice || 'voice not named') + ')\n');
}
if (!Object.keys(index.langs).length) { process.stderr.write('voice-pack: nothing to pack\n'); process.exit(1); }
writeFileSync(join(out, 'index.json'), JSON.stringify(index));
