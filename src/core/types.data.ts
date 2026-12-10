/* =====================================================================================
   Record shapes of the Data area: what an imported renewal list adds to a policy, and the
   record of each import. Owned by the Data owner.

   Consent per channel (with source and date) is declared by the People area as
   Policy.consent (types.people.ts); the import fills it in that shape.
   ===================================================================================== */

/** The optional history columns the renewal estimate can use, as read from the list (raw text,
    parsed when the estimate is made). A column the list does not carry is absent. */
export type ScoreColumnKey =
  | 'years_with_us' | 'claim_last_year' | 'paid_days_before_expiry_last_year' | 'other_policies'
  | 'vehicle_age' | 'on_loan' | 'cover_type' | 'advisor_renewal_rate' | 'complaint_last_year';
export type ScoreColumns = Partial<Record<ScoreColumnKey, string>>;

/** One renewal list loaded by an administrator. */
export interface ImportBatch {
  id: string;
  at: string;
  by: string;
  file: string;
  loaded: number;
  inserted: number;
  updated: number;
  rejected: number;
  outside: number;
  over: number;
  warnings: number;
  dnc: number;
  /** policies with no number Ria can dial */
  blocked: number;
  /** the rejected rows as a CSV file (phones masked), for the "Download rejected rows" button */
  rejectsCsv: string;
}

declare module './kernel.js' {
  interface DocKinds { importBatch: ImportBatch }
}

declare module './types.js' {
  interface Policy {
    /** why Ria cannot dial this customer's number, in the words of the screens; '' when she can */
    phoneIssue?: string;
    /** the do-not-call mark came from a renewal list (its do-not-call or consent cell, or a missing column),
        not from the customer or a person. See dncListCause for what a later list may change. */
    dncFromList?: boolean;
    /** why the list put the customer on the do-not-call list. 'no_column', 'blank' and 'unclear' mean the list gave no
        usable answer and the product chose the safe side; a later list that does give a clear answer replaces those.
        'marked', 'no_consent' and 'status' are the list's own explicit statement and stay until an administrator lifts them. */
    dncListCause?: 'no_column' | 'blank' | 'unclear' | 'marked' | 'no_consent' | 'status' | null;
    /** other policies whose renewal list row carries the same phone number: a do-not-call request on one applies to all */
    phoneShared?: string[];
    /** the India date of the last contact the list recorded */
    lastContact?: string | null;
    /** optional history columns from the list, for the renewal estimate */
    scoreColumns?: ScoreColumns;
    /** where the policy came from: the import batch that last loaded or updated it */
    importBatch?: string | null;
    /** 'sample' for the demo's made-up list (demo mode) */
    source?: 'your_list' | 'sample';
  }
}
