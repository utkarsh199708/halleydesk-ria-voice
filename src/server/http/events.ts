/* Live updates as server-sent events.

   `changed` goes to everyone (without the policy number when the person may not see that
   policy); `call` and `handover` go only to people who may see the policy, judged by the
   composition's mayAct with the policy's owner (looked up and kept for a short while).
   Each heartbeat also checks that the session is still valid and ends the stream if not. */
import type { FastifyInstance } from 'fastify';
import type { Actor } from '../../core/kernel.js';
import type { ServerEvent } from '../contracts.js';
import { CallEventLog, parseOnlyCalls, sessionCallVisible } from './call-events.js';
import type { AppDeps } from './context.js';
import { actorOf, stripSecrets } from './context.js';
import { HttpRefusal } from './errors.js';
import { maskLogLine } from './logger.js';

const OWNER_TTL_MS = 30_000;
/* Each open stream holds a socket, a timer and a listener on the bus; a script with one
   stolen or own session must not be able to open them without end. */
export const STREAMS_PER_PERSON = 8;
export const STREAMS_IN_ALL = 500;

type LooseStore = { get(kind: string, id: string): Promise<unknown> };

export function defaultPolicyOwner(deps: Pick<AppDeps, 'runner'>): (policyNo: string) => Promise<string | undefined> {
  return (policyNo) => deps.runner.read(async (store) => {
    // the record kinds are declared by the core areas; 'policy' with agent (or owner) is the demo's shape
    const p = await (store as unknown as LooseStore).get('policy', policyNo) as { agent?: unknown; owner?: unknown } | undefined;
    const owner = p?.agent ?? p?.owner;
    return typeof owner === 'string' ? owner : undefined;
  });
}

export function registerEventRoutes(app: FastifyInstance, deps: AppDeps, o: { cookieName: string; headers: Record<string, string>; now: () => Date }): void {
  const heartbeatMs = deps.heartbeatMs ?? 25_000;
  const lookup = deps.policyOwner ?? defaultPolicyOwner(deps);
  const cache = new Map<string, { owner: string | undefined; until: number }>();
  const open = new Set<() => void>();
  const perPerson = new Map<string, number>();
  const maxPerPerson = deps.streamLimits?.perPerson ?? STREAMS_PER_PERSON;
  const maxInAll = deps.streamLimits?.inAll ?? STREAMS_IN_ALL;

  async function ownerOf(policyNo: string): Promise<string | undefined> {
    const t = Date.now();
    const hit = cache.get(policyNo);
    if (hit && hit.until > t) return hit.owner;
    const owner = await lookup(policyNo);
    if (cache.size > 5000) cache.clear();
    cache.set(policyNo, { owner, until: t + OWNER_TTL_MS });
    return owner;
  }

  /* Replay buffer for the call side channel (RR-214): remembers every call event
     with an SSE id, so a screen that reconnects gets what it missed. Subscribed
     first, so every call event is numbered before any stream sees it. */
  const callLog = new CallEventLog(200, { startAt: Date.now() });
  deps.bus.subscribe((e) => { callLog.remember(e); });

  async function visible(actor: Actor, e: ServerEvent, onlyCalls?: readonly string[]): Promise<ServerEvent | undefined> {
    // a Live call screen opened with ?onlyCall=C1 listens to its own session only
    if (!sessionCallVisible(e, onlyCalls)) return undefined;
    const sees = async (policyNo: string) => deps.composition.mayAct(actor, await ownerOf(policyNo));
    if (e.type === 'changed') {
      // only the number and, for someone who may see it, the policy: never what was written
      const version = typeof e.version === 'number' ? { version: e.version } : {};
      if (e.policyNo && (await sees(e.policyNo))) return { type: 'changed', policyNo: e.policyNo, ...version };
      return { type: 'changed', ...version };
    }
    if (e.type === 'handover' && e.target === actor.name) return e;
    return (await sees(e.policyNo)) ? e : undefined;
  }

  app.addHook('preClose', async () => { for (const end of [...open]) end(); });

  app.get('/api/events', { config: { session: true } }, async (req, reply) => {
    const actor = actorOf(req);
    const token = req.cookies[o.cookieName];
    if (open.size >= maxInAll) throw new HttpRefusal(503, 'busy', 'Too many live update connections are open. Try again in a minute.', 60);
    if ((perPerson.get(actor.id) ?? 0) >= maxPerPerson) {
      throw new HttpRefusal(429, 'rate_limited', `You have ${maxPerPerson} live update connections open already. Close some of the tabs of this application.`, 30);
    }
    perPerson.set(actor.id, (perPerson.get(actor.id) ?? 0) + 1);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      ...o.headers,
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'x-request-id': req.id,
    });
    res.write('retry: 5000\n\n');

    const query = req.query as Record<string, unknown> | undefined;
    const onlyCalls = parseOnlyCalls(query?.onlyCall as string | string[] | undefined);
    // the browser sends the header when it reconnects by itself; a page that opens a new
    // EventSource cannot set headers and passes the same id in the query
    const resume = req.headers['last-event-id'] ?? query?.lastEventId;
    const lastId = typeof resume === 'string' && resume !== '' ? Number(resume) : NaN;
    const resuming = Number.isInteger(lastId) && lastId >= 0;
    let chain = Promise.resolve();
    let ended = false;
    const write = (event: string, data: unknown, id?: number) => {
      if (ended) return;
      const idLine = id === undefined ? '' : `id: ${id}\n`;
      res.write(`${idLine}event: ${event}\ndata: ${maskLogLine(JSON.stringify(stripSecrets(data)))}\n\n`);
    };
    const unsubscribe = deps.bus.subscribe((e) => {
      // one chain per stream keeps events in the order they were published
      chain = chain.then(async () => {
        const out = await visible(actor, e, onlyCalls);
        if (out) write(out.type, out, callLog.seqOf(e));
      }).catch((err) => { req.log.error({ err }, 'live update could not be filtered; it was not sent'); });
    });
    const end = () => {
      if (ended) return;
      ended = true;
      clearInterval(timer);
      unsubscribe();
      open.delete(end);
      const left = (perPerson.get(actor.id) ?? 1) - 1;
      if (left > 0) perPerson.set(actor.id, left); else perPerson.delete(actor.id);
      res.end();
    };
    const timer = setInterval(() => {
      void auth().then((ok) => {
        if (!ok) { write('signed_out', { type: 'signed_out' }); end(); return; }
        if (!ended) res.write(': heartbeat\n\n');
      }).catch((err) => { req.log.error({ err }, 'live update heartbeat failed'); end(); });
    }, heartbeatMs);
    const auth = async () => !!(await deps.auth.resolve(token, { touch: false }));
    open.add(end);
    req.raw.on('close', end);
    // a new screen learns where it stands, so a drop before its first call event is still replayed.
    // A resuming one keeps its own id until the replay below has reached it.
    write('ready', { type: 'ready', at: o.now().toISOString() }, resuming ? undefined : callLog.latest());
    // a reconnecting screen sends Last-Event-ID: replay what it missed, in order. A screen
    // with ?onlyCall gets only its own session's events; one that listens to everything (the
    // Live call screen connects without it) gets the recent missed events across calls (RR-225).
    if (resuming) {
      chain = chain.then(async () => {
        const missed = onlyCalls
          ? onlyCalls.flatMap((callId) => callLog.eventsSince(callId, lastId)).sort((a, b) => a.seq - b.seq).slice(-200)
          : callLog.recent(lastId, 200);
        for (const m of missed) {
          const out = await visible(actor, m.event, onlyCalls);
          if (out) write(out.type, out, m.seq);
        }
      }).catch((err) => { req.log.error({ err }, 'missed live updates could not be replayed'); });
    }
  });
}
