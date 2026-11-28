/* Runs the web build whatever the build tool is called (tools/build-web.ts, .mts, .mjs or .js),
   so `npm run build:web` keeps working if the web owner picks a different extension.
   The result is src/web/dist, which the server serves. */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const found = ['ts', 'mts', 'mjs', 'js'].map((e) => resolve(root, 'tools/build-web.' + e)).find((p) => existsSync(p));
if (!found) {
  console.error('The web build tool (tools/build-web.*) is not in this checkout, so the web app cannot be built.');
  process.exit(1);
}
const isTs = /\.m?ts$/.test(found);
const args = isTs ? [resolve(root, 'node_modules/tsx/dist/cli.mjs'), found, ...process.argv.slice(2)] : [found, ...process.argv.slice(2)];
const r = spawnSync(process.execPath, args, { stdio: 'inherit', cwd: root });
if (r.status === 0 && !existsSync(resolve(root, 'src/web/dist/index.html'))) {
  console.error('The web build finished but src/web/dist/index.html was not produced.');
  process.exit(1);
}
process.exit(r.status ?? 1);
