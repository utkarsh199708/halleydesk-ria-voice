/* The agents a new installation starts with, so the Agents screen is not empty and shows both modes:
   "Motor renewals" (the approved renewal script, published and live, the default for renewal calls) and
   "Customer support" (a prompted agent, a draft for the broker to read and adapt before publishing).
   The demo also gets one API connection to the server's own sample endpoint, used by the support agent as a tool.
   Nothing is added when any agent exists already. */
import type { Store } from '../kernel.js';
import { BASE_LANG, hasPack } from '../langs/index.js';
import { istIso } from '../time.js';
import type { Rules } from '../types.js';
import { defaultAgentConfig } from './config.js';
import { versionId } from './resolve.js';
import { agentConfigSchema, type AgentConfig, type AgentDoc, type AgentVersionDoc, type ConnectionDoc } from './types.js';

/** the server's own sample endpoint (demo mode only). The real port is not known when the data is made, so the
    request runner treats host localhost with a path under /api/sample/ as the server itself. */
export const SAMPLE_CONNECTION_URL = 'http://localhost/api/sample/policy-lookup';

/* the AI disclosure first, then the recording notice, then who Ria is speaking to: no personal detail (not even the
   customer's name) before the recording notice, as on the approved script */
export const SUPPORT_OPENING = 'Hello, this is {{agent_name}}, an AI assistant from {{company}}. This call may be recorded. Am I speaking with {{customer_name}}?';

export const SUPPORT_PROMPT = `You are {{agent_name}}, an AI assistant on the customer support line of {{company}}, an insurance broker for motor insurance in India. You are speaking on the phone with {{customer_name}}. Their policy number is {{policy_no}}, the insurer is {{insurer}} and the vehicle registration is {{vehicle_no}}.

What you help with:
- The status of their motor policy: whether it is active, when it ends, the renewal premium and whether a renewal payment has been received. Use the policy lookup tool to check; never guess a date or an amount.
- Telling the insurer about a claim (claim intimation): say that the claim must be reported to {{insurer}} as soon as possible, ask briefly what happened and when, and tell them which documents are usually needed (the policy copy, the registration certificate, the driving licence, photos of the damage, and a police report (FIR) for theft or third-party injury). Say that the insurer decides on the claim after a survey.
- Requests for documents: a copy of the policy, the premium receipt, or the no-claim bonus letter. Say that the team will send it on WhatsApp or by email after the call.

How you speak:
- Short spoken sentences, one idea at a time. Ask one question at a time and wait for the answer.
- Speak in the language the customer uses, if it is one of this agent's languages.
- Before giving any policy detail, confirm you are speaking with {{customer_name}}.
- Read numbers clearly. Say amounts in rupees.

What you never do:
- Never ask for or accept card numbers, OTPs, PINs, passwords or bank details. If the customer starts to give them, stop them politely and say the team never needs them on a call.
- Never promise that a claim will be approved, how much it will pay, or how long it will take. Only the insurer decides.
- Never offer a discount or change a premium.
- Never make up an answer. If you do not know, or the tool does not say, tell the customer a person from the team will help.

Handing over to a person:
- If the customer asks for a person, wants to complain, is upset, or you are unsure what to do, hand the call over to the team straight away.
- If the customer says they do not want calls, say you will note it, and end the call politely.`;

export const SUPPORT_CLOSING = 'Thank you for calling {{company}}. Have a good day.';

/** the speech settings the server runs with today, so the sample renewals agent changes nothing on an upgrade */
export interface SampleVoice { tts?: { model: string; speaker: string; pace: number }; sttModel?: string }

function motorRenewals(rules: Rules, sv: SampleVoice = {}): AgentConfig {
  const langs = rules.languages.enabled.map(l => String(l).toLowerCase()).filter(hasPack);
  const d = defaultAgentConfig('renewals', 'scripted', 'Motor renewals', { langs, defaultLang: String(rules.languages.default || BASE_LANG).toLowerCase() });
  return agentConfigSchema.parse({
    ...d,
    overview: { ...d.overview, description: 'Calls customers whose motor policy is about to end, with the approved renewal script.', isDefault: true, tags: ['renewals'] },
    voice: {
      ...d.voice,
      stt: { provider: 'sarvam', model: sv.sttModel || 'saaras:v3', mode: 'transcribe', keyTerms: [] },
      tts: { provider: 'sarvam', model: sv.tts?.model || 'bulbul:v3', speaker: sv.tts?.speaker || 'ishita', pace: sv.tts?.pace ?? 1 },
    },
  });
}

function customerSupport(connectionId: string | null): AgentConfig {
  const d = defaultAgentConfig('support', 'prompted', 'Customer support', { langs: [BASE_LANG] });
  return agentConfigSchema.parse({
    ...d,
    overview: { ...d.overview, description: 'Answers questions about a policy, guides a customer who wants to report a claim, and takes document requests. Hands over to a person when asked or unsure.', tags: ['support'] },
    script: { ...d.script, opening: SUPPORT_OPENING, prompt: SUPPORT_PROMPT, closing: SUPPORT_CLOSING, feedbackQuestion: '' },
    tools: { connectionIds: connectionId ? [connectionId] : [], allowTransfer: true },
    transfer: {
      ...d.transfer, enabled: true, kind: 'cold', to: 'team', number: '',
      beforeLine: 'I will connect you to a person from our team now. Please stay on the line.',
      noAnswerLine: 'Nobody from the team is free right now. Someone will call you back today.',
      fallback: 'callback',
    },
    afterCall: {
      fields: [
        { key: 'reason', label: 'Why they called', type: 'choice', group: 'said', choices: ['Policy status', 'Claim', 'Documents', 'Something else'], description: 'The main reason for the call.' },
        { key: 'document', label: 'Document asked for', type: 'text', group: 'said', description: 'The document the customer asked for, if any.' },
        { key: 'resolved', label: 'Answered on the call', type: 'yesno', group: 'assessment', description: 'Whether the question was answered without a person.' },
      ],
      sendToConnectionId: '',
    },
  });
}

export interface SampleSet { agents: AgentDoc[]; versions: AgentVersionDoc[]; connections: ConnectionDoc[] }

/**
 * Add the sample agents (and in demo mode the sample connection) when no agent exists yet. Returns what was added,
 * or null when there were agents already. Ids come from the store's counters, as the commands make them.
 */
export async function sampleAgents(store: Store, rules: Rules, now: Date, o: { demo: boolean; by?: string; voice?: SampleVoice }): Promise<SampleSet | null> {
  if ((await store.list('agent', { limit: 1 })).length) return null;
  const at = istIso(now);
  const by = o.by ?? 'Automatic';
  const out: SampleSet = { agents: [], versions: [], connections: [] };
  let connectionId: string | null = null;
  if (o.demo) {
    connectionId = 'cn-' + (await store.nextId('connection'));
    const c: ConnectionDoc = {
      id: connectionId, name: 'Policy lookup (sample)', kind: 'http',
      description: 'Looks up a customer\'s motor policy by its policy number: whether it is active, the insurer, when it ends, the renewal premium, whether the renewal is paid and any open claim. Use it whenever the customer asks about their policy. Sample data, demo only.',
      method: 'GET', url: SAMPLE_CONNECTION_URL, headers: {}, auth: { type: 'none', headerName: '' }, timeoutMs: 3000,
      params: [{ key: 'policy_no', type: 'string', required: true, description: 'The policy number, for example HD-MOT-2026-00102.' }],
      model: '', secretSealed: null, createdAt: at, createdBy: by, updatedAt: at, lastTest: null,
    };
    await store.put('connection', c.id, c);
    out.connections.push(c);
  }

  const renewals = motorRenewals(rules, o.voice);
  const rid = 'ag-' + (await store.nextId('agent'));
  const r: AgentDoc = { id: rid, status: 'active', draft: renewals, draftRev: 1, draftEditedAt: at, draftEditedBy: by, liveVersion: 1, lastVersion: 1, createdAt: at, createdBy: by };
  const rv: AgentVersionDoc = { id: versionId(rid, 1), agentId: rid, version: 1, config: structuredClone(renewals), publishedAt: at, publishedBy: by, note: 'The approved renewal script, as the product came.' };
  await store.put('agent', rid, r);
  await store.put('agentVersion', rv.id, rv);
  out.agents.push(r); out.versions.push(rv);

  const sid = 'ag-' + (await store.nextId('agent'));
  const s: AgentDoc = { id: sid, status: 'active', draft: customerSupport(connectionId), draftRev: 1, draftEditedAt: at, draftEditedBy: by, liveVersion: null, lastVersion: 0, createdAt: at, createdBy: by };
  await store.put('agent', sid, s);
  out.agents.push(s);
  return out;
}
