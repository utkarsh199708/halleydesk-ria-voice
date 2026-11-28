/* What the runtime needs from a carrier adapter beyond contracts.TelephonyProvider. */
import type { CallProgress, MediaStream, TelephonyProvider } from '../contracts.js';

/** a carrier that runs in this process reports progress and connects audio directly, without webhooks */
export interface InProcessCarrier {
  connect(h: { progress(callId: string, p: CallProgress): void; stream(callId: string, s: MediaStream): void }): void;
}

export interface CarrierInfo {
  /** length of one audio frame the carrier expects, in ms */
  readonly frameMs: number;
}

export type CarrierAdapter = TelephonyProvider & Partial<CarrierInfo> & Partial<InProcessCarrier>;

export function isInProcess(p: TelephonyProvider): p is TelephonyProvider & InProcessCarrier {
  return typeof (p as Partial<InProcessCarrier>).connect === 'function';
}

export function frameMsOf(p: TelephonyProvider): number {
  const f = (p as Partial<CarrierInfo>).frameMs;
  return typeof f === 'number' && f > 0 ? f : 20;
}

/** the injectable fetch every adapter uses (the global one by default) */
export type FetchFn = (url: string, init: { method: string; headers: Record<string, string>; body?: string }) => Promise<{
  status: number; ok: boolean; text(): Promise<string>;
}>;

/** a carrier refused or failed a request; the message never contains a phone number */
export class CarrierError extends Error {
  constructor(public carrier: string, public status: number, message: string) { super(carrier + ': ' + message); this.name = 'CarrierError'; }
}
