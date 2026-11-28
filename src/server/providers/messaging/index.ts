/* The two messaging channels as configured. Demo mode writes to the log whatever is set. */
import type { AppConfig, MessagingProvider } from '../../contracts.js';
import type { FetchFn } from '../http.js';
import { logMessaging, type LogSink } from './log.js';
import { metaWhatsApp } from './meta-whatsapp.js';
import { httpSms, loadSmsSettings, type SmsSettings } from './sms-http.js';

export interface Messaging { whatsapp: MessagingProvider; sms: MessagingProvider; smsSettingsFile: string | null; smsSettings: SmsSettings | null }

export function buildMessaging(config: AppConfig, log: LogSink, o: { fetch?: FetchFn } = {}): Messaging {
  const demo = config.demo;
  const whatsapp = !demo && config.messaging.whatsapp === 'meta' && config.messaging.meta
    ? metaWhatsApp({ token: config.messaging.meta.token, phoneNumberId: config.messaging.meta.phoneNumberId, ...(o.fetch ? { fetch: o.fetch } : {}) })
    : logMessaging('whatsapp', log);
  let sms: MessagingProvider = logMessaging('sms', log);
  let smsSettings: SmsSettings | null = null;
  let smsSettingsFile: string | null = null;
  if (!demo && config.messaging.sms === 'http' && config.messaging.smsHttp) {
    const loaded = loadSmsSettings(config.dataDir);
    smsSettings = loaded.settings; smsSettingsFile = loaded.file;
    const h = config.messaging.smsHttp;
    sms = httpSms({ url: h.url, apiKey: h.apiKey, senderId: h.senderId, entityId: h.entityId, settings: loaded.settings, ...(o.fetch ? { fetch: o.fetch } : {}) });
  }
  return { whatsapp, sms, smsSettings, smsSettingsFile };
}

export { logMessaging } from './log.js';
export { metaWhatsApp } from './meta-whatsapp.js';
export { httpSms, loadSmsSettings, smsSettingsSchema } from './sms-http.js';
export type { SmsSettings } from './sms-http.js';
export { templateList, templatesMarkdown, WHATSAPP_TEMPLATE_NAMES, whatsappLanguage, variablesInOrder } from './templates.js';
