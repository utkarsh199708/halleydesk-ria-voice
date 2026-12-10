import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig, loadConfigWithNotes } from '../../src/server/config.js';

const KEY = Buffer.alloc(32, 7).toString('base64');
const problems = (env: Record<string, string>) => {
  try { loadConfig(env); return []; } catch (e) { if (e instanceof ConfigError) return e.problems; throw e; }
};

describe('configuration', () => {
  it('starts a development server with a data key and nothing else', () => {
    const c = loadConfig({ DATA_KEY: KEY });
    expect(c).toMatchObject({ env: 'development', port: 8080, publicUrl: 'http://localhost:8080', dataDir: './data', demo: false });
    expect(c.voice).toMatchObject({ mode: 'simulated', ttsModel: 'bulbul:v3', ttsSpeaker: 'ishita', maxConcurrentCalls: 3 });
    expect(c.messaging).toEqual({ whatsapp: 'log', sms: 'log', meta: undefined, smsHttp: undefined });
  });

  it('refuses to start production half-configured, naming every missing variable', () => {
    const p = problems({ APP_ENV: 'production' });
    expect(p.some((x) => x.startsWith('PUBLIC_URL is required in production'))).toBe(true);
    expect(p.some((x) => x.startsWith('DATABASE_URL or DATA_DIR is required in production'))).toBe(true);
    expect(p.some((x) => x.startsWith('DATA_KEY is required in production'))).toBe(true);
  });

  it('requires https in production', () => {
    const p = problems({ APP_ENV: 'production', PUBLIC_URL: 'http://renewals.example.in', DATABASE_URL: 'postgres://u:p@db/r', DATA_KEY: KEY });
    expect(p).toEqual(['PUBLIC_URL must start with https:// in production (carriers and browsers need a secure address)']);
    const ok = loadConfig({ APP_ENV: 'production', PUBLIC_URL: 'https://renewals.example.in/', DATABASE_URL: 'postgres://u:p@db/r', DATA_KEY: KEY });
    expect(ok.publicUrl).toBe('https://renewals.example.in');
  });

  it('demo mode makes a key for the run and says so; production refuses demo mode and still needs a key', () => {
    const { config, notes } = loadConfigWithNotes({ DEMO: 'true' });
    expect(Buffer.from(config.dataKey!, 'base64')).toHaveLength(32);
    expect(notes.join(' ')).toMatch(/demo mode is using a key made for this run only/);
    expect(config.bootstrapAdmin).toEqual({ email: 'admin@demo.invalid', name: 'Administrator' });
    const prod = problems({ DEMO: 'true', APP_ENV: 'production', PUBLIC_URL: 'https://x.example.in', DATA_DIR: '/var/lib/r' });
    expect(prod[0]).toMatch(/^DEMO=true cannot be used with APP_ENV=production/);
    expect(prod.some((p) => /^DATA_KEY is required in production/.test(p))).toBe(true);
  });

  it('explains wrong values plainly', () => {
    expect(problems({ DATA_KEY: 'abc' })[0]).toMatch(/^DATA_KEY must be 32 random bytes written in base64 \(44 characters\)\. Create one with: openssl rand -base64 32$/);
    expect(problems({ DATA_KEY: KEY, PORT: 'eighty' })).toEqual(['PORT must be a whole number']);
    expect(problems({ DATA_KEY: KEY, VOICE_MODE: 'live' })).toEqual(['VOICE_MODE must be one of: simulated, native']);
    expect(problems({ DATA_KEY: KEY, DATABASE_URL: 'mysql://x' })[0]).toMatch(/^DATABASE_URL must be a PostgreSQL address/);
    expect(problems({ DATA_KEY: KEY, LLM_MODEL: 'x' })).toEqual(['LLM_BASE_URL, LLM_API_KEY and LLM_MODEL must be set together, or none of them']);
  });

  it('asks for each provider setting the chosen provider needs', () => {
    const p = problems({ DATA_KEY: KEY, VOICE_MODE: 'native', WHATSAPP_PROVIDER: 'meta', SMS_PROVIDER: 'http', PAYMENT_PROVIDER: 'razorpay' });
    for (const v of ['CARRIER', 'CALLER_ID', 'SARVAM_API_KEY', 'META_TOKEN', 'META_PHONE_NUMBER_ID', 'META_VERIFY_TOKEN', 'META_APP_SECRET',
      'SMS_HTTP_URL', 'SMS_HTTP_API_KEY', 'SMS_SENDER_ID', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET']) {
      expect(p.some((x) => x.startsWith(v + ' is required'))).toBe(true);
    }
  });

  it('collects the carrier account and reads the proxy setting', () => {
    const r = loadConfigWithNotes({ DATA_KEY: KEY, CARRIER_ACCOUNT_SID: 'AC1', CARRIER_ACCOUNT_AUTH_TOKEN: 'tok', TRUST_PROXY: '1' });
    expect(r.config.voice.carrierAccount).toEqual({ sid: 'AC1', authToken: 'tok' });
    expect(typeof r.trustProxy).toBe('function');
    expect(loadConfigWithNotes({ DATA_KEY: KEY, TRUST_PROXY: '10.0.0.1, 10.0.0.2' }).trustProxy).toEqual(['10.0.0.1', '10.0.0.2']);
  });

  it('reminds the operator about the vendor-training opt-out in native mode (RR-219)', () => {
    const sim = loadConfigWithNotes({ DATA_KEY: KEY });
    expect(sim.notes.join(' ')).not.toMatch(/Vendor training/);
    const native = loadConfigWithNotes({ DATA_KEY: KEY, VOICE_MODE: 'native', CARRIER: 'loopback', SARVAM_API_KEY: 'sk-test' });
    expect(native.notes.join(' ')).toMatch(/Vendor training: audio and text sent to Sarvam may be kept under their policies/);
  });

  it('has no default for any secret', () => {
    const c = loadConfig({ DATA_KEY: KEY });
    expect(c.voice.sarvamApiKey).toBeUndefined();
    expect(c.voice.llm).toBeUndefined();
    expect(c.payments.razorpay).toBeUndefined();
    expect(c.bootstrapAdmin).toBeUndefined();
  });
});

describe('readiness settings (RR-326, RR-329, RR-331)', () => {
  const base = { DATA_KEY: KEY };
  it('needs the backup model as all three settings, with the main model set', () => {
    expect(problems({ ...base, LLM_BACKUP_MODEL: 'x' })).toEqual(['LLM_BACKUP_BASE_URL, LLM_BACKUP_API_KEY and LLM_BACKUP_MODEL must be set together, or none of them']);
    expect(problems({ ...base, LLM_BACKUP_BASE_URL: 'https://b.example', LLM_BACKUP_API_KEY: 'k', LLM_BACKUP_MODEL: 'm' })[0]).toContain('needs the main LLM_BASE_URL');
  });
  it('reads the backup, the demo-data guard and the vendor limits', () => {
    const c = loadConfig({ ...base, LLM_BASE_URL: 'https://a.example', LLM_API_KEY: 'k', LLM_MODEL: 'm', LLM_BACKUP_BASE_URL: 'https://b.example', LLM_BACKUP_API_KEY: 'k2', LLM_BACKUP_MODEL: 'm2',
      TTS_BACKUP_SPEAKER: 'meera', DEMO_DATA_ONLY: 'true', VENDOR_LIMITS: 'carrier:twilio.minutes=600' } as never);
    expect(c.voice.llmBackup?.model).toBe('m2');
    expect(c.voice.ttsBackupSpeaker).toBe('meera');
    expect(c.demoDataOnly).toEqual({ phonePrefixes: ['98765'] });
    expect(c.voice.vendorLimits).toBe('carrier:twilio.minutes=600');
  });
  it('refuses a malformed limit and malformed prefixes', () => {
    expect(problems({ ...base, VENDOR_LIMITS: 'twilio=600' })[0]).toContain('VENDOR_LIMITS: "twilio=600"');
    expect(problems({ ...base, DEMO_PHONE_PREFIXES: '98x' })[0]).toContain('DEMO_PHONE_PREFIXES');
  });
});
