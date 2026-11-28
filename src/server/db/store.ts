/* The core's Store on PostgreSQL. One PgStore is bound to one transaction (or, for the
   read-only view, one snapshot); it never opens transactions of its own. */
import type { AuditEntry, DocKinds, Kind, Query, Store } from '../../core/kernel.js';
import type { Rules } from '../../core/types.js';
import type { Db } from '../contracts.js';
import { appendAuditRow, rowToEntry } from './audit.js';

const IDENT = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;
const MAX_LIMIT = 100_000;

export interface StoreOptions {
  /** the rules a deployment starts with, used until an administrator saves their own */
  defaultRules?: () => Rules;
  /** told of every write, so the screens can be sent only what changed (src/server/changes.ts) */
  track?: WriteTracker;
}

/** What a write touched: the record, the policy it belongs to, and the names of the people who could see it
    before or after (owner, handler, handover target ...), so a change is announced only to them. */
export interface WriteTracker {
  doc(kind: string, id: string, policyNo: string | undefined, names: string[]): void;
  rules(): void;
}

/** the fields of a record that name a person who may see it (permissions.ts seesPolicy, seesLead, seesCall, handovers) */
export const NAME_FIELDS = ['agent', 'owner', 'handler', 'target', 'backup', 'by'] as const;
const OLD_FACTS = `jsonb_build_array(${NAME_FIELDS.map((f) => `data->>'${f}'`).join(', ')}, data->>'policyNo')`;

function namesOf(doc: unknown): string[] {
  if (!doc || typeof doc !== 'object') return [];
  const d = doc as Record<string, unknown>;
  return NAME_FIELDS.map((f) => d[f]).filter((v): v is string => typeof v === 'string' && v !== '');
}
function oldFacts(v: unknown): { names: string[]; policyNo?: string } {
  if (!Array.isArray(v)) return { names: [] };
  const names = v.slice(0, NAME_FIELDS.length).filter((x): x is string => typeof x === 'string' && x !== '');
  const no = v[NAME_FIELDS.length];
  return { names, ...(typeof no === 'string' && no ? { policyNo: no } : {}) };
}
function policyOf(kind: string, id: string, doc: unknown): string | undefined {
  if (kind === 'policy') return id;
  const no = doc && typeof doc === 'object' ? (doc as { policyNo?: unknown }).policyNo : undefined;
  return typeof no === 'string' && no ? no : undefined;
}

function checkIdent(what: string, name: string): string {
  if (!IDENT.test(name)) throw new Error(`${what} "${name.slice(0, 40)}" is not a plain field name`);
  return name;
}

export class PgStore implements Store {
  constructor(private db: Db, private opts: StoreOptions = {}) {}

  async get<K extends Kind>(kind: K, id: string): Promise<DocKinds[K] | undefined> {
    const { rows } = await this.db.query<{ data: DocKinds[K] }>('SELECT data FROM docs WHERE kind = $1 AND id = $2', [kind, id]);
    return rows[0]?.data;
  }

  async list<K extends Kind>(kind: K, q: Query = {}): Promise<DocKinds[K][]> {
    const params: unknown[] = [kind];
    let sql = 'SELECT data FROM docs WHERE kind = $1';
    if (q.where && Object.keys(q.where).length) {
      for (const k of Object.keys(q.where)) checkIdent('Filter field', k);
      params.push(JSON.stringify(q.where));
      sql += ` AND data @> $${params.length}::jsonb`;
    }
    if (q.orderBy) {
      // the field name travels as a parameter; it is also checked so a mistake shows early
      params.push(checkIdent('Sort field', q.orderBy));
      const dir = q.desc ? 'DESC' : 'ASC';
      sql += ` ORDER BY data -> $${params.length}::text ${dir} NULLS LAST, id ${dir}`;
    } else {
      sql += ' ORDER BY id';
    }
    if (q.limit !== undefined) {
      if (!Number.isInteger(q.limit) || q.limit < 0 || q.limit > MAX_LIMIT) throw new Error(`limit must be a whole number from 0 to ${MAX_LIMIT}`);
      params.push(q.limit);
      sql += ` LIMIT $${params.length}`;
    }
    const { rows } = await this.db.query<{ data: DocKinds[K] }>(sql, params);
    return rows.map((r) => r.data);
  }

  async put<K extends Kind>(kind: K, id: string, doc: DocKinds[K]): Promise<void> {
    if (!id) throw new Error(`A ${kind} record needs an id`);
    const track = this.opts.track;
    if (!track) {
      await this.db.query(
        `INSERT INTO docs (kind, id, data) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (kind, id) DO UPDATE SET data = EXCLUDED.data, version = docs.version + 1, updated_at = now()`,
        [kind, id, JSON.stringify(doc)],
      );
      return;
    }
    // the sub-select sees the row as it was before this statement: who could see the record before the change
    const { rows } = await this.db.query<{ old: unknown }>(
      `WITH old AS (SELECT data FROM docs WHERE kind = $1 AND id = $2)
       INSERT INTO docs (kind, id, data) VALUES ($1, $2, $3::jsonb)
       ON CONFLICT (kind, id) DO UPDATE SET data = EXCLUDED.data, version = docs.version + 1, updated_at = now()
       RETURNING (SELECT ${OLD_FACTS} FROM old) AS old`,
      [kind, id, JSON.stringify(doc)],
    );
    const before = oldFacts(rows[0]?.old);
    const no = policyOf(kind, id, doc) ?? before.policyNo;
    track.doc(kind, id, no, [...before.names, ...namesOf(doc)]);
    if (before.policyNo && no !== before.policyNo) track.doc(kind, id, before.policyNo, before.names);
  }

  async remove<K extends Kind>(kind: K, id: string): Promise<void> {
    const track = this.opts.track;
    if (!track) { await this.db.query('DELETE FROM docs WHERE kind = $1 AND id = $2', [kind, id]); return; }
    const { rows } = await this.db.query<{ old: unknown }>(`DELETE FROM docs WHERE kind = $1 AND id = $2 RETURNING ${OLD_FACTS} AS old`, [kind, id]);
    if (!rows.length) return;
    const before = oldFacts(rows[0]!.old);
    track.doc(kind, id, kind === 'policy' ? id : before.policyNo, before.names);
  }

  async rules(): Promise<Rules> {
    const { rows } = await this.db.query<{ data: Rules }>('SELECT data FROM rules WHERE id = 1');
    if (rows[0]) return rows[0].data;
    if (this.opts.defaultRules) return this.opts.defaultRules();
    throw new Error('No rules are saved and the server was given no default rules');
  }

  async saveRules(r: Rules): Promise<void> {
    await this.db.query(
      `INSERT INTO rules (id, data) VALUES (1, $1::jsonb)
       ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, version = rules.version + 1, updated_at = now()`,
      [JSON.stringify(r)],
    );
    this.opts.track?.rules();
  }

  async nextId(seq: string): Promise<number> {
    const { rows } = await this.db.query<{ value: string }>(
      `INSERT INTO counters (name, value) VALUES ($1, 1)
       ON CONFLICT (name) DO UPDATE SET value = counters.value + 1
       RETURNING value::text AS value`, [seq]);
    return Number(rows[0]!.value);
  }

  appendAudit(e: Omit<AuditEntry, 'id'>): Promise<AuditEntry> {
    return appendAuditRow(this.db, e);
  }

  /** newest first. `before` is an entry id (its sequence number) or an ISO time. */
  async listAudit(q: { policyNo?: string; who?: string; limit?: number; before?: string } = {}): Promise<AuditEntry[]> {
    const params: unknown[] = [];
    const where: string[] = [];
    if (q.policyNo !== undefined) { params.push(q.policyNo); where.push(`policy_no = $${params.length}`); }
    if (q.who !== undefined) { params.push(q.who); where.push(`who = $${params.length}`); }
    if (q.before !== undefined) {
      if (/^\d+$/.test(q.before)) { params.push(Number(q.before)); where.push(`seq < $${params.length}`); }
      else if (!Number.isNaN(Date.parse(q.before))) { params.push(q.before); where.push(`at_ts < $${params.length}::timestamptz`); }
      else throw new Error('before must be an entry id or an ISO time');
    }
    let sql = 'SELECT seq::text AS seq, at, who, role, action, text, policy_no FROM audit_log';
    if (where.length) sql += ' WHERE ' + where.join(' AND ');
    sql += ' ORDER BY audit_log.seq DESC';
    if (q.limit !== undefined) {
      if (!Number.isInteger(q.limit) || q.limit < 0 || q.limit > MAX_LIMIT) throw new Error(`limit must be a whole number from 0 to ${MAX_LIMIT}`);
      params.push(q.limit);
      sql += ` LIMIT $${params.length}`;
    }
    const { rows } = await this.db.query<Parameters<typeof rowToEntry>[0]>(sql, params);
    return rows.map(rowToEntry);
  }
}
