/* What the scheduler, the webhooks and the live-call routes share. Built once by
   createOperations (src/server/wiring). */
import type { CallReport, VoiceRuntime } from '../../core/kernel.js';
import type { SimulatedVoiceRuntime } from '../../voice/index.js';
import type { AppConfig, Bus, JobQueue, PaymentProvider, PhoneVault, Runner, ServerDeps } from '../contracts.js';
import type { PlatformDb } from '../db/index.js';
import type { PlatformRunner } from '../runner.js';
import type { Messaging } from '../providers/messaging/index.js';

/** what this process knows about the calls it started */
export class CallTracker {
  private calls = new Map<string, { policyNo: string; interactive: boolean; since: number; answered: boolean }>();
  /** reports being applied right now */
  readonly applying = new Set<Promise<unknown>>();
  add(callId: string, policyNo: string, interactive: boolean, at: number): void { this.calls.set(callId, { policyNo, interactive, since: at, answered: false }); }
  /** the voice runtime said the customer answered: from then on the call is allowed to finish */
  markAnswered(callId: string): void { const c = this.calls.get(callId); if (c) c.answered = true; }
  answered(callId: string): boolean { return this.calls.get(callId)?.answered ?? false; }
  remove(callId: string): void { this.calls.delete(callId); }
  has(callId: string): boolean { return this.calls.has(callId); }
  policyOf(callId: string): string | undefined { return this.calls.get(callId)?.policyNo; }
  interactive(callId: string): boolean { return this.calls.get(callId)?.interactive ?? false; }
  size(): number { return this.calls.size; }
  ids(): string[] { return [...this.calls.keys()]; }
}

export interface OpsContext {
  config: AppConfig;
  db: PlatformDb;
  /** the platform's runner: the core's commands */
  runner: Runner;
  /** the operations' own runner: ops.* commands and Activity entries */
  ops: PlatformRunner;
  jobs: JobQueue;
  vault: PhoneVault;
  bus: Bus;
  log: ServerDeps['log'];
  now(): Date;
  voice: VoiceRuntime;
  /** set when calls are simulated */
  simulator?: SimulatedVoiceRuntime;
  /** true when real calls are placed (native voice): the number is needed and scripts must be approved */
  native: boolean;
  messaging: Messaging;
  payments: PaymentProvider;
  calls: CallTracker;
  /** apply a finished call's report now, or keep it to try again; never throws */
  report(r: CallReport): Promise<void>;
  /** apply a report; throws when it cannot be applied (the job that kept it tries again) */
  applyReport(r: CallReport): Promise<void>;
  /** true once stop() was called: no new calls are dialled */
  stopping(): boolean;
  /** the public address of a payment link, made by the payment provider the first time */
  linkAddress(linkId: string, policyNo: string): Promise<string>;
  /** count of inbound messages from numbers not on the list (never logged in full) */
  unknownInbound: { whatsapp: number };
  /** agent builder: fills an agent's call-start inputs from its API connection before dialling */
  integrations?: import('../integrations/call-start.js').CallStartDeps;
}
