/* WhatsApp through Meta's WhatsApp Cloud API: template messages only (a business may start a
   conversation only with an approved template). The template is the one registered under
   WHATSAPP_TEMPLATE_NAMES in the message's language, with the variables sent as positional
   body parameters in the order they appear in that language's wording.

   POST https://graph.facebook.com/<version>/<phone number id>/messages, Bearer token. */
import { NotConfiguredError } from '../../../voice/contracts.js';
import { getPack, hasPack } from '../../../core/langs/index.js';
import type { MessagingProvider, OutboundMessage } from '../../contracts.js';
import { defaultFetch, errorWords, ProviderError, request, retryableStatus, type FetchFn } from '../http.js';
import { cleanParameter, isMessageKey, variablesInOrder, WHATSAPP_TEMPLATE_NAMES, whatsappLanguage } from './templates.js';

export interface MetaWhatsAppOptions {
  token: string;
  phoneNumberId: string;
  /** Graph API version; v23.0 is the version Meta's template pages use (November 2026) */
  graphVersion?: string;
  fetch?: FetchFn;
  timeoutMs?: number;
}

export function metaWhatsApp(o: MetaWhatsAppOptions): MessagingProvider {
  const fetchFn = o.fetch ?? defaultFetch;
  const version = o.graphVersion ?? 'v23.0';
  return {
    name: 'meta',
    channel: 'whatsapp',
    async send(m: OutboundMessage) {
      if (!o.token || !o.phoneNumberId) throw new NotConfiguredError('WhatsApp (META_TOKEN and META_PHONE_NUMBER_ID)');
      if (!isMessageKey(m.template)) throw new ProviderError('WhatsApp', 'there is no template for "' + m.template + '"', false);
      if (!hasPack(m.lang)) throw new ProviderError('WhatsApp', 'there is no language pack for "' + m.lang + '"', false);
      const code = whatsappLanguage(m.lang);
      if (!code) throw new NotConfiguredError('A WhatsApp template language for ' + getPack(m.lang).meta.name + ' (Meta does not list it)');
      const digits = m.to.replace(/[^\d]/g, '');
      if (digits.length < 8) throw new ProviderError('WhatsApp', 'the stored number is not a complete number', false);
      const parameters = variablesInOrder(m.template, m.lang).map((name) => {
        const v = m.vars[name];
        if (v === undefined || v === '') throw new ProviderError('WhatsApp', 'the message has no value for {{' + name + '}}', false);
        return { type: 'text', text: cleanParameter(v) };
      });
      const body = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: digits,
        type: 'template',
        template: {
          name: WHATSAPP_TEMPLATE_NAMES[m.template],
          language: { code },
          components: parameters.length ? [{ type: 'body', parameters }] : [],
        },
      };
      const url = 'https://graph.facebook.com/' + version + '/' + encodeURIComponent(o.phoneNumberId) + '/messages';
      const res = await request('WhatsApp', fetchFn, url, {
        method: 'POST',
        headers: { authorization: 'Bearer ' + o.token, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }, o.timeoutMs);
      if (res.status < 200 || res.status >= 300) {
        throw new ProviderError('WhatsApp', 'the message was refused with status ' + res.status + ': ' + errorWords(res.json, res.text), retryableStatus(res.status), res.status);
      }
      const id = (res.json as { messages?: { id?: unknown }[] } | undefined)?.messages?.[0]?.id;
      if (typeof id !== 'string' || !id) throw new ProviderError('WhatsApp', 'the reply did not name the message it accepted', false, res.status);
      return { providerId: id };
    },
  };
}
