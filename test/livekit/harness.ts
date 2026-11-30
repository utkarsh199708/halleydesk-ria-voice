/* End-to-end test harness for calls over LiveKit: a real LiveKit server on free ports, and a bot customer
   that joins a call's room the way the customer's browser does.

   startLiveKit() runs its own server (never the shared one on 7880), with its own random API secret, in a
   temporary folder, and kills it on stop(), when the test process exits, or when the test process is
   interrupted. Ports: the HTTP/WebSocket port, the WebRTC TCP port and the single WebRTC UDP port are each
   asked from the operating system (bind to port 0, read the port, release it), written into a config file
   for this server only, and the start is retried with new ports if another process took one meanwhile. So
   several servers (several test files, several people's runs) can run on one machine at once.

   BotCustomer joins as CUSTOMER_IDENTITY with the native LiveKit SDK (@livekit/rtc-node). Like a browser
   microphone it sends audio all the time: silence, and the synthetic speech it is told to say. It measures
   Ria's audio as it arrives (voiced frames at the voice-activity detector's own -45 dBFS threshold). */
import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AudioSource, AudioStream, LocalAudioTrack, RemoteParticipant, RemoteTrack, Room } from '@livekit/rtc-node';
import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { findServerBin } from '../../tools/livekit/server.mjs';
import { CUSTOMER_IDENTITY, HEARD_TOPIC, RIA_IDENTITY, type HeardMessage } from '../../src/voice/livekit/contracts.js';
import { speechClip } from '../../src/voice/telephony/loopback.js';
import type { AudioFormat } from '../../src/voice/contracts.js';

/* rtc-node loads a native library: it is loaded on the first join only, so a test run without a LiveKit server
   (where these tests skip) never loads it */
type Rtc = typeof import('@livekit/rtc-node');
let rtcModule: Promise<Rtc> | null = null;
const loadRtc = (): Promise<Rtc> => (rtcModule ??= import('@livekit/rtc-node'));

export const BOT_AUDIO: AudioFormat = { encoding: 'pcm16', sampleRate: 16000 };
const FRAME_MS = 20;
const FRAME_SAMPLES = (BOT_AUDIO.sampleRate * FRAME_MS) / 1000;
/** the call session's voice-activity threshold (VAD_DEFAULTS.thresholdDb) */
const VOICED_DB = -45;
/** a pause shorter than this inside Ria's audio is part of the same stretch of talk */
const SPURT_GAP_MS = 300;

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const now = (): number => performance.now();

/* ---------- the server ---------- */

/** a LiveKit server binary is available (LIVEKIT_SERVER_BIN, tools/livekit/bin or the PATH) */
export function hasLiveKitServer(): boolean { return findServerBin() !== null; }

export interface LiveKitServer {
  /** ws://127.0.0.1:<port> */
  url: string;
  /** http://127.0.0.1:<port>, for the server API */
  httpUrl: string;
  apiKey: string;
  apiSecret: string;
  ports: { http: number; rtcTcp: number; rtcUdp: number };
  /** the last lines the server logged (for a failing test's message) */
  logTail(): string;
  /** kill the server and remove its folder; safe to call twice */
  stop(): Promise<void>;
}

export interface StartOptions {
  /** the HTTP/WebSocket port; any free port when not given */
  port?: number;
  /** longest wait for the server to answer, ms */
  startTimeoutMs?: number;
}

const GUARD = fileURLToPath(new URL('./server-guard.mjs', import.meta.url));
const running = new Set<ChildProcess>();
let exitHookInstalled = false;
/** a test run that is interrupted must not leave servers behind. Closing a guard's standard input stops
    its server; if this process is killed outright, the operating system closes it, with the same effect. */
function installExitHook(): void {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  const stopAll = (): void => { for (const p of running) p.stdin?.destroy(); };
  process.once('exit', stopAll);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.once(sig, () => { stopAll(); process.exit(130); });
  }
}

export function freeTcpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const a = s.address();
      const port = typeof a === 'object' && a ? a.port : 0;
      s.close(() => resolve(port));
    });
  });
}

export function freeUdpPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const s = createSocket('udp4');
    s.once('error', reject);
    s.bind(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

/** the server at httpUrl is this one: it accepts a call signed with this server's own random secret (an older
    server still on the port would answer HTTP too, but refuse the secret) */
async function isOurs(httpUrl: string, apiKey: string, apiSecret: string): Promise<boolean> {
  try {
    await new RoomServiceClient(httpUrl, apiKey, apiSecret).listRooms();
    return true;
  } catch { return false; }
}

function tcpPortFree(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const s = createServer();
    s.once('error', () => resolve(false));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

async function startOnce(bin: string, ports: LiveKitServer['ports'], timeoutMs: number): Promise<LiveKitServer | { retry: boolean; why: string }> {
  const dir = mkdtempSync(join(tmpdir(), 'livekit-test-'));
  const apiKey = 'testkey';
  const apiSecret = randomBytes(24).toString('hex');
  const config = [
    'port: ' + ports.http,
    'bind_addresses: ["127.0.0.1"]',
    'rtc:',
    '  tcp_port: ' + ports.rtcTcp,
    '  udp_port: ' + ports.rtcUdp,
    '  use_external_ip: false',
    'keys:',
    '  ' + apiKey + ': ' + apiSecret,
    'logging:',
    '  level: info',
    // rooms of finished tests go away soon, so a long test file does not pile them up
    'room:',
    '  empty_timeout: 10',
    '  departure_timeout: 5',
    '',
  ].join('\n');
  const configFile = join(dir, 'livekit.yaml');
  writeFileSync(configFile, config);
  // through the guard, so the server dies with this process however it ends (see server-guard.mjs)
  const proc = spawn(process.execPath, [GUARD, bin, '--config', configFile, '--node-ip', '127.0.0.1'], { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  running.add(proc);
  installExitHook();
  const lines: string[] = [];
  const keep = (b: Buffer): void => {
    for (const l of b.toString('utf8').split(/\r?\n/)) if (l.trim()) lines.push(l);
    if (lines.length > 200) lines.splice(0, lines.length - 200);
  };
  proc.stdout?.on('data', keep);
  proc.stderr?.on('data', keep);
  proc.stdin?.on('error', () => { /* the guard is gone already */ });
  let exited = false;
  const exitedP = new Promise<void>((r) => proc.once('exit', () => { exited = true; running.delete(proc); r(); }));
  proc.once('error', (e) => { lines.push('spawn error: ' + e.message); });
  const httpUrl = 'http://127.0.0.1:' + ports.http;
  const stop = async (): Promise<void> => {
    if (!exited) {
      proc.stdin?.end();
      // the guard sends SIGKILL to the server after 2 s, so this wait is only a backstop
      const gone = await Promise.race([exitedP.then(() => true), sleep(5000).then(() => false)]);
      if (!gone) { proc.kill('SIGKILL'); await Promise.race([exitedP, sleep(2000)]); }
    }
    running.delete(proc);
    rmSync(dir, { recursive: true, force: true });
  };
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    if (exited) break;
    if (await isOurs(httpUrl, apiKey, apiSecret)) {
      return {
        url: 'ws://127.0.0.1:' + ports.http, httpUrl, apiKey, apiSecret, ports,
        logTail: () => lines.slice(-40).join('\n'), stop,
      };
    }
    await sleep(100);
  }
  await stop();
  const log = lines.slice(-20).join('\n');
  return { retry: /address already in use|bind:/i.test(log), why: (exited ? 'the server exited' : 'the server did not answer within ' + timeoutMs + ' ms') + '. Its log:\n' + log };
}

/** a LiveKit server of its own for this test, on free ports */
export async function startLiveKit(opts: StartOptions = {}): Promise<LiveKitServer> {
  const bin = findServerBin();
  if (!bin) throw new Error('No LiveKit server binary: run npm run livekit:fetch or set LIVEKIT_SERVER_BIN.');
  if (opts.port !== undefined && !(await tcpPortFree(opts.port))) {
    throw new Error('Port ' + opts.port + ' on 127.0.0.1 is in use; the test server needs a port of its own (leave out port to get a free one).');
  }
  let last = '';
  for (let attempt = 0; attempt < 4; attempt++) {
    const ports = { http: opts.port ?? (await freeTcpPort()), rtcTcp: await freeTcpPort(), rtcUdp: await freeUdpPort() };
    const r = await startOnce(bin, ports, opts.startTimeoutMs ?? 20_000);
    if ('url' in r) return r;
    last = r.why;
    if (!r.retry) break;
  }
  throw new Error('The LiveKit server did not start: ' + last);
}

/** a join token as the server side would sign it */
export async function tokenFor(server: Pick<LiveKitServer, 'apiKey' | 'apiSecret'>, room: string, identity: string, ttlSec = 600): Promise<string> {
  const t = new AccessToken(server.apiKey, server.apiSecret, { identity, ttl: ttlSec });
  t.addGrant({ roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: true });
  return t.toJwt();
}

/* ---------- audio helpers ---------- */

export function levelDb(samples: Int16Array): number {
  if (!samples.length) return -120;
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
  const r = Math.sqrt(sum / samples.length) / 32768;
  return r > 0 ? 20 * Math.log10(r) : -120;
}

function pcm16Samples(buf: Buffer): Int16Array {
  const out = new Int16Array(buf.length >> 1);
  for (let i = 0; i < out.length; i++) out[i] = buf.readInt16LE(i * 2);
  return out;
}

/* ---------- the bot customer ---------- */

export interface Spurt { startAt: number; endAt: number }

export interface BotOptions {
  /** the participant identity (default CUSTOMER_IDENTITY) */
  identity?: string;
  /** publish a microphone track (default true); false is a customer who only types */
  mic?: boolean;
  /** whose audio to measure (default RIA_IDENTITY) */
  listenTo?: string;
}

export interface DataMessage { topic: string | undefined; from: string | undefined; text: string; at: number }

/** a participant that behaves like the customer's browser in a call's room */
export class BotCustomer {
  readonly room: Room;
  /** Ria's talk, as stretches of voiced audio (performance.now() times) */
  readonly spurts: Spurt[] = [];
  readonly data: DataMessage[] = [];
  /** ms of voiced audio heard from Ria */
  heardVoicedMs = 0;
  /** ms of any audio frames heard from Ria (voiced or not) */
  heardFramesMs = 0;
  /** the last frame was voiced at this time */
  lastVoicedAt = 0;
  private source: AudioSource | null = null;
  private track: LocalAudioTrack | null = null;
  private pumping = false;
  private pump: Promise<void> | null = null;
  /** samples still to say, and resolvers for when each clip has been sent */
  private queue: { samples: Int16Array; off: number; done: () => void }[] = [];
  private streams: AudioStream[] = [];
  private waiters: (() => void)[] = [];
  private listenTo: string;
  private left = false;

  private constructor(private rtc: Rtc, private opts: BotOptions) {
    this.room = new rtc.Room();
    this.listenTo = opts.listenTo ?? RIA_IDENTITY;
  }

  /** join url with token; resolves once connected and (with a mic) publishing */
  static async join(url: string, token: string, opts: BotOptions = {}): Promise<BotCustomer> {
    const rtc = await loadRtc();
    const { RoomEvent, TrackKind } = rtc;
    const bot = new BotCustomer(rtc, opts);
    bot.room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, p: RemoteParticipant) => {
      if (track.kind === TrackKind.KIND_AUDIO && p.identity === bot.listenTo) void bot.listen(track);
    });
    bot.room.on(RoomEvent.DataReceived, (payload: Uint8Array, p?: RemoteParticipant, _k?: unknown, topic?: string) => {
      bot.data.push({ topic, from: p?.identity, text: Buffer.from(payload).toString('utf8'), at: now() });
      bot.wake();
    });
    bot.room.on(RoomEvent.ParticipantDisconnected, () => bot.wake());
    bot.room.on(RoomEvent.Disconnected, () => bot.wake());
    await bot.room.connect(url, token, { autoSubscribe: true, dynacast: false });
    if (opts.mic !== false) {
      bot.source = new rtc.AudioSource(BOT_AUDIO.sampleRate, 1, 200);
      bot.track = rtc.LocalAudioTrack.createAudioTrack('microphone', bot.source);
      const o = new rtc.TrackPublishOptions();
      o.source = rtc.TrackSource.SOURCE_MICROPHONE;
      await bot.room.localParticipant!.publishTrack(bot.track, o);
      bot.startPump();
    }
    return bot;
  }

  get identity(): string { return this.opts.identity ?? CUSTOMER_IDENTITY; }

  /** identities of the others in the room */
  others(): string[] { return [...this.room.remoteParticipants.values()].map((p) => p.identity); }

  /* ----- speaking ----- */

  /** microphone audio paced at real time: what is queued to say, else silence (a browser mic never stops) */
  private startPump(): void {
    this.pumping = true;
    const source = this.source!;
    this.pump = (async () => {
      let t0 = now();
      let sent = 0;
      const silence = new Int16Array(FRAME_SAMPLES);
      while (this.pumping) {
        const lead = t0 + sent * FRAME_MS - now();
        // keep at most ~40 ms ahead of real time, so what is said goes out when it is said
        if (lead > 40) await sleep(lead - 40);
        if (!this.pumping) break;
        let frame = silence;
        const cur = this.queue[0];
        if (cur) {
          frame = new Int16Array(FRAME_SAMPLES);
          frame.set(cur.samples.subarray(cur.off, cur.off + FRAME_SAMPLES));
          cur.off += FRAME_SAMPLES;
          if (cur.off >= cur.samples.length) { this.queue.shift(); cur.done(); }
        }
        try {
          await source.captureFrame(new this.rtc.AudioFrame(frame, BOT_AUDIO.sampleRate, 1, FRAME_SAMPLES));
        } catch {
          if (this.pumping) await sleep(FRAME_MS);
        }
        sent++;
        // after a long stall (a busy machine) carry on from now instead of sending a burst
        if (now() - (t0 + sent * FRAME_MS) > 500) { t0 = now(); sent = 0; }
      }
    })();
  }

  /** say synthetic speech of ms length; resolves when the last of it has been sent */
  say(ms: number): Promise<void> {
    if (!this.source) return Promise.reject(new Error('This bot has no microphone (mic: false).'));
    const samples = pcm16Samples(speechClip(ms, BOT_AUDIO));
    return new Promise<void>((done) => this.queue.push({ samples, off: 0, done }));
  }

  /** stop saying whatever is queued (the rest of a sentence) */
  hush(): void {
    for (const q of this.queue.splice(0)) q.done();
  }

  /** send words on HEARD_TOPIC as the browser does */
  async sendHeard(msg: HeardMessage): Promise<void> {
    await this.room.localParticipant!.publishData(new TextEncoder().encode(JSON.stringify(msg)), { reliable: true, topic: HEARD_TOPIC });
  }

  /** the person typed or clicked an answer */
  type(text: string): Promise<void> { return this.sendHeard({ text, source: 'typed' }); }

  /** what Chrome does when the person speaks: the microphone carries the speech, and the recognised words
      are sent when the recogniser has them (about when the speech ends) */
  async sayText(text: string, ms = Math.max(800, Math.round(([...text].length / 14) * 1000))): Promise<void> {
    await this.say(ms);
    await this.sendHeard({ text, source: 'speech' });
  }

  /* ----- hearing Ria ----- */

  private async listen(track: RemoteTrack): Promise<void> {
    const stream = new this.rtc.AudioStream(track, { sampleRate: BOT_AUDIO.sampleRate, numChannels: 1 });
    this.streams.push(stream);
    try {
      for await (const f of stream) {
        const at = now();
        const ms = (f.samplesPerChannel / f.sampleRate) * 1000;
        this.heardFramesMs += ms;
        if (levelDb(f.data) > VOICED_DB) {
          this.heardVoicedMs += ms;
          const last = this.spurts.at(-1);
          if (last && at - last.endAt <= SPURT_GAP_MS) last.endAt = at;
          else this.spurts.push({ startAt: at - ms, endAt: at });
          this.lastVoicedAt = at;
          this.wake();
        }
      }
    } catch { /* the track went away */ }
  }

  private wake(): void { for (const w of this.waiters.splice(0)) w(); }

  /** resolve when cond() holds, re-checking on each event and every 50 ms; false on timeout */
  async until(cond: () => boolean, timeoutMs: number): Promise<boolean> {
    const end = now() + timeoutMs;
    while (!cond()) {
      const left = end - now();
      if (left <= 0) return false;
      await new Promise<void>((r) => { this.waiters.push(r); setTimeout(r, Math.min(50, left)); });
    }
    return true;
  }

  /** Ria is talking now (a voiced frame within the last SPURT_GAP_MS) */
  riaTalking(): boolean { return this.lastVoicedAt > 0 && now() - this.lastVoicedAt < SPURT_GAP_MS; }

  /** wait until Ria starts talking (a stretch that begins after this call); returns its start time or null */
  async waitUntilRiaTalks(timeoutMs = 15_000): Promise<number | null> {
    const n = this.spurts.length;
    const since = now();
    const ok = await this.until(() => this.spurts.length > n || (this.lastVoicedAt > since && this.riaTalking()), timeoutMs);
    return ok ? (this.spurts.at(-1)?.startAt ?? null) : null;
  }

  /** wait until Ria has been quiet for quietMs; false on timeout */
  waitUntilRiaQuiet(quietMs = 1200, timeoutMs = 30_000): Promise<boolean> {
    return this.until(() => now() - this.lastVoicedAt >= quietMs, timeoutMs);
  }

  /** wait for Ria's turn: she talks (a stretch already in progress counts), then is quiet for quietMs.
      Returns the stretches of that turn, or null on timeout. */
  async waitForRiaTurn(quietMs = 1200, timeoutMs = 30_000): Promise<Spurt[] | null> {
    const from = this.riaTalking() ? this.spurts.length - 1 : this.spurts.length;
    if (this.riaTalking()) {
      const ok = await this.waitUntilRiaQuiet(quietMs, timeoutMs);
      return ok ? this.spurts.slice(from) : null;
    }
    const t0 = now();
    const start = await this.waitUntilRiaTalks(timeoutMs);
    if (start === null) return null;
    const ok = await this.waitUntilRiaQuiet(quietMs, Math.max(1, timeoutMs - (now() - t0)));
    return ok ? this.spurts.slice(Math.max(from, 0)) : null;
  }

  /** Ria's participant is in the room */
  riaPresent(): boolean { return this.others().includes(this.listenTo); }

  /** messages received on a topic, parsed as JSON where they are JSON */
  messages<T = unknown>(topic: string): T[] {
    return this.data.filter((d) => d.topic === topic).map((d) => { try { return JSON.parse(d.text) as T; } catch { return d.text as T; } });
  }

  /* ----- leaving ----- */

  /** hang up: stop the microphone and leave the room. Safe to call twice. */
  async leave(): Promise<void> {
    if (this.left) return;
    this.left = true;
    this.pumping = false;
    this.hush();
    await Promise.race([this.pump ?? Promise.resolve(), sleep(500)]);
    for (const s of this.streams) { try { await s.cancel(); } catch { /* already closed */ } }
    try { await this.room.disconnect(); } catch { /* already gone */ }
    try { await this.source?.close(); } catch { /* already closed */ }
    this.wake();
  }
}
