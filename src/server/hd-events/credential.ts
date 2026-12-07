/* The credential sent to the collector. Today it is the fixed key from HD_EVENTS_KEY. It is
   read through this one function, once per request, so that it can later become a short-lived
   token from the Halley Desk identity service without touching the sender. */
import type { HdEventsSettings } from './settings.js';

export type CredentialFn = () => Promise<string>;

export function eventsCredential(settings: Pick<HdEventsSettings, 'key'>): CredentialFn {
  return async () => settings.key;
}
