/* The rules of a deployment at its first start. Outside demo mode they are saved with script approval required
   (compose.ts startingRules), so the first real deployment dials nobody until a script is approved; in demo mode
   the demo seeding saves the core's defaults. Rules already saved are never touched. */
import type { Rules } from '../../core/types.js';
import { startingRules } from '../compose.js';
import type { PlatformDb } from '../db/index.js';
import { PgStore } from '../db/store.js';

export async function ensureRules(db: PlatformDb, demo: boolean): Promise<{ state: 'created' | 'kept' | 'demo'; rules?: Rules }> {
  if (demo) return { state: 'demo' };
  return db.tx(async (tx) => {
    const { rows } = await tx.query<{ n: number }>('SELECT count(*)::int AS n FROM rules');
    if (Number(rows[0]?.n ?? 0) > 0) return { state: 'kept' as const };
    const rules = startingRules(false)();
    await new PgStore(tx).saveRules(rules);
    return { state: 'created' as const, rules };
  });
}

/** the start-up line about script approval */
export function approvalLine(rules: Pick<Rules, 'languages'>, demo: boolean): { part: string; ok: boolean; detail: string } {
  const required = rules.languages?.requireApproval !== false;
  if (required) {
    return { part: 'Script approval', ok: true, detail: 'Required. Ria dials nobody and sends no message in a language until an administrator approves its script on the Script and consent screen.' };
  }
  return demo
    ? { part: 'Script approval', ok: true, detail: 'Not required in demo mode: calls are simulated.' }
    : { part: 'Script approval', ok: false, detail: 'Switched off on the Rules screen: simulated calls and messages use draft scripts. Real calls still need an approved script.' };
}
