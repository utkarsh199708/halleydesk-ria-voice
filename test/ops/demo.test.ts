/* Demo seeding, team member records for accounts, and retention. */
import { mkdir, mkdtemp, rm, utimes, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { SYSTEM, type Actor } from '../../src/core/kernel.js';
import { createAuth } from '../../src/server/auth/index.js';
import { FileAudioCache } from '../../src/voice/cache/index.js';
import { retention, syncTeam } from '../../src/server/scheduler/ticks.js';
import { engines, FAST_SCRYPT } from '../server/helpers.js';
import { importList, world, type World } from './helpers.js';
import { demoPolicies } from '../../src/core/sample/index.js';

const open: World[] = [];
afterEach(async () => { while (open.length) await open.pop()!.close(); });

describe('demo mode', () => {
  it('loads the sample policies, the rules, the sample team with accounts and one password, and never dials or sends', async () => {
    const db = await engines[0]!.open();
    // the platform creates the first administrator before the operations start
    const auth = createAuth({ db, now: () => new Date(), record: async () => ({ id: '0', at: '', who: '', role: 'system', action: '', text: '' }), scrypt: FAST_SCRYPT });
    await auth.ensureAdmin({ email: 'admin@demo.invalid', name: 'Administrator' });
    const w = await world({
      db,
      config: {
        demo: true,
        voice: { mode: 'native', carrier: 'twilio', callerId: '+911600123456', maxConcurrentCalls: 2, ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', ttsPace: 1, recordCalls: false, sarvamApiKey: 'x' },
        messaging: { whatsapp: 'meta', sms: 'http', meta: { token: 't', phoneNumberId: '1', verifyToken: 'v', appSecret: 's' }, smsHttp: { url: 'https://sms.example', apiKey: 'k', senderId: 'SSGINS' } },
      },
      // the real configured providers, not the test fakes
      overrides: { messaging: {} },
    });
    open.push(w);
    expect(w.ops.demo.seeded).toBe(true);
    expect(w.ops.demo.password).toMatch(/^.{20}$/);
    // the twelve sample policies and the three customers who prefer Hindi or Hinglish
    const sample = demoPolicies(new Date());
    expect(sample).toHaveLength(15);
    expect((await w.store.list('policy')).map((p) => p.no).sort()).toEqual(sample.map((p) => p.no).sort());
    const members = await w.store.list('teamMember');
    expect(members.map((m) => [m.name, m.role]).sort()).toEqual([
      ['Administrator', 'admin'], ['Arun Kumar Pandian', 'posp'], ['Deepa Rani', 'desk'], ['Kowsalya Ravi', 'desk'], ['Vasanth Raj', 'posp'],
    ]);
    const users = await auth.listUsers();
    for (const m of members) expect(users.find((u) => u.id === m.id)?.name).toBe(m.name);
    const login = await auth.login('deepa@demo.invalid', w.ops.demo.password!);
    expect(login.session.user.mustChangePassword).toBe(false);
    // demo: the simulator and the log, whatever is configured
    expect(w.ops.simulator).toBeDefined();
    expect(w.ops.voiceHttp).toBeUndefined();
    expect(w.ops.ctx.messaging.whatsapp.name).toBe('log');
    expect(w.ops.ctx.messaging.sms.name).toBe('log');
    expect(w.ops.status().find((s) => s.part === 'Voice and carrier')!.detail).toMatch(/^Demo mode: calls are simulated; nobody is dialled\./);

    // a second start finds the policies and loads nothing again
    const again = await world({ db, config: { demo: true } });
    open.push(again);
    expect(again.ops.demo.seeded).toBe(false);
    expect(await again.store.list('policy')).toHaveLength(15);
  });
});

describe('team member records', () => {
  it('every account gets one, the first administrator included', async () => {
    const w = await world();
    open.push(w);
    const auth = createAuth({ db: w.db, now: w.clock.now, record: w.ops.ctx.ops.record, scrypt: FAST_SCRYPT });
    await auth.ensureAdmin({ email: 'asha@broker.in', name: 'Asha Rao', password: 'correct horse battery' });
    await auth.createUser(SYSTEM as Actor, { email: 'priya@broker.in', name: 'Priya M', role: 'posp', password: 'correct horse battery' });
    expect(await syncTeam(w.ops.ctx)).toBe(2);
    expect(await syncTeam(w.ops.ctx)).toBe(0);
    const members = await w.store.list('teamMember');
    expect(members.map((m) => [m.name, m.role, m.active]).sort()).toEqual([['Asha Rao', 'admin', true], ['Priya M', 'posp', true]]);
    expect((await w.store.rules()).team).toEqual({ 'Priya M': { role: 'POSP' } });
  });
});

describe('retention', () => {
  it('removes old personal audio, recordings, transcripts, finished jobs and expired sessions, and keeps the rest', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'ops-retention-'));
    try {
      const w = await world({ config: { dataDir: dir, retention: { transcriptDays: 30, recordingDays: 10, personalAudioDays: 5 } } });
      open.push(w);
      await importList(w, [
        { no: 'HD-K-0001', name: 'Closed Long', phone: '9876500091', expiresInDays: 5 },
        { no: 'HD-K-0002', name: 'Still Open', phone: '9876500092', expiresInDays: 20 },
      ]);
      await w.ops.scheduler.runOnce();
      // HD-K-0001 agreed on the call; close it as renewed elsewhere 40 days ago
      const p = (await w.store.get('policy', 'HD-K-0001'))!;
      p.closed = 'Renewed elsewhere'; p.status = 'Renewed elsewhere';
      p.events = [{ type: 'call', at: '2026-10-10T10:00:00+05:30' }];
      await w.store.put('policy', p.no, p);
      const [c] = await w.store.list('call', { where: { policyNo: 'HD-K-0001' } });
      c!.at = '2026-10-10T10:00:00+05:30';
      await w.store.put('call', c!.id, c!);

      const cache = new FileAudioCache(join(dir, 'audio'));
      await cache.put('k1', Buffer.from('a'), { scope: 'policy:HD-K-0001', lang: 'en', chars: 1 });
      await cache.put('k2', Buffer.from('b'), { scope: 'policy:HD-K-0002', lang: 'en', chars: 1 });
      await cache.put('k3', Buffer.from('c'), { scope: 'shared', lang: 'en', chars: 1 });
      await mkdir(join(dir, 'recordings'), { recursive: true });
      await writeFile(join(dir, 'recordings', 'old.wav'), 'x');
      await writeFile(join(dir, 'recordings', 'new.wav'), 'x');
      const old = (w.clock.t - 20 * 86_400_000) / 1000;
      await utimes(join(dir, 'recordings', 'old.wav'), old, old);
      const ago = (d: number) => new Date(w.clock.t - d * 86_400_000).toISOString();
      await w.db.query(`UPDATE jobs SET updated_at = $1::timestamptz WHERE status = 'done'`, [ago(8)]);
      const doneBefore = Number((await w.db.query<{ n: number }>(`SELECT count(*)::int AS n FROM jobs WHERE status = 'done'`)).rows[0]!.n);
      expect(doneBefore).toBeGreaterThan(0);
      await createAuth({ db: w.db, now: w.clock.now, record: w.ops.ctx.ops.record, scrypt: FAST_SCRYPT }).createUser(SYSTEM as Actor, { email: 'x@broker.in', name: 'X Person', role: 'desk', password: 'correct horse battery' });
      const uid = (await w.db.query<{ id: string }>('SELECT id FROM users LIMIT 1')).rows[0]!.id;
      await w.db.query(`INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at) VALUES ($1, $2, $3::timestamptz, $3::timestamptz, $3::timestamptz), ($4, $2, $5::timestamptz, $5::timestamptz, $6::timestamptz)`,
        ['a'.repeat(64), uid, ago(9), 'b'.repeat(64), ago(1), new Date(w.clock.t + 3600_000).toISOString()]);

      const r = await retention(w.ops.ctx);
      expect(r).toMatchObject({ audioPolicies: 1, recordings: 1, sessions: 1, transcripts: 1 });
      expect(r.jobs).toBe(doneBefore);
      expect(await cache.get('k1')).toBeUndefined();
      expect(await cache.get('k2')).toBeDefined();
      expect(await cache.get('k3')).toBeDefined();
      expect(existsSync(join(dir, 'recordings', 'old.wav'))).toBe(false);
      expect(existsSync(join(dir, 'recordings', 'new.wav'))).toBe(true);
      const call = (await w.store.get('call', c!.id))!;
      expect(call.log).toEqual([{ t: 'note', kind: 'warn', text: 'Transcript removed 30 days after the call, as the retention setting says.' }]);
      expect(call.outcome).toBe('renewal_agreed');
      expect(call.summary).not.toBe('');
      const act = (await w.store.listAudit({ limit: 20 })).map((a) => a.text);
      expect(act).toContain('Removed the transcripts of 1 call older than 30 days (retention setting). Outcomes and summaries are kept.');
      // a second run removes nothing more
      expect(await retention(w.ops.ctx)).toMatchObject({ audioPolicies: 0, recordings: 0, sessions: 0, transcripts: 0, jobs: 0 });
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
