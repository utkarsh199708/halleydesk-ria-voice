/* The live voice runtime: dials through a carrier, runs one CallSession per answered call and
   reports every call exactly once. Implements kernel.VoiceRuntime.

   The customer's full number is handed to the carrier to dial and then dropped: it is not kept
   on the call, not logged and never put in a report.

   A call that runs with a configured agent (DialogueInput.agent) gets that agent's settings: its timing
   (end of speech pause, interruptions, silence wait, call length limit), its understanding threshold, its
   voice and speech to text (voiceFor / sttFor), and its transfer number or no transfer at all. Without an
   agent everything is as configured for the server.

   Prompted agents need their API connections and a language model. Getting them is async while
   CreateDialogue is not, so it is done in start(), before anyone is dialled; when it fails the call is
   reported as failed with the reason (for example NO_MODEL_REASON) and nobody is dialled. */
import { CommandError, type CallReport, type CallRequest, type CreateDialogue, type LangCode, type SpokenLine, type VoiceRuntime } from '../../core/kernel.js';
import type { DialogueInput } from '../../core/types.js';
import { istIso } from '../../core/time.js';
import type { CallProgress, HttpIn, HttpOut, MediaStream, Nlu, SpeechToText, TelephonyProvider, Voice, VoiceHttp, WebSocketLike } from '../contracts.js';
import { NotConfiguredError } from '../contracts.js';
import { CallSession } from '../session/call-session.js';
import type { ResolvedAgent } from '../../core/agents/types.js';
import { createPromptedDialogue } from '../prompted/dialogue.js';
import { isPrompted, preparePrompted, type PreparedPrompted, type PromptedSetup } from '../prompted/prepare.js';
import type { SaveRecording } from '../session/recorder.js';
import { SESSION_DEFAULTS, type SessionTuning } from '../session/types.js';
import { frameMsOf, isInProcess } from '../telephony/types.js';
import { realClock, type Clock, type TimerId } from './clock.js';
import { errorText, silentLog, type VoiceLog } from './log.js';

export type VoiceEvent = { callId: string; type: 'ringing' | 'answered' | 'line' | 'heard' | 'partial' | 'speech_start' | 'speech_end' | 'stt_final' | 'barge_in' | 'audio_played' | 'state' | 'ended'; data: unknown };

export interface RuntimeOptions extends PromptedSetup {
  carrier: TelephonyProvider;
  voice: Voice;
  stt: SpeechToText;
  nlu: Nlu;
  createDialogue: CreateDialogue;
  /** the greeting lines without building the call's dialogue (RR-223): asked while the phone
      rings, so the greeting audio is ready when the call is answered. Absent: no prewarm. */
  previewGreeting?: (input: DialogueInput) => SpokenLine[];
  /** the broker's caller id: for insurance intermediaries in India, their 1600-series number */
  callerId: string;
  maxConcurrentCalls: number;
  /** how long the phone rings before the call counts as not answered */
  ringSec?: number;
  /** after the answer, how long the carrier may take to connect the audio */
  streamConnectSec?: number;
  /** the broker team's number for transfers */
  transferTo?: string;
  session?: Partial<SessionTuning>;
  /** set to record calls */
  saveRecording?: SaveRecording;
  closingLine?: (lang: LangCode) => SpokenLine | undefined;
  clock?: Clock;
  log?: VoiceLog;
  /** called when a call is dialled, so provider connections are open or re-opened while the
      phone rings (RR-287). A failure changes nothing: the first use opens the connection. */
  warm?: () => Promise<unknown>;
  /** longest wait for calls in progress when the runtime closes */
  closeTimeoutMs?: number;
  /** the voice a call with this agent speaks with (its model, speaker and pace); absent or failing: `voice` */
  voiceFor?: (agent: ResolvedAgent) => Voice;
  /** speech to text for a call with this agent (its model and mode); absent or failing: `stt` */
  sttFor?: (agent: ResolvedAgent) => SpeechToText;
}

interface LiveCall {
  callId: string;
  policyNo: string;
  input: DialogueInput;
  startedAt: number;
  answeredAt: number | null;
  providerCallId: string | null;
  machine: boolean;
  session: CallSession | null;
  /** the audio stream the call is on now (it changes when the link comes back after a drop) */
  stream?: MediaStream;
  timers: TimerId[];
  done: boolean;
  settled: Promise<void>;
  settle: () => void;
  /** the carrier said the call ended before its audio connected */
  endedEarly: boolean;
  /** a prompted agent's model and connections, gathered before dialling */
  prompted: PreparedPrompted | null;
}

export class NativeVoiceRuntime implements VoiceRuntime {
  readonly name: string;
  private calls = new Map<string, LiveCall>();
  private finishedCbs: ((r: CallReport) => Promise<void>)[] = [];
  private eventCbs: ((e: VoiceEvent) => void)[] = [];
  private clock: Clock;
  private log: VoiceLog;
  private closing = false;
  /** carrier webhooks and audio sockets, for the server to mount under /voice/* */
  readonly http: VoiceHttp;

  constructor(private o: RuntimeOptions) {
    this.name = 'native:' + o.carrier.name;
    this.clock = o.clock ?? realClock();
    this.log = o.log ?? silentLog;
    const carrier = o.carrier;
    if (isInProcess(carrier)) {
      carrier.connect({ progress: (id, p) => this.onProgress(id, p), stream: (id, s) => this.onStream(id, s) });
    }
    this.http = {
      http: (req) => this.onHttp(req),
      socket: (path, query, socket) => this.onSocket(path, query, socket),
    };
  }

  /* ---------- VoiceRuntime ---------- */

  async start(req: CallRequest): Promise<void> {
    if (this.closing) throw new CommandError('blocked', 'Calls cannot start while the voice service is stopping. Try again in a minute.');
    if (!this.o.callerId) throw new NotConfiguredError('The caller id (the broker\'s 1600-series number)');
    if (this.calls.has(req.callId)) throw new CommandError('conflict', 'This call is already in progress.');
    if (this.calls.size >= this.o.maxConcurrentCalls) {
      throw new CommandError('blocked', this.calls.size + ' calls are in progress, which is the limit. The call will be tried again when one ends.');
    }
    let settle!: () => void;
    const settled = new Promise<void>((r) => { settle = r; });
    const call: LiveCall = {
      callId: req.callId, policyNo: req.policyNo, input: req.input, startedAt: this.clock.now(), answeredAt: null,
      providerCallId: null, machine: false, session: null, timers: [], done: false, settled, settle, endedEarly: false, prompted: null,
    };
    this.calls.set(call.callId, call);
    const agent = req.input.agent;
    if (isPrompted(agent)) {
      try {
        call.prompted = await preparePrompted(agent, this.o);
        if (call.prompted.missing.length) this.log.warn({ callId: call.callId, agent: agent.id, missing: call.prompted.missing }, 'API connections of the agent were not found; the call goes on without them');
      } catch (e) {
        this.log.warn({ callId: call.callId, policyNo: call.policyNo, agent: agent.id, err: errorText(e) }, 'the prompted agent could not be prepared; nobody was dialled');
        await this.finish(call, this.unconnected(call, 'failed', errorText(e)));
        return;
      }
      if (call.done) return;
    }
    const ringSec = this.o.ringSec ?? 30;
    try {
      const placed = await this.o.carrier.placeCall({ callId: req.callId, to: req.to, from: this.o.callerId, ringSec });
      call.providerCallId = placed.providerCallId;
    } catch (e) {
      this.log.error({ callId: call.callId, policyNo: call.policyNo, carrier: this.o.carrier.name, err: errorText(e) }, 'call could not be placed');
      await this.finish(call, this.unconnected(call, 'failed', 'The carrier did not place the call: ' + errorText(e)));
      return;
    }
    if (call.done) return;
    this.prewarmGreeting(call);
    if (this.o.warm) void this.o.warm().catch(() => undefined);
    // backstop when the carrier never reports an outcome
    call.timers.push(this.clock.setTimeout(() => {
      if (call.done || call.session || call.answeredAt !== null) return;
      void this.finish(call, this.unconnected(call, 'no_answer', 'The carrier gave no answer or ring-out report in time.'));
      void this.hangupQuietly(call);
    }, (ringSec + 30) * 1000));
  }

  /** ask for the greeting audio while the phone rings, so the first line is ready at
      answer (RR-223). The call's own dialogue is still built only once the audio connects,
      so a call that is never answered builds no conversation. A preview that fails (or a
      voice that cannot prewarm) changes nothing: the greeting is fetched when answered. */
  private prewarmGreeting(call: LiveCall): void {
    const preview = this.o.previewGreeting;
    if (!preview) return;
    let say: SpokenLine[];
    try {
      say = preview({ ...call.input, callId: call.callId });
    } catch {
      return;
    }
    if (!say.length) return;
    try {
      this.o.voice.prewarm(say, 'policy:' + call.policyNo);
    } catch {
      return;
    }
    this.log.info({ callId: call.callId, lines: say.length, msSinceDial: Math.max(0, this.clock.now() - call.startedAt) }, 'greeting audio requested ahead of answer');
  }

  onFinished(cb: (r: CallReport) => Promise<void>): void { this.finishedCbs.push(cb); }

  onEvent(cb: (e: VoiceEvent) => void): void { this.eventCbs.push(cb); }

  active(): number { return this.calls.size; }

  async stop(callId: string): Promise<void> {
    const call = this.calls.get(callId);
    if (!call) return;
    if (call.session) { call.session.stop('operator'); await call.settled; return; }
    // reported first, so the carrier's own "ended" does not report it again as unanswered
    // the operator on the Live call screen, or the server because the customer may no longer be called
    const reported = this.finish(call, this.unconnected(call, 'failed', 'Stopped before the call was answered.'));
    await this.hangupQuietly(call);
    await reported;
  }

  /** RR-225: mute or unmute the customer on a call with live audio; false when there is none to mute */
  async mute(callId: string, muted: boolean): Promise<boolean> {
    const call = this.calls.get(callId);
    if (!call || call.done || !call.session) return false;
    return call.session.setMuted(muted);
  }

  /** stop taking calls, end the ones in progress and wait until each has been reported */
  async close(): Promise<void> {
    this.closing = true;
    const all = [...this.calls.values()];
    for (const call of all) {
      if (call.session) call.session.stop('shutdown');
      else {
        void this.finish(call, this.unconnected(call, 'failed', 'The server was stopping, so the call was ended before it was answered.'));
        void this.hangupQuietly(call);
      }
    }
    const limit = new Promise<void>((r) => this.clock.setTimeout(r, this.o.closeTimeoutMs ?? 30_000));
    await Promise.race([Promise.all(all.map((c) => c.settled)), limit]);
    // anything still open is reported now, so no call goes unreported
    for (const call of all) if (!call.done) await this.finish(call, this.unconnected(call, 'failed', 'The call did not end in time while the server was stopping.'));
  }

  /* ---------- carrier side ---------- */

  private onProgress(callId: string, p: CallProgress): void {
    const call = this.calls.get(callId);
    if (!call || call.done) return;
    switch (p.type) {
      case 'ringing':
        this.emit(call, 'ringing', {});
        break;
      case 'answered':
        if (call.answeredAt === null) {
          call.answeredAt = this.clock.now();
          this.emit(call, 'answered', { machine: !!p.machine });
          if (!call.session) {
            call.timers.push(this.clock.setTimeout(() => {
              if (call.done || call.session) return;
              void this.finish(call, this.unconnected(call, 'failed', 'The call was answered but the audio did not connect.'));
              void this.hangupQuietly(call);
            }, (this.o.streamConnectSec ?? 15) * 1000));
          }
        }
        if (p.machine) {
          call.machine = true;
          call.session?.machineDetected();
        }
        break;
      case 'no_answer':
      case 'busy':
        if (!call.session) void this.finish(call, this.unconnected(call, p.type));
        break;
      case 'failed':
        if (!call.session) void this.finish(call, this.unconnected(call, 'failed', 'The carrier reported: ' + p.reason));
        else call.session.remoteHangup();
        break;
      case 'ended':
        if (call.session) call.session.remoteHangup();
        else if (call.answeredAt !== null) {
          call.endedEarly = true;
          void this.finish(call, this.unconnected(call, 'failed', 'The call ended before its audio connected.'));
        } else void this.finish(call, this.unconnected(call, 'no_answer'));
        break;
    }
  }

  private onStream(callId: string, stream: MediaStream): void {
    const call = this.calls.get(callId);
    // RR-225: a call whose link dropped comes back on a new stream within the session's grace time
    if (call?.session && !call.done && call.session.awaitingReconnect) {
      if (call.session.resume(stream)) { call.stream = stream; return; }
    }
    if (!call || call.done || call.session) { stream.close(); return; }
    call.stream = stream;
    if (call.answeredAt === null) {
      call.answeredAt = this.clock.now();
      this.emit(call, 'answered', { machine: call.machine });
    }
    let dialogue;
    const input = { ...call.input, callId: call.callId } as DialogueInput;
    try {
      dialogue = call.prompted
        ? createPromptedDialogue(input, { ...call.prompted, log: this.log })
        : this.o.createDialogue(input);
    } catch (e) {
      this.log.error({ callId, policyNo: call.policyNo, err: errorText(e) }, 'script engine could not start the call');
      void this.finish(call, this.unconnected(call, 'failed', (call.prompted ? 'The agent could not start the call: ' : 'The script engine could not start the call: ') + errorText(e)));
      stream.close();
      void this.hangupQuietly(call);
      return;
    }
    const carrier = this.o.carrier;
    const pid = call.providerCallId;
    const agent = call.input.agent;
    const tuning = { ...this.o.session, ...(agent ? agentSessionTuning(agent, this.o.session?.maxCallMs ?? SESSION_DEFAULTS.maxCallMs) : {}) };
    const transfer = agent ? agentTransfer(agent, this.o.transferTo) : { to: this.o.transferTo, off: false };
    const session = new CallSession({
      callId, policyNo: call.policyNo, stream, dialogue,
      voice: agent ? this.agentPart('voice', () => this.o.voiceFor?.(agent), this.o.voice, call) : this.o.voice,
      stt: agent ? this.agentPart('speech to text', () => this.o.sttFor?.(agent), this.o.stt, call) : this.o.stt,
      sttKeyterms: sttKeyterms(call.input), nlu: this.o.nlu, clock: this.clock,
      startedAt: call.startedAt, answeredAt: call.answeredAt, frameMs: frameMsOf(carrier),
      hangup: async () => { try { if (pid) await carrier.hangup(pid); } finally { (call.stream ?? stream).close(); } },
      ...(carrier.transfer && pid ? { transfer: (to: string) => carrier.transfer!(pid, to) } : {}),
      ...(transfer.to ? { transferTo: transfer.to } : {}),
      ...(transfer.off ? { transferOff: true } : {}),
      machineAtAnswer: call.machine,
      onEvent: (type, data) => this.emit(call, type, data),
      ...(Object.keys(tuning).length ? { tuning } : {}),
      ...(this.o.saveRecording ? { record: this.o.saveRecording } : {}),
      ...(this.o.closingLine ? { closingLine: this.o.closingLine } : {}),
      ...(Array.isArray(call.input.langs) && call.input.langs.length ? { langs: [...new Set([call.input.lang, ...call.input.langs])] } : {}),
      log: this.log,
    });
    call.session = session;
    void (async () => {
      const report = await session.run();
      const ref = await session.saveRecording();
      if (ref) report.recordingRef = ref;
      await this.finish(call, report);
    })();
  }

  private async onHttp(req: HttpIn): Promise<HttpOut> {
    const prefix = '/voice/' + this.o.carrier.name + '/';
    if (!req.path.startsWith(prefix)) return { status: 404, body: 'Not found' };
    try {
      return await this.o.carrier.http(req, (callId, p) => this.onProgress(callId, p));
    } catch (e) {
      // the route name only: after it the path carries the call id and, for Exotel, our webhook secret
      const route = (req.path.slice(prefix.length).split('/')[0] ?? '').replace(/[^\w-]/g, '').slice(0, 32) || '(none)';
      this.log.error({ carrier: this.o.carrier.name, route, err: errorText(e) }, 'carrier webhook failed');
      return { status: 500, body: 'Error' };
    }
  }

  private onSocket(path: string, query: Record<string, string>, socket: WebSocketLike): void {
    const prefix = '/voice/' + this.o.carrier.name + '/';
    if (!path.startsWith(prefix)) { socket.close(1008); return; }
    this.o.carrier.attach(socket, { ...query, path }).then(
      ({ callId, stream }) => this.onStream(callId, stream),
      (e) => {
        this.log.warn({ carrier: this.o.carrier.name, err: errorText(e) }, 'audio socket refused');
        try { socket.close(1008); } catch { /* already closed */ }
      },
    );
  }

  /* ---------- the agent of a call ---------- */

  /** the agent's own voice or speech to text, or the server's when it has none or it cannot be built */
  private agentPart<T>(what: string, build: () => T | undefined, fallback: T, call: LiveCall): T {
    try {
      return build() ?? fallback;
    } catch (e) {
      this.log.warn({ callId: call.callId, agent: call.input.agent?.id, err: errorText(e) }, 'the agent\'s ' + what + ' could not be set up; the server\'s is used');
      return fallback;
    }
  }

  /* ---------- reports ---------- */

  private unconnected(call: LiveCall, status: CallReport['status'], failure?: string): CallReport {
    const end = this.clock.now();
    const r: CallReport = {
      callId: call.callId, policyNo: call.policyNo, status,
      startedAt: istIso(call.startedAt), endedAt: istIso(end), durationSec: 0,
      langsUsed: [], transcript: [],
      usage: { telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 },
    };
    if (call.answeredAt !== null) {
      r.answeredAt = istIso(call.answeredAt);
      const sec = Math.max(0, (end - call.answeredAt) / 1000);
      r.durationSec = Math.round(sec);
      r.usage.telephonySec = Math.round(sec * 10) / 10;
    }
    if (failure) r.failure = failure;
    return r;
  }

  private async finish(call: LiveCall, report: CallReport): Promise<void> {
    if (call.done) return;
    call.done = true;
    for (const t of call.timers) this.clock.clearTimeout(t);
    this.calls.delete(call.callId);
    this.emit(call, 'ended', { status: report.status, outcome: report.result?.outcome ?? null, durationSec: report.durationSec });
    for (const cb of this.finishedCbs) {
      try { await cb(report); } catch (e) {
        this.log.error({ callId: call.callId, policyNo: call.policyNo, err: errorText(e) }, 'call report could not be saved');
      }
    }
    call.settle();
  }

  private emit(call: LiveCall, type: VoiceEvent['type'], data: unknown): void {
    for (const cb of this.eventCbs) {
      try { cb({ callId: call.callId, type, data }); } catch (e) { this.log.warn({ callId: call.callId, err: errorText(e) }, 'event listener failed'); }
    }
  }

  private async hangupQuietly(call: LiveCall): Promise<void> {
    if (!call.providerCallId) return;
    try { await this.o.carrier.hangup(call.providerCallId); } catch (e) {
      this.log.warn({ callId: call.callId, err: errorText(e) }, 'hang-up request failed');
    }
  }
}

/** where a transfer of this agent's call goes: its own team number when set, none when it has transfers off. A
    number from the customer's row (to = 'row') cannot be used: the values of a call never hold a full phone
    number, so such a call goes to the server's team number. */
export function agentTransfer(agent: ResolvedAgent, serverTo: string | undefined): { to: string | undefined; off: boolean } {
  const t = agent.config.transfer;
  if (!t || t.enabled === false) return { to: undefined, off: true };
  const own = t.to === 'team' ? String(t.number ?? '').trim() : '';
  return { to: own || serverTo, off: false };
}

/** an agent's timing and understanding settings for the call session. The call length can be shortened, never
    made longer than the server's own limit (the carrier's backstop is set from that). */
export function agentSessionTuning(agent: ResolvedAgent, serverMaxCallMs: number): Partial<SessionTuning> {
  const c = agent.config?.conversation;
  const u = agent.config?.voice?.understanding;
  const out: Partial<SessionTuning> = {};
  const num = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (num(c?.endPauseMs)) out.endPauseMs = c.endPauseMs;
  if (typeof c?.allowInterrupt === 'boolean') out.allowBargeIn = c.allowInterrupt;
  if (num(c?.interruptMs)) out.bargeInMs = c.interruptMs;
  if (num(c?.silencePromptSec)) out.silenceMs = c.silencePromptSec * 1000;
  if (num(c?.maxCallMin)) out.maxCallMs = Math.min(c.maxCallMin * 60_000, serverMaxCallMs);
  if (num(u?.minConfidence)) out.minConfidence = u.minConfidence;
  const follow = c?.followLanguage;
  if (follow === 'after1' || follow === 'after2' || follow === 'never') out.langSwitchAfter = follow === 'never' ? 0 : follow === 'after2' ? 2 : 1;
  return out;
}

/** Bias toward the broker's fixed domain words only. The realtime recognizer takes these in its
 * WebSocket query string, so nothing about the customer or their policy (name, vehicle, their own
 * insurer or quotes, the team member who owns them) may be added here. */
export function sttKeyterms({ rules }: DialogueInput): string[] {
  const terms = [
    rules.brokerName,
    rules.agentName,
    ...Object.values(rules.agentNameByLang ?? {}),
    // every insurer the broker works with, so the list does not tell which one this customer has
    ...Object.values(rules.insurers ?? {}),
  ];
  const unique = new Map<string, string>();
  for (const raw of terms) {
    if (typeof raw !== 'string') continue;
    const term = raw.replace(/[\u0000-\u001f,]/g, ' ').replace(/\s+/g, ' ').trim();
    // Short generic labels are likely to over-bias recognition; names and products need at least 3 chars.
    if (term.length < 3 || term.length > 64 || /^\d+$/.test(term)) continue;
    const key = term.toLocaleLowerCase('en-IN');
    if (!unique.has(key)) unique.set(key, term);
    if (unique.size >= 50) break;
  }
  return [...unique.values()];
}
