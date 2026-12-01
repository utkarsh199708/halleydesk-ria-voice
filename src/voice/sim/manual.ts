/* "Play the customer yourself": a person chooses each reply from what the script expects
   (turn.expect) and the dialogue steps on. No audio. Used by the Live call screen through the
   server, and by the simulator. */
import { CommandError, type CallReport, type Dialogue, type IntentData, type LangCode, type Turn } from '../../core/kernel.js';
import type { TranscriptItem } from '../../core/types.js';
import { istIso } from '../../core/time.js';
import { parseTime, resolveTime } from '../nlu/values.js';

/** a time already in the script's form: "18:30" or a full ISO time */
const CLOCK = /^(\d{1,2}:\d{2}|\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?([+-]\d{2}:\d{2}|Z))$/;

export interface ManualView {
  callId: string;
  policyNo: string;
  lang: LangCode;
  /** what Ria just said */
  say: { key: string; text: string; lang: LangCode }[];
  /** the replies the person can choose */
  expect: { id: string; label: string; takes?: string }[];
  /** false while Ria must not be interrupted (shown, not enforced: nothing plays) */
  bargeIn: boolean;
  ended: boolean;
  outcome: string | null;
  transcript: TranscriptItem[];
}

export interface ManualCallOptions {
  callId: string;
  policyNo: string;
  dialogue: Dialogue;
  /** the clock of the server */
  now: () => Date;
  onEvent?: (type: 'answered' | 'line' | 'heard' | 'state' | 'ended', data: Record<string, unknown>) => void;
  /** called once, with the report, when the call ends */
  onEnd?: (r: CallReport) => void;
}

export class ManualCall {
  private turn: Turn | null = null;
  private failure = '';
  private startedAt: Date;
  private answeredAt: Date | null = null;
  private langs = new Set<LangCode>();
  private times: number[] = [];
  private finished: CallReport | null = null;
  private status: CallReport['status'] = 'completed';

  constructor(private o: ManualCallOptions) {
    this.startedAt = o.now();
    this.langs.add(o.dialogue.lang);
  }

  get ended(): boolean { return this.finished !== null; }

  /** the customer picks up */
  start(): ManualView {
    if (this.turn) return this.view();
    this.answeredAt = this.o.now();
    this.emit('answered', { machine: false });
    return this.step(() => this.o.dialogue.start());
  }

  /** the customer answered with one of the expected replies */
  reply(intentId: string, data?: IntentData): ManualView {
    const t = this.live();
    const option = t.expect.find((x) => x.id === intentId);
    if (!option) throw new CommandError('bad_request', 'That reply is not one Ria expects now. Choose one of the replies shown.');
    const said = data?.text ?? (option.takes === 'time' && data?.time ? data.time : option.label);
    const d: IntentData = { ...data, text: said };
    /* a time typed in the person's own words ("tomorrow after six") is read the way a real call's words are
       (src/voice/nlu values), so the script gets "HH:MM" or a full time; what cannot be read stays as it was
       and the script treats it as unclear, as on a real call */
    if (option.takes === 'time' && data?.time && !CLOCK.test(data.time.trim())) {
      const ref = parseTime(data.time);
      const at = ref ? resolveTime(ref, this.o.now()) : undefined;
      if (at) d.time = at;
    }
    this.emit('heard', { text: said, english: said, intent: option.id, label: option.label, confidence: 1, source: 'person' });
    return this.step(() => this.o.dialogue.handle(intentId, d));
  }

  /** the customer said something Ria could not match */
  unclear(text?: string): ManualView {
    this.live();
    this.emit('heard', { text: text ?? '', english: text ?? '', intent: null, label: null, confidence: 0, source: 'person' });
    return this.step(() => this.o.dialogue.unclear(text));
  }

  silence(): ManualView { this.live(); return this.step(() => this.o.dialogue.silence()); }

  /** pretend an answering machine picked up */
  voicemail(): ManualView {
    this.live();
    this.status = 'voicemail';
    this.emit('state', { state: 'voicemail' });
    return this.step(() => this.o.dialogue.voicemail());
  }

  /** the customer hangs up */
  hangup(): ManualView {
    this.live();
    this.o.dialogue.hangup();
    this.end();
    return this.view();
  }

  /** a member of staff pressed stop on the Live call screen (not the customer hanging up) */
  stop(): ManualView {
    if (this.finished) return this.view();
    this.failure = 'Stopped from the Live call screen.';
    try { this.o.dialogue.hangup(); } catch { /* the engine already ended */ }
    this.end();
    return this.view();
  }

  /** the customer switches language; false when no language pack exists */
  setLang(lang: LangCode): { ok: boolean; view: ManualView } {
    this.live();
    const ok = (this.o.dialogue as Dialogue & { setLang(lang: LangCode, why?: 'spoke' | 'asked'): boolean }).setLang(lang, 'asked');
    if (ok) { this.langs.add(lang); this.emit('state', { state: 'language', lang, why: 'asked' }); }
    return { ok, view: this.view() };
  }

  view(): ManualView {
    const t = this.turn;
    return {
      callId: this.o.callId, policyNo: this.o.policyNo, lang: this.o.dialogue.lang,
      say: (t?.say ?? []).map((l) => ({ key: l.key, text: l.text, lang: l.lang })),
      expect: this.ended ? [] : (t?.expect ?? []).map((x) => ({ id: x.id, label: x.label, ...(x.takes ? { takes: x.takes } : {}) })),
      bargeIn: t?.bargeIn ?? false,
      ended: this.ended,
      outcome: this.finished?.result?.outcome ?? null,
      transcript: this.transcript(),
    };
  }

  /** the report, once the call has ended */
  report(): CallReport | null { return this.finished; }

  private live(): Turn {
    if (this.finished) throw new CommandError('conflict', 'This call has ended.');
    if (!this.turn) throw new CommandError('conflict', 'The call has not started yet.');
    return this.turn;
  }

  private step(fn: () => Turn): ManualView {
    const before = this.o.dialogue.transcript().length;
    const turn = fn();
    this.turn = turn;
    const sec = this.sinceAnswer();
    const items = this.o.dialogue.transcript();
    for (let i = before; i < items.length; i++) this.times[i] = sec;
    for (const l of turn.say) this.emit('line', { key: l.key, lang: l.lang, text: l.text, personal: l.personal, at: sec });
    this.emit('state', { state: turn.end ? 'ending' : 'listening' });
    if (turn.end) this.end();
    return this.view();
  }

  private end(): void {
    if (this.finished) return;
    const now = this.o.now();
    const result = this.o.dialogue.result();
    for (const l of result.langsUsed ?? []) this.langs.add(l);
    const answered = this.answeredAt ?? now;
    const sec = Math.max(0, (now.getTime() - answered.getTime()) / 1000);
    this.finished = {
      callId: this.o.callId, policyNo: this.o.policyNo, status: this.status,
      startedAt: istIso(this.startedAt), answeredAt: istIso(answered), endedAt: istIso(now),
      durationSec: Math.round(sec), langsUsed: [...this.langs], result, transcript: this.transcript(),
      flags: this.o.dialogue.flags(),
      usage: { telephonySec: 0, sttSec: 0, ttsChars: 0, ttsCachedChars: 0, llmCalls: 0 },
      ...(this.failure ? { failure: this.failure } : {}),
    };
    this.emit('ended', { status: this.status, outcome: result.outcome, durationSec: this.finished.durationSec });
    this.o.onEnd?.(this.finished);
  }

  private transcript(): TranscriptItem[] {
    return this.o.dialogue.transcript().map((it, i) => (this.times[i] === undefined ? it : { ...it, at: this.times[i] }));
  }

  private sinceAnswer(): number {
    if (!this.answeredAt) return 0;
    return Math.round((this.o.now().getTime() - this.answeredAt.getTime()) / 100) / 10;
  }

  private emit(type: 'answered' | 'line' | 'heard' | 'state' | 'ended', data: Record<string, unknown>): void {
    try { this.o.onEvent?.(type, data); } catch { /* a screen that went away does not stop the call */ }
  }
}
