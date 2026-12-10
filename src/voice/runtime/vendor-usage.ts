/* Vendor usage and monthly limits (RR-331).

   Every finished call reports what it used (CallUsage). The tracker adds that up per vendor and per
   calendar month in India, keeps the totals in a small file under DATA_DIR (so a restart loses
   nothing), and compares them with the monthly limits the operator set in VENDOR_LIMITS.

   What this is and is not: it counts what THIS product sent to each vendor, so rehearsals can be
   compared with the vendor's own dashboard. It is not the vendor's meter, and it cannot stop a vendor
   account: the spending limit that cuts a vendor off must be set in that vendor's own dashboard
   (docs/RUNBOOK.md, section 12). Our limits only warn, at 80% and at 100%, and say so in the log.

   Units: carrier minutes (connected seconds / 60), speech to text minutes, voice characters (billed
   only; characters served from the cache cost nothing) and model calls. */
import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { CallUsage } from '../../core/kernel.js';

export type VendorUnit = 'minutes' | 'chars' | 'calls';
/** vendor name -> unit -> amount; vendor names are 'carrier:<name>', 'stt:<name>', 'voice:<name>', 'llm:<name>' */
export type UsageTotals = Record<string, Partial<Record<VendorUnit, number>>>;

export interface VendorNames { carrier: string; stt: string; voice: string; llm?: string }

export interface VendorLimit { vendor: string; unit: VendorUnit; max: number }

/** 'carrier:twilio.minutes=600, voice:sarvam.chars=500000' (spaces ignored) */
export function parseVendorLimits(text: string | undefined): { limits: VendorLimit[]; problems: string[] } {
  const limits: VendorLimit[] = [];
  const problems: string[] = [];
  for (const part of (text ?? '').split(',').map((s) => s.trim()).filter(Boolean)) {
    const m = /^([a-z]+:[\w-]+)\.(minutes|chars|calls)=(\d+(?:\.\d+)?)$/.exec(part);
    if (!m) { problems.push('"' + part + '" is not vendor.unit=number, for example carrier:twilio.minutes=600'); continue; }
    limits.push({ vendor: m[1]!, unit: m[2] as VendorUnit, max: Number(m[3]) });
  }
  return { limits, problems };
}

export interface LimitStatus extends VendorLimit {
  used: number;
  pct: number;
  state: 'ok' | 'near' | 'over';
}

/** India calendar month of a moment: '2026-11' */
export function monthOf(at: Date | number): string {
  return new Date(new Date(at).getTime() + 330 * 60_000).toISOString().slice(0, 7);
}

export function usageDelta(u: CallUsage, v: VendorNames): UsageTotals {
  const out: UsageTotals = {
    ['carrier:' + v.carrier]: { minutes: u.telephonySec / 60 },
    ['stt:' + v.stt]: { minutes: u.sttSec / 60 },
    ['voice:' + v.voice]: { chars: u.ttsChars },
  };
  if (v.llm && u.llmCalls) out['llm:' + v.llm] = { calls: u.llmCalls };
  return out;
}

export interface TrackerOptions {
  /** file the totals are kept in; absent: in memory only */
  file?: string;
  limits?: VendorLimit[];
  now?: () => Date;
  /** called when a limit is first reached or passed in a month */
  onLimit?: (s: LimitStatus, month: string) => void;
  /** share of a limit that counts as "near" (default 0.8) */
  nearAt?: number;
}

export class VendorUsageTracker {
  private months: Record<string, UsageTotals> = {};
  private warned = new Set<string>();
  private loaded: Promise<void>;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private o: TrackerOptions = {}) {
    this.loaded = this.load();
  }

  private async load(): Promise<void> {
    const f = this.o.file;
    if (!f || !existsSync(f)) return;
    try {
      const j = JSON.parse(await readFile(f, 'utf8')) as { months?: Record<string, UsageTotals> };
      if (j.months && typeof j.months === 'object') this.months = j.months;
    } catch { /* an unreadable file starts a new count; the vendors' dashboards stay the record */ }
  }

  /** resolves when the saved totals have been read */
  ready(): Promise<void> { return this.loaded; }

  /** add one finished call to this month */
  async record(usage: CallUsage, vendors: VendorNames, at: Date = (this.o.now ?? (() => new Date()))()): Promise<void> {
    await this.loaded;
    const month = monthOf(at);
    const m = (this.months[month] ??= {});
    for (const [vendor, units] of Object.entries(usageDelta(usage, vendors))) {
      const t = (m[vendor] ??= {});
      for (const [u, n] of Object.entries(units) as [VendorUnit, number][]) t[u] = Math.round(((t[u] ?? 0) + n) * 1000) / 1000;
    }
    for (const s of this.status(month)) {
      const key = month + '|' + s.vendor + '|' + s.unit + '|' + s.state;
      if (s.state !== 'ok' && !this.warned.has(key)) { this.warned.add(key); this.o.onLimit?.(s, month); }
    }
    await this.save();
  }

  /** totals of a month (default: this one) */
  totals(month = monthOf((this.o.now ?? (() => new Date()))())): UsageTotals {
    return JSON.parse(JSON.stringify(this.months[month] ?? {})) as UsageTotals;
  }

  status(month = monthOf((this.o.now ?? (() => new Date()))())): LimitStatus[] {
    const near = this.o.nearAt ?? 0.8;
    return (this.o.limits ?? []).map((l) => {
      const used = this.months[month]?.[l.vendor]?.[l.unit] ?? 0;
      const pct = l.max > 0 ? used / l.max : 1;
      return { ...l, used, pct: Math.round(pct * 1000) / 10, state: pct >= 1 ? 'over' : pct >= near ? 'near' : 'ok' } as LimitStatus;
    });
  }

  private save(): Promise<void> {
    const f = this.o.file;
    if (!f) return Promise.resolve();
    // writes are queued so two calls ending together cannot interleave; the file is replaced whole
    this.queue = this.queue.then(async () => {
      await mkdir(dirname(f), { recursive: true });
      await writeFile(f + '.tmp', JSON.stringify({ months: this.months }, null, 1));
      await rename(f + '.tmp', f);
    }).catch(() => undefined);
    return this.queue as Promise<void>;
  }
}

/* ---------- how high should a monthly limit be ---------- */

export interface RehearsalPlan {
  /** run-throughs before the meeting (the plan is 20) */
  rehearsals: number;
  callsPerRun: number;
  /** longest call, in minutes */
  minutesPerCall: number;
  /** extra runs for retries, trick-question suites and the meeting itself */
  spareRuns: number;
  /** headroom over the estimate; 2 means the limit is twice what the plan needs */
  margin: number;
  /** characters the voice bills per call when nothing is cached (the worst case) */
  charsPerCall: number;
  /** speech seconds sent per call, as a share of its length */
  speechShare: number;
  modelCallsPerCall: number;
}

export const DEFAULT_PLAN: RehearsalPlan = { rehearsals: 20, callsPerRun: 4, minutesPerCall: 4, spareRuns: 15, margin: 2, charsPerCall: 1500, speechShare: 0.5, modelCallsPerCall: 6 };

/** the monthly figure a vendor limit must be at least, so rehearsals and the meeting are not cut off */
export function suggestedLimits(p: Partial<RehearsalPlan> = {}): { carrierMinutes: number; sttMinutes: number; voiceChars: number; modelCalls: number; calls: number } {
  const x = { ...DEFAULT_PLAN, ...p };
  const calls = (x.rehearsals + x.spareRuns) * x.callsPerRun;
  const up = (n: number) => Math.ceil(n * x.margin);
  return {
    calls,
    carrierMinutes: up(calls * x.minutesPerCall),
    sttMinutes: up(calls * x.minutesPerCall * x.speechShare),
    voiceChars: up(calls * x.charsPerCall),
    modelCalls: up(calls * x.modelCallsPerCall),
  };
}
