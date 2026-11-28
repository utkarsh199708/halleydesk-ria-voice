/* An in-memory Store for tests and for the core's own checks. Documents are copied on the way in and on the way
   out, as a database would, so a test cannot change stored data by holding on to an object. */
import type { AuditEntry, DocKinds, Kind, Query, Store } from '../kernel.js';
import { defaultRules, type Rules } from '../types.js';

const copy = <T>(x: T): T => (x === undefined ? x : structuredClone(x));

export interface MemoryStoreInit {
  rules?: Rules;
  /** documents to start with, by kind and id */
  docs?: { [K in Kind]?: Record<string, DocKinds[K]> };
  audit?: AuditEntry[];
}

export class MemoryStore implements Store {
  private readonly docs = new Map<string, Map<string, unknown>>();
  private readonly counters = new Map<string, number>();
  private readonly auditLog: AuditEntry[] = [];
  private rulesDoc: Rules;

  constructor(init: MemoryStoreInit = {}) {
    this.rulesDoc = copy(init.rules ?? defaultRules());
    for (const [kind, byId] of Object.entries(init.docs ?? {})) {
      for (const [id, doc] of Object.entries(byId ?? {})) this.table(kind).set(id, copy(doc));
    }
    for (const e of init.audit ?? []) this.auditLog.push(copy(e));
    this.counters.set('audit', this.auditLog.length);
  }

  private table(kind: string): Map<string, unknown> {
    let t = this.docs.get(kind);
    if (!t) { t = new Map(); this.docs.set(kind, t); }
    return t;
  }

  async get<K extends Kind>(kind: K, id: string): Promise<DocKinds[K] | undefined> {
    return copy(this.table(kind).get(id) as DocKinds[K] | undefined);
  }

  async list<K extends Kind>(kind: K, q: Query = {}): Promise<DocKinds[K][]> {
    let rows = [...this.table(kind).values()] as Array<Record<string, unknown>>;
    if (q.where) {
      const w = Object.entries(q.where);
      rows = rows.filter(r => w.every(([k, v]) => (r[k] === undefined ? null : r[k]) === v));
    }
    if (q.orderBy) {
      const key = q.orderBy, dir = q.desc ? -1 : 1;
      rows = rows.slice().sort((a, b) => {
        const x = a[key] as string | number | null | undefined, y = b[key] as string | number | null | undefined;
        if (x === y) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        return (x < y ? -1 : 1) * dir;
      });
    }
    if (q.limit != null) rows = rows.slice(0, Math.max(0, q.limit));
    return rows.map(r => copy(r)) as unknown as DocKinds[K][];
  }

  async put<K extends Kind>(kind: K, id: string, doc: DocKinds[K]): Promise<void> {
    if (!id) throw new Error('A document needs an id');
    this.table(kind).set(id, copy(doc));
  }

  async remove<K extends Kind>(kind: K, id: string): Promise<void> { this.table(kind).delete(id); }

  async rules(): Promise<Rules> { return copy(this.rulesDoc); }
  async saveRules(r: Rules): Promise<void> { this.rulesDoc = copy(r); }

  async nextId(seq: string): Promise<number> {
    const n = (this.counters.get(seq) ?? 0) + 1;
    this.counters.set(seq, n);
    return n;
  }

  async appendAudit(e: Omit<AuditEntry, 'id'>): Promise<AuditEntry> {
    const entry: AuditEntry = { id: 'A' + (await this.nextId('audit')), ...copy(e) };
    this.auditLog.push(entry);
    return copy(entry);
  }

  /** newest first */
  async listAudit(q: { policyNo?: string; who?: string; limit?: number; before?: string } = {}): Promise<AuditEntry[]> {
    let rows = this.auditLog.slice().reverse();
    if (q.policyNo != null) rows = rows.filter(e => e.policyNo === q.policyNo);
    if (q.who != null) rows = rows.filter(e => e.who === q.who);
    if (q.before != null) { const b = Date.parse(q.before); rows = rows.filter(e => Date.parse(e.at) < b); }
    if (q.limit != null) rows = rows.slice(0, Math.max(0, q.limit));
    return rows.map(copy);
  }

  /** test helper: every document of a kind, in insertion order */
  dump<K extends Kind>(kind: K): DocKinds[K][] { return [...this.table(kind).values()].map(copy) as DocKinds[K][]; }
}
