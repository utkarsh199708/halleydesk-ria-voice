/* India time. Every stored and shown time carries the +05:30 offset; the machine's own
   zone is never used. */
const IST_MS = 5.5 * 3600 * 1000;

/** 2026-11-22T15:04:05.000+05:30 */
export function istIso(d: Date): string {
  return new Date(d.getTime() + IST_MS).toISOString().replace('Z', '+05:30');
}
