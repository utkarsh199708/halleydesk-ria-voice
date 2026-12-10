/* RR-219: the CI secret scan fails on what it should, and never prints the value. */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';

const script = fileURLToPath(new URL('../../deploy/secret-scan.mjs', import.meta.url));
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });

function scan(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'hd-scan-'));
  dirs.push(dir);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
  execFileSync('git', ['init', '-q'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['add', '-A', '-f'], { cwd: dir, stdio: 'ignore' });
  const r = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' });
  return { status: r.status, out: r.stdout + r.stderr };
}

/* made up, and put together here so that this file does not trip the scan itself */
const value = ['made', 'up', 'value', '12345'].join('-');

describe('secret scan', () => {
  it.each([
    ['notes.md', `SARVAM_API_KEY=${value}`],
    ['notes.md', `LLM_API_KEY="${value}"`],
    ['compose.yml', `      CARRIER_ACCOUNT_AUTH_TOKEN: ${value}`],
    ['config.json', `{ "META_APP_SECRET": "${value}" }`],
    ['src/a.ts', `const env = { RAZORPAY_KEY_SECRET: '${value}' };`],
    ['deploy/.env.production', 'PORT=8080'],
    ['key.pem', ['-----BEGIN', 'ENCRYPTED', 'PRIVATE KEY-----'].join(' ')],
  ])('fails on %s without printing the value', (name, text) => {
    const r = scan({ [name]: text + '\n' });
    expect(r.status).toBe(1);
    expect(r.out).toContain(name);
    expect(r.out).not.toContain(value);
  });

  it('passes on examples, blanks, variables and identifiers in code', () => {
    const r = scan({
      '.env.example': 'SARVAM_API_KEY=\nDATA_KEY=\n',
      'run.sh': 'DATA_KEY=$(openssl rand -base64 32)\nPOSTGRES_PASSWORD="${DB_PASSWORD}"\n',
      'src/a.ts': 'const c = { DATA_KEY: TEST_KEY_VALUE, SARVAM_API_KEY: optional };\n',
    });
    expect(r).toMatchObject({ status: 0 });
  });
});
