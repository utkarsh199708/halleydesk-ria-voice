/* Every language with a pack and the state of its script, for the builder and its checks. 'approved' means the
   script is approved at its current version on the Script screen; otherwise it is a draft. */
import type { Ctx } from '../kernel.js';
import type { Policy } from '../types.js';
import { listPacks } from '../langs/index.js';
import { scriptState } from '../compliance/script.js';
import type { CatalogLang } from './catalog.js';

/** `policies`: the list already read, when the caller has it (the script version depends on its quotes) */
export async function agentLangs(ctx: Pick<Ctx, 'store' | 'rules'>, policies?: readonly Policy[]): Promise<CatalogLang[]> {
  policies ??= await ctx.store.list('policy');
  const out: CatalogLang[] = [];
  for (const pack of listPacks()) {
    const state = scriptState(pack, ctx.rules, policies, await ctx.store.get('scriptApproval', pack.meta.code));
    out.push({ code: pack.meta.code, name: pack.meta.name, script: state.approved ? 'approved' : 'draft' });
  }
  return out;
}
