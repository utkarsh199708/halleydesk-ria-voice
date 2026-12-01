/* The sample agents a new installation starts with (core/agents/sample.ts): on a demo and on a fresh real
   deployment alike, only while no agent exists, so a broker's own agents are never touched. The sample API
   connection points at the server's own sample endpoint and is added in demo mode only. */
import { SYSTEM } from '../../core/kernel.js';
import { sampleAgents, type SampleVoice } from '../../core/agents/sample.js';
import type { Rules } from '../../core/types.js';
import type { PlatformDb } from '../db/index.js';
import { PgStore } from '../db/store.js';
import { istIso } from '../db/time.js';

/** true when the sample agents were added now */
export async function seedAgents(db: PlatformDb, o: { demo: boolean; now: Date; defaultRules?: () => Rules; voice?: SampleVoice }): Promise<boolean> {
  return db.tx(async (tx) => {
    const store = new PgStore(tx, o.defaultRules ? { defaultRules: o.defaultRules } : {});
    const added = await sampleAgents(store, await store.rules(), o.now, { demo: o.demo, by: SYSTEM.name, ...(o.voice ? { voice: o.voice } : {}) });
    if (!added) return false;
    await store.appendAudit({
      at: istIso(o.now), who: SYSTEM.name, role: SYSTEM.role, action: 'agent',
      text: 'Added the sample agents: Motor renewals (the approved renewal script, published as version 1 and used for renewal calls) and Customer support (a draft to read and adapt before publishing)' +
        (added.connections.length ? ', with the API connection Policy lookup (sample), which answers with sample data in demo mode only' : '') + '.',
    });
    return true;
  });
}
