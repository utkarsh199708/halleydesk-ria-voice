/* What the call has learned so far, as named slots with fixed types and allowed values (RR-257, RR-259).

   The script engine fills these as answers arrive, and anything that proposes a value from outside the
   engine (a language model's update_slots tool call) goes through validateSlot first: a value of the wrong
   type or outside the allowed set is refused and the slot keeps what it had. */

export type SlotName =
  | 'identity' | 'has_minute' | 'wants_renewal' | 'objection' | 'quote' | 'channel' | 'callback_time'
  | 'advisor_call' | 'renewed_with' | 'new_vehicle' | 'language' | 'do_not_call';

export type SlotSpec =
  | { type: 'enum'; values: readonly string[]; about: string }
  | { type: 'int'; min: number; max: number; about: string }
  | { type: 'time'; about: string }
  | { type: 'text'; max: number; about: string }
  | { type: 'lang'; about: string };

export const SLOTS: Readonly<Record<SlotName, SlotSpec>> = {
  identity: { type: 'enum', values: ['confirmed', 'family', 'wrong_number'], about: 'Who answered' },
  has_minute: { type: 'enum', values: ['yes', 'no'], about: 'Has a minute to talk now' },
  wants_renewal: { type: 'enum', values: ['yes', 'no'], about: 'Wants to renew' },
  objection: { type: 'enum', values: ['price', 'discount', 'already_renewed', 'sold', 'not_interested', 'busy', 'trust'], about: 'The latest objection raised' },
  quote: { type: 'int', min: 1, max: 2, about: 'The alternative quote chosen, counted from 1' },
  channel: { type: 'enum', values: ['whatsapp', 'sms'], about: 'Where the payment link goes' },
  callback_time: { type: 'time', about: 'When to call back, India time (YYYY-MM-DDTHH:MM+05:30)' },
  advisor_call: { type: 'enum', values: ['yes', 'no'], about: 'Wants a call from an advisor' },
  renewed_with: { type: 'text', max: 60, about: 'The insurer the customer renewed with elsewhere' },
  new_vehicle: { type: 'enum', values: ['yes', 'no'], about: 'Wants a call about another vehicle' },
  language: { type: 'lang', about: 'The language the call is in' },
  do_not_call: { type: 'enum', values: ['yes'], about: 'Asked not to be called again' },
};

export const SLOT_NAMES = Object.keys(SLOTS) as SlotName[];

export type SlotValue = string | number;
export interface SlotFill { value: SlotValue; turn: number }
export type SlotCheck = { ok: true; value: SlotValue } | { ok: false; error: string };

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?\+05:30$/;

/** Check one proposed value against its slot. Strings are trimmed and enum values compared in lower case. */
export function validateSlot(name: string, value: unknown): SlotCheck {
  if (!Object.hasOwn(SLOTS, name)) return { ok: false, error: `There is no slot called '${name}'` };
  const spec = SLOTS[name as SlotName];
  switch (spec.type) {
    case 'enum': {
      const v = typeof value === 'string' ? value.trim().toLowerCase() : value;
      if (typeof v !== 'string' || !spec.values.includes(v)) return { ok: false, error: `'${name}' must be one of ${spec.values.join(', ')}` };
      return { ok: true, value: v };
    }
    case 'int': {
      const n = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
      if (typeof n !== 'number' || !Number.isInteger(n) || n < spec.min || n > spec.max) return { ok: false, error: `'${name}' must be a whole number from ${spec.min} to ${spec.max}` };
      return { ok: true, value: n };
    }
    case 'time': {
      if (typeof value !== 'string' || !TIME.test(value.trim()) || !Number.isFinite(Date.parse(value.trim()))) {
        return { ok: false, error: `'${name}' must be an India time like 2026-11-23T18:00+05:30` };
      }
      return { ok: true, value: value.trim() };
    }
    case 'text': {
      if (typeof value !== 'string' || !value.trim()) return { ok: false, error: `'${name}' must be text` };
      const t = value.replace(/\s+/g, ' ').trim();
      if (t.length > spec.max) return { ok: false, error: `'${name}' must be at most ${spec.max} characters` };
      return { ok: true, value: t };
    }
    case 'lang': {
      const v = typeof value === 'string' ? value.trim().toLowerCase() : '';
      if (!/^[a-z]{2,3}$/.test(v)) return { ok: false, error: `'${name}' must be a language code like 'hi'` };
      return { ok: true, value: v };
    }
  }
}

/** The slots of one call: every accepted value with the turn it came in, and every refused one. */
export class SlotMemory {
  private readonly filled = new Map<SlotName, SlotFill>();
  readonly rejected: Array<{ name: string; value: unknown; error: string; turn: number }> = [];

  /** Store a value if it is valid; a refused value leaves the slot as it was. Returns whether it was stored. */
  set(name: string, value: unknown, turn: number): boolean {
    const c = validateSlot(name, value);
    if (!c.ok) {
      this.rejected.push({ name, value, error: c.error, turn });
      return false;
    }
    this.filled.set(name as SlotName, { value: c.value, turn });
    return true;
  }

  get(name: SlotName): SlotFill | undefined {
    const f = this.filled.get(name);
    return f ? { ...f } : undefined;
  }

  has(name: SlotName): boolean { return this.filled.has(name); }

  clear(name: SlotName): void { this.filled.delete(name); }

  all(): Partial<Record<SlotName, SlotFill>> {
    const out: Partial<Record<SlotName, SlotFill>> = {};
    for (const [k, v] of this.filled) out[k] = { ...v };
    return out;
  }
}
