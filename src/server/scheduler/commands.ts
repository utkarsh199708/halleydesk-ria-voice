/* Two small system commands the scheduler needs and the core does not have. They run through a
   runner of their own (same database, same Activity log), are never offered over HTTP, and
   are allowed to the system only.

   ops.closeStart      a call that was asked for but never dialled (do not call was added while
                       it waited, calling hours ended, the planned calls were cancelled, the
                       server stopped during the call) is closed with a plain reason, so the
                       policy is not left with a call "in progress" for ever.
   ops.trimTranscripts the retention rule: transcript text of calls older than the set number
                       of days is removed; the outcome, summary and checks stay. */
import { z } from 'zod';
import { defineCommand, type CommandDef } from '../../core/kernel.js';
import { istIso } from '../../core/time.js';
import './records.js';
import { purgePilotCalls } from './pilot-purge.js';

export const closeStart = defineCommand({
  name: 'ops.closeStart',
  summary: 'Close a call that was asked for but not made (system)',
  allow: [],
  schema: z.object({
    callId: z.string().min(1).max(64), reason: z.string().min(1).max(400),
    /** the call was refused at the moment of dialling (do not call, paused, no approved language): kept on the start as the core's cancellation */
    cancelled: z.boolean().optional(),
  }),
  async run(ctx, a): Promise<{ changed: boolean }> {
    const s = await ctx.store.get('callStart', a.callId);
    if (!s || s.state === 'finished') return { changed: false };
    s.state = 'finished';
    if (a.cancelled) s.cancelled = { at: istIso(ctx.now), by: ctx.actor.name, reason: a.reason };
    await ctx.store.put('callStart', s.id, s);
    // a report already applied means the call was made; only the start was left open
    if (await ctx.store.get('call', a.callId)) return { changed: true };
    const p = await ctx.store.get('policy', s.policyNo);
    ctx.audit('call', 'The AI call to ' + (p?.name ?? s.policyNo) + ' (' + s.id + ') was not made: ' + a.reason, s.policyNo);
    return { changed: true };
  },
});

export const trimTranscripts = defineCommand({
  name: 'ops.trimTranscripts',
  summary: 'Remove transcript text from calls older than the retention period (system)',
  allow: [],
  schema: z.object({ days: z.number().int().min(1).max(3650) }),
  async run(ctx, a): Promise<{ removed: number }> {
    const cutoff = ctx.now.getTime() - a.days * 86_400_000;
    let removed = 0;
    for (const c of await ctx.store.list('call')) {
      if (c.transcriptRemovedAt || !Array.isArray(c.log) || c.log.length === 0) continue;
      if (!(Date.parse(c.at) < cutoff)) continue;
      c.log = [{ t: 'note', kind: 'warn', text: 'Transcript removed ' + a.days + ' days after the call, as the retention setting says.' }];
      c.transcriptRemovedAt = istIso(ctx.now);
      await ctx.store.put('call', c.id, c);
      removed++;
    }
    if (removed) ctx.audit('retention', 'Removed the transcripts of ' + removed + (removed === 1 ? ' call' : ' calls') + ' older than ' + a.days + ' days (retention setting). Outcomes and summaries are kept.');
    return { removed };
  },
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the runner takes commands of every argument type
export const opsCommands: CommandDef<any, any>[] = [closeStart, trimTranscripts, purgePilotCalls];
