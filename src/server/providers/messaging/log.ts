/* The "not connected" messaging provider: the message goes to the server log, with the number
   masked, and nothing is sent. The default, and what demo mode always uses. */
import { randomUUID } from 'node:crypto';
import type { MessagingProvider, OutboundMessage } from '../../contracts.js';
import { maskPhoneNumbers } from '../../vault.js';

export interface LogSink { info(o: object, m?: string): void }

export function logMessaging(channel: 'whatsapp' | 'sms', log: LogSink): MessagingProvider {
  return {
    name: 'log',
    channel,
    async send(m: OutboundMessage) {
      const providerId = 'log-' + randomUUID();
      log.info({
        channel, policyNo: m.policyNo, template: m.template, lang: m.lang,
        to: m.to ? maskPhoneNumbers(m.to) : 'no number stored', text: maskPhoneNumbers(m.text), providerId,
      }, (channel === 'whatsapp' ? 'WhatsApp' : 'SMS') + ' is not connected: the message was written to the log and not sent');
      return { providerId };
    },
  };
}
