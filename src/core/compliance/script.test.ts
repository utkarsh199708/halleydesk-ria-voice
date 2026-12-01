import { describe, expect, it } from 'vitest';
import { getPack, listPacks } from '../langs/index.js';
import { defaultRules } from '../types.js';
import { approveScript, checkScriptVersions, scriptFor, scriptStates, scriptVersion } from './script.js';
import { ADMIN, DEEPA, NOW, SYSTEM_ACTOR, code, exec, world } from '../people/fixtures.js';

describe('script version', () => {
  it('is the same for the same wording and changes when any wording changes', () => {
    const w = world();
    const en = getPack('en');
    const v = scriptVersion(en, w.rules, w.policies);
    expect(v).toMatch(/^[0-9a-f]{6}$/);
    expect(scriptVersion(en, structuredClone(w.rules), structuredClone(w.policies))).toBe(v);
    expect(scriptVersion({ ...en, lines: { ...en.lines, discount: en.lines.discount + ' ' } }, w.rules, w.policies)).not.toBe(v);
    expect(scriptVersion(en, { ...w.rules, brokerName: 'Other Brokers' }, w.policies)).not.toBe(v);
    expect(scriptVersion(en, { ...w.rules, insurers: { ...w.rules.insurers, B: 'Insurer Bee' } }, w.policies)).not.toBe(v);
    const pol = structuredClone(w.policies); pol[0].quotes[0].say = 'with the same cover';
    expect(scriptVersion(en, w.rules, pol)).not.toBe(v);
    expect(scriptVersion(getPack('ta'), w.rules, w.policies)).not.toBe(v);
  });

  it('lists every line for one customer', () => {
    const w = world();
    const s = scriptFor('en', w.rules, w.policy('00102'), w.policies, NOW);
    expect(s.lines.find(l => l.key === 'open1')?.text).toBe('Good morning, this is Ria. I\'m an AI assistant calling on behalf of SSG Insurance Brokers.');
    expect(s.lines.find(l => l.key === 'offer1')?.text).toContain('2291');
  });
});

describe('script approval', () => {
  it('starts as a draft; only the administrator approves, per language and version', async () => {
    const w = world();
    const st0 = await scriptStates({ store: w.store, rules: w.rules });
    // the call languages that have a pack, in the packs' order
    const on = defaultRules().languages.enabled;
    expect(st0.map(s => [s.lang, s.approved])).toEqual(listPacks().map(p => p.meta.code).filter(c => on.includes(c)).map(c => [c, false]));
    expect(st0[0].words).toBe('Draft, not yet approved by your compliance lead');
    const v = st0[0].version;
    expect(await code(exec(approveScript, w.ctx(DEEPA), { lang: 'en', version: v }))).toBe('forbidden');
    expect(await code(exec(approveScript, w.ctx(ADMIN), { lang: 'en', version: 'abc123' }))).toBe('conflict');
    const tc = w.ctx(ADMIN);
    await exec(approveScript, tc, { lang: 'en', version: v });
    expect(tc.audits[0]).toMatchObject({ action: 'script', text: 'Approved the English script, version ' + v + '.' });
    const st1 = await scriptStates({ store: w.store, rules: w.rules });
    expect(st1[0]).toMatchObject({ approved: true, version: v, approval: { by: 'Lalitha Sekar', version: v } });
    expect(st1[0].words).toBe('Approved by Lalitha Sekar on 22 Nov 2026, 11:00 AM IST.');
    expect(st1[1].approved).toBe(false);
    expect(await code(exec(approveScript, w.ctx(ADMIN), { lang: 'en', version: v }))).toBe('conflict');
  });

  it('does not carry over to a new version: a change returns it to draft, with the reason', async () => {
    const w = world();
    const v = (await scriptStates({ store: w.store, rules: w.rules }))[0].version;
    await exec(approveScript, w.ctx(ADMIN), { lang: 'en', version: v });
    const rules = { ...w.rules, brokerName: 'SSG Insurance Brokers Pvt Ltd' };
    await w.store.saveRules(rules);
    const st = await scriptStates({ store: w.store, rules });
    expect(st[0].approved).toBe(false);
    expect(st[0].version).not.toBe(v);
    expect(st[0].returned).toMatchObject({ was: v, why: 'the broker name changed from SSG Insurance Brokers to SSG Insurance Brokers Pvt Ltd' });

    const sys = world().ctx(SYSTEM_ACTOR);
    const tc = { ...sys, ctx: { ...sys.ctx, store: w.store, rules } };
    await exec(checkScriptVersions, tc, {});
    expect(sys.audits[0].text).toBe('English script version ' + v + ' returned to draft because the broker name changed from SSG Insurance Brokers to SSG Insurance Brokers Pvt Ltd. New version ' + st[0].version + ' needs approval.');
    expect((await w.store.get('scriptApproval', 'en'))?.approved).toBeNull();
    // the check runs once: a second pass says nothing
    const again = world().ctx(SYSTEM_ACTOR);
    await exec(checkScriptVersions, { ...again, ctx: { ...again.ctx, store: w.store, rules } }, {});
    expect(again.audits).toHaveLength(0);
    // changing the name back gives the approved version again
    const back = await scriptStates({ store: w.store, rules: w.rules });
    expect(back[0].version).toBe(v);
    expect(back[0].approved).toBe(false);
  });
});
