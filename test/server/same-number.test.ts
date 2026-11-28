/* One phone number on policies from different renewal lists: only the phone vault knows they are one person, so the
   server applies a do-not-call request to all of them, whether the request came before the second list or after. */
import { rm } from 'node:fs/promises';
import { afterEach, describe, expect, it } from 'vitest';
import { DESK, importList } from '../ops/helpers.js';
import { appWorld, ORIGIN, type AppWorld } from './app-world.js';

let a: AppWorld | undefined;
afterEach(async () => {
  if (!a) return;
  await a.app.close(); await a.w.close();
  await rm(a.dir, { recursive: true, force: true });
  a = undefined;
});

const HEAD = 'policy_no,customer_name,phone,preferred_language,vehicle,registration_no,insurer,expiry_date,last_year_premium,renewal_premium,ncb_percent,assigned_agent,do_not_call,consent_whatsapp';

async function sameNumberEntries(no: string): Promise<string[]> {
  return (await a!.w.store.listAudit({ policyNo: no })).filter((e) => e.text.includes('Same phone number as policy')).map((e) => e.text);
}

describe('one number on policies from several lists', () => {
  it('a list loaded after the request: the new policy on that number goes on the do-not-call list at the import', async () => {
    a = await appWorld();
    await importList(a.w, [{ no: 'HD-S-0001', name: 'Ganesh Iyer', phone: '9876500701', expiresInDays: 10 }]);
    await a.w.runner.run('dnc.add', { policyNo: 'HD-S-0001' }, DESK);
    await a.w.ops.guard.idle();

    const csv = HEAD + '\nHD-S-0002,Ganesh Iyer,9876500701,English,Hatchback 1.2L Petrol,TN 10 AB 0002,Insurer A,2026-12-01,9000,9500,20,Deepa Rani,N,y';
    const r = await a.app.inject({ method: 'POST', url: '/api/import', payload: { csv, fileName: 'second-list.csv' }, headers: { origin: ORIGIN, 'x-requested-with': 'fetch', cookie: a.cookie.admin } });
    expect(r.statusCode).toBe(200);
    expect((r.json() as { result: { sameNumberDnc?: string[] } }).result.sameNumberDnc).toEqual(['HD-S-0002']);
    const p2 = (await a.w.store.get('policy', 'HD-S-0002'))!;
    expect([p2.dnc, p2.dncFromList, p2.status]).toEqual([true, false, 'Do not call']);
    expect(await sameNumberEntries('HD-S-0002')).toEqual([expect.stringMatching(/^Added Ganesh Iyer to the do-not-call list: .* Note: Same phone number as policy HD-S-0001, which is on the do-not-call list at the customer's request\./)]);
    expect((await a.w.store.listAudit({ policyNo: 'HD-S-0002' })).find((e) => e.text.includes('Same phone number'))?.who).toBe('Automatic');
  });

  it('a request recorded after both lists: every policy on that number follows, one Activity entry each', async () => {
    a = await appWorld();
    await importList(a.w, [{ no: 'HD-S-0011', name: 'Hema Latha', phone: '9876500711', expiresInDays: 10 }]);
    await importList(a.w, [{ no: 'HD-S-0012', name: 'Hema Latha', phone: '9876500711', expiresInDays: 12 }, { no: 'HD-S-0013', name: 'Someone Else', phone: '9876500713', expiresInDays: 12 }]);
    await importList(a.w, [{ no: 'HD-S-0014', name: 'Hema L', phone: '+91 98765 00711', expiresInDays: 14 }]);
    await a.w.runner.run('dnc.add', { policyNo: 'HD-S-0012' }, DESK);
    await a.w.ops.guard.idle();

    for (const no of ['HD-S-0011', 'HD-S-0014']) {
      expect((await a.w.store.get('policy', no))!.status).toBe('Do not call');
      expect(await sameNumberEntries(no)).toHaveLength(1);
    }
    expect((await a.w.store.get('policy', 'HD-S-0013'))!.dnc).toBe(false);
    // looked at once: a later change does not add the entries again
    await a.w.runner.run('dnc.add', { policyNo: 'HD-S-0013' }, DESK);
    await a.w.ops.guard.idle();
    expect(await sameNumberEntries('HD-S-0011')).toHaveLength(1);
  });

  it('a number only a list marked do not call is not spread: that is the list\'s word, not the person\'s request', async () => {
    a = await appWorld();
    await importList(a.w, [{ no: 'HD-S-0021', name: 'Imran Khan', phone: '9876500721', expiresInDays: 10, dnc: true }]);
    await importList(a.w, [{ no: 'HD-S-0022', name: 'Imran Khan', phone: '9876500721', expiresInDays: 10 }]);
    await a.w.ops.guard.runOnce();
    expect((await a.w.store.get('policy', 'HD-S-0022'))!.dnc).toBe(false);
  });
});
