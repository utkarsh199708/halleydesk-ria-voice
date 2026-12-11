/* =====================================================================================
   Contracts inside the server (src/server). Owned by the lead: do not edit; ask for
   changes in your report.

   Owners:
     Platform owner   : src/server/config.ts, db/**, auth/**, http/**, runner.ts, bus.ts,
                        vault.ts, main.ts, tools/admin.ts
     Operations owner : src/server/scheduler/**, providers/** (messaging, payments),
                        webhooks/**, wiring/**, demo/**
     Web owner        : src/server/state/** (what the screens receive) and web-src/**
   ===================================================================================== */
import type { Actor, CallReport, Effect, LangCode, Store, VoiceRuntime } from '../core/kernel.js';
import type { Rules } from '../core/types.js';
import type { HttpIn, HttpOut, VoiceHttp } from '../voice/contracts.js';

/* ---------- Configuration (read from the environment once, by the Platform owner) ---------- */
export interface AppConfig {
  env: 'production' | 'development' | 'test';
  port: number;
  /** public https address of this deployment, used in webhook and audio-stream addresses given to providers */
  publicUrl: string;
  /** PostgreSQL connection string; when absent the server runs on PGlite under dataDir (zero-setup mode) */
  databaseUrl?: string;
  /** directory for PGlite data, the audio cache and recordings */
  dataDir: string;
  /** 32-byte key (base64) for encrypting phone numbers; required unless demo is true */
  dataKey?: string;
  /** demo mode: sample data, simulated calls, messages written to the log. Never dials. */
  demo: boolean;
  /** RR-329: a customer list is refused when a full number is not in a fictional range (or already masked) */
  demoDataOnly?: { phonePrefixes: string[] };
  /** demo mode only: the password of the sample team's accounts (DEMO_TEAM_PASSWORD) instead of a generated one */
  demoTeamPassword?: string;
  /** demo mode only: accounts made at start keep the passwords they were given, with no forced change
      (DEMO_KEEP_PASSWORDS), for a demo server that is wiped and started fresh on a schedule */
  demoKeepPasswords?: boolean;
  /** first administrator, created at start if no administrator exists */
  bootstrapAdmin?: { email: string; name: string; password?: string };
  logLevel: 'debug' | 'info' | 'warn' | 'error';
  voice: {
    mode: 'simulated' | 'native';
    carrier?: 'loopback' | 'twilio' | 'plivo' | 'vobiz' | 'exotel' | 'livekit';
    /** the broker's caller id (for insurance intermediaries a 1600-series number) */
    callerId?: string;
    carrierAccount?: Record<string, string>;
    maxConcurrentCalls: number;
    sarvamApiKey?: string;
    /** where Sarvam is reached (SARVAM_BASE_URL); Sarvam's own address (https://api.sarvam.ai) when absent */
    sarvamBaseUrl?: string;
    ttsModel: string;
    ttsSpeaker: string;
    ttsPace: number;
    /** optional OpenAI-compatible endpoint for understanding; defaults to the speech provider's chat model */
    llm?: { baseUrl: string; apiKey: string; model: string };
    /** a second model used when `llm` fails (RR-326); needs `llm` */
    llmBackup?: { baseUrl: string; apiKey: string; model: string };
    /** a stock Sarvam speaker used when the main voice fails (RR-326) */
    ttsBackupSpeaker?: string;
    /** our own monthly warning limits per vendor (VENDOR_LIMITS, RR-331) */
    vendorLimits?: string;
    /** RR-313: the model for the post-call summary, at the llm address (default: llm.model) */
    summaryModel?: string;
    recordCalls: boolean;
    /** 'sarvam': Sarvam speech to text and voice. 'offline': demo without a key, browser calls only:
        Ria speaks from the recorded voice pack and the customer's words come from the browser */
    speech?: 'sarvam' | 'offline';
    /** CARRIER=livekit: the LiveKit server and how calls reach the customer */
    livekit?: {
      /** where this server reaches LiveKit (ws://, wss://, http:// or https://) */
      url: string;
      apiKey: string;
      apiSecret: string;
      /** where browsers reach LiveKit; the same as url unless set */
      publicUrl: string;
      /** 'browser': a person's own browser joins the call (demo and testing; nobody is dialled). 'sip': a phone call over a SIP trunk */
      mode: 'browser' | 'sip';
      sipTrunkId?: string;
    };
  };
  messaging: {
    whatsapp: 'log' | 'meta';
    sms: 'log' | 'http';
    meta?: { token: string; phoneNumberId: string; verifyToken: string; appSecret: string };
    smsHttp?: { url: string; apiKey: string; senderId: string; entityId?: string };
  };
  payments: {
    provider: 'manual' | 'razorpay';
    /** for 'manual': the address the link id is appended to (the insurer's or the broker's own payment page) */
    linkBase?: string;
    razorpay?: { keyId: string; keySecret: string; webhookSecret: string };
  };
  retention: { transcriptDays: number; recordingDays: number; personalAudioDays: number };
}

/* ---------- Database ---------- */
export interface Db {
  readonly kind: 'pg' | 'pglite';
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  /** run fn in one transaction; nested calls join the outer transaction */
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

/* ---------- Running commands ----------
   One command = one transaction: the data change, its Activity entries and the effects it
   recorded (stored as jobs) commit together or not at all. */
export interface Runner {
  /** validate args with the command's schema, check the actor against its allow list, run it */
  run(name: string, args: unknown, actor: Actor): Promise<unknown>;
  /** read-only access for state and exports, on a consistent snapshot */
  read<T>(fn: (store: Store, rules: Rules) => Promise<T>): Promise<T>;
  /** names and summaries of the registered commands */
  list(): { name: string; summary: string; allow: string[] | 'any' }[];
}

/* ---------- Jobs (the outbox and the scheduler's queue) ---------- */
export type Job =
  | { kind: 'effect'; effect: Effect; by: Actor }
  | { kind: 'tick'; name: 'plan' | 'handover_expiry' | 'retention' }
  /** a finished call's report that could not be applied when the call ended; applied again by the scheduler */
  | { kind: 'report'; report: CallReport; by: Actor };
export interface QueuedJob { id: string; job: Job; attempts: number; runAt: string }
export interface JobQueue {
  /** key makes the enqueue idempotent: a second job with the same key is ignored while the first is pending */
  enqueue(job: Job, opts?: { runAt?: Date; key?: string }): Promise<void>;
  /** take up to limit due jobs, locking them so no other worker takes the same ones */
  claim(limit: number, now: Date): Promise<QueuedJob[]>;
  done(id: string): Promise<void>;
  /** try again later (attempts is incremented) */
  retry(id: string, error: string, runAt: Date): Promise<void>;
  /** give up; the job is kept for inspection */
  fail(id: string, error: string): Promise<void>;
  /** drop pending effect jobs for a policy, e.g. when the customer asks not to be called */
  cancelForPolicy(policyNo: string, types: Effect['type'][]): Promise<number>;
  pendingCount(): Promise<number>;
}

/* ---------- Phone numbers ----------
   The only place a full number lives. Encrypted at rest; looked up by policy number for
   the dialler and the message sender, and by number for inbound replies. */
export interface PhoneVault {
  put(policyNo: string, e164: string): Promise<void>;
  get(policyNo: string): Promise<string | undefined>;
  /** policies whose number this is (for an inbound message or a call back) */
  findPolicies(e164: string): Promise<string[]>;
  remove(policyNo: string): Promise<void>;
}

/* ---------- Live updates to the screens ---------- */
export type ServerEvent =
  /** something changed. `version` numbers it (src/server/changes.ts): the browser asks for what changed since
      the version it holds. `touches` (the writes of a command) is read by the bus and never sent to a browser. */
  | { type: 'changed'; policyNo?: string; version?: number; touches?: import('./changes.js').Touches }
  /** a live call's progress, for the Live call screen */
  | { type: 'call'; callId: string; policyNo: string; event: string; data: unknown }
  | { type: 'handover'; policyNo: string; target: string; text: string };
export interface Bus {
  /** the numbered changes, when this bus keeps them (createBus does) */
  readonly changes?: import('./changes.js').ChangeLog;
  publish(e: ServerEvent): void;
  subscribe(cb: (e: ServerEvent) => void): () => void;
}

/* ---------- Messaging ---------- */
export interface OutboundMessage {
  channel: 'whatsapp' | 'sms';
  /** E.164. Never log. */
  to: string;
  policyNo: string;
  /** template name registered with the provider, e.g. 'renewal_payment_link' */
  template: string;
  lang: LangCode;
  vars: Record<string, string>;
  /** the full wording, already rendered from the language pack */
  text: string;
}
export interface MessagingProvider {
  readonly name: string;
  readonly channel: 'whatsapp' | 'sms';
  send(m: OutboundMessage): Promise<{ providerId: string }>;
}
export interface InboundMessage { channel: 'whatsapp' | 'sms'; from: string; text: string; at: string; providerId: string }

/* ---------- Payment links ---------- */
export interface PaymentProvider {
  readonly name: string;
  createLink(a: { linkId: string; policyNo: string; amount: number; insurer: string; customerName: string }): Promise<{ url: string; providerRef?: string }>;
}

/* ---------- Extra HTTP routes an owner contributes (mounted by the Platform owner) ---------- */
export interface RouteDef {
  method: 'GET' | 'POST';
  /** absolute path, e.g. '/hooks/whatsapp' or '/api/sim/reply' */
  path: string;
  /** 'public' routes are provider webhooks and verify their own signatures; 'session' routes need a signed-in person */
  auth: 'public' | 'session';
  handler(req: HttpIn & { actor?: Actor }): Promise<HttpOut>;
}

/* ---------- What the Operations owner receives and returns ---------- */
export interface ServerDeps {
  config: AppConfig;
  db: Db;
  runner: Runner;
  jobs: JobQueue;
  vault: PhoneVault;
  bus: Bus;
  log: { debug(o: object | string, m?: string): void; info(o: object | string, m?: string): void; warn(o: object | string, m?: string): void; error(o: object | string, m?: string): void };
  now(): Date;
}
export interface Operations {
  voice: VoiceRuntime;
  /** carrier webhooks and audio sockets, when the native voice runtime is in use */
  voiceHttp?: VoiceHttp;
  routes: RouteDef[];
  /** start the scheduler loop */
  start(): void;
  /** stop taking new work and wait for calls in progress to report */
  stop(): Promise<void>;
  /** what is configured and what is missing, in plain words, for /readyz and the start-up log */
  status(): { part: string; ok: boolean; detail: string }[];
}
/** exported by src/server/wiring/index.ts (Operations owner), called by src/server/main.ts (Platform owner) */
export type CreateOperations = (deps: ServerDeps) => Promise<Operations>;

/** exported by src/server/state/index.ts (Web owner), called by GET /api/state (Platform owner).
    Returns exactly what the screens need for this person, already filtered by what they may see. */
export type BuildClientState = (store: Store, rules: Rules, actor: Actor, now: Date, extra: { demo: boolean; status: { part: string; ok: boolean; detail: string }[]; browserCalls?: boolean; recording?: boolean }) => Promise<unknown>;
