/* What changed, numbered. Every committed command (and every other write the screens show) becomes one
   numbered change: the policies it touched, with the names of the people who could see each of them before
   or after, the other kinds of record it wrote, and whether the rules changed. The `changed` event carries
   only the number; a page that holds the state at number N asks GET /api/state/delta?since=N and gets the
   records of the policies touched since then that its person may see, plus the whole-list figures.

   The log is kept in memory for the last MAX_CHANGES changes of this process. A page that is further behind,
   a page from before a restart (another `epoch`), or a change that cannot be described record by record
   (the rules, the compliance connections, a script approval) gets `full: true` and fetches the whole state. */
import { randomUUID } from 'node:crypto';
import type { WriteTracker } from './db/store.js';

export const MAX_CHANGES = 2000;
/** past this many touched policies (a list import) the whole state is cheaper to send than the pieces */
export const MAX_DELTA_POLICIES = 400;

/** record kinds a delta recomputes in whole every time, so writing them needs nothing more */
const SMALL_KINDS: ReadonlySet<string> = new Set([
  'teamMember', 'taskState', 'importBatch', 'callStart', 'messageDelivery', 'paymentLinkAddress', 'opsDial', 'opsInbound', 'opsSameNumber', 'opsLock',
]);

/** one command's writes, collected while it runs */
export class Touches implements WriteTracker {
  readonly policies = new Map<string, Set<string>>();
  readonly kinds = new Set<string>();
  rulesChanged = false;
  doc(kind: string, _id: string, policyNo: string | undefined, names: string[]): void {
    if (policyNo) {
      let s = this.policies.get(policyNo);
      if (!s) this.policies.set(policyNo, (s = new Set()));
      for (const n of names) s.add(n);
    } else {
      this.kinds.add(kind);
    }
  }
  rules(): void { this.rulesChanged = true; }
  /** an Activity entry about a policy says that policy changed */
  policy(policyNo: string): void { if (!this.policies.has(policyNo)) this.policies.set(policyNo, new Set()); }
  get empty(): boolean { return !this.policies.size && !this.kinds.size && !this.rulesChanged; }
}

interface Change { version: number; policies: Map<string, Set<string>>; full: boolean }

/** what a page that holds `since` needs */
export type Since =
  | { full: true; version: number; epoch: string; why: string }
  | { full: false; version: number; epoch: string; policies: Map<string, Set<string>> };

export class ChangeLog {
  readonly epoch = randomUUID().slice(0, 8);
  private log: Change[] = [];
  private v = 0;
  constructor(private max = MAX_CHANGES) {}

  get version(): number { return this.v; }

  /** number a change; `full` when it cannot be described record by record */
  add(t: Touches | { policyNo?: string; full?: boolean }): number {
    const c: Change = { version: ++this.v, policies: new Map(), full: false };
    if (t instanceof Touches) {
      for (const [no, names] of t.policies) c.policies.set(no, new Set(names));
      c.full = t.rulesChanged || [...t.kinds].some((k) => !SMALL_KINDS.has(k));
    } else if (t.full || !t.policyNo) {
      c.full = true;
    } else {
      c.policies.set(t.policyNo, new Set());
    }
    this.log.push(c);
    if (this.log.length > this.max) this.log.splice(0, this.log.length - this.max);
    return c.version;
  }

  since(version: number, epoch: string | undefined): Since {
    const base = { version: this.v, epoch: this.epoch };
    if (epoch !== this.epoch) return { ...base, full: true, why: 'the server restarted' };
    if (!Number.isInteger(version) || version < 0 || version > this.v) return { ...base, full: true, why: 'unknown version' };
    const first = this.log[0]?.version ?? this.v + 1;
    if (version < first - 1) return { ...base, full: true, why: 'too far behind' };
    const policies = new Map<string, Set<string>>();
    for (const c of this.log) {
      if (c.version <= version) continue;
      if (c.full) return { ...base, full: true, why: 'a change to the whole list' };
      for (const [no, names] of c.policies) {
        let s = policies.get(no);
        if (!s) policies.set(no, (s = new Set()));
        for (const n of names) s.add(n);
      }
    }
    if (policies.size > MAX_DELTA_POLICIES) return { ...base, full: true, why: 'too many policies changed' };
    return { ...base, full: false, policies };
  }
}
