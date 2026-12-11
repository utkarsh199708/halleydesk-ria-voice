#!/usr/bin/env node
/* Builds the web app from web-src/ into src/web/dist/:
     index.html   the page shell, with one stylesheet and one script linked (nothing inline:
                  the server's Content-Security-Policy allows no inline script and no <style>)
     app.css      every stylesheet in order, with the fonts as separate files
     app.js       every script in order (one shared scope, as in the demo); the live layer last (live/voice-human.js,
                  Ria's browser voice for lines with no recording, just before live/livekit.js, which uses it)
     fonts/*      the three font files
     vendor/livekit-client.js  the LiveKit browser client (node_modules/livekit-client, its UMD build, which sets the
                  global LivekitClient), loaded before app.js: the call stage uses it to take an AI call in the browser
     topbar/*     the Halley Desk top bar's stylesheets (web-src/topbar): topbar.css copied unchanged, and fit.css;
                  the page links them only when it draws the bar (web-src/js/live/topbar.js)
     voice/*      the recorded voice pack (web-src/voice, made by tools/voice-pack.mjs), when it is there:
                  the simulator's Live call screen plays it; without it the call is shown as text
     *.br, *.gz   index.html, app.css, app.js and the vendor script compressed (brotli, gzip), served as they are
   The output depends only on the sources, so two builds of the same sources are identical.
   A missing source file stops the build with an error that names it.
   Usage: node tools/build-web.mjs [--out <dir>] */
import { createHash } from 'node:crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Script } from 'node:vm';
import { brotliCompressSync, constants as zc, gzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'web-src');
const outArg = process.argv.indexOf('--out');
const out = outArg > 0 ? resolve(process.argv[outArg + 1]) : join(root, 'src', 'web', 'dist');

/* The order matters: later files replace functions of earlier ones by assignment. */
const CSS = ['base.css', 'renewals.css', 'schedule.css', 'call.css', 'leads.css', 'dashboard.css', 'features.css', 'tasks.css', 'team.css',
  'compliance.css', 'score.css', 'agents.css', 'agents2.css', 'live.css', 'livekit.css', 'responsive.css'];
const JS = ['core.js', 'outcomes.js', 'shared.js', 'renewals.js', 'schedule.js', 'call.js', 'leads.js', 'dashboard.js', 'features.js',
  'tasks.js', 'team.js', 'compliance.js', 'score-model.js', 'score.js', 'agents.js', 'agents-script.js', 'agents-tools.js', 'shell.js',
  'live/api.js', 'live/state.js', 'live/signin.js', 'live/screens.js', 'live/rules.js', 'live/team.js', 'live/voice.js', 'live/voice-human.js', 'live/livekit.js', 'live/controls.js', 'live/callboard.js', 'live/topbar.js', 'live/boot.js'];
const FONTS = [
  ['Bricolage Grotesque', 'bricolage-grotesque-latin-wght-normal.woff2', '200 800', 'latin'],
  ['Hanken Grotesk', 'hanken-grotesk-latin-wght-normal.woff2', '100 900', 'latin'],
  ['Anek Tamil', 'anek-tamil-tamil-wght-normal.woff2', '100 800', 'tamil'],
];
const RANGES = {
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+2122,U+2212,U+2215,U+FEFF,U+FFFD',
  tamil: 'U+0964-0965,U+0B82-0BFA,U+200C-200D,U+20B9,U+25CC',
};

function fail(msg) { process.stderr.write('build-web: ' + msg + '\n'); process.exit(1); }
function read(rel) {
  const p = join(src, rel);
  if (!existsSync(p)) fail('missing source file web-src/' + rel);
  return readFileSync(p, 'utf8');
}
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 12);

const fontCss = FONTS.map(([family, file, weight, range]) => {
  if (!existsSync(join(src, 'fonts', file))) fail('missing font file web-src/fonts/' + file);
  return "@font-face{font-family:'" + family + "';font-style:normal;font-weight:" + weight + ';font-display:swap;src:url(fonts/' + file + ") format('woff2');unicode-range:" + RANGES[range] + '}';
}).join('\n');
const css = fontCss + '\n' + CSS.map((f) => '/* ---- ' + f + ' ---- */\n' + read('css/' + f)).join('\n');
const js = JS.map((f) => '/* ---- ' + f + ' ---- */\n' + read('js/' + f)).join('\n');
/* the page loads app.js as a classic script: check that it compiles as one before anything is written */
try { new Script(js, { filename: 'app.js' }); } catch (e) { fail('app.js does not compile: ' + e.message); }
/* the LiveKit client as its package ships it, less the source-map comment (the map is not served) */
const LIVEKIT_SRC = join(root, 'node_modules', 'livekit-client', 'dist', 'livekit-client.umd.js');
if (!existsSync(LIVEKIT_SRC)) fail('missing node_modules/livekit-client/dist/livekit-client.umd.js (run npm ci: livekit-client is a dev dependency)');
const livekit = readFileSync(LIVEKIT_SRC, 'utf8').replace(/\n\/\/# sourceMappingURL=\S+\s*$/, '\n');
if (!/\.LivekitClient\s*=/.test(livekit.slice(0, 2000))) fail('node_modules/livekit-client/dist/livekit-client.umd.js does not set the global LivekitClient');
try { new Script(livekit, { filename: 'vendor/livekit-client.js' }); } catch (e) { fail('vendor/livekit-client.js does not compile: ' + e.message); }
const shell = read('shell.html');
if (/<script|<style|\son[a-z]+=/i.test(shell)) fail('web-src/shell.html must not contain <script>, <style> or on... handlers (the page allows no inline code)');

const html = '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
  '<title>Halley Desk Renewal Voice</title>\n<link rel="icon" href="data:,">\n<link rel="stylesheet" href="app.css?v=' + hash(css) + '">\n' +
  '<script src="vendor/livekit-client.js?v=' + hash(livekit) + '" defer></script>\n<script src="app.js?v=' + hash(js) + '" defer></script>\n</head>\n<body>\n' + shell + '\n</body>\n</html>\n';

/* a clean output folder, so a file removed from the sources does not linger */
if (existsSync(out)) for (const f of readdirSync(out)) rmSync(join(out, f), { recursive: true, force: true });
mkdirSync(join(out, 'fonts'), { recursive: true });
mkdirSync(join(out, 'vendor'), { recursive: true });
writeFileSync(join(out, 'index.html'), html);
writeFileSync(join(out, 'app.css'), css);
writeFileSync(join(out, 'app.js'), js);
writeFileSync(join(out, 'vendor', 'livekit-client.js'), livekit);
for (const [, file] of FONTS) copyFileSync(join(src, 'fonts', file), join(out, 'fonts', file));
/* the top bar's stylesheets, as they are: topbar.css must stay byte for byte the shared copy */
const TOPBAR = ['topbar.css', 'fit.css'];
mkdirSync(join(out, 'topbar'), { recursive: true });
for (const file of TOPBAR) {
  if (!existsSync(join(src, 'topbar', file))) fail('missing source file web-src/topbar/' + file);
  copyFileSync(join(src, 'topbar', file), join(out, 'topbar', file));
}
const voicePack = existsSync(join(src, 'voice', 'index.json'));
if (voicePack) cpSync(join(src, 'voice'), join(out, 'voice'), { recursive: true });
/* compressed once here, at the best ratio, so the server sends them without compressing on every request
   (the fonts are already compressed: woff2) */
for (const [name, text] of [['index.html', html], ['app.css', css], ['app.js', js], ['vendor/livekit-client.js', livekit]]) {
  const buf = Buffer.from(text);
  writeFileSync(join(out, name + '.br'), brotliCompressSync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 11, [zc.BROTLI_PARAM_SIZE_HINT]: buf.length } }));
  writeFileSync(join(out, name + '.gz'), gzipSync(buf, { level: 9 }));
}
process.stdout.write('build-web: ' + out + ' (index.html, app.css ' + Math.round(css.length / 1024) + ' KB, app.js ' + Math.round(js.length / 1024) + ' KB, ' + FONTS.length + ' fonts, LiveKit client ' + Math.round(livekit.length / 1024) + ' KB' + (voicePack ? ', recorded voice pack' : '') + ')\n');
