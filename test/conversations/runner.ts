/* Runs a conversation scenario through the real call session: the loopback carrier with a virtual clock, the
   offline browser speech-to-text path (the customer's words as the browser's recogniser writes them, one result
   per utterance), the rules understanding (no model) and the real script engine with its language packs. The same
   path as a browser demo call, without a browser, a network or real time.

   Then checks the call against the scenario's expectation and against the rules every call must keep. Returns
   the list of failures (empty: the call was good) and a readable transcript. Used by conversations.test.ts and by
   tools/conversations-report.mjs. */
import type { CallReport, LangCode } from '../../src/core/kernel.js';
import { createDialogue } from '../../src/core/script/index.js';
import { LINES } from '../../src/core/langs/pack.js';
import { hindiSamplePolicies, samplePolicies } from '../../src/core/sample/index.js';
import { buildSlots, istMoment } from '../../src/core/time.js';
import { defaultRules, type DialogueInput, type Policy, type TranscriptItem } from '../../src/core/types.js';
import { PHONE_AUDIO } from '../../src/voice/contracts.js';
import type { HeardMessage, HeardTextBus } from '../../src/voice/livekit/contracts.js';
import { createNlu } from '../../src/voice/nlu/index.js';
import { BrowserHeardStt } from '../../src/voice/offline/stt.js';
import { loopbackRig } from '../../src/voice/sim/harness.js';
import { speechClip, type LoopbackStep } from '../../src/voice/telephony/loopback.js';
import type { CustomerTurn, Scenario } from './types.js';

/** Monday 23 November 2026, 11:00 AM India time: inside calling hours, slots today, tomorrow and the day after */
export const NOW = istMoment('2026-11-23', 11 * 60);
const RULES = defaultRules();
const POLICIES: Policy[] = [...samplePolicies(NOW), ...hindiSamplePolicies(NOW)];
export const ALL_LANGS: LangCode[] = ['en', 'hi', 'hg', 'ta'];

/** one recognised result per utterance, in order; counts what was taken */
class ReplyBus implements HeardTextBus {
  taken = 0;
  constructor(private replies: string[]) {}
  publish(): void { /* the replies are given up front */ }
  async next(_callId: string, timeoutMs: number): Promise<HeardMessage | null> {
    if (timeoutMs <= 0) return null;
    const text = this.replies.shift();
    if (text === undefined) return null;
    this.taken++;
    return { text, source: 'speech' };
  }
  clear(): void { this.replies = []; }
}

export interface RunResult {
  scenario: Scenario;
  pass: boolean;
  failures: string[];
  transcript: string;
  outcome: string | null;
  /** customer answers the call never got to */
  unused: number;
  ms: number;
}

const SPEECH_MS = 900;

function stepsOf(turns: CustomerTurn[]): { steps: LoopbackStep[]; replies: string[] } {
  const steps: LoopbackStep[] = [];
  const replies: string[] = [];
  for (const t of turns) {
    if (typeof t === 'string') { steps.push({ say: SPEECH_MS }); replies.push(t); continue; }
    if ('silence' in t) { steps.push({ silence: true }); continue; }
    if ('hangup' in t) { steps.push({ hangup: true, afterMs: 300 }); continue; }
    if ('noise' in t) {
      if (t.then === undefined) { steps.push({ say: 500 }); replies.push(t.noise); continue; }
      /* a sound, a pause long enough to end the utterance, then the answer: two utterances in one turn */
      steps.push({ say: Buffer.concat([speechClip(500, PHONE_AUDIO), speechClip(1500, PHONE_AUDIO, 0), speechClip(SPEECH_MS, PHONE_AUDIO)]) });
      replies.push(t.noise, t.then);
      continue;
    }
    steps.push(t.during ? { sayDuring: SPEECH_MS, afterMs: 700 } : { say: SPEECH_MS });
    replies.push(t.say);
  }
  return { steps, replies };
}

/** the turns that carry words the customer means as an answer, with the intent each must be understood as */
function answerTurns(turns: CustomerTurn[]): Array<{ text: string; as?: string | null }> {
  const out: Array<{ text: string; as?: string | null }> = [];
  for (const t of turns) {
    if (typeof t === 'string') out.push({ text: t });
    else if ('say' in t) out.push(t.as === undefined ? { text: t.say } : { text: t.say, as: t.as });
    else if ('noise' in t && t.then !== undefined) out.push(t.as === undefined ? { text: t.then } : { text: t.then, as: t.as });
  }
  return out;
}

const lc = (s: string): string => s.toLowerCase();
const lineInfo = (key: string): { personal: boolean; detail: boolean } | undefined => {
  const k = key === 'offer2' ? 'offer2Premium' : key;
  return (LINES as Record<string, { personal: boolean; detail: boolean }>)[k];
};

export function formatTranscript(items: TranscriptItem[]): string {
  const out: string[] = [];
  for (const t of items) {
    if (t.t === 'note') { out.push('      (' + t.text + ')'); continue; }
    if (t.who === 'agent') out.push('  Ria [' + t.key + '@' + t.lang + ']: ' + t.text);
    else out.push('  Customer: ' + t.text + '  -> ' + (t.intent ?? 'NOT UNDERSTOOD'));
  }
  return out.join('\n');
}

export async function runScenario(s: Scenario): Promise<RunResult> {
  const t0 = performance.now();
  const failures: string[] = [];
  const policy = POLICIES.find((p) => p.no === s.policy);
  if (!policy) throw new Error('Scenario ' + s.id + ': no sample policy ' + s.policy);
  const input: DialogueInput = {
    policy, rules: RULES, lang: s.lang, now: NOW, attempt: 1, reason: s.reason ?? 'first', slots: buildSlots(NOW, RULES),
    handoverTo: 'Kowsalya Ravi', langs: s.langs ?? ALL_LANGS, checks: { dnc: true, window: true },
  };
  const { steps, replies } = stepsOf(s.turns);
  const bus = new ReplyBus([...replies]);
  const rig = loopbackRig({
    script: { steps },
    createDialogue: () => createDialogue(input),
    runtime: { stt: new BrowserHeardStt(bus, { waitMs: 500 }), nlu: createNlu({ clock: () => NOW }) },
  });
  const callId = 'CONV-' + s.id;
  await rig.runtime.start({ callId, policyNo: policy.no, to: '+919876543210', input });
  await rig.clock.run(() => rig.reports.some((r) => r.callId === callId));
  const r = rig.reports.find((x) => x.callId === callId) as CallReport | undefined;
  if (!r) {
    return { scenario: s, pass: false, failures: ['the call never finished'], transcript: '', outcome: null, unused: replies.length, ms: performance.now() - t0 };
  }
  const items = r.transcript.filter((t) => t.t === 'line');
  const agent = items.filter((t) => t.who === 'agent');
  const cust = items.filter((t) => t.who === 'cust');
  const res = r.result;
  const e = s.expect;

  /* ---------- the scenario's expectation ---------- */
  if (r.failure) failures.push('the call failed: ' + r.failure);
  if (!res) failures.push('no call result');
  const outcomes = Array.isArray(e.outcome) ? e.outcome : [e.outcome];
  if (res && !outcomes.includes(res.outcome)) failures.push('outcome ' + res.outcome + ', expected ' + outcomes.join(' or '));
  if (res && e.channel !== undefined && res.channel !== e.channel) failures.push('payment link channel ' + res.channel + ', expected ' + e.channel);
  const wantHandover = e.handover !== undefined ? e.handover : outcomes.includes('transferred_to_human') ? undefined : null;
  if (res && wantHandover !== undefined && res.handover !== wantHandover) failures.push('handover ' + res.handover + ', expected ' + wantHandover);
  if (res && e.doNotCall !== undefined && res.doNotCall !== e.doNotCall) failures.push('do not call ' + res.doNotCall + ', expected ' + e.doNotCall);
  const keys = agent.map((t) => lc(t.key ?? ''));
  let from = 0;
  for (const k of e.say ?? []) {
    const i = keys.indexOf(lc(k), from);
    if (i < 0) failures.push('Ria never said "' + k + '"' + (keys.includes(lc(k)) ? ' in the expected order' : ''));
    else from = i + 1;
  }
  for (const group of e.sayAny ?? []) {
    if (!group.some((k) => keys.includes(lc(k)))) failures.push('Ria said none of "' + group.join('", "') + '"');
  }
  for (const k of e.notSay ?? []) if (keys.includes(lc(k))) failures.push('Ria said "' + k + '", which she must not here');
  const last = agent.at(-1);
  const endLangs = e.endLang === undefined ? [] : Array.isArray(e.endLang) ? e.endLang : [e.endLang];
  if (endLangs.length && !endLangs.includes(last?.lang ?? '')) failures.push('last line in ' + last?.lang + ', expected ' + endLangs.join(' or '));
  if (e.langs && res && res.langsUsed.join(',') !== e.langs.join(',')) failures.push('languages used ' + res.langsUsed.join(',') + ', expected ' + e.langs.join(','));
  const intents = cust.map((t) => t.intent ?? null);
  let hf = 0;
  for (const want of e.heard ?? []) {
    const i = intents.indexOf(want, hf);
    if (i < 0) failures.push('no answer understood as "' + want + '"');
    else hf = i + 1;
  }
  answerTurns(s.turns).forEach((a, i) => {
    if (a.as === undefined) return;
    const got = cust[i];
    if (!got) { failures.push('"' + a.text + '" was never heard as an answer'); return; }
    const gotId = got.intent ?? null;
    if (gotId !== a.as) failures.push('"' + a.text + '" understood as ' + (gotId ?? 'nothing') + ', expected ' + (a.as ?? 'nothing'));
  });

  /* ---------- the rules every call keeps ---------- */
  if (agent.length && agent[0].key !== 'open1' && agent[0].key !== 'voicemail') failures.push('rule: the first line was "' + agent[0].key + '", not the AI disclosure (open1)');
  let rec = false;
  let identity = false;
  for (const t of items) {
    if (t.who === 'cust' && t.intent === 'me') identity = true;
    if (t.who !== 'agent') continue;
    if (t.key === 'open2') rec = true;
    const info = lineInfo(t.key ?? '');
    if (info?.personal && !rec && t.key !== 'open2') failures.push('rule: personal line "' + t.key + '" before the recording notice');
    if (info?.detail && !identity) failures.push('rule: policy detail "' + t.key + '" before the customer confirmed who they are');
  }
  for (const b of r.flags?.breaches ?? []) failures.push('rule (script engine): ' + b);
  for (let i = 1; i < agent.length; i++) {
    if (agent[i].text === agent[i - 1].text) failures.push('rule: the same sentence twice in a row: "' + agent[i].key + '" ("' + agent[i].text + '")');
  }
  if (res?.handover === 'asked' && !cust.some((t) => t.intent === 'human')) failures.push('rule: handed over as asked, but no answer asked for a person');
  if (res?.handover === 'unclear') {
    const before = cust.slice(-3);
    if (before.length < 3 || before.some((t) => t.intent)) failures.push('rule: handed over as "not understood" without three misses in a row');
  }
  for (const t of agent) {
    if (/\b(tell|give|share|read)( me)? (your|the) (card|otp|cvv|pin|password)/i.test(t.text)) failures.push('rule: a line asks for payment secrets: "' + t.key + '"');
  }
  const dncAt = items.findIndex((t) => t.who === 'cust' && t.intent === 'dnc');
  if (dncAt >= 0 && items.slice(dncAt + 1).filter((t) => t.who === 'agent').length > 1) failures.push('rule: Ria went on talking after a do-not-call request');

  const transcript = formatTranscript(r.transcript);
  return {
    scenario: s, pass: failures.length === 0, failures, transcript,
    outcome: res?.outcome ?? null, unused: replies.length - bus.taken, ms: Math.round(performance.now() - t0),
  };
}
