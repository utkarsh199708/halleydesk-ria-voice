/* The call side channel (RR-214): what the bot pushes to the Live call screen.

   The screens already receive generic `call` server events
   (`{ type: 'call', callId, policyNo, event, data }`); this module names the six
   call events the ticket asks for, so publishers and tests spell them the same
   way:

     partial_transcript  words heard so far in this turn (interim, may change)
     turn_latency        per-turn stage timings in ms (speech_end, turn_decided,
                         stt, llm_first_token, tts_first_audio)
     slot_updated        one qualification slot's new value and confidence
     score_changed       the live lead score and why it moved
     card_show           a card pushed to the screen (plan, payment link)
     call_summary        the final summary when the call ends

   `CallEventLog` is the replay buffer: the last N call events per call, numbered
   with SSE ids. A screen that reconnects sends `Last-Event-ID` and gets only
   what it missed; nothing is replayed twice. */
import type { ServerEvent } from '../contracts.js';

export const SIDE_CHANNEL_EVENTS = [
  'partial_transcript',
  'turn_latency',
  'slot_updated',
  'score_changed',
  'card_show',
  'call_summary',
] as const;
export type SideChannelEvent = (typeof SIDE_CHANNEL_EVENTS)[number];

/** Build a side-channel event for one call. Throws for unknown names so a
    misspelled event never silently becomes noise on the channel. */
export function sideEvent(callId: string, policyNo: string, event: SideChannelEvent, data: unknown): ServerEvent {
  if (!SIDE_CHANNEL_EVENTS.includes(event)) throw new Error(`Unknown side-channel event '${event}'`);
  if (!callId) throw new Error('A side-channel event needs a call id');
  return { type: 'call', callId, policyNo, event, data };
}

export function isSideEvent(e: ServerEvent, event: SideChannelEvent): boolean {
  return e.type === 'call' && (e as { event?: string }).event === event;
}

export interface LoggedCallEvent {
  /** SSE id: strictly increasing across every call on this server */
  seq: number;
  event: ServerEvent;
}

/** Bounded replay buffer. Keeps the last `perCall` events (default 200) of the
    `calls` most recently active calls (default 200): enough for a screen
    reconnect, small enough that a long day of calls cannot grow memory without
    end. `startAt` is where numbering begins: the server passes the start time, so
    ids keep rising across restarts and an old Last-Event-ID hides nothing new. */
export class CallEventLog {
  private seq: number;
  private readonly maxCalls: number;
  private readonly tagged = new WeakMap<object, number>();
  private readonly byCall = new Map<string, LoggedCallEvent[]>();

  constructor(private readonly perCall = 200, o: { calls?: number; startAt?: number } = {}) {
    this.maxCalls = o.calls ?? 200;
    this.seq = o.startAt ?? 0;
  }

  /** The id of the newest event (the start value when there is none yet). */
  latest(): number {
    return this.seq;
  }

  /** Number a call event and remember it; other event types pass through
      untouched. Returns the SSE id, or undefined for non-call events. */
  remember(e: ServerEvent): number | undefined {
    if (e.type !== 'call') return undefined;
    const seq = ++this.seq;
    this.tagged.set(e, seq);
    const callId = (e as { callId: string }).callId;
    const list = this.byCall.get(callId) ?? [];
    list.push({ seq, event: e });
    while (list.length > this.perCall) list.shift();
    // re-insert so the map stays ordered from longest silent to most recent
    this.byCall.delete(callId);
    this.byCall.set(callId, list);
    while (this.byCall.size > this.maxCalls) this.byCall.delete(this.byCall.keys().next().value!);
    return seq;
  }

  /** The SSE id of an event this log numbered, if any. */
  seqOf(e: ServerEvent): number | undefined {
    return this.tagged.get(e);
  }

  /** Call events after `lastSeq` (exclusive), oldest first. */
  eventsSince(callId: string, lastSeq: number): LoggedCallEvent[] {
    return (this.byCall.get(callId) ?? []).filter((l) => l.seq > lastSeq);
  }

  /** How many events are kept for a call (for tests and status). */
  kept(callId: string): number {
    return this.byCall.get(callId)?.length ?? 0;
  }

  /** Call events after `lastSeq` across every call, oldest first, at most `limit`.
      A screen that listens to everything (no `?onlyCall`) replays what it missed
      when its stream reconnects (RR-225). */
  recent(lastSeq: number, limit = 200): LoggedCallEvent[] {
    const all: LoggedCallEvent[] = [];
    for (const list of this.byCall.values()) {
      for (const l of list) if (l.seq > lastSeq) all.push(l);
    }
    all.sort((a, b) => a.seq - b.seq);
    return all.length > limit ? all.slice(all.length - limit) : all;
  }
}

/** Parse a comma-separated `onlyCall` query value into call ids. */
export function parseOnlyCalls(value: string | string[] | undefined): string[] | undefined {
  const raw = Array.isArray(value) ? value.join(',') : (value ?? '');
  const ids = raw.split(',').map((s) => s.trim()).filter((s) => s !== '');
  return ids.length ? [...new Set(ids)] : undefined;
}

/** Per-session filter for the Live call screen: when the screen opened with
    `?onlyCall=C1,C2`, only those calls' events (plus non-call events) pass. */
export function sessionCallVisible(e: ServerEvent, onlyCalls: readonly string[] | undefined): boolean {
  if (!onlyCalls || e.type !== 'call') return true;
  return onlyCalls.includes((e as { callId: string }).callId);
}
