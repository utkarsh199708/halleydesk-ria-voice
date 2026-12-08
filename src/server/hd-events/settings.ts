/* The settings of the outcome events sent to the Halley Desk collector (docs/outcome-events.md).
   The same five names are used by every Halley Desk product. They are read in
   src/server/config.ts, which calls checkHdEvents: with HD_EVENTS=on a missing or wrong
   setting stops the start, named, and its value is never printed. With HD_EVENTS=off (the
   default) the other four are not looked at and AppConfig.hdEvents stays absent. */

export interface HdEventsSettings {
  /** the collector's address without a trailing slash; events are posted to <url>/v1/events */
  url: string;
  /** the credential sent as "Authorization: Bearer ..." (read through credential.ts) */
  key: string;
  /** this deployment's tenant at Halley Desk, for example demo-motors */
  tenant: string;
  /** the secret that turns a policy number or a call id into a key that cannot be read back */
  hashSecret: string;
}

declare module '../contracts.js' {
  interface AppConfig {
    /** present only with HD_EVENTS=on */
    hdEvents?: HdEventsSettings;
  }
}

export const TENANT_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}$/;
export const MIN_SECRET_CHARS = 32;
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

export interface HdEventsEnv {
  HD_EVENTS?: string;
  HD_EVENTS_URL?: string;
  HD_EVENTS_KEY?: string;
  HD_EVENTS_TENANT?: string;
  HD_EVENTS_HASH_SECRET?: string;
}

/** Check the settings. Problems are added to `problems`, each naming its setting and never quoting a value.
    Returns the settings when the events are on and every setting is right. */
export function checkHdEvents(e: HdEventsEnv, problems: string[]): HdEventsSettings | undefined {
  if ((e.HD_EVENTS ?? 'off') !== 'on') return undefined;
  const before = problems.length;
  const why = 'when HD_EVENTS=on';

  let url = '';
  if (!e.HD_EVENTS_URL) problems.push(`HD_EVENTS_URL is required ${why}: the address of the Halley Desk collector`);
  else {
    let u: URL | undefined;
    try { u = new URL(e.HD_EVENTS_URL); } catch { u = undefined; }
    if (!u || (u.protocol !== 'https:' && u.protocol !== 'http:')) problems.push('HD_EVENTS_URL must be a full web address starting with https://');
    else if (u.protocol !== 'https:' && !LOCAL_HOSTS.has(u.hostname)) problems.push('HD_EVENTS_URL must start with https:// (http is accepted only for localhost)');
    else if (u.username || u.password) problems.push('HD_EVENTS_URL must not carry a user name or password; the credential goes in HD_EVENTS_KEY');
    else if (u.search || u.hash) problems.push('HD_EVENTS_URL must be the address of the collector only, without a query or a fragment');
    else url = u.origin + u.pathname.replace(/\/+$/, '');
  }

  if (!e.HD_EVENTS_KEY) problems.push(`HD_EVENTS_KEY is required ${why}: the credential for the collector`);
  else if (e.HD_EVENTS_KEY.length < MIN_SECRET_CHARS) problems.push(`HD_EVENTS_KEY must be at least ${MIN_SECRET_CHARS} characters`);

  if (!e.HD_EVENTS_TENANT) problems.push(`HD_EVENTS_TENANT is required ${why}: this deployment's tenant at Halley Desk, for example demo-motors`);
  else if (!TENANT_PATTERN.test(e.HD_EVENTS_TENANT)) problems.push('HD_EVENTS_TENANT must be 2 to 63 lower-case letters, digits or hyphens, starting with a letter or digit, for example demo-motors');

  if (!e.HD_EVENTS_HASH_SECRET) problems.push(`HD_EVENTS_HASH_SECRET is required ${why}: the secret that hides policy numbers and call ids. Create one with: openssl rand -base64 48`);
  else if (e.HD_EVENTS_HASH_SECRET.length < MIN_SECRET_CHARS) problems.push(`HD_EVENTS_HASH_SECRET must be at least ${MIN_SECRET_CHARS} characters`);
  // whoever holds the credential must not also be able to work policy numbers back out of the keys
  else if (e.HD_EVENTS_HASH_SECRET === e.HD_EVENTS_KEY) problems.push('HD_EVENTS_HASH_SECRET must not be the same as HD_EVENTS_KEY');

  if (problems.length > before) return undefined;
  return { url, key: e.HD_EVENTS_KEY!, tenant: e.HD_EVENTS_TENANT!, hashSecret: e.HD_EVENTS_HASH_SECRET! };
}
