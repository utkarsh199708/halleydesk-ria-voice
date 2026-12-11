/* Configuration: read once from the environment at start-up and validated.
   Every problem is reported together, each naming the variable and what is wrong, so a
   person setting up a server can fix them in one pass. No secret has a default. */
import { parseVendorLimits } from '../voice/runtime/vendor-usage.js';
import { randomBytes } from 'node:crypto';
import { z } from 'zod';
import type { AppConfig } from './contracts.js';
import { checkHdEvents } from './hd-events/settings.js';
import { readHdSsoSettings, type HdSsoSettings } from './auth/hd-sso.js';

export class ConfigError extends Error {
  constructor(public problems: string[]) {
    super('The server cannot start because its configuration is incomplete:\n' + problems.map((p) => '  - ' + p).join('\n'));
    this.name = 'ConfigError';
  }
}

export interface LoadedConfig {
  config: AppConfig;
  /** facts a person starting the server should see in the start-up log */
  notes: string[];
  /** the address to listen on (HOST); not part of AppConfig */
  host: string;
  /** which reverse proxies may set X-Forwarded-For (TRUST_PROXY); not part of AppConfig */
  trustProxy: boolean | string[] | ((address: string, hop: number) => boolean);
  /** the Halley Desk shared sign-in, when HD_SSO=on; not part of AppConfig. Holds the client secret: never log it. */
  hdSso?: HdSsoSettings;
}

type Env = Record<string, string | undefined>;

const CARRIERS = ['loopback', 'twilio', 'plivo', 'vobiz', 'exotel', 'livekit'] as const;
const DATA_KEY_HELP = 'Create one with: openssl rand -base64 32';

const blankToUndefined = (v: unknown) => (typeof v === 'string' && v.trim() === '' ? undefined : typeof v === 'string' ? v.trim() : v);
const opt = z.preprocess(blankToUndefined, z.string().optional());
const flag = (name: string) => z.preprocess(blankToUndefined, z.enum(['true', 'false', '1', '0', 'yes', 'no'], {
  errorMap: () => ({ message: `${name} must be true or false` }),
}).optional());
const intIn = (name: string, min: number, max: number) => z.preprocess(blankToUndefined, z.string().regex(/^\d+$/, `${name} must be a whole number`)
  .transform(Number).pipe(z.number().min(min, `${name} must be at least ${min}`).max(max, `${name} must be at most ${max}`)).optional());
const oneOf = <T extends readonly [string, ...string[]]>(name: string, values: T) => z.preprocess(blankToUndefined, z.enum(values, {
  errorMap: () => ({ message: `${name} must be one of: ${values.join(', ')}` }),
}).optional());

const envSchema = z.object({
  APP_ENV: oneOf('APP_ENV', ['production', 'development', 'test'] as const),
  PORT: intIn('PORT', 1, 65535),
  HOST: z.preprocess(blankToUndefined, z.string().regex(/^[0-9a-fA-F.:]+$|^localhost$/, 'HOST must be an address to listen on, such as 0.0.0.0 or 127.0.0.1').optional()),
  PUBLIC_URL: opt,
  LOG_LEVEL: oneOf('LOG_LEVEL', ['debug', 'info', 'warn', 'error'] as const),
  DEMO: flag('DEMO'),
  DEMO_TEAM_PASSWORD: opt,
  DEMO_KEEP_PASSWORDS: flag('DEMO_KEEP_PASSWORDS'),
  TRUST_PROXY: z.preprocess(blankToUndefined, z.string().regex(/^(true|false|\d{1,2}|[0-9a-fA-F.:/]+(\s*,\s*[0-9a-fA-F.:/]+)*)$/,
    'TRUST_PROXY must be true, false, a number of proxies, or a comma-separated list of proxy addresses').optional()),

  DATABASE_URL: opt,
  DATA_DIR: opt,

  DATA_KEY: opt,
  BOOTSTRAP_ADMIN_EMAIL: opt,
  BOOTSTRAP_ADMIN_NAME: opt,
  BOOTSTRAP_ADMIN_PASSWORD: opt,

  VOICE_MODE: oneOf('VOICE_MODE', ['simulated', 'native'] as const),
  CARRIER: oneOf('CARRIER', CARRIERS),
  CALLER_ID: opt,
  MAX_CONCURRENT_CALLS: intIn('MAX_CONCURRENT_CALLS', 1, 500),
  RECORD_CALLS: flag('RECORD_CALLS'),

  LIVEKIT_URL: opt,
  LIVEKIT_API_KEY: opt,
  LIVEKIT_API_SECRET: opt,
  LIVEKIT_PUBLIC_URL: opt,
  LIVEKIT_MODE: oneOf('LIVEKIT_MODE', ['browser', 'sip'] as const),
  LIVEKIT_SIP_TRUNK_ID: opt,
  SPEECH: oneOf('SPEECH', ['sarvam', 'offline'] as const),

  SARVAM_API_KEY: opt,
  SARVAM_BASE_URL: opt,
  TTS_MODEL: opt,
  TTS_SPEAKER: opt,
  TTS_PACE: z.preprocess(blankToUndefined, z.string().regex(/^\d+(\.\d+)?$/, 'TTS_PACE must be a number such as 1.0')
    .transform(Number).pipe(z.number().min(0.5, 'TTS_PACE must be at least 0.5').max(2, 'TTS_PACE must be at most 2')).optional()),
  LLM_BASE_URL: opt,
  LLM_API_KEY: opt,
  LLM_MODEL: opt,
  /* RR-326: a second model and a stock voice, used when the first ones fail */
  LLM_BACKUP_BASE_URL: opt,
  LLM_BACKUP_API_KEY: opt,
  LLM_BACKUP_MODEL: opt,
  TTS_BACKUP_SPEAKER: opt,
  /* RR-329: refuse a customer list with real-looking numbers */
  /* RR-331: our own monthly warning limits per vendor, e.g. carrier:twilio.minutes=600,voice:sarvam.chars=500000 */
  VENDOR_LIMITS: opt,
  DEMO_DATA_ONLY: flag('DEMO_DATA_ONLY'),
  DEMO_PHONE_PREFIXES: opt,
  SUMMARY_LLM_MODEL: opt,

  WHATSAPP_PROVIDER: oneOf('WHATSAPP_PROVIDER', ['log', 'meta'] as const),
  META_TOKEN: opt,
  META_PHONE_NUMBER_ID: opt,
  META_VERIFY_TOKEN: opt,
  META_APP_SECRET: opt,
  SMS_PROVIDER: oneOf('SMS_PROVIDER', ['log', 'http'] as const),
  SMS_HTTP_URL: opt,
  SMS_HTTP_API_KEY: opt,
  SMS_SENDER_ID: opt,
  SMS_DLT_ENTITY_ID: opt,

  PAYMENT_PROVIDER: oneOf('PAYMENT_PROVIDER', ['manual', 'razorpay'] as const),
  PAYMENT_LINK_BASE: opt,
  RAZORPAY_KEY_ID: opt,
  RAZORPAY_KEY_SECRET: opt,
  RAZORPAY_WEBHOOK_SECRET: opt,

  HD_EVENTS: oneOf('HD_EVENTS', ['off', 'on'] as const),
  HD_EVENTS_URL: opt,
  HD_EVENTS_KEY: opt,
  HD_EVENTS_TENANT: opt,
  HD_EVENTS_HASH_SECRET: opt,

  TRANSCRIPT_RETENTION_DAYS: intIn('TRANSCRIPT_RETENTION_DAYS', 1, 3650),
  RECORDING_RETENTION_DAYS: intIn('RECORDING_RETENTION_DAYS', 1, 3650),
  PERSONAL_AUDIO_RETENTION_DAYS: intIn('PERSONAL_AUDIO_RETENTION_DAYS', 1, 3650),
});

const isTrue = (v: string | undefined) => v === 'true' || v === '1' || v === 'yes';

function parseUrl(v: string): URL | undefined {
  try { return new URL(v); } catch { return undefined; }
}

/** CARRIER_ACCOUNT_AUTH_TOKEN=... becomes carrierAccount.authToken */
function carrierAccount(env: Env): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(env)) {
    if (!k.startsWith('CARRIER_ACCOUNT_') || v === undefined || v.trim() === '') continue;
    const key = k.slice('CARRIER_ACCOUNT_'.length).toLowerCase().replace(/_([a-z0-9])/g, (_, c: string) => c.toUpperCase());
    if (key) out[key] = v.trim();
  }
  return Object.keys(out).length ? out : undefined;
}

export function decodeDataKey(v: string): Buffer | undefined {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(v)) return undefined;
  const b = Buffer.from(v, 'base64');
  return b.length === 32 ? b : undefined;
}

/** Read and check the configuration. Throws ConfigError listing every problem. */
export function loadConfigWithNotes(env: Env): LoadedConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((i) => i.message));
  }
  const e = parsed.data;
  const problems: string[] = [];
  const notes: string[] = [];
  const appEnv = e.APP_ENV ?? 'development';
  const prod = appEnv === 'production';
  const demo = isTrue(e.DEMO);
  const port = e.PORT ?? 8080;
  const need = (name: keyof typeof e, why: string) => { if (!e[name]) problems.push(`${name} is required ${why}`); };
  // demo mode makes sample accounts with known addresses, one printed password and no forced change
  if (prod && demo) problems.push('DEMO=true cannot be used with APP_ENV=production: demo mode creates sample accounts whose password is printed in the log');

  /* ---- server ---- */
  let publicUrl = e.PUBLIC_URL ?? '';
  if (publicUrl) {
    const u = parseUrl(publicUrl);
    if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) problems.push('PUBLIC_URL must be a full web address such as https://renewals.example.in');
    else {
      if (prod && u.protocol !== 'https:') problems.push('PUBLIC_URL must start with https:// in production (carriers and browsers need a secure address)');
      if (u.pathname !== '/' || u.search || u.hash) problems.push('PUBLIC_URL must be the address of the server only, without a path, for example https://renewals.example.in');
      publicUrl = u.origin;
    }
  } else if (prod) {
    problems.push('PUBLIC_URL is required in production: the public https address of this server, for example https://renewals.example.in');
  } else {
    publicUrl = `http://localhost:${port}`;
  }

  /* ---- database ---- */
  if (e.DATABASE_URL) {
    const u = parseUrl(e.DATABASE_URL);
    if (!u || (u.protocol !== 'postgres:' && u.protocol !== 'postgresql:')) problems.push('DATABASE_URL must be a PostgreSQL address such as postgres://user:password@host:5432/renewals');
  }
  if (prod && !e.DATABASE_URL && !e.DATA_DIR) {
    problems.push('DATABASE_URL or DATA_DIR is required in production: give the PostgreSQL address, or a directory for the built-in database');
  }
  const dataDir = e.DATA_DIR ?? (appEnv === 'test' ? ':memory:' : './data');

  /* ---- security ---- */
  let dataKey: string | undefined;
  if (e.DATA_KEY) {
    if (!decodeDataKey(e.DATA_KEY)) problems.push(`DATA_KEY must be 32 random bytes written in base64 (44 characters). ${DATA_KEY_HELP}`);
    else dataKey = e.DATA_KEY;
  } else if (demo && !prod) {
    dataKey = randomBytes(32).toString('base64');
    notes.push('DATA_KEY is not set: demo mode is using a key made for this run only. Phone numbers saved now cannot be read after a restart.');
  } else {
    problems.push(`DATA_KEY is required${prod ? ' in production' : ' unless DEMO=true'}: it encrypts customers' phone numbers. ${DATA_KEY_HELP}`);
  }

  let bootstrapAdmin: AppConfig['bootstrapAdmin'];
  if (e.BOOTSTRAP_ADMIN_EMAIL) {
    if (!z.string().email().safeParse(e.BOOTSTRAP_ADMIN_EMAIL).success) problems.push('BOOTSTRAP_ADMIN_EMAIL must be an email address');
    if (e.BOOTSTRAP_ADMIN_PASSWORD !== undefined && e.BOOTSTRAP_ADMIN_PASSWORD.length < 10) problems.push('BOOTSTRAP_ADMIN_PASSWORD must be at least 10 characters (or leave it out and a password is generated and printed once)');
    bootstrapAdmin = { email: e.BOOTSTRAP_ADMIN_EMAIL.toLowerCase(), name: e.BOOTSTRAP_ADMIN_NAME ?? 'Administrator', password: e.BOOTSTRAP_ADMIN_PASSWORD };
  } else if (e.BOOTSTRAP_ADMIN_PASSWORD || e.BOOTSTRAP_ADMIN_NAME) {
    problems.push('BOOTSTRAP_ADMIN_EMAIL is required when BOOTSTRAP_ADMIN_NAME or BOOTSTRAP_ADMIN_PASSWORD is set');
  } else if (demo) {
    bootstrapAdmin = { email: 'admin@demo.invalid', name: 'Administrator' };
  }

  if (e.DEMO_TEAM_PASSWORD !== undefined) {
    if (!demo) problems.push('DEMO_TEAM_PASSWORD is only used with DEMO=true: it is the password of the sample team\'s accounts');
    else if (e.DEMO_TEAM_PASSWORD.length < 10) problems.push('DEMO_TEAM_PASSWORD must be at least 10 characters (or leave it out and a password is generated and printed once)');
  }
  if (isTrue(e.DEMO_KEEP_PASSWORDS) && !demo) problems.push('DEMO_KEEP_PASSWORDS is only used with DEMO=true');

  /* ---- voice and carrier ---- */
  const voiceMode = e.VOICE_MODE ?? 'simulated';
  const livekitMode = e.LIVEKIT_MODE ?? 'browser';
  /* a LiveKit call in browser mode connects a person's own browser, not a phone: nobody is dialled */
  const browserCalls = e.CARRIER === 'livekit' && livekitMode === 'browser';
  const speech = e.SPEECH ?? 'sarvam';
  if (voiceMode === 'native') {
    if (demo && !browserCalls) problems.push('VOICE_MODE=native cannot be used with DEMO=true: demo mode never dials (only CARRIER=livekit with LIVEKIT_MODE=browser, which dials nobody, can be used in demo mode)');
    need('CARRIER', 'when VOICE_MODE=native: the telephony carrier (' + CARRIERS.join(', ') + ')');
    if (e.CARRIER !== 'loopback' && !browserCalls) need('CALLER_ID', 'when VOICE_MODE=native: the number customers see, in +91 form');
    if (speech === 'sarvam') need('SARVAM_API_KEY', 'when VOICE_MODE=native: the speech and voice provider key (or SPEECH=offline with LIVEKIT_MODE=browser for a demo without a key)');
    if (speech === 'offline' && !browserCalls) problems.push('SPEECH=offline works only with CARRIER=livekit and LIVEKIT_MODE=browser: the words are recognised in the browser and Ria speaks from the recorded voice pack');
    if (e.CARRIER === 'livekit') {
      need('LIVEKIT_URL', 'when CARRIER=livekit: the LiveKit server address, for example ws://127.0.0.1:7880 or wss://<project>.livekit.cloud');
      need('LIVEKIT_API_KEY', 'when CARRIER=livekit');
      need('LIVEKIT_API_SECRET', 'when CARRIER=livekit');
      if (livekitMode === 'sip') need('LIVEKIT_SIP_TRUNK_ID', 'when LIVEKIT_MODE=sip: the outbound SIP trunk id (lk sip outbound create)');
      /* in a browser call a member of staff answers as the customer: outside demo mode their answers would be kept
         as the customer's real outcome and real messages would go to the customer */
      if (browserCalls && !demo) problems.push('LIVEKIT_MODE=browser (the default with CARRIER=livekit) needs DEMO=true: in a browser call a person answers in their own browser as the customer, and outside demo mode those answers would be saved as the customer\'s real call outcome and real messages would be sent to them. Set DEMO=true for a browser demo, or LIVEKIT_MODE=sip for phone calls.');
    }
  }
  for (const n of ['LIVEKIT_URL', 'LIVEKIT_PUBLIC_URL'] as const) {
    const v = e[n];
    if (v && !['ws:', 'wss:', 'http:', 'https:'].includes(parseUrl(v)?.protocol ?? '')) problems.push(n + ' must start with ws://, wss://, http:// or https://');
  }
  if (e.SPEECH && voiceMode !== 'native') problems.push('SPEECH is only used with VOICE_MODE=native');
  /* where Sarvam is reached: its own address unless set (a local stand-in for tests, or a company proxy). The key
     goes with every request, so outside a local address only https is accepted. */
  if (e.SARVAM_BASE_URL) {
    const u = parseUrl(e.SARVAM_BASE_URL);
    const local = !!u && /^(localhost|127\.0\.0\.1|\[::1\])$/.test(u.hostname);
    if (!u || !['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash) problems.push('SARVAM_BASE_URL must be a web address such as https://api.sarvam.ai (no user name, password or query in it), or left out');
    else if (u.protocol !== 'https:' && !local) problems.push('SARVAM_BASE_URL must start with https:// (the Sarvam key is sent with every request); http:// is accepted only for localhost');
  }
  if (e.CALLER_ID && !/^\+[1-9]\d{7,14}$/.test(e.CALLER_ID)) problems.push('CALLER_ID must be a phone number in international form, for example +911600123456');
  if (voiceMode === 'native' && (speech === 'sarvam' || e.LLM_BASE_URL)) {
    /* RR-219: the product cannot opt out through any vendor API, so starting in native mode always
       reminds the operator to confirm it in each provider's own dashboard (docs/SECURITY.md, section 7).
       With SPEECH=offline nothing goes to Sarvam (the browser recognises the words, Ria speaks from the recorded
       pack), so only the language model, when one is set, is named. */
    const sent = speech === 'sarvam' ? 'audio and text sent to Sarvam' + (e.LLM_BASE_URL ? ' and the language model' : '') : 'text sent to the language model';
    notes.push('Vendor training: ' + sent + ' may be kept under their policies. Confirm the training and data-retention opt-out in each provider\'s dashboard.');
  }
  const llmParts = [e.LLM_BASE_URL, e.LLM_API_KEY, e.LLM_MODEL].filter(Boolean).length;
  if (llmParts > 0 && llmParts < 3) problems.push('LLM_BASE_URL, LLM_API_KEY and LLM_MODEL must be set together, or none of them');
  const backupParts = [e.LLM_BACKUP_BASE_URL, e.LLM_BACKUP_API_KEY, e.LLM_BACKUP_MODEL].filter(Boolean).length;
  if (backupParts > 0 && backupParts < 3) problems.push('LLM_BACKUP_BASE_URL, LLM_BACKUP_API_KEY and LLM_BACKUP_MODEL must be set together, or none of them');
  if (backupParts === 3 && llmParts < 3) problems.push('LLM_BACKUP_* needs the main LLM_BASE_URL, LLM_API_KEY and LLM_MODEL as well: the backup only answers when the main model fails');
  if (e.VENDOR_LIMITS) for (const why of parseVendorLimits(e.VENDOR_LIMITS).problems) problems.push('VENDOR_LIMITS: ' + why);
  if (e.DEMO_PHONE_PREFIXES && !/^\d{3,8}(,\d{3,8})*$/.test(e.DEMO_PHONE_PREFIXES)) problems.push('DEMO_PHONE_PREFIXES must be digit prefixes separated by commas, for example 98765,99999');
  if (e.LLM_BASE_URL && parseUrl(e.LLM_BASE_URL)?.protocol !== 'https:' && prod) problems.push('LLM_BASE_URL must start with https:// in production');

  /* ---- messaging ---- */
  const whatsapp = e.WHATSAPP_PROVIDER ?? 'log';
  if (whatsapp === 'meta') {
    for (const n of ['META_TOKEN', 'META_PHONE_NUMBER_ID', 'META_VERIFY_TOKEN', 'META_APP_SECRET'] as const) need(n, 'when WHATSAPP_PROVIDER=meta');
  }
  const sms = e.SMS_PROVIDER ?? 'log';
  if (sms === 'http') {
    for (const n of ['SMS_HTTP_URL', 'SMS_HTTP_API_KEY', 'SMS_SENDER_ID'] as const) need(n, 'when SMS_PROVIDER=http');
    if (e.SMS_HTTP_URL && parseUrl(e.SMS_HTTP_URL)?.protocol !== 'https:') problems.push('SMS_HTTP_URL must start with https://');
  }
  if (prod && !demo) {
    if (whatsapp === 'log') notes.push('WhatsApp is not connected: messages are written to the log only (WHATSAPP_PROVIDER=log).');
    if (sms === 'log') notes.push('SMS is not connected: messages are written to the log only (SMS_PROVIDER=log).');
  }

  /* ---- payment links ---- */
  const payProvider = e.PAYMENT_PROVIDER ?? 'manual';
  if (payProvider === 'razorpay') {
    for (const n of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'] as const) need(n, 'when PAYMENT_PROVIDER=razorpay');
  }
  if (e.PAYMENT_LINK_BASE) {
    const u = parseUrl(e.PAYMENT_LINK_BASE);
    if (!u || u.protocol !== 'https:') problems.push('PAYMENT_LINK_BASE must be a web address starting with https://');
  }

  /* ---- outcome events for the Halley Desk dashboard (off unless HD_EVENTS=on) ---- */
  const hdEvents = checkHdEvents(e, problems);

  /* ---- Halley Desk shared sign-in (off unless HD_SSO=on) ---- */
  const hd = readHdSsoSettings(env);
  problems.push(...hd.problems);
  notes.push(...hd.notes);
  if (hd.settings) {
    notes.push('Halley Desk shared sign-in is on (HD_SSO=on)' + (hd.settings.only ? '; email and password sign-in is switched off (HD_SSO_ONLY=on).' : '.'));
    if (publicUrl && hd.settings.publicUrl !== publicUrl) notes.push('HD_SSO_PUBLIC_URL is not the same address as PUBLIC_URL. People must use one address for the whole product, or changes they make after signing in are refused.');
  }

  if (problems.length) throw new ConfigError(problems);

  let trustProxy: LoadedConfig['trustProxy'] = false;
  const tp = e.TRUST_PROXY;
  if (tp === 'true') trustProxy = true;
  else if (tp && /^\d+$/.test(tp)) { const hops = Number(tp); trustProxy = (_addr, hop) => hop < hops; }
  else if (tp && tp !== 'false') trustProxy = tp.split(',').map((x) => x.trim());

  const config: AppConfig = {
    env: appEnv,
    port,
    publicUrl,
    databaseUrl: e.DATABASE_URL,
    dataDir,
    dataKey,
    demo,
    ...(demo && e.DEMO_TEAM_PASSWORD ? { demoTeamPassword: e.DEMO_TEAM_PASSWORD } : {}),
    ...(demo && isTrue(e.DEMO_KEEP_PASSWORDS) ? { demoKeepPasswords: true } : {}),
    bootstrapAdmin,
    logLevel: e.LOG_LEVEL ?? 'info',
    voice: {
      mode: voiceMode,
      carrier: e.CARRIER,
      callerId: e.CALLER_ID,
      carrierAccount: carrierAccount(env),
      /* RR-218: the Mumbai demo VM is sized for three calls at once */
      maxConcurrentCalls: e.MAX_CONCURRENT_CALLS ?? 3,
      sarvamApiKey: e.SARVAM_API_KEY,
      ...(e.SARVAM_BASE_URL ? { sarvamBaseUrl: e.SARVAM_BASE_URL.replace(/\/+$/, '') } : {}),
      ttsModel: e.TTS_MODEL ?? 'bulbul:v3',
      ttsSpeaker: e.TTS_SPEAKER ?? 'ishita',
      ttsPace: e.TTS_PACE ?? 1,
      llm: e.LLM_BASE_URL && e.LLM_API_KEY && e.LLM_MODEL ? { baseUrl: e.LLM_BASE_URL, apiKey: e.LLM_API_KEY, model: e.LLM_MODEL } : undefined,
      ...(backupParts === 3 ? { llmBackup: { baseUrl: e.LLM_BACKUP_BASE_URL!, apiKey: e.LLM_BACKUP_API_KEY!, model: e.LLM_BACKUP_MODEL! } } : {}),
      ...(e.VENDOR_LIMITS ? { vendorLimits: e.VENDOR_LIMITS } : {}),
      ...(e.TTS_BACKUP_SPEAKER ? { ttsBackupSpeaker: e.TTS_BACKUP_SPEAKER } : {}),
      ...(e.SUMMARY_LLM_MODEL ? { summaryModel: e.SUMMARY_LLM_MODEL } : {}),
      recordCalls: isTrue(e.RECORD_CALLS),
      speech,
      ...(e.CARRIER === 'livekit' && e.LIVEKIT_URL && e.LIVEKIT_API_KEY && e.LIVEKIT_API_SECRET ? { livekit: {
        url: e.LIVEKIT_URL, apiKey: e.LIVEKIT_API_KEY, apiSecret: e.LIVEKIT_API_SECRET,
        publicUrl: e.LIVEKIT_PUBLIC_URL ?? e.LIVEKIT_URL, mode: livekitMode,
        ...(e.LIVEKIT_SIP_TRUNK_ID ? { sipTrunkId: e.LIVEKIT_SIP_TRUNK_ID } : {}),
      } } : {}),
    },
    messaging: {
      whatsapp,
      sms,
      meta: whatsapp === 'meta' ? { token: e.META_TOKEN!, phoneNumberId: e.META_PHONE_NUMBER_ID!, verifyToken: e.META_VERIFY_TOKEN!, appSecret: e.META_APP_SECRET! } : undefined,
      smsHttp: sms === 'http' ? { url: e.SMS_HTTP_URL!, apiKey: e.SMS_HTTP_API_KEY!, senderId: e.SMS_SENDER_ID!, entityId: e.SMS_DLT_ENTITY_ID } : undefined,
    },
    payments: {
      provider: payProvider,
      linkBase: e.PAYMENT_LINK_BASE,
      razorpay: payProvider === 'razorpay' ? { keyId: e.RAZORPAY_KEY_ID!, keySecret: e.RAZORPAY_KEY_SECRET!, webhookSecret: e.RAZORPAY_WEBHOOK_SECRET! } : undefined,
    },
    ...(hdEvents ? { hdEvents } : {}),
    ...(isTrue(e.DEMO_DATA_ONLY) ? { demoDataOnly: { phonePrefixes: (e.DEMO_PHONE_PREFIXES ?? '98765').split(',') } } : {}),
    retention: {
      transcriptDays: e.TRANSCRIPT_RETENTION_DAYS ?? 365,
      recordingDays: e.RECORDING_RETENTION_DAYS ?? 180,
      personalAudioDays: e.PERSONAL_AUDIO_RETENTION_DAYS ?? 30,
    },
  };
  if (!config.databaseUrl) notes.push(config.dataDir === ':memory:' ? 'Database: built-in, in memory (nothing is kept after the process stops).' : `Database: built-in, stored in ${config.dataDir}.`);
  if (voiceMode === 'simulated') notes.push('Calls are simulated: nobody is dialled (VOICE_MODE=simulated).');
  if (voiceMode === 'native' && browserCalls) notes.push('Calls go to a browser over LiveKit: nobody is dialled (CARRIER=livekit, LIVEKIT_MODE=browser).');
  if (voiceMode === 'native' && speech === 'sarvam' && e.SARVAM_BASE_URL) notes.push('Sarvam speech and voice requests go to ' + e.SARVAM_BASE_URL + ' instead of Sarvam\'s own address (SARVAM_BASE_URL).');
  if (voiceMode === 'native' && speech === 'offline') notes.push('Speech is offline: Ria speaks from the recorded voice pack and the customer\'s words are recognised or typed in the browser (SPEECH=offline). Lines that are not in the pack are shown as text only.');
  if (hdEvents) notes.push('Outcome events are on (HD_EVENTS=on): renewal and call outcomes, without personal data, are sent to the Halley Desk collector.');
  return { config, notes, trustProxy, host: e.HOST ?? '0.0.0.0', ...(hd.settings ? { hdSso: hd.settings } : {}) };
}

export function loadConfig(env: Env): AppConfig {
  return loadConfigWithNotes(env).config;
}
