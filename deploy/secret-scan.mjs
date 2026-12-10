/* RR-219: fail when a secrets file, a secret value or a private key is tracked by git.
   Run from the repository root: node deploy/secret-scan.mjs
   Only the file, line and setting name are printed, never the value (CI logs are readable). */
import { execFileSync } from 'node:child_process';
import { readFileSync, statSync } from 'node:fs';

const NAME = '(?:SARVAM_API_KEY|LLM_API_KEY|RAZORPAY_KEY_SECRET|RAZORPAY_WEBHOOK_SECRET|META_APP_SECRET|META_TOKEN|META_VERIFY_TOKEN'
  + '|SMS_HTTP_API_KEY|CARRIER_ACCOUNT_[A-Z_]*(?:TOKEN|SECRET|KEY)|DATA_KEY|POSTGRES_PASSWORD|BOOTSTRAP_ADMIN_PASSWORD|DEMO_TEAM_PASSWORD'
  + '|HD_SSO_CLIENT_SECRET|HD_EVENTS_KEY|HD_EVENTS_HASH_SECRET)';
/* name, = or :, then a value of 8 or more characters that is not a variable, placeholder or <blank> */
const quoted = new RegExp(`\\b(${NAME})["']?\\s*[=:]\\s*(["'\`])(?![$<{])[^\\s"'\`]{8,}\\2`);
/* unquoted values: only outside program code, where a bare word is a value and not an identifier */
const bare = new RegExp(`\\b(${NAME})(?:=|:[ \\t]+)(?![$<{"'\`])[^\\s"'\`]{8,}`);
const code = /\.(?:[cm]?[jt]sx?)$/;
const privateKey = /BEGIN [A-Z0-9 ]*PRIVATE KEY/;
/* made-up values: those the tests under test/hd-events use, and the sample team's password of the demo run on one's
   own computer (docs/RUN-DEMO-WINDOWS.md). Exact strings only: no file or folder is exempt. */
const fixtures = ['throwaway-collector-credential-for-tests-0001', 'throwaway-hash-secret-for-tests-only-0002',
  'only-twenty-nine-characters-x', 'too-short-to-hide-anything', 'DemoPass12345'];

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).split('\0').filter(Boolean);
const found = [];
for (const file of files) {
  const base = file.split('/').pop();
  if (/(^|\.)env(\.|$)/.test(base) && !base.endsWith('.example')) found.push(`${file}: a secrets file is tracked by git`);
  if (base === 'package-lock.json') continue;
  /* a file deleted in the working tree, or a submodule, has nothing to read */
  if (!statSync(file, { throwIfNoEntry: false })?.isFile()) continue;
  readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
    const rest = fixtures.reduce((text, f) => text.replaceAll(f, ''), line);
    const hit = quoted.exec(rest) ?? (code.test(file) ? null : bare.exec(rest));
    if (hit) found.push(`${file}:${i + 1}: a value for ${hit[1]} looks committed`);
    if (privateKey.test(line)) found.push(`${file}:${i + 1}: a private key looks committed`);
  });
}

if (found.length) {
  console.error(found.join('\n'));
  console.error(`Secret scan failed: ${found.length} finding(s).`);
  process.exit(1);
}
console.log('Secret scan: no tracked secrets or keys.');
