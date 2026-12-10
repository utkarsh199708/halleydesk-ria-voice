/* RR-329: with DEMO_DATA_ONLY the import refuses real-looking numbers, accepts made-up and masked ones, and no
   reply or Activity entry shows a full number. The scan finds a full number in text. */
import { rm } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { nonDemoNumbers, scanForPersonalData } from '../../src/server/demo-data.js';
import { samplePolicies } from '../../src/core/sample/index.js';
import { appWorld, ORIGIN, type AppWorld } from './app-world.js';

let a: AppWorld | undefined;
afterEach(async () => { if (a) { await a.app.close(); await a.w.close(); await rm(a.dir, { recursive: true, force: true }); a = undefined; } });

const post = (csv: string) => a!.app.inject({ method: 'POST', url: '/api/import', payload: { csv, fileName: 'list.csv' }, headers: { origin: ORIGIN, 'x-requested-with': 'fetch', cookie: a!.cookie.admin } });
const HEAD = 'policy_no,name,phone';

describe('demo data only (RR-329)', () => {
  it('finds full numbers outside the fictional prefixes, by line, masked', () => {
    expect(nonDemoNumbers(HEAD + '\nHD-1,Ravi,9876500123\nHD-2,Meena,9123456780\nHD-3,Anil,98XXX XX417', ['98765'])).toEqual([{ line: 3, masked: '91XXX XX780' }]);
  });

  it('refuses a list with a real-looking number, says which line without the number, and loads a list of made-up numbers', async () => {
    a = await appWorld({ appConfig: { demoDataOnly: { phonePrefixes: ['98765'] } } });
    const bad = await post(HEAD + '\nHD-1,Ravi,9876500123\nHD-2,Meena,9123456780');
    expect(bad.statusCode, bad.body).toBe(422);
    expect(bad.body).toContain('line 3 (91XXX XX780)');
    expect(bad.body).not.toContain('9123456780');
    expect(await a.w.store.list('policy')).toHaveLength(0);
    const log = (await a.w.db.query<{ text: string }>('SELECT text FROM audit_log')).rows.map((r) => r.text).join('\n');
    expect(log).toContain('refused');
    expect(log).not.toContain('9123456780');
    const ok = await post(HEAD + '\nHD-1,Ravi,9876500123\nHD-2,Meena,9876500456');
    expect(ok.statusCode).toBe(200);
  });

  it('takes any list when the guard is off', async () => {
    a = await appWorld();
    expect((await post(HEAD + '\nHD-1,Ravi,9123456780')).statusCode).toBe(200);
  });

  it('the built-in sample list holds only masked numbers', () => {
    for (const p of samplePolicies(new Date('2026-11-23T05:00:00Z'))) expect(p.phone).toMatch(/^\d{2}XXX XX\d{3}$/);
  });

  it('the scan finds a full number in a log line and ignores masked ones and ids', () => {
    expect(scanForPersonalData('call C-261122-1605-00102 to 98XXX XX417 ok\nline 2 9876543210 dialled')).toEqual([{ line: 2, masked: 'line 2 98XXX XX210 dialled' }]);
  });
});
