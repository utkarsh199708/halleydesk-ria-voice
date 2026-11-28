/* tsc does not copy .sql files. The server looks for its migrations next to the built
   module (dist/server/db/migrations), so the build copies them there; the admin tool's
   build (dist-admin) gets its own copy. Run from the repository root by `npm run build`. */
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const from = resolve(root, 'src/server/db/migrations');
const targets = [resolve(root, 'dist/server/db/migrations'), resolve(root, 'dist-admin/src/server/db/migrations')];

if (!existsSync(from) || readdirSync(from).filter((f) => f.endsWith('.sql')).length === 0) {
  console.error('No migrations found in src/server/db/migrations; nothing to copy.');
  process.exit(1);
}
const only = process.argv[2]; // "server" or "admin": copy to one target only
for (const to of targets) {
  const isAdmin = to.includes('dist-admin');
  if ((only === 'server' && isAdmin) || (only === 'admin' && !isAdmin)) continue;
  mkdirSync(to, { recursive: true });
  cpSync(from, to, { recursive: true });
  console.log('Migrations copied to ' + to.slice(root.length + 1));
}
