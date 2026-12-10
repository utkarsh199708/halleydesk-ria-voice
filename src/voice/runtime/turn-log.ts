/* Per-turn latency log (RR-285). Listens to the runtime's call events and writes one structured
   record per turn: when the caller stopped, when the words were final, when the answer was
   decided, when Ria's first audio went out and when it finished playing.

   Times are stamped from the runtime clock when each event arrives, so within a turn they only
   move forward. What each stamp means in this runtime:
     speech_end        the speech recogniser's own end-of-speech mark (not the caller's last sound)
     stt_final         the recogniser returned the final words
     llm_first_token   the language model's reply to the understanding request. That request is not
                       streamed, so its first token and its last arrive together. Absent when the
                       rules understood the answer without the model.
     turn_decided      the answer was understood and the next line chosen
     tts_first_audio   the first frame of Ria's reply was handed to the carrier
     audio_played      Ria's last line of the turn finished playing
     barge_in          the caller spoke over Ria and she stopped
   Nothing here holds a phone number or a key: caller text goes through `redactText`. */
import { istIso } from '../../core/time.js';
import type { Clock } from './clock.js';
import type { VoiceLog } from './log.js';
import type { VoiceEvent } from './native.js';

export const TURN_STAGES = ['speech_end', 'stt_final', 'llm_first_token', 'turn_decided', 'tts_first_audio', 'audio_played'] as const;
export type TurnStage = typeof TURN_STAGES[number];

export interface ToolCallNote { name: string; ok: boolean }

export interface TurnLatencyRecord {
  kind: 'turn_latency';
  callId: string;
  /** 1-based; the opening line before the caller has said anything is turn 0 */
  turn: number;
  /** India time of the turn's first stamp */
  at: string;
  /** milliseconds on the runtime clock; a stage that did not happen is absent */
  t: Partial<Record<TurnStage, number>>;
  barge_in: { at: number; line: string } | null;
  /** what the caller said, with numbers and keys masked */
  text: string | null;
  intent: string | null;
  /** what the model was asked: 'rules' when no model call was made */
  understood_by: string | null;
  tool_calls: ToolCallNote[];
  errors: string[];
}

export interface TurnLogSink { write(record: TurnLatencyRecord): void }

/** Mask what must never reach a log: long digit runs (phone, card, policy-like numbers), bearer
    tokens, and key-shaped strings. Also removes any exact secret the caller passes in. */
export function redactText(text: string, secrets: string[] = []): string {
  let out = text;
  for (const s of secrets) if (s && s.length >= 4) out = out.split(s).join('[key]');
  return out
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [key]')
    .replace(/\b(?:sk|pk|key|sarvam|api)[-_][A-Za-z0-9_-]{8,}\b/gi, '[key]')
    .replace(/(?:\d[\s-]?){6,}/g, '[number]');
}

interface Open { rec: TurnLatencyRecord; spoke: boolean }

export class TurnLatencyLog {
  private open = new Map<string, Open>();
  private counts = new Map<string, number>();

  constructor(private o: { clock: Clock; sink: TurnLogSink; secrets?: string[] }) {}

  /** subscribe: runtime.onEvent((e) => log.handle(e)) */
  handle(e: VoiceEvent): void {
    const id = e.callId;
    const d = (e.data ?? {}) as Record<string, unknown>;
    switch (e.type) {
      case 'speech_end':
        this.beginReply(id);
        this.stamp(id, 'speech_end');
        break;
      case 'stt_final': {
        const cur = this.openFor(id);
        // a turn whose line already played is over; the caller is speaking again
        if (!cur || cur.spoke || cur.rec.t.stt_final !== undefined) this.flush(id);
        this.beginReply(id);
        this.stamp(id, 'stt_final');
        break;
      }
      case 'heard': {
        const cur = this.openFor(id) ?? this.beginReply(id);
        const now = this.o.clock.now();
        // the model call ended just before this event; its first token is not seen separately
        if (d.source === 'model') cur.rec.t.llm_first_token = now;
        cur.rec.t.turn_decided = now;
        cur.rec.text = typeof d.text === 'string' && d.text ? redactText(d.text, this.o.secrets) : null;
        cur.rec.intent = typeof d.intent === 'string' ? d.intent : null;
        cur.rec.understood_by = typeof d.source === 'string' ? d.source : 'rules';
        break;
      }
      case 'line': {
        let cur = this.openFor(id);
        if (!cur) cur = this.beginOpening(id);
        if (cur.rec.t.tts_first_audio === undefined) cur.rec.t.tts_first_audio = this.o.clock.now();
        cur.spoke = true;
        break;
      }
      case 'audio_played': {
        const cur = this.openFor(id);
        if (cur) cur.rec.t.audio_played = this.o.clock.now();
        break;
      }
      case 'barge_in': {
        const cur = this.openFor(id);
        if (cur) cur.rec.barge_in = { at: this.o.clock.now(), line: typeof d.key === 'string' ? d.key : '' };
        break;
      }
      case 'state':
        // back to listening after speaking closes the turn
        if (d.state === 'listening') { const cur = this.openFor(id); if (cur?.spoke) this.flush(id); }
        break;
      case 'ended':
        this.flush(id);
        this.counts.delete(id);
        break;
      default:
        break;
    }
  }

  /** a tool the model called during the current turn */
  toolCall(callId: string, name: string, ok: boolean): void {
    const cur = this.openFor(callId) ?? this.beginReply(callId);
    cur.rec.tool_calls.push({ name: redactText(name), ok });
  }

  /** an error during the current turn; the message is masked like any other text */
  error(callId: string, message: string): void {
    const cur = this.openFor(callId) ?? this.beginReply(callId);
    cur.rec.errors.push(redactText(message, this.o.secrets).slice(0, 300));
  }

  private openFor(id: string): Open | undefined { return this.open.get(id); }

  /** the open turn if the caller's answer is still being understood, otherwise a new turn */
  private beginReply(id: string): Open {
    const cur = this.open.get(id);
    if (cur && !cur.spoke && cur.rec.t.turn_decided === undefined && cur.rec.t.stt_final === undefined) return cur;
    this.flush(id);
    return this.begin(id, (this.counts.get(id) ?? 0) + 1);
  }

  private beginOpening(id: string): Open {
    this.flush(id);
    return this.begin(id, this.counts.get(id) === undefined ? 0 : (this.counts.get(id) ?? 0) + 1);
  }

  private begin(id: string, turn: number): Open {
    this.counts.set(id, turn);
    const now = this.o.clock.now();
    const o: Open = {
      spoke: false,
      rec: { kind: 'turn_latency', callId: id, turn, at: istIso(now), t: {}, barge_in: null, text: null, intent: null, understood_by: null, tool_calls: [], errors: [] },
    };
    this.open.set(id, o);
    return o;
  }

  private stamp(id: string, stage: TurnStage): void {
    const cur = this.openFor(id);
    if (cur && cur.rec.t[stage] === undefined) cur.rec.t[stage] = this.o.clock.now();
  }

  private flush(id: string): void {
    const cur = this.open.get(id);
    if (!cur) return;
    this.open.delete(id);
    try { this.o.sink.write(cur.rec); } catch { /* a failing log must not end a call */ }
  }

  /** write every open turn now (server shutdown) */
  flushAll(): void { for (const id of [...this.open.keys()]) this.flush(id); }
}

/** write each record to the runtime log as one structured line */
export function logSink(log: VoiceLog): TurnLogSink {
  return { write: (r) => log.info(r, 'turn latency') };
}

/** append each record as one JSON line to a file: the input of tools/latency-report.ts */
export function jsonlSink(append: (line: string) => void): TurnLogSink {
  return { write: (r) => append(JSON.stringify(r) + '\n') };
}
