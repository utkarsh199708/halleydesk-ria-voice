/* SMS through a generic HTTPS gateway. Indian gateways all need the same facts (the number,
   the text, the sender id, the DLT principal entity id and the DLT content template id) but
   name them differently, so the field names are settings.

   Request sent (JSON, POST to SMS_HTTP_URL), with the default field names:
     { "to": "919876543210", "text": "...", "sender": "<SMS_SENDER_ID>",
       "dlt_entity_id": "<SMS_DLT_ENTITY_ID>", "dlt_template_id": "<template id>" }
   and the header  Authorization: Bearer <SMS_HTTP_API_KEY>.
   The gateway's message id is read from the reply at `idPath` (default "message_id"). */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { NotConfiguredError } from '../../../voice/contracts.js';
import { getPack, hasPack, MESSAGE_NAMES } from '../../../core/langs/index.js';
import type { MessagingProvider, OutboundMessage } from '../../contracts.js';
import { defaultFetch, errorWords, ProviderError, request, retryableStatus, type FetchFn } from '../http.js';
import { isMessageKey } from './templates.js';

export const smsSettingsSchema = z.object({
  fields: z.object({
    to: z.string().min(1).default('to'),
    text: z.string().min(1).default('text'),
    sender: z.string().min(1).default('sender'),
    entityId: z.string().min(1).default('dlt_entity_id'),
    templateId: z.string().min(1).default('dlt_template_id'),
    /** set when the gateway wants a flag for text in Indian scripts, e.g. "unicode" */
    unicode: z.string().min(1).optional(),
  }).default({}),
  /** how the number is written: 919876543210, +919876543210 or 9876543210 */
  numberFormat: z.enum(['digits', 'e164', 'national']).default('digits'),
  authHeader: z.string().min(1).default('authorization'),
  /** put before the key in the header; '' sends the key alone */
  authScheme: z.string().default('Bearer'),
  /** where the message id is in the reply, as a dotted path */
  idPath: z.string().min(1).default('message_id'),
  /** DLT content template ids, by "<template>:<language>" or by "<template>" for every language */
  templates: z.record(z.string().regex(/^\d{6,30}$/, 'a DLT template id is digits only')).default({}),
}).strict();
export type SmsSettings = z.infer<typeof smsSettingsSchema>;

/** <DATA_DIR>/sms-gateway.json, when it exists; the defaults otherwise */
export function loadSmsSettings(dataDir: string): { settings: SmsSettings; file: string | null } {
  const file = join(dataDir, 'sms-gateway.json');
  if (dataDir === ':memory:' || !existsSync(file)) return { settings: smsSettingsSchema.parse({}), file: null };
  let raw: unknown;
  try { raw = JSON.parse(readFileSync(file, 'utf8')); } catch { throw new Error(file + ' is not valid JSON'); }
  const r = smsSettingsSchema.safeParse(raw);
  if (!r.success) throw new Error(file + ': ' + r.error.issues.map((i) => i.path.join('.') + ' ' + i.message).join('; '));
  return { settings: r.data, file };
}

export interface HttpSmsOptions {
  url: string;
  apiKey: string;
  senderId: string;
  entityId?: string;
  settings: SmsSettings;
  fetch?: FetchFn;
  timeoutMs?: number;
}

function pick(json: unknown, path: string): unknown {
  let v: unknown = json;
  for (const k of path.split('.')) {
    if (v === null || typeof v !== 'object') return undefined;
    v = Array.isArray(v) && /^\d+$/.test(k) ? v[Number(k)] : (v as Record<string, unknown>)[k];
  }
  return v;
}

function number(e164: string, f: SmsSettings['numberFormat']): string {
  const digits = e164.replace(/[^\d]/g, '');
  if (f === 'e164') return '+' + digits;
  if (f === 'national') return digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;
  return digits;
}

export function httpSms(o: HttpSmsOptions): MessagingProvider {
  const fetchFn = o.fetch ?? defaultFetch;
  const s = o.settings;
  return {
    name: 'http',
    channel: 'sms',
    async send(m: OutboundMessage) {
      if (!o.url || !o.apiKey || !o.senderId) throw new NotConfiguredError('SMS (SMS_HTTP_URL, SMS_HTTP_API_KEY and SMS_SENDER_ID)');
      if (!o.entityId) throw new NotConfiguredError('The DLT principal entity id for SMS (SMS_DLT_ENTITY_ID)');
      if (!isMessageKey(m.template)) throw new ProviderError('SMS', 'there is no template for "' + m.template + '"', false);
      const templateId = s.templates[m.template + ':' + m.lang] ?? s.templates[m.template];
      if (!templateId) {
        const lang = hasPack(m.lang) ? getPack(m.lang).meta.name : m.lang;
        throw new NotConfiguredError('The DLT template id for the SMS "' + MESSAGE_NAMES[m.template] + '" in ' + lang + ' (templates."' + m.template + ':' + m.lang + '" in sms-gateway.json)');
      }
      const body: Record<string, string> = {
        [s.fields.to]: number(m.to, s.numberFormat),
        [s.fields.text]: m.text,
        [s.fields.sender]: o.senderId,
        [s.fields.entityId]: o.entityId,
        [s.fields.templateId]: templateId,
      };
      // eslint-disable-next-line no-control-regex
      if (s.fields.unicode && /[^\u0000-\u007f]/.test(m.text)) body[s.fields.unicode] = '1';
      const res = await request('SMS gateway', fetchFn, o.url, {
        method: 'POST',
        headers: { [s.authHeader]: s.authScheme ? s.authScheme + ' ' + o.apiKey : o.apiKey, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }, o.timeoutMs);
      if (res.status < 200 || res.status >= 300) {
        throw new ProviderError('SMS gateway', 'the message was refused with status ' + res.status + ': ' + errorWords(res.json, res.text), retryableStatus(res.status), res.status);
      }
      const id = pick(res.json, s.idPath);
      return { providerId: typeof id === 'string' || typeof id === 'number' ? String(id) : 'sms-accepted-without-id' };
    },
  };
}
