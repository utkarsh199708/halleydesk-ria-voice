/* The four figures at the top of the Script and consent screen. */
import type { Actor, Store } from '../kernel.js';
import type { Rules } from '../types.js';
import { checksView } from './checks.js';
import { consentRegister } from './consent.js';
import { incidentsView } from './incidents.js';
import { scriptStates } from './script.js';
import { complianceStatus } from './status.js';

export interface ComplianceSummary {
  script: { approved: number; languages: number; words: string };
  checks: { exceptions: number; calls: number };
  consent: { dnc: number; gap: number };
  incidents: { all: number; open: number };
}

export async function complianceSummary(store: Store, rules: Rules, actor: Actor): Promise<ComplianceSummary> {
  const [policies, calls, complaints, status, states] = await Promise.all([
    store.list('policy'), store.list('call'), store.list('complaint'), complianceStatus(store), scriptStates({ store, rules }),
  ]);
  const approved = states.filter(s => s.approved);
  const checks = checksView(calls, policies, actor);
  const reg = consentRegister(policies, actor, status);
  const inc = incidentsView(complaints, policies, actor, status);
  return {
    script: {
      approved: approved.length, languages: states.length,
      words: approved.length === states.length && states.length ? states.map(s => s.name).join(' and ') : 'Draft until your compliance lead approves',
    },
    checks: { exceptions: checks.exceptions.length, calls: checks.total },
    consent: { dnc: reg.counts.dnc, gap: reg.counts.gap },
    incidents: { all: inc.counts.all, open: inc.counts.open + inc.counts.in_progress },
  };
}
