/* Every conversation scenario, in report order. */
import type { Scenario } from '../types.js';
import { core } from './core.js';
import { faq } from './faq.js';
import { languages } from './languages.js';
import { objections } from './objections.js';

export const SCENARIOS: Scenario[] = [...core, ...faq, ...objections, ...languages];

/** which owner of this round a needed feature belongs to, for the report */
export function ownerOf(need: string): string {
  if (need.startsWith('faq_') || ['think', 'ask_family', 'salary', 'lastdate', 'dealer', 'agent', 'multi'].includes(need)) return 'C1+C2';
  if (['times', 'negation', 'coverage'].includes(need)) return 'C2';
  if (need === 'ack') return 'C1';
  return 'later';
}
