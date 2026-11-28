"""Factor definitions shared by make_history.py, train.py and train_on_your_data.py.

Every factor is one column of the history CSV. A factor is either
  'bins'   numeric, cut at fixed edges: bin i holds values with edges[i-1] <= x < edges[i]
  'levels' categorical, each bin lists the values it holds
and always has one more bin, "not supplied", for an empty cell. The browser scorer
(src/js/score.js) reads the same definitions from SCORE_MODEL, so Python and the page
put every value in the same bin.

Attributes that are never used, and must not appear in the data at all:
gender, name, religion, caste, language, the customer's age, address.
"""

GROUPS = [
    ('history', 'History with you'),
    ('price', 'Price'),
    ('vehicle', 'Vehicle and cover'),
    ('contact', 'Contact this cycle'),
    ('relationship', 'Relationship'),
    ('timing', 'Timing'),
]

YES_NO = dict(kind='bins', edges=[0.5], labels=['No', 'Yes'])

FACTORS = [
    # ---------------- History with the broker ----------------
    dict(key='years_with_us', clip=[1, 30], group='history', label='Years with you',
         source='Policy system: first policy date for this customer',
         kind='bins', edges=[2, 3, 5, 8],
         labels=['1 year (first renewal with you)', '2 years', '3 to 4 years', '5 to 7 years', '8 years or more']),
    dict(key='paid_days_before_expiry_last_year', clip=[-60, 60], group='history', label='When last year\'s renewal was paid',
         source='Policy system: last year\'s payment date against last year\'s expiry date (negative if paid after expiry)',
         kind='bins', edges=[0, 3, 8, 15],
         labels=['Lapsed, revived after expiry', '0 to 2 days before expiry', '3 to 7 days before', '8 to 14 days before', '15 days or more before']),
    dict(key='claim_last_year', group='history', label='Claim in the last policy year',
         source='Claims register, or the no-claim bonus reset on the insurer\'s renewal notice', **YES_NO),
    dict(key='ncb_percent', clip=[0, 65], group='history', label='No-claim bonus',
         source='Insurer\'s renewal notice', kind='bins', edges=[20, 35, 50],
         labels=['0%', '20 to 25%', '35 to 45%', '50%']),
    dict(key='other_policies', clip=[0, 10], group='history', label='Other policies held through you',
         source='Policy system: active policies for the same customer (health, life, other vehicles)',
         kind='bins', edges=[1, 2], labels=['None', 'One', 'Two or more']),
    dict(key='last_payment_route', group='history', label='How last year\'s premium was paid',
         source='Payment records: payment link or through the advisor (cash, cheque, transfer)',
         kind='levels', levels=[['link'], ['advisor']], labels=['By payment link', 'Through the advisor']),
    # ---------------- Price ----------------
    dict(key='premium_change_pct', clip=[-40, 100], group='price', label='Change in premium against last year',
         source='Renewal notice premium against last year\'s premium',
         kind='bins', edges=[-5, 0.5, 5, 10, 20],
         labels=['Down 5% or more', 'About the same or a little lower', 'Up less than 5%', 'Up 5 to 10%', 'Up 10 to 20%', 'Up 20% or more']),
    dict(key='premium_to_idv_pct', clip=[0, 25], group='price', label='Premium as a share of insured value',
         source='Renewal premium divided by the insured declared value on the renewal notice',
         kind='bins', edges=[2, 3, 4.5, 7],
         labels=['Under 2%', '2 to 3%', '3 to 4.5%', '4.5 to 7%', '7% or more']),
    dict(key='best_quote_saving_pct', clip=[0, 50], group='price', label='How much cheaper the best other quote is',
         source='Quotes from other insurers for the same vehicle and cover',
         kind='bins', edges=[2, 5, 10, 15],
         labels=['Under 2% cheaper', '2 to 5% cheaper', '5 to 10% cheaper', '10 to 15% cheaper', '15% or more cheaper']),
    dict(key='needs_insurer_change', group='price', label='Renewal needs a change of insurer',
         source='Renewal notice: the current insurer has not offered renewal', **YES_NO),
    # ---------------- Vehicle and cover ----------------
    dict(key='vehicle_class', group='vehicle', label='Vehicle type',
         source='Policy schedule: vehicle class', kind='levels',
         levels=[['two_wheeler'], ['car'], ['commercial']], labels=['Two-wheeler', 'Car', 'Commercial vehicle']),
    dict(key='vehicle_age', clip=[0, 30], group='vehicle', label='Vehicle age',
         source='Policy schedule: year of manufacture or registration', kind='bins', edges=[3, 6, 9, 12],
         labels=['1 to 2 years', '3 to 5 years', '6 to 8 years', '9 to 11 years', '12 years or more']),
    dict(key='idv', clip=[10000, 5000000], group='vehicle', label='Insured value',
         source='Renewal notice: insured declared value', kind='bins', edges=[100000, 300000, 600000, 1000000],
         labels=['Under 1 lakh', '1 to 3 lakh', '3 to 6 lakh', '6 to 10 lakh', '10 lakh or more']),
    dict(key='cover_type', group='vehicle', label='Cover',
         source='Policy schedule: package (comprehensive) or liability only', kind='levels',
         levels=[['comprehensive'], ['third_party']], labels=['Comprehensive', 'Third-party only']),
    dict(key='on_loan', group='vehicle', label='Vehicle on a loan',
         source='Policy schedule: hypothecation to a lender', **YES_NO),
    # ---------------- Contact this cycle ----------------
    dict(key='days_left', clip=[0, 30], group='contact', label='Days left to expiry',
         source='Expiry date on the renewal list', kind='bins', edges=[4, 8, 15, 23],
         labels=['0 to 3 days', '4 to 7 days', '8 to 14 days', '15 to 22 days', '23 to 30 days']),
    dict(key='calls_attempted', clip=[0, 10], group='contact', label='Calls tried this cycle',
         source='Call log', kind='bins', edges=[1, 2, 4, 7], labels=['None', 'One', 'Two or three', 'Four to six', 'Seven or more']),
    dict(key='call_answered', group='contact', label='Answered a call this cycle', source='Call log', **YES_NO),
    dict(key='declined_on_call', group='contact', label='Said no on a call this cycle', source='Call log: outcome', **YES_NO),
    dict(key='callback_booked', group='contact', label='Callback booked', source='Call log: outcome', **YES_NO),
    dict(key='message_replied', group='contact', label='Read or replied to a message',
         source='WhatsApp or SMS provider: read and reply receipts', **YES_NO),
    dict(key='link_status', group='contact', label='Payment link',
         source='Payment link provider: sent and opened', kind='levels',
         levels=[['none'], ['sent'], ['opened']], labels=['No link sent', 'Sent, not opened', 'Opened']),
    dict(key='whatsapp', group='contact', label='Reachable on WhatsApp',
         source='Customer record: WhatsApp consent', **YES_NO),
    dict(key='phone_valid', group='contact', label='Phone number works',
         source='Customer record and call log (a number that reached someone else is not valid)', **YES_NO),
    # ---------------- Relationship ----------------
    dict(key='advisor_renewal_rate', clip=[0, 100], group='relationship', label='Advisor\'s past renewal rate',
         source='Last year\'s renewals by owning advisor or POSP', kind='bins', edges=[60, 70, 80],
         labels=['Under 60%', '60 to 69%', '70 to 79%', '80% or more']),
    dict(key='complaint_last_year', group='relationship', label='Complaint in the last year',
         source='Grievance register', **YES_NO),
    dict(key='claim_settled_last_year', group='relationship', label='Claim settled in the last year',
         source='Claims register: a claim paid in the last year', **YES_NO),
    # ---------------- Timing ----------------
    dict(key='expiry_month', group='timing', label='Month of expiry',
         source='Expiry date', kind='levels', levels=[[3], [10, 11], [1, 2, 4, 5, 6, 7, 8, 9, 12]],
         labels=['March', 'October or November', 'Another month']),
    dict(key='expiry_month_part', group='timing', label='Start or end of the month',
         source='Expiry date: day 1 to 10, 11 to 20, or 21 onwards', kind='levels',
         levels=[['start'], ['middle'], ['end']], labels=['Start of the month', 'Middle of the month', 'End of the month']),
]
# The effect shown for a contact factor is measured from "not contacted yet", so it shows what this cycle's contact has
# changed. Every other factor's effect is measured from the average of the training rows.
CONTACT_BASELINE = {'calls_attempted': 0, 'call_answered': 0, 'declined_on_call': 0, 'callback_booked': 0, 'link_status': 'none'}
KEYS = [f['key'] for f in FACTORS]
BY_KEY = {f['key']: f for f in FACTORS}
CATEGORICAL = [f['key'] for f in FACTORS if f['kind'] == 'levels' and not isinstance(f['levels'][0][0], (int, float))]
OUTCOME = 'renewed'
ID_COL = 'policy_ref'

# Never inputs, never in the data. Column names are split on '_' and checked token by token.
FORBIDDEN_TOKENS = {'gender', 'sex', 'name', 'religion', 'caste', 'community', 'language', 'lang', 'dob', 'birth',
                    'address', 'pincode', 'pin', 'city', 'locality', 'street', 'title', 'salutation'}
FORBIDDEN_EXACT = {'age', 'customer_age', 'age_of_customer', 'insured_age', 'owner_age'}
NOT_USED = ['Gender', 'Name', 'Religion', 'Caste', 'Language', 'Age of the customer', 'Address']


def forbidden_columns(columns):
    bad = []
    for c in columns:
        lc = str(c).strip().lower()
        toks = set(lc.replace('-', '_').replace(' ', '_').split('_'))
        if lc in FORBIDDEN_EXACT or toks & FORBIDDEN_TOKENS or (lc.endswith('_age') and lc != 'vehicle_age'):
            bad.append(c)
    return bad


def clipped(f, v):
    """Numeric value held inside the factor's fixed range (used by the linear model and the trees; bands are unaffected)."""
    lo, hi = f.get('clip', [None, None])
    if lo is not None and v < lo: return float(lo)
    if hi is not None and v > hi: return float(hi)
    return float(v)


def bin_index(f, x):
    """Index of the bin for value x; len(labels) means "not supplied". Matches binIndex() in score.js."""
    import math
    nb = len(f['labels'])
    if x is None:
        return nb
    if isinstance(x, float) and math.isnan(x):
        return nb
    if f['kind'] == 'bins':
        try:
            v = float(x)
        except (TypeError, ValueError):
            return nb
        if math.isnan(v):
            return nb
        return sum(1 for e in f['edges'] if v >= e)
    for i, vals in enumerate(f['levels']):
        for val in vals:
            if isinstance(val, (int, float)) and not isinstance(val, bool):
                try:
                    if float(x) == float(val):
                        return i
                except (TypeError, ValueError):
                    pass
            elif str(x) == val:
                return i
    return nb
