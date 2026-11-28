/* The logger the voice runtime writes to (pino in the server). Entries carry call ids and
   policy numbers, never a phone number. */
export interface VoiceLog {
  info(o: object, m?: string): void;
  warn(o: object, m?: string): void;
  error(o: object, m?: string): void;
}

export const silentLog: VoiceLog = { info: () => undefined, warn: () => undefined, error: () => undefined };

/** the message of an error, for a log entry or a report, without its stack */
export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  return String(e);
}
