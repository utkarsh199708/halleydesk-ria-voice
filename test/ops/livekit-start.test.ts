/* A LiveKit browser call connects a person's own browser and dials nobody: starting it needs no stored number,
   and the runtime is not handed one. A phone call over LiveKit still needs the number. */
import { afterEach, describe, expect, it } from 'vitest';
import type { AppConfig } from '../../src/server/contracts.js';
import { ADMIN, DESK, FakeClock, FIXED_NOW, HoldingVoice, importList, world, type World } from './helpers.js';

let w: World | undefined;
afterEach(async () => { await w?.close(); w = undefined; });

const LK = { url: 'ws://127.0.0.1:7880', apiKey: 'devkey', apiSecret: 'secret', publicUrl: 'ws://127.0.0.1:7880' };
const voiceConfig = (mode: 'browser' | 'sip'): AppConfig['voice'] => ({
  mode: 'native', carrier: 'livekit', maxConcurrentCalls: 1, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false,
  livekit: { ...LK, mode, ...(mode === 'sip' ? { sipTrunkId: 'ST_trunk' } : {}) },
});

async function englishVersion(x: World): Promise<string> {
  const { scriptStates } = await import('../../src/core/compliance/script.js');
  const states = await x.runner.read((store, rules) => scriptStates({ store, rules }));
  return states.find((s) => s.lang === 'en')!.version;
}

describe('starting a LiveKit call', () => {
  it('browser mode: starts without a stored number and hands no number to the runtime', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    w = await world({ config: { voice: voiceConfig('browser') }, overrides: { voice: { runtime: voice, native: true } } });
    await importList(w, [{ no: 'HD-T-0101', name: 'Nisha R', phone: '9876543213', expiresInDays: 5 }]);
    await w.runner.run('script.approve', { lang: 'en', version: await englishVersion(w) }, ADMIN);
    await w.db.query('DELETE FROM phone_vault');
    await w.runner.run('calls.start', { policyNo: 'HD-T-0101' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started.map((r) => [r.policyNo, r.to])).toEqual([['HD-T-0101', '']]);
  });

  it('SIP mode: still needs the stored number', async () => {
    const voice = new HoldingVoice(new FakeClock(FIXED_NOW.getTime()));
    w = await world({ config: { voice: voiceConfig('sip') }, overrides: { voice: { runtime: voice, native: true } } });
    await importList(w, [{ no: 'HD-T-0102', name: 'Arjun V', phone: '9876543214', expiresInDays: 5 }]);
    await w.runner.run('script.approve', { lang: 'en', version: await englishVersion(w) }, ADMIN);
    await w.db.query('DELETE FROM phone_vault');
    await w.runner.run('calls.start', { policyNo: 'HD-T-0102' }, DESK);
    await w.ops.scheduler.runOnce();
    expect(voice.started).toEqual([]);
    const calls = await w.store.list('call', { where: { policyNo: 'HD-T-0102' } });
    expect(calls[0]!.failure).toMatch(/^No phone number is stored for Arjun V/);
  });
});
