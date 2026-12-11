/* Post-call re-extraction (RR-298): after the call a larger model re-reads the whole transcript and states each
   slot it can find. Slots the call missed are filled; where the model and the live values disagree, both values
   are kept as a disagreement for a person to see, and the model's value is taken only when it is at least as
   sure. If the model fails, or answers with something that does not fit, the live values stay as they were.

   The model is behind SlotExtractor; the core never calls it. modelExtractor() builds one on any chat model with
   a complete() call (the voice area's ChatModel has that shape). */
import type { TranscriptItem } from '../types.js';
import { answer, type QualState, type QualifyConfig, type SlotDef, type SlotScalar, type SlotValue } from './qualify.js';

export interface TranscriptTurn { turn: string; who: 'agent' | 'cust'; text: string }
export interface ExtractedSlot { value: SlotScalar | null; confidence: number; turn: string | null }
export interface SlotExtractor {
  readonly name: string;
  extract(input: { transcript: TranscriptTurn[]; slots: SlotDef[] }): Promise<Record<string, ExtractedSlot>>;
}

/** The call's lines as numbered turns, with the same turn ids the live evidence uses ('t' + index). */
export function transcriptTurns(log: readonly TranscriptItem[]): TranscriptTurn[] {
  const out: TranscriptTurn[] = [];
  log.forEach((x, i) => { if (x.t === 'line' && (x.who === 'agent' || x.who === 'cust')) out.push({ turn: 't' + i, who: x.who, text: x.text }); });
  return out;
}

export interface Disagreement { key: string; live: SlotScalar; post: SlotScalar; taken: 'live' | 'post' }
export interface MergeResult { state: QualState; filled: string[]; corrected: string[]; disagreements: Disagreement[]; ignored: string[] }

function fits(def: SlotDef, v: unknown): v is SlotScalar {
  if (def.kind === 'yesno') return typeof v === 'boolean';
  if (def.kind === 'rupees') return typeof v === 'number' && Number.isFinite(v) && v >= 0;
  return typeof v === 'string' && v.trim().length > 0 && v.length <= 200;
}

/** Merge what the model found into the live slots. Values of the wrong type, unknown slots and turns that are not
    customer turns of this call are ignored (and named in `ignored`). */
export function mergeReextraction(live: QualState, cfg: QualifyConfig, log: readonly TranscriptItem[], post: Record<string, ExtractedSlot>): MergeResult {
  let state = live;
  const filled: string[] = [], corrected: string[] = [], disagreements: Disagreement[] = [], ignored: string[] = [];
  for (const [key, got] of Object.entries(post ?? {})) {
    const def = cfg.slots.find((s) => s.key === key);
    if (!def || !got || got.value === null || got.value === undefined) { if (!def) ignored.push(key); continue; }
    if (!fits(def, got.value)) { ignored.push(key); continue; }
    const idx = got.turn && /^t\d+$/.test(got.turn) ? Number(got.turn.slice(1)) : -1;
    const item = idx >= 0 ? log[idx] : undefined;
    if (got.turn && (!item || item.t !== 'line' || item.who !== 'cust')) { ignored.push(key); continue; }
    const conf = Number.isFinite(got.confidence) ? Math.max(0, Math.min(1, got.confidence)) : 0;
    const evidence = { turn: item ? got.turn : null, quote: item ? item.text : '', ...(item?.at != null ? { at: item.at } : {}) };
    const had: SlotValue | undefined = state.slots[key];
    if (!had) {
      state = answer(state, cfg, key, got.value, conf, evidence, 'post_call').state;
      filled.push(key);
      continue;
    }
    if (had.value === got.value) continue;
    const take = conf >= had.confidence;
    disagreements.push({ key, live: had.value, post: got.value, taken: take ? 'post' : 'live' });
    if (take) {
      /* a correction by the model is not a re-ask: keep the slot's re-ask record as it was */
      const r = answer({ ...state, reasked: [...new Set([...state.reasked, key])] }, cfg, key, got.value, conf, evidence, 'post_call');
      state = { ...r.state, reasked: state.reasked };
      corrected.push(key);
    }
  }
  return { state, filled, corrected, disagreements, ignored };
}

/** Run the extractor; any failure (thrown, timed out, nonsense) gives null, and the caller keeps the live values. */
export async function runExtractor(x: SlotExtractor, log: readonly TranscriptItem[], cfg: QualifyConfig): Promise<Record<string, ExtractedSlot> | null> {
  try {
    const out = await x.extract({ transcript: transcriptTurns(log), slots: cfg.slots });
    return out && typeof out === 'object' ? out : null;
  } catch {
    return null;
  }
}

/** A SlotExtractor on a chat model: it is asked for JSON only, and anything that does not parse is a failure. */
export function modelExtractor(model: { readonly name: string; complete(req: { system: string; user: string; maxTokens: number }): Promise<{ text: string }> }): SlotExtractor {
  return {
    name: model.name,
    async extract({ transcript, slots }) {
      const system = 'You read a phone call transcript and fill in facts about the customer. Answer with one JSON object only. '
        + 'For each fact the customer clearly stated, give {"value": ..., "confidence": 0 to 1, "turn": the turn id where they said it}. '
        + 'Leave out facts that were not stated. Never guess.';
      const user = 'Facts:\n' + slots.map((s) => '- ' + s.key + ' (' + (s.kind === 'yesno' ? 'true or false' : s.kind === 'rupees' ? 'whole rupees' : 'short text') + '): ' + s.label).join('\n')
        + '\n\nTranscript:\n' + transcript.map((t) => t.turn + ' ' + (t.who === 'agent' ? 'Agent' : 'Customer') + ': ' + t.text).join('\n');
      const r = await model.complete({ system, user, maxTokens: 600 });
      const m = /\{[\s\S]*\}/.exec(r.text);
      if (!m) throw new Error('the model gave no JSON');
      const parsed: unknown = JSON.parse(m[0]);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('the model gave no object');
      const out: Record<string, ExtractedSlot> = {};
      for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
        if (!v || typeof v !== 'object') continue;
        const o = v as Record<string, unknown>;
        out[k] = {
          value: (typeof o.value === 'boolean' || typeof o.value === 'number' || typeof o.value === 'string') ? o.value : null,
          confidence: typeof o.confidence === 'number' ? o.confidence : 0,
          turn: typeof o.turn === 'string' ? o.turn : null,
        };
      }
      return out;
    },
  };
}
