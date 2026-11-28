/* The Activity log as a hash chain.

   hash(n) = SHA-256 of the canonical JSON of [seq, at, who, role, action, text, policyNo, hash(n-1)]
   with hash(0) = 64 zeros. Changing, inserting or deleting a row changes every hash after
   it, and `audit_head` records the last hash so that cutting rows off the end is seen too.
   The database refuses UPDATE, DELETE and TRUNCATE on audit_log (trigger in 001_init.sql);
   the chain is the second line for someone who can switch the trigger off. */
import { createHash } from 'node:crypto';
import type { AuditEntry } from '../../core/kernel.js';
import type { Db } from '../contracts.js';
import { maskPhoneNumbers } from '../vault.js';

export const GENESIS_HASH = '0'.repeat(64);

export function auditHash(seq: number, e: Omit<AuditEntry, 'id'>, prevHash: string): string {
  const canonical = JSON.stringify([seq, e.at, e.who, e.role, e.action, e.text, e.policyNo ?? null, prevHash]);
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** append one entry; must run inside a transaction (the head row lock orders writers) */
export async function appendAuditRow(db: Db, entry: Omit<AuditEntry, 'id'>): Promise<AuditEntry> {
  /* Entries can never be edited or removed, so a full number typed into a note or a complaint
     would stay for ever: every entry is masked before it is chained. */
  const e = { ...entry, text: maskPhoneNumbers(entry.text), who: maskPhoneNumbers(entry.who) };
  const head = await db.query<{ seq: string; hash: string }>('SELECT seq::text AS seq, hash FROM audit_head WHERE id = 1 FOR UPDATE');
  if (!head.rows[0]) throw new Error('The activity log head row is missing; the database was not migrated');
  const seq = Number(head.rows[0].seq) + 1;
  const prev = head.rows[0].hash.trim();
  const hash = auditHash(seq, e, prev);
  await db.query(
    `INSERT INTO audit_log (seq, at, at_ts, who, role, action, text, policy_no, prev_hash, hash)
     VALUES ($1, $2, $3::timestamptz, $4, $5, $6, $7, $8, $9, $10)`,
    [seq, e.at, e.at, e.who, e.role, e.action, e.text, e.policyNo ?? null, prev, hash],
  );
  await db.query('UPDATE audit_head SET seq = $1, hash = $2 WHERE id = 1', [seq, hash]);
  return { id: String(seq), at: e.at, who: e.who, role: e.role, action: e.action, text: e.text, ...(e.policyNo ? { policyNo: e.policyNo } : {}) };
}

interface Row { seq: string; at: string; who: string; role: string; action: string; text: string; policy_no: string | null; prev_hash: string; hash: string }

export function rowToEntry(r: Pick<Row, 'seq' | 'at' | 'who' | 'role' | 'action' | 'text' | 'policy_no'>): AuditEntry {
  return {
    id: String(r.seq), at: r.at, who: r.who, role: r.role as AuditEntry['role'], action: r.action, text: r.text,
    ...(r.policy_no ? { policyNo: r.policy_no } : {}),
  };
}

export type AuditCheck =
  | { ok: true; count: number; lastHash: string }
  | { ok: false; count: number; brokenAt: number; reason: string };

/** walk the whole chain and report the first broken link */
export async function verifyAudit(db: Db, batch = 1000): Promise<AuditCheck> {
  let prev = GENESIS_HASH;
  let expected = 1;
  let count = 0;
  for (;;) {
    const { rows } = await db.query<Row>(
      `SELECT seq::text AS seq, at, who, role, action, text, policy_no, prev_hash, hash
       FROM audit_log WHERE audit_log.seq >= $1 ORDER BY audit_log.seq LIMIT $2`, [expected, batch]);
    for (const r of rows) {
      const seq = Number(r.seq);
      if (seq !== expected) return { ok: false, count, brokenAt: expected, reason: `entry ${expected} is missing (the next entry is ${seq})` };
      if (r.prev_hash.trim() !== prev) return { ok: false, count, brokenAt: seq, reason: `entry ${seq} does not follow entry ${seq - 1} (previous hash differs)` };
      const e = rowToEntry(r);
      const h = auditHash(seq, { at: e.at, who: e.who, role: e.role, action: e.action, text: e.text, policyNo: e.policyNo }, prev);
      if (h !== r.hash.trim()) return { ok: false, count, brokenAt: seq, reason: `entry ${seq} was changed after it was written (its hash does not match its content)` };
      prev = h;
      expected = seq + 1;
      count++;
    }
    if (rows.length < batch) break;
  }
  const head = await db.query<{ seq: string; hash: string }>('SELECT seq::text AS seq, hash FROM audit_head WHERE id = 1');
  const h = head.rows[0];
  if (!h) return { ok: false, count, brokenAt: expected, reason: 'the record of the last entry is missing' };
  const headSeq = Number(h.seq);
  if (headSeq > count) return { ok: false, count, brokenAt: count + 1, reason: `the log should have ${headSeq} entries and ends at ${count}: entries were removed from the end` };
  if (headSeq < count) return { ok: false, count, brokenAt: headSeq + 1, reason: `the log has ${count} entries but only ${headSeq} were written through the chain: entries were added at the end` };
  if (h.hash.trim() !== prev) return { ok: false, count, brokenAt: count, reason: `the last entry is not the one that was written (its hash differs from the recorded end of the log)` };
  return { ok: true, count, lastHash: prev };
}
