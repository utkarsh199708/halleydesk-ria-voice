/* WhatsApp and SMS messages around a call: which template goes out after which outcome, with which values,
   and only on a channel the customer allows. The wording is the language pack's; the message itself is sent
   by the scheduler from the send_message effect. */
import type { Ctx, LangCode } from '../kernel.js';
import type { CallbackSlot, CallResult, Channel, MessageRecord, OutcomeCode, PaymentLink, Policy, Quote, Rules } from '../types.js';
import { istIso } from '../time.js';
import { fmtClock, lowerFirst } from '../format.js';
import { getPack, hasPack } from '../langs/index.js';
import type { MessageKey } from '../langs/pack.js';
import { placeholders } from '../langs/pack.js';
import { messageVars, renderMessage } from '../langs/render.js';
import { chooseLang, noLanguageWords, speakableLangs } from '../compliance/script.js';
import { canMessage, isDoNotCall, messageChannel } from './eligibility.js';
import { inComparisonGroup } from './holdout.js';
import { linkUrl } from './links.js';

/** The language a call record or a screen names: the one asked for, else the customer's, else the deployment's
    default, whichever first has a pack and is switched on. Whether Ria may actually speak or write it is
    `speakableLangs` (approval); this only names a language. */
export function pickLang(rules: Rules, ...wanted: Array<LangCode | null | undefined>): LangCode {
  const on = rules.languages?.enabled ?? [];
  for (const l of wanted) {
    if (l && hasPack(l) && (on.length === 0 || on.includes(l))) return l;
  }
  const d = rules.languages?.default;
  return d && hasPack(d) ? d : 'en';
}

/** What stands in the stored and displayed wording for a value only the sender knows. The message as sent gets the
    real value; the record on screen never shows a raw {{placeholder}}. */
export const STAND_IN: Readonly<Record<string, string>> = {
  payment_link: '(secure payment link)',
};

export interface SendArgs {
  /** the channel asked for; another allowed one is used if the customer refused it */
  channel?: Channel | null;
  lang?: LangCode | null;
  reason: string;
  quote?: Quote | null;
  slot?: CallbackSlot | null;
  link?: PaymentLink | null;
  callId?: string | null;
}

export type SendOutcome =
  | { sent: MessageRecord; why?: undefined }
  /** nothing was sent; `why` completes "No <message> sent: ..." */
  | { sent: null; why: string; code: 'paused' | 'comparison' | 'channel' | 'language' | 'value' };

/** Send one template to the customer if any channel allows it. Records the send_message effect and the message
    on the policy's events (the caller adds the returned record to the call record). Sends nothing while calling
    is paused, when do not call is set or every channel is refused, when no language Ria may write is available,
    or when a value the template needs is missing (a callback confirmation without a time). */
export async function sendTemplate(ctx: Ctx, policy: Policy, kind: MessageKey, a: SendArgs): Promise<SendOutcome> {
  if (ctx.rules.callingPaused === true) return { sent: null, code: 'paused', why: 'all calling and messages are paused' };
  if (inComparisonGroup(policy.no, ctx.rules.holdoutPct)) return { sent: null, code: 'comparison', why: 'the customer is in the comparison group' };
  const channel = messageChannel(policy, a.channel ?? null, ctx.rules);
  if (!channel) return { sent: null, code: 'channel', why: 'the customer allows neither WhatsApp nor SMS' };
  const available = await speakableLangs(ctx);
  const lang = chooseLang(available, ctx.rules, a.lang, policy.lang);
  if (!lang) return { sent: null, code: 'language', why: lowerFirst(noLanguageWords(ctx.rules, available, policy.lang)) };
  const pack = getPack(lang);
  const url = a.link ? linkUrl(ctx.rules, a.link.id) : null;
  const vars = messageVars(pack, policy, ctx.rules, ctx.now, { link: url ?? undefined, quote: a.quote ?? null, slot: a.slot ?? null });
  /* the sender fills payment_link from the provider's link for this id while no link address is configured */
  if (a.link) vars.link_id = a.link.id;
  const template = pack.messages[kind];
  const needs = placeholders(template);
  const missing = needs.filter(k => vars[k] == null && !(k === 'payment_link' && a.link));
  if (missing.length) return { sent: null, code: 'value', why: 'the message has no value for ' + missing.join(', ') };
  const text = renderMessage(pack, kind, { ...STAND_IN, ...vars });
  const at = istIso(ctx.now);
  ctx.effect({ type: 'send_message', channel, policyNo: policy.no, template: kind, lang, vars, reason: a.reason });
  const rec: MessageRecord = {
    kind, channel, text, at, time: fmtClock(ctx.now), link: url, linkId: a.link?.id ?? null, policy: policy.no, reason: a.reason, lang, callId: a.callId ?? null,
  };
  policy.events = (policy.events || []).concat([{ type: 'msg', kind, channel, at }]);
  return { sent: rec };
}

export type SendBlock = { why: string; code: 'paused' | 'dnc' | 'comparison' | 'channel' | 'language' };

/** May a message recorded earlier still go out now, on its channel and in its language? Asked by the sender at the
    moment of sending, because calling may have been paused, the customer may have said stop or withdrawn consent,
    the comparison group may have changed, or the script of the language may have gone back to draft since the
    message was recorded. Checks what sendTemplate checks when it records a message, in the same order; the channel
    and the language are not changed here (the wording was made for them). null when it may go; otherwise `why`
    completes "The message was not sent: ...". */
export async function sendBlock(ctx: Pick<Ctx, 'store' | 'rules'>, policy: Policy | null | undefined, channel: Channel, lang: LangCode): Promise<SendBlock | null> {
  const rules = ctx.rules;
  if (rules.callingPaused === true) return { code: 'paused', why: 'all calling and messages are paused' };
  if (!policy) return { code: 'dnc', why: 'the policy is no longer on the list' };
  if (isDoNotCall(policy)) return { code: 'dnc', why: policy.name + ' is on the do-not-call list' };
  if (inComparisonGroup(policy.no, rules.holdoutPct)) return { code: 'comparison', why: policy.name + ' is in the comparison group' };
  if (!canMessage(policy, channel, rules)) return { code: 'channel', why: policy.name + ' does not allow messages by ' + channelWord(channel) };
  const code = String(lang ?? '').toLowerCase();
  if (!(await speakableLangs(ctx)).includes(code)) {
    const word = hasPack(code) ? getPack(code).meta.name : String(lang);
    return { code: 'language', why: 'the ' + word + ' script is not switched on or not approved now. An administrator approves it on the Script screen' };
  }
  return null;
}

/** 'WhatsApp' / 'SMS' as a summary says it */
export function channelWord(ch: Channel | null | undefined): string { return ch === 'sms' ? 'SMS' : 'WhatsApp'; }

export interface PlannedMessage { kind: MessageKey; channel: Channel | null; reason: string }
/** The messages a finished call sends at once (demo engine.js and outcomes.js): the payment link after an
    agreement, the quote details and the callback confirmation after a callback, and the missed-call message
    when the call ended a reminder unanswered (`missedDue`, worked out by the caller). */
export function messagesAfter(outcome: OutcomeCode, result: CallResult | undefined, missedDue: boolean): PlannedMessage[] {
  switch (outcome) {
    case 'renewal_agreed':
    case 'alternative_quote_chosen':
      return [{ kind: 'payment', channel: result?.channel ?? null, reason: 'Payment link after the renewal was agreed on the call' }];
    case 'callback_requested': {
      const out: PlannedMessage[] = [];
      if (result?.detailsRequested) out.push({ kind: 'quotes', channel: 'whatsapp', reason: 'Quote details the customer asked for on the call' });
      if (result?.slot) out.push({ kind: 'callback', channel: null, reason: 'Callback confirmation' });
      return out;
    }
    case 'no_answer_voicemail':
      return missedDue ? [{ kind: 'missed', channel: null, reason: 'Missed-call message after the last unanswered attempt' }] : [];
    default:
      return [];
  }
}
