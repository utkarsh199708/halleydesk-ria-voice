/* Calls asked for and not yet reported back, when something makes them pointless: the customer went on the
   do-not-call list, paid, or was paused. The start record is closed at that moment with the reason, so no screen
   shows a call "in progress" that will never be made and the dialler, which reads the record before it dials,
   leaves it alone. A call that is already ringing or connected is not cut by this: its report still comes back
   and is recorded as usual. */
import type { Ctx } from '../kernel.js';
import { istIso } from '../time.js';
import type { CallStart } from '../types.calls.js';

/** Close every open call start of one policy. Returns the starts closed. */
export async function cancelQueuedCalls(ctx: Pick<Ctx, 'store' | 'now' | 'actor' | 'audit'>, policyNo: string, reason: string, name?: string): Promise<CallStart[]> {
  const open = (await ctx.store.list('callStart', { where: { policyNo } })).filter(s => s.state !== 'finished');
  const closed: CallStart[] = [];
  for (const s of open) {
    // a report already applied means the call was made; only the start was left open
    if (await ctx.store.get('call', s.id)) { s.state = 'finished'; await ctx.store.put('callStart', s.id, s); continue; }
    s.state = 'finished';
    s.cancelled = { at: istIso(ctx.now), by: ctx.actor.name, reason };
    await ctx.store.put('callStart', s.id, s);
    ctx.audit('call', 'The AI call to ' + (name ?? policyNo) + ' (' + s.id + ') was not made: it was cancelled before it was dialled, because ' + reason +
      '. If it was already ringing, it ends as usual and its result is recorded.', policyNo);
    closed.push(s);
  }
  return closed;
}
