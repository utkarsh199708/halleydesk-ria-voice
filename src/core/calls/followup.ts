/* The follow-up message preview (RR-305): the WhatsApp or SMS text that would go to the customer after this lead's
   outcome, with its callback time, shown on the lead card. Nothing is sent and no effect is recorded: this only
   renders the language pack's template the way sendTemplate would. The text is checked for claims a message must
   not make before it is shown. */
import type { Lead, Policy, Rules } from '../types.js';
import type { MessageKey } from '../langs/pack.js';
import { getPack } from '../langs/index.js';
import { messageVars, renderMessage } from '../langs/render.js';
import { isDoNotCall, messageChannel } from './eligibility.js';
import { pickLang, STAND_IN, channelWord } from './messages.js';
import { maskNumbersIn } from '../data/phone.js';

/* Words a message may never carry: promises, discounts, rankings and certifications nobody has checked. */
const CLAIMS: ReadonlyArray<[RegExp, string]> = [
  [/\bdiscount|\b\d+\s*%\s*off\b|\bcashback\b/i, 'offers a discount'],
  [/\bguarantee[sd]?\b|\bassured\b|\bpromise\b/i, 'makes a promise'],
  [/\b(best|lowest|cheapest)\s+(price|premium|rate|deal)\b|\bnumber\s*one\b|\bno\.?\s*1\b/i, 'claims to be the best or cheapest'],
  [/\bcertified\b|\baccredited\b|\baward/i, 'claims a certification or award'],
  [/\b100\s*%|\bfree\b/i, 'claims something is free or certain'],
];
const ASKS_CODE = /\b(otp|cvv|pin|password)s?\b/i, NEVER_ASKS = /\bnever ask/i;

export interface ClaimsCheck { ok: boolean; problems: string[] }
export function claimsCheck(text: string): ClaimsCheck {
  const problems = CLAIMS.filter(([re]) => re.test(text)).map(([, why]) => why);
  if (ASKS_CODE.test(text) && !NEVER_ASKS.test(text)) problems.push('asks for a code or password');
  return { ok: problems.length === 0, problems };
}

export type FollowUpPreview =
  | { kind: MessageKey; channel: 'whatsapp' | 'sms'; channelWord: string; lang: string; text: string; check: ClaimsCheck; sent: false }
  | { kind: null; text: ''; why: string; sent: false };

function templateFor(lead: Pick<Lead, 'outcome'>, p: Policy): MessageKey | null {
  switch (lead.outcome) {
    case 'renewal_agreed': case 'alternative_quote_chosen': return 'payment';
    case 'callback_requested': case 'person_unavailable': case 'human_followup_needed': return p.callbackAt ? 'callback' : null;
    case 'no_answer_voicemail': return 'missed';
    case 'paid': return 'renewed';
    default: return null;
  }
}

export function followUpPreview(lead: Pick<Lead, 'outcome' | 'lang'>, p: Policy, rules: Rules, now: Date): FollowUpPreview {
  if (isDoNotCall(p)) return { kind: null, text: '', why: p.name + ' is on the do-not-call list: no message on any channel.', sent: false };
  const kind = templateFor(lead, p);
  if (!kind) return { kind: null, text: '', why: 'No follow-up message for this outcome.', sent: false };
  const channel = messageChannel(p, null, rules);
  if (!channel) return { kind: null, text: '', why: 'The customer allows neither WhatsApp nor SMS.', sent: false };
  const lang = pickLang(rules, lead.lang, p.lang);
  const pack = getPack(lang);
  const vars = messageVars(pack, p, rules, now, { quote: p.agreed ?? null, slot: p.callbackAt ?? null });
  const text = maskNumbersIn(renderMessage(pack, kind, { ...STAND_IN, ...vars }));
  return { kind, channel, channelWord: channelWord(channel), lang, text, check: claimsCheck(text), sent: false };
}
