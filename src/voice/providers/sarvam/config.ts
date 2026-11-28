/* What every Sarvam client takes. The server reads the key from its environment and passes
   it here; nothing in src/voice reads process.env. */
import { NotConfiguredError } from '../../contracts.js';
import type { HttpPolicy } from '../http.js';

export const SARVAM_BASE_URL = 'https://api.sarvam.ai';

export interface SarvamCommon extends HttpPolicy {
  apiKey?: string;
  baseUrl?: string;
}

export function requireKey(c: SarvamCommon, what: string): string {
  const k = (c.apiKey ?? '').trim();
  if (!k) throw new NotConfiguredError('Sarvam API key (SARVAM_API_KEY) for ' + what);
  return k;
}

export function baseUrl(c: SarvamCommon): string {
  return (c.baseUrl ?? SARVAM_BASE_URL).replace(/\/+$/, '');
}
