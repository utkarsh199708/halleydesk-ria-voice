/* Live updates inside one server process. A subscriber that throws does not stop the
   others. Running several server processes would need a shared channel (PostgreSQL
   LISTEN/NOTIFY) behind this same interface, and one shared change number.

   Every `changed` event is numbered by the change log before anyone hears it, and what the
   command wrote (`touches`) stays here: subscribers get only the number and, at most, the
   policy number. */
import type { Bus, ServerEvent } from './contracts.js';
import { ChangeLog } from './changes.js';

export function createBus(onSubscriberError?: (err: unknown) => void, changes: ChangeLog = new ChangeLog()): Bus {
  const subs = new Set<(e: ServerEvent) => void>();
  return {
    changes,
    publish(raw) {
      let e = raw;
      if (raw.type === 'changed') {
        const version = changes.add(raw.touches ?? { policyNo: raw.policyNo });
        e = raw.policyNo ? { type: 'changed', policyNo: raw.policyNo, version } : { type: 'changed', version };
      }
      for (const cb of [...subs]) {
        try { cb(e); } catch (err) { onSubscriberError?.(err); }
      }
    },
    subscribe(cb) {
      subs.add(cb);
      return () => { subs.delete(cb); };
    },
  };
}
