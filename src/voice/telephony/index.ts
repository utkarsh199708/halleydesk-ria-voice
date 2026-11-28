/* Building a carrier adapter from the deployment's settings. Credentials and numbers come in
   as arguments; nothing here reads the environment. */
import type { TelephonyProvider } from '../contracts.js';
import { NotConfiguredError } from '../contracts.js';
import type { Clock } from '../runtime/clock.js';
import { ExotelCarrier } from './exotel.js';
import { LoopbackCarrier, type LoopbackScript } from './loopback.js';
import { PlivoCarrier } from './plivo.js';
import { TwilioCompatibleCarrier } from './twilio-compatible.js';
import type { FetchFn } from './types.js';

export type CarrierName = 'loopback' | 'twilio' | 'plivo' | 'vobiz' | 'exotel';

/** the carrier account settings each adapter needs (AppConfig.voice.carrierAccount) */
export const CARRIER_ACCOUNT_KEYS: Record<Exclude<CarrierName, 'loopback'>, { required: string[]; optional: string[] }> = {
  twilio: { required: ['accountSid', 'authToken'], optional: ['apiKeySid', 'apiKeySecret', 'apiBase', 'name'] },
  plivo: { required: ['authId', 'authToken'], optional: ['apiBase'] },
  vobiz: { required: ['authId', 'authToken'], optional: ['apiBase'] },
  exotel: { required: ['accountSid', 'apiKey', 'apiToken', 'webhookSecret'], optional: ['subdomain', 'sampleRate'] },
};

export interface CarrierSettings {
  publicUrl: string;
  clock?: Clock;
  fetch?: FetchFn;
  /** ask the carrier to detect answering machines (Twilio, Plivo, Vobiz) */
  machineDetection?: boolean;
  /** the carrier's own hard limit on call length */
  timeLimitSec?: number;
  /** the scripted far end of the loopback carrier; by default it answers and says nothing */
  loopbackScript?: (callId: string) => LoopbackScript;
}

export function missingAccountKeys(name: CarrierName, account: Record<string, string> = {}): string[] {
  if (name === 'loopback') return [];
  return CARRIER_ACCOUNT_KEYS[name].required.filter((k) => !account[k]);
}

export function createCarrier(name: CarrierName, account: Record<string, string> = {}, s: CarrierSettings): TelephonyProvider {
  const missing = missingAccountKeys(name, account);
  if (missing.length) throw new NotConfiguredError('The ' + name + ' carrier account (' + missing.join(', ') + ')');
  if (name !== 'loopback' && !/^https:\/\//.test(s.publicUrl)) throw new NotConfiguredError('The public https address of this server');
  const deps = { ...(s.fetch ? { fetch: s.fetch } : {}), ...(s.clock ? { clock: s.clock } : {}) };
  const common = { publicUrl: s.publicUrl, ...(s.timeLimitSec ? { timeLimitSec: s.timeLimitSec } : {}) };
  switch (name) {
    case 'loopback':
      if (!s.clock) throw new NotConfiguredError('A clock for the loopback carrier');
      return new LoopbackCarrier({ clock: s.clock, script: s.loopbackScript ?? (() => ({ steps: [] })) });
    case 'twilio':
      return new TwilioCompatibleCarrier({
        accountSid: account.accountSid, authToken: account.authToken, ...common, machineDetection: s.machineDetection ?? true,
        ...(account.apiKeySid ? { apiKeySid: account.apiKeySid } : {}), ...(account.apiKeySecret ? { apiKeySecret: account.apiKeySecret } : {}),
        ...(account.apiBase ? { apiBase: account.apiBase } : {}), ...(account.name ? { name: account.name } : {}),
      }, deps);
    case 'plivo':
    case 'vobiz':
      return new PlivoCarrier({
        flavour: name, authId: account.authId, authToken: account.authToken, ...common, machineDetection: s.machineDetection ?? true,
        ...(account.apiBase ? { apiBase: account.apiBase } : {}),
      }, deps);
    case 'exotel': {
      const rate = Number(account.sampleRate || 8000);
      return new ExotelCarrier({
        accountSid: account.accountSid, apiKey: account.apiKey, apiToken: account.apiToken, webhookSecret: account.webhookSecret, ...common,
        ...(account.subdomain ? { subdomain: account.subdomain } : {}),
        ...(rate === 16000 || rate === 24000 ? { sampleRate: rate } : {}),
      }, deps);
    }
  }
}

export { ExotelCarrier, LoopbackCarrier, PlivoCarrier, TwilioCompatibleCarrier };
export type { LoopbackScript };
