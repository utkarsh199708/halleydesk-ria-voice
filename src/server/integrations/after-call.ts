/* After-call results: when the agent a call ran with names a connection in
   afterCall.sendToConnectionId, the call's results are POSTed there as JSON once the call
   record is saved.

   The body is signed so the receiver can tell it came from this server and was not changed:
     X-Ria-Timestamp: <unix seconds when sent>
     X-Ria-Signature: sha256=<hex HMAC-SHA-256 of the exact body bytes>
   The HMAC key is the connection's signing key, afterCallSigningKey(DATA_KEY, connection id):
   a 64-character hex string derived from the server's data key (HKDF-SHA-256), used as the
   HMAC key as it is written (its UTF-8 bytes). An administrator reads it with
   POST /api/connections/signing-key and gives it to the receiver. A receiver should also drop a
   callId it has already taken, since the same results can arrive twice after a retry.

   The request goes through the executor (same address rules as every connection). A network
   failure or a 5xx answer is tried once more after 5 seconds; a failure after that is written
   to the log and, when the hook has a way to, to the Activity log. Nothing is kept for a
   later try: the call record itself is safe either way. */
import { createHmac, hkdfSync } from 'node:crypto';
import type { Store } from '../../core/kernel.js';
import type { CallReport } from '../../core/kernel.js';
import type { AgentConfig, AgentDoc, ConnectionDoc } from '../../core/agents/types.js';
import { decodeDataKey } from '../config.js';
import { maskPhoneNumbers } from '../vault.js';
import type { ExecLog, ExecResult, HttpExecutor } from './http-tool.js';

export const RETRY_AFTER_MS = 5_000;

/** the key a receiver checks X-Ria-Signature with, for one connection */
export function afterCallSigningKey(dataKey: string, connectionId: string): string {
  const ikm = decodeDataKey(dataKey);
  if (!ikm) throw new Error('The data key must be 32 bytes written in base64');
  return Buffer.from(hkdfSync('sha256', ikm, Buffer.alloc(0), 'ria after-call signature v1 ' + connectionId, 32)).toString('hex');
}

/** 'sha256=<hex>' for a body under a signing key */
export function signBody(signingKey: string, body: string): string {
  return 'sha256=' + createHmac('sha256', signingKey).update(body, 'utf8').digest('hex');
}

export interface AfterCallPayload {
  callId: string;
  agent: { id: string; name: string; version: number | 'draft' };
  outcome: string;
  startedAt: string;
  durationSec: number;
  lang: string;
  /** values the agent extracted (afterCall.fields), by key; {} when none */
  fields: Record<string, string | number | boolean | null>;
  summary?: string;
}

export interface AfterCallMessage {
  connectionId: string;
  payload: AfterCallPayload;
}

export interface AfterCallDeps {
  executor: HttpExecutor;
  loadConnection(id: string): Promise<ConnectionDoc | undefined>;
  dataKey: string;
  log: ExecLog & { error(o: object, m?: string): void };
  now: () => Date;
  /** waits between the two tries; tests make it instant */
  sleep?: (ms: number) => Promise<void>;
  /** writes one Activity entry (as the system) when the results could not be sent */
  record?: (text: string) => Promise<void>;
}

const wait = (ms: number) => new Promise<void>((r) => { setTimeout(r, ms).unref?.(); });
const retryable = (r: ExecResult) => !r.ok && !r.refused && (r.status === null || r.status >= 500);

/** POSTs the results, signed; one more try after 5 s on a network failure or a 5xx answer */
export async function sendCallResults(deps: AfterCallDeps, msg: AfterCallMessage): Promise<{ sent: boolean; attempts: number; detail: string }> {
  const { connectionId, payload } = msg;
  const conn = await deps.loadConnection(connectionId).catch(() => undefined);
  const callId = payload.callId;
  const failed = async (detail: string, attempts: number) => {
    deps.log.error({ callId, connection: connectionId, attempts }, 'the results of a call could not be sent to the API connection: ' + detail);
    if (deps.record) {
      const name = conn?.name ?? connectionId;
      try { await deps.record(`The results of call ${callId} could not be sent to "${name}": ${detail}`); } catch { /* logged above */ }
    }
    return { sent: false, attempts, detail };
  };
  if (!conn || conn.kind !== 'http') return failed(`the connection ${connectionId} no longer exists.`, 0);

  const body = JSON.stringify(payload);
  const key = afterCallSigningKey(deps.dataKey, conn.id);
  const sleep = deps.sleep ?? wait;
  let last: ExecResult | undefined;
  let attempts = 0;
  while (attempts < 2) {
    if (attempts === 1) await sleep(RETRY_AFTER_MS);
    attempts++;
    const headers = { 'X-Ria-Timestamp': String(Math.floor(deps.now().getTime() / 1000)), 'X-Ria-Signature': signBody(key, body) };
    last = await deps.executor.run({ ...conn, method: 'POST', params: [] }, {}, { callId, jsonBody: body, extraHeaders: headers });
    if (last.ok) {
      deps.log.info({ callId, connection: conn.id, status: last.status, attempts }, 'the results of a call were sent to the API connection');
      return { sent: true, attempts, detail: last.detail };
    }
    // a refusal (nothing was sent) or a 4xx answer would fail the same way again
    if (!retryable(last)) break;
  }
  return failed(last!.detail, attempts);
}

/** keeps only the extracted values the agent declares, as plain values, numbers masked */
export function extractedFields(config: AgentConfig, raw: unknown): AfterCallPayload['fields'] {
  const out: AfterCallPayload['fields'] = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const src = raw as Record<string, unknown>;
  for (const f of config.afterCall.fields) {
    const v = src[f.key];
    if (typeof v === 'string') out[f.key] = maskPhoneNumbers(v).slice(0, 1000);
    else if (typeof v === 'number' && Number.isFinite(v)) out[f.key] = v;
    else if (typeof v === 'boolean' || v === null) out[f.key] = v;
  }
  return out;
}

/** what the hook found about a finished call: the agent and version it ran with, and the call record's summary */
export interface FinishedCallAgent {
  agent: { id: string; name: string; version: number | 'draft' };
  config: AgentConfig;
  summary?: string;
}

/* The agent a call ran with is read from the call's start record. The field names follow the
   agent builder's CallStart additions (agentId, agentVersion, useDraft); a start without an
   agent ran with the default renewals agent's live version, when there is one. */
export async function findCallAgent(store: Store, callId: string): Promise<FinishedCallAgent | undefined> {
  const start = (await store.get('callStart', callId)) as (Record<string, unknown> & { agentId?: unknown; agentVersion?: unknown; useDraft?: unknown }) | undefined;
  let agent: AgentDoc | undefined;
  if (start && typeof start.agentId === 'string' && start.agentId) agent = await store.get('agent', start.agentId);
  else {
    const all = await store.list('agent');
    agent = all.find((a) => a.status === 'active' && a.draft.overview.isDefault && a.draft.overview.purpose === 'renewals' && a.liveVersion !== null);
  }
  if (!agent) return undefined;
  let version: number | 'draft';
  if (start?.useDraft === true || start?.agentVersion === 'draft') version = 'draft';
  else if (typeof start?.agentVersion === 'number') version = start.agentVersion;
  else if (agent.liveVersion !== null) version = agent.liveVersion;
  else version = 'draft';
  let config: AgentConfig | undefined;
  if (version === 'draft') config = agent.draft;
  else config = (await store.get('agentVersion', `${agent.id}:v${version}`))?.config;
  if (!config) return undefined;
  const call = (await store.get('call', callId)) as { summary?: unknown } | undefined;
  const summary = typeof call?.summary === 'string' && call.summary ? maskPhoneNumbers(call.summary).slice(0, 2000) : undefined;
  return { agent: { id: agent.id, name: config.overview.name, version }, config, ...(summary ? { summary } : {}) };
}

/** the values the dialogue extracted, wherever the voice runtime put them on the report */
function rawExtracted(r: CallReport): unknown {
  const loose = r as unknown as { fields?: unknown; extracted?: unknown; result?: { fields?: unknown; extracted?: unknown } };
  return loose.fields ?? loose.extracted ?? loose.result?.fields ?? loose.result?.extracted;
}

export function afterCallPayload(r: CallReport, found: FinishedCallAgent): AfterCallPayload {
  return {
    callId: r.callId,
    agent: found.agent,
    outcome: r.result?.outcome ?? r.status,
    startedAt: r.startedAt,
    durationSec: r.durationSec,
    lang: r.result?.lang ?? r.langsUsed[0] ?? found.config.voice.defaultLang,
    fields: extractedFields(found.config, rawExtracted(r)),
    ...(found.summary ? { summary: found.summary } : {}),
  };
}

export interface AfterCallHookDeps extends Omit<AfterCallDeps, 'loadConnection'> {
  /** a read of the records (the runner's read) */
  read<T>(fn: (store: Store) => Promise<T>): Promise<T>;
}

/** what wiring calls once a finished call's record is saved; never throws */
export function createAfterCallHook(deps: AfterCallHookDeps): (r: CallReport) => Promise<void> {
  const loadConnection = (id: string) => deps.read((s) => s.get('connection', id));
  return async (r) => {
    try {
      const found = await deps.read((s) => findCallAgent(s, r.callId));
      const to = found?.config.afterCall.sendToConnectionId;
      if (!found || !to) return;
      await sendCallResults({ ...deps, loadConnection }, { connectionId: to, payload: afterCallPayload(r, found) });
    } catch (err) {
      deps.log.error({ callId: r.callId, err: err instanceof Error ? err.name : 'unknown' }, 'the results of a call could not be prepared for sending');
    }
  };
}
