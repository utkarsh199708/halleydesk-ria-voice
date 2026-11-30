/* The fixed column contract of a renewal list. The same list draws the column table on the
   Rules screen, writes the template and reads the file. */

export type Need = 'req' | 'call' | 'opt';
export interface Column {
  /** internal key */
  k: string;
  /** the heading written in the template */
  head: string;
  /** headings accepted, lower case with everything but letters and digits removed */
  alias: string[];
  need: Need;
  /** what is accepted, in the words of the Rules screen */
  accepts: string;
  group?: 'consent' | 'score';
}

export const NEED_WORDS: Record<Need, string> = { req: 'Required', call: 'Needed for calling', opt: 'Optional' };

export function contractColumns(windowDays: number): Column[] {
  return [
    { k: 'no', head: 'policy_no', alias: ['policyno', 'policynumber', 'policy'], need: 'req', accepts: 'Text. Each policy once: a repeated number is rejected after the first.' },
    { k: 'name', head: 'customer_name', alias: ['customername', 'name', 'insuredname', 'customer', 'insured'], need: 'req', accepts: 'The name Ria says. A number here means the columns have shifted, so the row is rejected.' },
    { k: 'reg', head: 'registration_no', alias: ['registrationno', 'registration', 'regno', 'vehicleno', 'registrationnumber', 'vehiclenumber'], need: 'req', accepts: 'For example TN 10 AH 6924.' },
    { k: 'insurer', head: 'insurer', alias: ['insurer', 'insurancecompany', 'company', 'currentinsurer'], need: 'req', accepts: 'Insurer name. A new name is added to the insurer names below.' },
    { k: 'expiry', head: 'expiry_date', alias: ['expirydate', 'expiry', 'policyexpiry', 'enddate', 'expireson'], need: 'req', accepts: '2026-12-01, 01/12/2026 or 1-Dec-2026. Only policies expiring in the next ' + windowDays + ' days load.' },
    { k: 'last', head: 'last_year_premium', alias: ['lastyearpremium', 'previouspremium', 'lastpremium', 'expiringpremium'], need: 'req', accepts: 'Rupees from 100 to 50,00,000, such as 15770 or Rs. 15,770.50. Paise are rounded to the rupee. Rejected: 1e9-style numbers, more than 8 digits, words.' },
    { k: 'renewal', head: 'renewal_premium', alias: ['renewalpremium', 'premium', 'renewalamount'], need: 'req', accepts: 'As above. More than double or less than half of last year\'s loads with a warning.' },
    { k: 'dnc', head: 'do_not_call', alias: ['donotcall', 'dnc', 'dnd'], need: 'call', accepts: 'n, no, false or 0 means Ria may call. Anything else, blank included, means do not call. A file without this column loads every customer as do not call.' },
    { k: 'phone', head: 'phone', alias: ['phone', 'mobile', 'phonemasked', 'mobileno', 'mobilenumber', 'phonenumber', 'contact'], need: 'call', accepts: 'A 10-digit mobile number starting 6 to 9, with or without +91. Missing, not valid or already hidden: the policy loads, Ria does not call it.' },
    { k: 'lang', head: 'preferred_language', alias: ['preferredlanguage', 'language', 'lang'], need: 'opt', accepts: 'A language name or code, such as English, en, Tamil, ta or தமிழ். Blank means the default language. A language Ria does not speak yet loads as the default, with a warning.' },
    { k: 'title', head: 'title', alias: ['title', 'salutation', 'gender'], need: 'opt', accepts: 'Mr, Ms, Mrs or Miss.' },
    { k: 'vehicle', head: 'vehicle', alias: ['vehicle', 'vehiclemodel', 'makemodel', 'model'], need: 'opt', accepts: 'For example Sedan 1.5L Diesel.' },
    { k: 'ncb', head: 'ncb_percent', alias: ['ncbpercent', 'ncb'], need: 'opt', accepts: '0 to 50. Anything else loads with a warning, and Ria does not mention the no-claim bonus.' },
    { k: 'idv', head: 'idv', alias: ['idv', 'insureddeclaredvalue', 'insuredvalue'], need: 'opt', accepts: 'Insured value in rupees.' },
    { k: 'agent', head: 'assigned_agent', alias: ['assignedagent', 'agent', 'owner', 'posp', 'relationshipmanager', 'rm'], need: 'opt', accepts: 'The owner. Blank goes to the renewal desk. A number here means the columns have shifted: row rejected.' },
    { k: 'status', head: 'status', alias: ['status', 'renewalstatus', 'laststatus'], need: 'opt', accepts: 'not contacted, reminder sent, callback booked, payment link sent, renewed, not interested or do not call. Anything else is rejected, so a list with history is never read as untouched.' },
    { k: 'lastContact', head: 'last_contact_date', alias: ['lastcontactdate', 'lastcontact', 'lastcontacted', 'lastcalled'], need: 'opt', accepts: 'Same date formats as expiry. Not in the future.' },
    { k: 'cCall', head: 'consent_call', alias: ['consentcall', 'callconsent'], need: 'opt', accepts: 'y or n. If the column is there, anything but y means do not call.' },
    { k: 'wa', head: 'consent_whatsapp', alias: ['consentwhatsapp', 'whatsappconsent', 'whatsapp', 'waconsent'], need: 'opt', accepts: 'y or n. Anything but y: messages go by SMS.' },
    { k: 'cSms', head: 'consent_sms', alias: ['consentsms', 'smsconsent'], need: 'opt', accepts: 'y or n.' },
    { k: 'q1ins', head: 'alt_quote_1_insurer', alias: ['altquote1insurer'], need: 'opt', accepts: 'Other quotes: both or none.' },
    { k: 'q1prem', head: 'alt_quote_1_premium', alias: ['altquote1premium'], need: 'opt', accepts: 'Rupees, as for premiums.' },
    { k: 'q2ins', head: 'alt_quote_2_insurer', alias: ['altquote2insurer'], need: 'opt', accepts: '' },
    { k: 'q2prem', head: 'alt_quote_2_premium', alias: ['altquote2premium'], need: 'opt', accepts: '' },
    { k: 'cCallSrc', head: 'consent_call_source', alias: ['consentcallsource'], need: 'opt', accepts: 'Where each consent came from, for example Proposal form or Call with advisor. Shown in the consent register.', group: 'consent' },
    { k: 'cCallDate', head: 'consent_call_date', alias: ['consentcalldate'], need: 'opt', accepts: 'When each consent was given, in the same date formats as expiry.', group: 'consent' },
    { k: 'waSrc', head: 'consent_whatsapp_source', alias: ['consentwhatsappsource'], need: 'opt', accepts: '', group: 'consent' },
    { k: 'waDate', head: 'consent_whatsapp_date', alias: ['consentwhatsappdate'], need: 'opt', accepts: '', group: 'consent' },
    { k: 'cSmsSrc', head: 'consent_sms_source', alias: ['consentsmssource'], need: 'opt', accepts: '', group: 'consent' },
    { k: 'cSmsDate', head: 'consent_sms_date', alias: ['consentsmsdate'], need: 'opt', accepts: '', group: 'consent' },
    { k: 'years_with_us', head: 'years_with_us', alias: ['yearswithus'], need: 'opt', accepts: 'Whole years the customer has renewed with you. This column and the eight below are optional; the renewal estimate uses them, and a blank is scored as not supplied, never guessed.', group: 'score' },
    { k: 'claim_last_year', head: 'claim_last_year', alias: ['claimlastyear'], need: 'opt', accepts: 'y or n.', group: 'score' },
    { k: 'paid_days_before_expiry_last_year', head: 'paid_days_before_expiry_last_year', alias: ['paiddaysbeforeexpirylastyear'], need: 'opt', accepts: 'Days before expiry that last year\'s premium was paid, for example 6.', group: 'score' },
    { k: 'other_policies', head: 'other_policies', alias: ['otherpolicies'], need: 'opt', accepts: 'Number of other policies the customer holds through you.', group: 'score' },
    { k: 'vehicle_age', head: 'vehicle_age', alias: ['vehicleage'], need: 'opt', accepts: 'Years.', group: 'score' },
    { k: 'on_loan', head: 'on_loan', alias: ['onloan'], need: 'opt', accepts: 'y or n.', group: 'score' },
    { k: 'cover_type', head: 'cover_type', alias: ['covertype'], need: 'opt', accepts: 'comprehensive or third party.', group: 'score' },
    { k: 'advisor_renewal_rate', head: 'advisor_renewal_rate', alias: ['advisorrenewalrate'], need: 'opt', accepts: 'The owner\'s past renewal rate in percent, for example 74.', group: 'score' },
    { k: 'complaint_last_year', head: 'complaint_last_year', alias: ['complaintlastyear'], need: 'opt', accepts: 'y or n.', group: 'score' },
  ];
}

/** The required columns, in the words of the "missing column" message. */
export const REQUIRED_WORDS: Record<string, string> = {
  no: 'policy number', name: 'customer name', reg: 'registration number', insurer: 'insurer',
  expiry: 'expiry date', last: 'last year premium', renewal: 'renewal premium',
};

export const SCORE_COLUMN_KEYS = [
  'years_with_us', 'claim_last_year', 'paid_days_before_expiry_last_year', 'other_policies',
  'vehicle_age', 'on_loan', 'cover_type', 'advisor_renewal_rate', 'complaint_last_year',
] as const;
