/* Composition root: what the HTTP layer is given from the core. Owned by the lead. */
import type { Actor, Store } from '../core/kernel.js';
import type { Rules } from '../core/types.js';
import { defaultRules } from '../core/types.js';
import { commands } from '../core/commands.js';
import { seesPolicy } from '../core/people/permissions.js';
import { activityCsv, callLogCsv, exportFileName, leadsCsv, outcomeCsv, renewalsCsv } from '../core/data/exports.js';
import { estimatesCsv } from '../core/scoring/export.js';
import { consentCsv, consentRegister } from '../core/compliance/consent.js';
import { complianceStatus } from '../core/compliance/status.js';
import { buildClientState, clientDelta as buildClientDelta } from './state/index.js';

/** a file a signed-in person can download: GET /api/export/<name> */
export interface ExportResult { filename: string; contentType: string; body: string }
export type ExportFn = (store: Store, rules: Rules, actor: Actor, now: Date, query: Record<string, string>) => Promise<ExportResult>;

const CSV = 'text/csv; charset=utf-8';

/** what a person may see of the cycle (a POSP: their own customers only) */
async function cycle(store: Store, rules: Rules, actor: Actor, now: Date) {
  const [policies, leads, calls] = await Promise.all([store.list('policy'), store.list('lead'), store.list('call')]);
  return { actor, rules, now, policies, leads, calls };
}

export const exportsByName: Record<string, ExportFn> = {
  outcomes: async (store, rules, actor, now) => ({ filename: exportFileName('renewal-voice-outcomes', now), contentType: CSV, body: outcomeCsv(await cycle(store, rules, actor, now)).text }),
  leads: async (store, rules, actor, now) => ({ filename: exportFileName('renewal-voice-leads', now), contentType: CSV, body: leadsCsv(await cycle(store, rules, actor, now)).text }),
  renewals: async (store, rules, actor, now) => ({ filename: exportFileName('renewal-voice-renewals', now), contentType: CSV, body: renewalsCsv(await cycle(store, rules, actor, now)).text }),
  calls: async (store, rules, actor, now) => ({ filename: exportFileName('renewal-voice-call-log', now), contentType: CSV, body: callLogCsv(await cycle(store, rules, actor, now)).text }),
  activity: async (store, rules, actor, now) => {
    const d = await cycle(store, rules, actor, now);
    const entries = await store.listAudit({ limit: 5000 });
    return { filename: exportFileName('renewal-voice-activity', now), contentType: CSV, body: activityCsv(entries, d).text };
  },
  estimates: async (store, rules, actor, now) => {
    const d = await cycle(store, rules, actor, now);
    return { filename: exportFileName('renewal-voice-estimates', now), contentType: CSV, body: estimatesCsv(d).text };
  },
  consent: async (store, rules, actor, now) => {
    const d = await cycle(store, rules, actor, now);
    const reg = consentRegister(d.policies, actor, await complianceStatus(store));
    return { filename: exportFileName('renewal-voice-consent-register', now), contentType: CSV, body: consentCsv(reg.rows, now) };
  },
};

/** may this person see a policy owned by this team member (used to filter live events) */
export const mayAct = (actor: Actor, policyOwner: string | undefined): boolean => seesPolicy(actor, { agent: policyOwner ?? '' } as Parameters<typeof seesPolicy>[1]);

/** The rules a deployment starts with. The core's defaults leave script approval off for the demo and the tests;
    outside demo mode approval is required from the first start, so a real deployment dials nobody until an
    administrator approves a script on the Script and consent screen. */
export function startingRules(demo: boolean): () => Rules {
  if (demo) return defaultRules;
  return () => {
    const r = defaultRules();
    return { ...r, languages: { ...r.languages, requireApproval: true } };
  };
}

export { commands, buildClientState, buildClientDelta, defaultRules };
