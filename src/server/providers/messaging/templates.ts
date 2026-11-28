/* The message templates as the providers know them: the name each WhatsApp template is
   registered under, the language code WhatsApp uses for each language, and the variables of
   each template in the order they appear in that language's wording. All of it comes from
   the language packs, so a broker registers exactly what Ria sends. */
import type { LangCode } from '../../../core/kernel.js';
import { getPack, hasPack, listPacks, MESSAGE_KEYS, MESSAGE_NAMES, type MessageKey } from '../../../core/langs/index.js';

/** names to register with Meta: lower case and underscores, as WhatsApp requires */
export const WHATSAPP_TEMPLATE_NAMES: Readonly<Record<MessageKey, string>> = {
  payment: 'renewal_payment_link',
  missed: 'renewal_missed_call',
  callback: 'renewal_callback_confirmation',
  renewed: 'renewal_confirmation',
  quotes: 'renewal_quote_details',
  reminder: 'renewal_payment_reminder',
};

/* Meta's template language codes, from its list of supported languages (read 22 November 2026).
   Odia and Assamese are not on that list, so no WhatsApp template can be registered for them. */
const META_LANGUAGE: Readonly<Record<string, string>> = {
  en: 'en', hi: 'hi', ta: 'ta', te: 'te', kn: 'kn', ml: 'ml', mr: 'mr', bn: 'bn', gu: 'gu', pa: 'pa', ur: 'ur',
};

export function whatsappLanguage(lang: LangCode): string | undefined {
  return META_LANGUAGE[String(lang).toLowerCase()];
}

export function isMessageKey(k: string): k is MessageKey {
  return (MESSAGE_KEYS as readonly string[]).includes(k);
}

/** variables of one template in one language, in the order they first appear in its wording */
export function variablesInOrder(kind: MessageKey, lang: LangCode): string[] {
  const text = getPack(lang).messages[kind];
  const seen: string[] = [];
  for (const m of text.matchAll(/\{\{(\w+)\}\}/g)) if (!seen.includes(m[1]!)) seen.push(m[1]!);
  return seen;
}

/** the wording with {{1}}, {{2}} ... in place of the named variables, as WhatsApp positional templates take it */
export function positionalBody(kind: MessageKey, lang: LangCode): string {
  const order = variablesInOrder(kind, lang);
  return getPack(lang).messages[kind].replace(/\{\{(\w+)\}\}/g, (_m, k: string) => '{{' + (order.indexOf(k) + 1) + '}}');
}

/** the wording with {#var#} in place of every variable, as DLT content templates are registered */
export function dltBody(kind: MessageKey, lang: LangCode): string {
  return getPack(lang).messages[kind].replace(/\{\{\w+\}\}/g, '{#var#}');
}

/** a WhatsApp parameter may not hold new lines, tabs or more than four spaces in a row */
export function cleanParameter(v: string): string {
  return v.replace(/[\r\n\t]+/g, ' ').replace(/ {4,}/g, '   ').trim();
}

export interface TemplateEntry {
  kind: MessageKey;
  title: string;
  name: string;
  lang: LangCode;
  langName: string;
  /** WhatsApp's code, or undefined when WhatsApp has none for this language */
  whatsappCode: string | undefined;
  packStatus: 'reviewed' | 'draft';
  variables: string[];
  wording: string;
  positional: string;
  dlt: string;
  /** what may make Meta refuse the template */
  warnings: string[];
}

function warningsFor(positional: string): string[] {
  const w: string[] = [];
  const t = positional.trim();
  if (/^\{\{\d+\}\}/.test(t)) w.push('starts with a variable');
  if (/\{\{\d+\}\}[.!?]?$/.test(t)) w.push('ends with a variable');
  if (/\{\{\d+\}\}\s*\{\{\d+\}\}/.test(t)) w.push('has two variables next to each other');
  if (t.length > 1024) w.push('is longer than 1,024 characters');
  return w;
}

/** every template in every language that has a pack */
export function templateList(langs: LangCode[] = listPacks().map((p) => p.meta.code)): TemplateEntry[] {
  const out: TemplateEntry[] = [];
  for (const lang of langs.filter(hasPack)) {
    const pack = getPack(lang);
    for (const kind of MESSAGE_KEYS) {
      const positional = positionalBody(kind, lang);
      out.push({
        kind, title: MESSAGE_NAMES[kind], name: WHATSAPP_TEMPLATE_NAMES[kind], lang, langName: pack.meta.name,
        whatsappCode: whatsappLanguage(lang), packStatus: pack.meta.status, variables: variablesInOrder(kind, lang),
        wording: pack.messages[kind], positional, dlt: dltBody(kind, lang), warnings: warningsFor(positional),
      });
    }
  }
  return out;
}

const VARIABLE_WORDS: Record<string, string> = {
  customer_name: 'the customer\'s name as the language pack writes it',
  broker_name: 'the broker\'s name (Rules)',
  vehicle: 'the vehicle type',
  registration_last4: 'the last four characters of the registration',
  insurer: 'the insurer of the premium in the message',
  premium: 'the premium in rupees with Indian digit grouping, without the ₹ sign',
  payment_link: 'the payment link address from the payment provider',
  expiry_date: 'the date the policy ends',
  callback_time: 'the agreed callback time',
  quote_1: 'the first other quote: insurer and premium',
  quote_2: 'the second other quote: insurer and premium',
  agent_name: 'the owner on the team',
};

/** docs/whatsapp-templates.md, made from the packs */
export function templatesMarkdown(): string {
  const list = templateList();
  const lines: string[] = [
    '# Message templates to register',
    '',
    'Made from the language packs by `npx tsx src/server/providers/messaging/write-templates-doc.ts`. Do not edit by hand: change the pack, then run the script again. A test fails when this file is out of date.',
    '',
    'WhatsApp business-initiated messages must use templates that Meta has approved; Indian SMS must use content templates registered on DLT. Register each template below with the wording exactly as shown. Wording of languages marked draft has not been reviewed by a native speaker; have it reviewed before registering it.',
    '',
    '## Variables',
    '',
    '| Variable | What it holds |',
    '|---|---|',
    ...Object.entries(VARIABLE_WORDS).map(([k, v]) => '| `' + k + '` | ' + v + ' |'),
    '',
    '## WhatsApp (Meta)',
    '',
    'Category: Utility. Parameter format: positional (`{{1}}`, `{{2}}` ...), numbered in the order the variables appear in that language\'s wording, which is the order the server sends them in. The names are the same in every language; each language is registered as its own translation of the template.',
    '',
    'Odia and Assamese are not in Meta\'s list of template languages, so messages in those languages cannot go by WhatsApp: the server reports them as not sent, and they go by SMS only if the customer\'s channel is SMS.',
    '',
  ];
  for (const t of list) {
    lines.push('### `' + t.name + '` (' + t.title + '), ' + t.langName + (t.whatsappCode ? ', language code `' + t.whatsappCode + '`' : ', no WhatsApp language code') + (t.packStatus === 'draft' ? ', draft' : ''));
    lines.push('');
    lines.push('Variables in order: ' + t.variables.map((v, i) => '{{' + (i + 1) + '}} `' + v + '`').join(', ') + '.');
    if (t.warnings.length) lines.push('', 'Check before registering: the wording ' + t.warnings.join(' and ') + '; Meta may refuse it.');
    lines.push('', '```', t.positional, '```', '');
  }
  lines.push('## SMS (DLT content templates)', '');
  lines.push('Template type: Service Implicit (transactional service messages to existing customers). Each `{#var#}` takes one variable, in the order listed for the WhatsApp template of the same name and language. Register each template under the sender id (header) set in `SMS_SENDER_ID`, enter the template id DLT gives you in the SMS gateway settings file (see docs/OPERATIONS.md), and have the payment page address whitelisted for SMS (TRAI direction of 20 August 2024). Keep in mind that some operators limit one `{#var#}` to 30 characters; a long payment link address may need a shorter address from the payment provider.', '');
  for (const t of list) {
    lines.push('### ' + t.title + ', ' + t.langName + (t.packStatus === 'draft' ? ', draft' : ''), '', '```', t.dlt, '```', '');
  }
  return lines.join('\n');
}
