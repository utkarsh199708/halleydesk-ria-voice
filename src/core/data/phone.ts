/* Indian mobile numbers: reading what people type, the E.164 form for the dialler, and the
   one masked form used on every screen, in every file and in every log (98XXX XX417).
   The full number leaves this module only as `e164`, which the import hands to the server
   for encryption; nothing here stores or logs it. */

export interface PhoneReading {
  /** +91 and ten digits, only when the cell held a full, valid mobile number */
  e164: string | null;
  /** the form shown everywhere: '98XXX XX417', 'No number' or 'Number not valid' */
  masked: string;
  /** why Ria cannot dial this number, in the words the screens use; '' when it can be dialled */
  issue: string;
  /** the cell arrived already masked by the broker's own system (digits hidden with X) */
  alreadyMasked: boolean;
}

export const PHONE_ISSUE = {
  none: 'No phone number in the file',
  spreadsheet: 'Phone number was changed to 1e-style by a spreadsheet',
  invalid: 'Phone number is not a 10-digit mobile number',
  hidden: 'Phone number arrived already hidden, so it cannot be dialled',
} as const;

/** First two and last three digits: 9876543417 -> 98XXX XX417. Anything that is not ten characters is 'No number'. */
export function maskPhone(tenDigits: string): string {
  const d = String(tenDigits ?? '').toUpperCase();
  return d.length === 10 ? d.slice(0, 2) + 'XXX XX' + d.slice(-3) : 'No number';
}

/** Read a phone cell as people type it: 98765 43210, +91-98765-43210, 091 9876543210, '9876543210 (a spreadsheet's text mark). */
export function readPhone(raw: unknown): PhoneReading {
  const s = String(raw ?? '').trim().replace(/^'/, '');
  if (!s) return { e164: null, masked: 'No number', issue: PHONE_ISSUE.none, alreadyMasked: false };
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(s)) return { e164: null, masked: 'Number not valid', issue: PHONE_ISSUE.spreadsheet, alreadyMasked: false };
  let d = s.replace(/[\s().\-]/g, '').toUpperCase();
  if (/^\+91/.test(d)) d = d.slice(3);
  else if (/^91[\dX]{10}$/.test(d)) d = d.slice(2);
  else if (/^0[\dX]{10}$/.test(d)) d = d.slice(1);
  if (/^[6-9]\d{9}$/.test(d)) return { e164: '+91' + d, masked: maskPhone(d), issue: '', alreadyMasked: false };
  if (/^[6-9][\dX]{9}$/.test(d) && /X/.test(d) && (d.match(/\d/g) ?? []).length >= 4) {
    return { e164: null, masked: maskPhone(d), issue: PHONE_ISSUE.hidden, alreadyMasked: true };
  }
  return { e164: null, masked: 'Number not valid', issue: PHONE_ISSUE.invalid, alreadyMasked: false };
}

/** True for a full, valid Indian mobile number in any of the forms readPhone accepts. */
export function isValidMobile(raw: unknown): boolean {
  return readPhone(raw).e164 !== null;
}

/** Mask every full mobile number inside free text (a rejected row, a note), so no full number is kept. */
export function maskNumbersIn(text: unknown): string {
  return String(text ?? '').replace(
    /(\+?91[\s-]?|\b0)?\b([6-9]\d)(\d{3})[\s-]?(\d{2})(\d{3})\b/g,
    (_m, _pre, a: string, _b, _c, d: string) => a + 'XXX XX' + d,
  );
}

/** The same arguments with every full mobile number masked in the named free-text fields: what a person typed or a
    customer said is stored only masked, however the command was called (screen, scheduler, tools). */
export function maskTextFields<T extends object>(args: T, keys: ReadonlyArray<keyof T>): T {
  const out = { ...args };
  for (const k of keys) { const v = out[k]; if (typeof v === 'string') out[k] = maskNumbersIn(v) as T[keyof T]; }
  return out;
}
