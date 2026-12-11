/* The demo's twelve fictional policies (premium/src/js/core.js RAW_POLICIES), with expiry dates counted from
   `now` so "days left" reads the same whenever they are loaded. Used by tests and by the product's demo mode.
   No call history comes with them: every policy starts as not contacted (the one on the do-not-call list stays
   there). All names, numbers and insurers are made up.

   demoPolicies adds three customers who prefer Hindi or Hinglish (North Indian names and registrations), so a demo
   shows Ria calling in those languages; the twelve stay as they are for the tests and the recorded voice pack. */
import type { Policy, Quote } from '../types.js';
import { addDays, istDate } from '../time.js';
import { fmtShort, hashNum } from '../format.js';

type Row = [no: string, name: string, nameTa: string, g: 'M' | 'F', lang: string, vehicle: string, vtype: string, reg: string,
  ins: string, offset: number, last: number, renewal: number, ncb: number, agent: string, dnc: boolean, wa: boolean, idv: number];
const ROWS: Row[] = [
  ['HD-MOT-2026-00101', 'Suresh Raja', 'சுரேஷ் ராஜா', 'M', 'ta', 'Sedan 1.5L Diesel', 'Sedan', 'TN 10 AH 6924', 'B', 6, 23480, 24690, 20, 'Deepa Rani', false, true, 640000],
  ['HD-MOT-2026-00102', 'Priya Devi', 'பிரியா தேவி', 'F', 'ta', 'Sedan 1.5L Diesel', 'Sedan', 'TN 09 CE 2291', 'B', 3, 15770, 16600, 20, 'Vasanth Raj', false, true, 390000],
  ['HD-MOT-2026-00103', 'Ilayaraja Natarajan', 'இளையராஜா நடராஜன்', 'M', 'en', 'Motorcycle 125cc', 'Motorcycle', 'TN 33 AB 4561', 'A', 4, 1510, 1670, 45, 'Deepa Rani', false, false, 52000],
  ['HD-MOT-2026-00105', 'Karthik Murali', 'கார்த்திக் முரளி', 'M', 'ta', 'Compact SUV 1.5L Diesel', 'Compact SUV', 'TN 45 AF 9187', 'C', 5, 33230, 34210, 20, 'Arun Kumar Pandian', false, true, 980000],
  ['HD-MOT-2026-00106', 'Anitha Dharshini', 'அனிதா தர்ஷினி', 'F', 'ta', 'Hatchback 1.2L Petrol', 'Hatchback', 'TN 12 AJ 5336', 'A', 9, 9620, 9780, 45, 'Kowsalya Ravi', false, true, 310000],
  ['HD-MOT-2026-00107', 'Revathi Chellappa', 'ரேவதி செல்லப்பா', 'F', 'en', 'MPV 1.5L Diesel', 'MPV', 'TN 10 CB 3094', 'C', 10, 14590, 14640, 50, 'Kowsalya Ravi', false, true, 520000],
  ['HD-MOT-2026-00110', 'Dinesh Narayanan', 'தினேஷ் நாராயணன்', 'M', 'en', 'Hatchback 1.2L Petrol', 'Hatchback', 'TN 07 EA 9680', 'A', 14, 14540, 15540, 0, 'Vasanth Raj', false, true, 460000],
  ['HD-MOT-2026-00111', 'Prakash Subramani', 'பிரகாஷ் சுப்ரமணி', 'M', 'en', 'Hatchback 1.0L Petrol', 'Hatchback', 'TN 10 BB 5840', 'B', 16, 8620, 8370, 20, 'Vasanth Raj', false, true, 240000],
  ['HD-MOT-2026-00114', 'Divya Venkatesh', 'திவ்யா வெங்கடேஷ்', 'F', 'ta', 'Sedan 1.2L Petrol', 'Sedan', 'TN 10 DE 4919', 'B', 21, 13150, 13590, 45, 'Arun Kumar Pandian', false, true, 480000],
  ['HD-MOT-2026-00116', 'Vignesh Iyer', 'விக்னேஷ் ஐயர்', 'M', 'en', 'Compact SUV 1.2L Petrol', 'Compact SUV', 'TN 47 BC 7959', 'C', 24, 21020, 21810, 0, 'Vasanth Raj', false, true, 790000],
  ['HD-MOT-2026-00117', 'Gopinath Kumar', 'கோபிநாத் குமார்', 'M', 'en', 'Sedan 1.2L Petrol', 'Sedan', 'TN 07 CE 7069', 'A', 25, 11680, 12140, 50, 'Vasanth Raj', true, true, 430000],
  ['HD-MOT-2026-00120', 'Senthil Ponnusamy', 'செந்தில் பொன்னுசாமி', 'M', 'ta', 'Hatchback 1.0L Petrol', 'Hatchback', 'TN 11 AG 2929', 'A', 29, 6170, 6790, 50, 'Kowsalya Ravi', false, true, 170000],
];
/* the other quotes vary from policy to policy, as real quotes do; Ria reads them, she never works them out */
const QUOTE_FACTORS: Array<[number, number]> = [[0.95, 0.89], [0.93, 0.87], [0.96, 0.9], [0.94, 0.86], [0.97, 0.91], [0.92, 0.88]];
const PHONE_STARTS = ['98', '97', '96', '94', '99', '90', '88', '73', '95', '86', '91', '80'];
const INSURER_KEYS = ['A', 'B', 'C'];

/** what do not call means, said the same way on every screen */
export function dncRule(agent: string): string {
  return 'No calls or messages from Ria or the team, on any channel; ' + (agent || 'the owner') + ' renews only if the customer gets in touch.';
}

/* customers who prefer Hindi (hi, Devanagari) or Hinglish (hg, Hindi and English mixed in Roman letters); the
   third column is the name in Devanagari */
const HINDI_ROWS: Row[] = [
  ['HD-MOT-2026-00121', 'Rajesh Sharma', 'राजेश शर्मा', 'M', 'hi', 'Sedan 1.2L Petrol', 'Sedan', 'DL 8C AF 4721', 'A', 8, 12940, 13480, 35, 'Deepa Rani', false, true, 455000],
  ['HD-MOT-2026-00122', 'Neha Gupta', 'नेहा गुप्ता', 'F', 'hg', 'Hatchback 1.2L Petrol', 'Hatchback', 'UP 16 BX 3358', 'C', 11, 9310, 9870, 25, 'Kowsalya Ravi', false, true, 330000],
  ['HD-MOT-2026-00123', 'Amit Verma', 'अमित वर्मा', 'M', 'hg', 'Compact SUV 1.5L Diesel', 'Compact SUV', 'HR 26 DK 9014', 'B', 18, 27650, 28940, 20, 'Vasanth Raj', false, true, 870000],
];

/** the twelve sample policies */
export function samplePolicies(now: Date): Policy[] {
  return ROWS.map((r, i) => policyOf(r, i, now));
}

/** the sample customers who prefer Hindi or Hinglish */
export function hindiSamplePolicies(now: Date): Policy[] {
  return HINDI_ROWS.map((r, i) => {
    const p = policyOf(r, ROWS.length + i, now);
    // the name in Devanagari is for the Hindi script; there is no Tamil name
    return { ...p, nameTa: p.name, nameByLang: { hi: r[2] } };
  });
}

/** what demo mode loads: the twelve and the Hindi and Hinglish customers */
export function demoPolicies(now: Date): Policy[] {
  return [...samplePolicies(now), ...hindiSamplePolicies(now)];
}

function policyOf(r: Row, i: number, now: Date): Policy {
  const today = istDate(now);
  const [no, name, nameTa, g, lang, vehicle, vtype, reg, ins, offset, last, renewal, ncb, agent, dnc, wa, idv] = r;
  const qf = QUOTE_FACTORS[i % QUOTE_FACTORS.length], h = hashNum(no);
  const others = INSURER_KEYS.filter(k => k !== ins);
  const quotes: Quote[] = [
    { id: 'Q1', ins: others[0], premium: Math.round(renewal * qf[0] / 10) * 10, cover: 'Comprehensive', hl: 'Same cover, zero depreciation included', say: 'with the same cover and zero depreciation included', hlTa: 'அதே கவர், zero depreciation சேர்த்து' },
    { id: 'Q2', ins: others[1], premium: Math.round(renewal * qf[1] / 10) * 10, cover: 'Comprehensive (basic)', hl: 'Basic cover, no add-ons', say: 'with basic cover and no add-ons', hlTa: 'அடிப்படை கவர், add-on எதுவும் இல்லை' },
  ];
  return {
    no, name, nameTa, first: name.split(' ')[0], g, lang, vehicle, vtype, reg,
    last4: reg.replace(/\s/g, '').slice(-4), ins, expiry: addDays(today, offset), last, renewal, ncb, agent, idv,
    dnc, dncReason: dnc ? 'Customer asked not to be contacted (logged ' + fmtShort(addDays(today, -7)) + '). ' + dncRule(agent) : '',
    status: dnc ? 'Do not call' : 'Not contacted', wa,
    phone: PHONE_STARTS[h % PHONE_STARTS.length] + 'XXX XX' + String(100 + (hashNum(no + ':phone') >>> 4) % 900),
    quotes, agreed: null, events: [], closed: null, leadId: null, callbackAt: null,
    urgent: !dnc && offset < 7, link: null, links: [], holdout: false,
    counted: { reached: false, positive: false, link: false },
  };
}
