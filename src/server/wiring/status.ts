/* What is configured and what is missing, one plain line per part, for /readyz and the
   start-up log. "Not connected" is said once, plainly. */
import { istIso } from '../../core/time.js';
import { looksLike1600, type CheckItem } from '../../voice/index.js';
import type { AppConfig, PaymentProvider } from '../contracts.js';
import type { Messaging } from '../providers/messaging/index.js';
import { DEMO_LINK_BASE } from '../providers/payments/index.js';
import type { LoopState } from '../scheduler/loop.js';
import { browserCallsOnly } from '../scheduler/effects.js';

export interface StatusPart { part: string; ok: boolean; detail: string }

const host = (u: string | undefined): string => { try { return u ? new URL(u).host : ''; } catch { return ''; } };
const tail = (s: string): string => (s.length > 4 ? '…' + s.slice(-4) : s);

export function staticStatus(config: AppConfig, voiceChecks: CheckItem[], messaging: Messaging, payments: PaymentProvider): StatusPart[] {
  const out: StatusPart[] = [];
  const v = config.voice;
  const demo = config.demo;

  /* voice, carrier, caller id */
  const browser = browserCallsOnly(config);
  if ((demo && !browser) || v.mode === 'simulated') {
    out.push({ part: 'Voice and carrier', ok: true, detail: (demo ? 'Demo mode: c' : 'C') + 'alls are simulated; nobody is dialled.' + (demo ? '' : ' Set VOICE_MODE=native and a carrier to place real calls.') });
    if (v.callerId && !looksLike1600(v.callerId)) out.push({ part: 'Caller id', ok: false, detail: 'Set, but not a 1600-series number. Service and transactional calls by insurance intermediaries must come from one (TRAI, from 15 February 2026). Not used while calls are simulated.' });
    else out.push({ part: 'Caller id', ok: true, detail: v.callerId ? 'A 1600-series number is set (not used while calls are simulated).' : 'Not used while calls are simulated.' });
  } else {
    out.push(...voiceChecks.map((c) => ({ part: c.part === 'Carrier' ? 'Voice and carrier' : c.part, ok: c.ok, detail: c.detail })));
  }
  out.push(v.sarvamApiKey && v.speech !== 'offline'
    ? { part: 'Speech provider key', ok: true, detail: 'Set (Sarvam).' }
    : v.mode === 'native' && v.speech === 'offline'
      ? { part: 'Speech provider key', ok: true, detail: 'Not used: speech is offline (SPEECH=offline). Set SARVAM_API_KEY and remove SPEECH=offline for real speech.' }
    : { part: 'Speech provider key', ok: !(v.mode === 'native' && !demo), detail: 'Not set. Needed for real calls (SARVAM_API_KEY).' });
  out.push(v.llm
    ? { part: 'Understanding model', ok: true, detail: v.llm.model + ' at ' + host(v.llm.baseUrl) + ', asked only when the rules cannot decide.' }
    : v.sarvamApiKey
      ? { part: 'Understanding model', ok: true, detail: 'Sarvam\'s chat model, asked only when the rules cannot decide.' }
      : { part: 'Understanding model', ok: true, detail: 'Not connected: answers are understood by the rules only.' });

  /* messages */
  const wa = messaging.whatsapp.name;
  out.push(demo
    ? { part: 'WhatsApp', ok: true, detail: 'Demo mode: messages are written to the server log, never sent.' }
    : wa === 'meta'
      ? { part: 'WhatsApp', ok: true, detail: 'Meta WhatsApp Cloud API, phone number id ' + tail(config.messaging.meta?.phoneNumberId ?? '') + '. Templates must be approved by Meta (docs/whatsapp-templates.md). Replies arrive at ' + config.publicUrl + '/hooks/whatsapp.' }
      : { part: 'WhatsApp', ok: false, detail: 'Not connected: messages are written to the server log only.' });
  const smsHttp = config.messaging.smsHttp;
  if (demo) out.push({ part: 'SMS', ok: true, detail: 'Demo mode: messages are written to the server log, never sent.' });
  else if (messaging.sms.name === 'http') {
    const n = Object.keys(messaging.smsSettings?.templates ?? {}).length;
    const missing = !smsHttp?.entityId;
    out.push({ part: 'SMS', ok: !missing && n > 0, detail: 'HTTP gateway at ' + host(smsHttp?.url) + '. ' + (missing ? 'The DLT principal entity id (SMS_DLT_ENTITY_ID) is missing. ' : '') +
      (n ? n + ' DLT template ids in ' + (messaging.smsSettingsFile ?? 'sms-gateway.json') + '.' : 'No DLT template ids are set (sms-gateway.json in DATA_DIR): SMS cannot be sent.') });
  } else out.push({ part: 'SMS', ok: false, detail: 'Not connected: messages are written to the server log only.' });

  /* payment links */
  if (payments.name === 'razorpay') out.push({ part: 'Payment links', ok: true, detail: 'Razorpay Payment Links. Payments are confirmed by the webhook at ' + config.publicUrl + '/hooks/razorpay.' });
  else if (demo && !config.payments.linkBase) out.push({ part: 'Payment links', ok: true, detail: 'Demo mode: link addresses start ' + DEMO_LINK_BASE + ', which reaches nobody.' });
  else if (config.payments.linkBase) out.push({ part: 'Payment links', ok: true, detail: 'Manual: links go to ' + host(config.payments.linkBase) + '. Payments are recorded by your staff or confirmed by the insurer\'s confirmations file.' });
  else out.push({ part: 'Payment links', ok: false, detail: 'Not configured: set PAYMENT_LINK_BASE (manual) or Razorpay. Payment link messages cannot be sent until then.' });
  return out;
}

export function dynamicStatus(state: LoopState): StatusPart[] {
  const out: StatusPart[] = [state.languages
    ? { part: 'Languages', ok: state.languages.ok, detail: state.languages.detail }
    : { part: 'Languages', ok: true, detail: 'Checked at the first pass of the scheduler.' }];
  if (state.languages?.approval) out.push({ part: 'Script approval', ...state.languages.approval });
  if (state.callingPaused) out.push({ part: 'Calling', ok: false, detail: state.callingPaused });
  const when = state.lastPassAt ? istIso(state.lastPassAt) : 'not yet';
  if (!state.running && !state.lastPassAt) {
    out.push({ part: 'Scheduler', ok: true, detail: 'Starts when the server starts listening.' });
    return out;
  }
  out.push({
    part: 'Scheduler',
    ok: state.running && state.dbOk !== false,
    detail: (state.running ? 'Running' : 'Stopped') + '; last pass ' + when + (state.waiting !== null ? '; ' + state.waiting + ' jobs waiting' : '') +
      (state.dbOk === false ? '. The last pass failed: ' + (state.lastError ?? 'the database could not be reached') : '') + '.',
  });
  return out;
}
