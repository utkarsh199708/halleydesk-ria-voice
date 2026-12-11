/* Tool calls a language model may send with a reply (RR-257): update_slots, offer_advisor, book_callback,
   end_call, lookup_facts and score_lead.

   Every call is checked twice before it changes anything: the tool must be allowed in the current
   conversation stage (core/script/stages.ts) and every slot value must pass its type and allowed values
   (core/script/slots.ts). A refused call or value is logged with the slot name and the reason, never the
   value (it may be personal), and the slot keeps what it had.

   Tool work must never hold up speech: runInBackground starts the calls after the current task, so the
   spoken line goes to the voice first, and returns a promise the caller may await later. */
import { checkTool, type ConversationStage } from '../../core/script/stages.js';
import { SlotMemory, validateSlot, type SlotName } from '../../core/script/slots.js';
import type { VoiceLogger } from '../providers/http.js';

export interface ToolCall { name: string; args: Record<string, unknown> }

export type ToolOutcome =
  | { ok: true; name: string; result: unknown }
  | { ok: false; name: string; error: string };

/** what the tools ask the call to do; the script engine and the session act on these */
export type CallRequest =
  | { kind: 'offer_advisor' }
  | { kind: 'book_callback'; time: string }
  | { kind: 'end_call'; reason: string };

export interface TurnToolsOptions {
  stage: () => ConversationStage;
  memory: SlotMemory;
  /** the customer turn the values came from */
  turn: () => number;
  /** called for offer_advisor, book_callback and end_call */
  request?: (r: CallRequest) => void;
  /** lookup_facts; absent means the tool is not connected */
  lookup?: (question: string) => Promise<unknown> | unknown;
  log?: VoiceLogger;
}

export interface TurnTools {
  run(call: ToolCall): Promise<ToolOutcome>;
  /** start the calls without waiting: speech is never delayed by them */
  runInBackground(calls: ToolCall[]): Promise<ToolOutcome[]>;
}

/** the slots a model may set and the score it may ask for: a fixed, explainable sum */
export function scoreSlots(memory: SlotMemory): { score: number; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;
  if (memory.get('identity')?.value === 'confirmed') { score += 20; reasons.push('confirmed who they are'); }
  if (memory.get('wants_renewal')?.value === 'yes') { score += 40; reasons.push('wants to renew'); }
  if (memory.has('channel')) { score += 20; reasons.push('chose where the link goes'); }
  if (memory.has('callback_time')) { score += 10; reasons.push('agreed a time'); }
  if (memory.get('advisor_call')?.value === 'yes') { score += 10; reasons.push('wants an advisor call'); }
  return { score: Math.min(100, score), reasons };
}

export function createTurnTools(o: TurnToolsOptions): TurnTools {
  const refuse = (name: string, error: string, extra: object = {}): ToolOutcome => {
    o.log?.warn?.({ tool: name, stage: o.stage(), ...extra, error }, 'tool call refused');
    return { ok: false, name, error };
  };

  const updateSlots = (args: Record<string, unknown>): ToolOutcome => {
    // both shapes models send: { slots: { a: 1, b: 2 } } and { slot: 'a', value: 1 }
    const pairs: Array<[string, unknown]> = args.slots && typeof args.slots === 'object' && !Array.isArray(args.slots)
      ? Object.entries(args.slots as Record<string, unknown>)
      : typeof args.slot === 'string' ? [[args.slot, args.value]] : [];
    if (!pairs.length) return refuse('update_slots', 'update_slots needs slots to set');
    const set: string[] = [], refused: Array<{ slot: string; error: string }> = [];
    for (const [name, value] of pairs) {
      if (o.memory.set(name, value, o.turn())) set.push(name);
      else {
        const error = o.memory.rejected.at(-1)?.error ?? 'refused';
        refused.push({ slot: name, error });
        o.log?.warn?.({ tool: 'update_slots', slot: name, error }, 'slot value refused; slot unchanged');
      }
    }
    // valid values in the same call are kept; the refused ones are reported
    if (refused.length) return { ok: false, name: 'update_slots', error: refused.map(r => r.error).join('; ') };
    return { ok: true, name: 'update_slots', result: { set } };
  };

  const run = async (call: ToolCall): Promise<ToolOutcome> => {
    const allowed = checkTool(o.stage(), call.name);
    if (!allowed.ok) return refuse(call.name, allowed.reason);
    const args = call.args && typeof call.args === 'object' ? call.args : {};
    switch (call.name) {
      case 'update_slots': return updateSlots(args);
      case 'score_lead': return { ok: true, name: call.name, result: scoreSlots(o.memory) };
      case 'offer_advisor':
        o.request?.({ kind: 'offer_advisor' });
        return { ok: true, name: call.name, result: null };
      case 'book_callback': {
        const c = validateSlot('callback_time', args.time);
        if (!c.ok) return refuse(call.name, c.error);
        o.memory.set('callback_time' satisfies SlotName, c.value, o.turn());
        o.request?.({ kind: 'book_callback', time: String(c.value) });
        return { ok: true, name: call.name, result: { time: c.value } };
      }
      case 'end_call': {
        const reason = typeof args.reason === 'string' && args.reason.trim() ? args.reason.trim().slice(0, 80) : 'finished';
        o.request?.({ kind: 'end_call', reason });
        return { ok: true, name: call.name, result: null };
      }
      case 'lookup_facts': {
        if (!o.lookup) return refuse(call.name, 'lookup_facts is not connected');
        if (typeof args.question !== 'string' || !args.question.trim()) return refuse(call.name, 'lookup_facts needs a question');
        return { ok: true, name: call.name, result: await o.lookup(args.question) };
      }
      default:
        return refuse(call.name, `'${call.name}' is not a tool`);
    }
  };

  return {
    run,
    runInBackground(calls) {
      return new Promise<ToolOutcome[]>((resolve) => {
        setImmediate(() => {
          void (async () => {
            const out: ToolOutcome[] = [];
            for (const c of calls) {
              try { out.push(await run(c)); } catch (e) { out.push(refuse(c.name, (e as Error).message)); }
            }
            resolve(out);
          })();
        });
      });
    },
  };
}
