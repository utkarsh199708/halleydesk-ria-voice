#!/usr/bin/env python3
"""Write a synthetic history of past motor renewals for one broker.

Usage: python3 tools/ml/make_history.py [OUT_CSV] [--rows N] [--seed S]
Default: tools/ml/data/history.csv, 48,000 rows, seed 20261121.

THIS IS NOT REAL DATA. Every row is drawn from the process written below and summarised in
tools/ml/README.md ("The sample history"). A model trained on it learns this process, nothing
about real customers. Each row is one policy, seen on one day of its last 30 days before expiry
(the day the estimate would be made), with what was known on that day, and whether it was then
renewed through the broker (renewed = 1) or not (0).

The process has: realistic base rates (about two in three renew through the broker; two-wheelers
lapse more), interactions between factors, an unobserved loyalty trait and engagement trait (so
no model can be perfect), and empty cells at realistic rates, including a block of older records
migrated without history, where most history fields are empty together.
"""
import os, sys, argparse
import numpy as np
import pandas as pd

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from factors import KEYS, OUTCOME, ID_COL, forbidden_columns  # noqa: E402

TARGET_RATE = 0.66        # share renewed through the broker across the history
MIGRATED_SHARE = 0.08     # older records migrated without history


def sigmoid(z):
    return 1.0 / (1.0 + np.exp(-z))


def generate(n, seed):
    rng = np.random.default_rng(seed)
    U = lambda: rng.random(n)
    N = lambda: rng.standard_normal(n)

    # ---------- vehicle ----------
    cls = rng.choice(np.array(['two_wheeler', 'car', 'commercial']), n, p=[0.40, 0.52, 0.08])
    tw, car, com = cls == 'two_wheeler', cls == 'car', cls == 'commercial'
    age = np.where(tw, rng.gamma(2.0, 2.4, n), np.where(car, rng.gamma(2.2, 2.4, n), rng.gamma(2.5, 2.5, n)))
    age = np.clip(np.round(age), 1, 18).astype(int)
    tp_p = np.where(tw, np.clip(0.15 + 0.05 * age, 0, 0.7), np.where(car, np.clip(0.04 + 0.025 * age, 0, 0.5), 0.20))
    loan_p = np.where(car, np.where(age <= 3, 0.45, np.where(age <= 5, 0.25, 0.05)),
                      np.where(tw, np.where(age <= 2, 0.30, 0.05), np.where(age <= 4, 0.55, 0.15)))
    on_loan = (U() < loan_p).astype(int)
    third = (U() < tp_p) & (on_loan == 0)            # a lender requires comprehensive cover
    cover = np.where(third, 'third_party', 'comprehensive')
    new_value = np.where(car, rng.lognormal(np.log(750000), 0.45, n),
                         np.where(tw, rng.lognormal(np.log(85000), 0.35, n), rng.lognormal(np.log(1400000), 0.40, n)))
    dep = np.select([age <= 1, age == 2, age == 3, age == 4], [0.20, 0.30, 0.40, 0.50], np.minimum(0.5 + 0.05 * (age - 4), 0.8))
    idv = np.round(new_value * (1 - dep), -3)

    # ---------- history with the broker ----------
    years = np.minimum(age, 1 + np.floor(U() ** 1.1 * age)).astype(int)
    claim = (U() < np.where(tw, 0.04, np.where(car, 0.10, 0.16))).astype(int)
    claim_free = np.minimum(age, rng.geometric(0.12, n))
    ncb_steps = np.array([0, 20, 25, 35, 45, 50])
    ncb = np.where(claim == 1, 0, ncb_steps[np.minimum(claim_free, 5)])
    ncb = np.where(third, 0, ncb)                    # no-claim bonus applies to own-damage cover only
    settled = np.where(claim == 1, (U() < 0.72).astype(int), 0)
    unsettled_claim = (claim == 1) & (settled == 0)
    other = np.minimum(rng.poisson(0.15 + 0.06 * years), 4)
    route = np.where(U() < np.where(tw, 0.65, np.where(car, 0.50, 0.35)), 'link', 'advisor')
    lapsed_p = np.where(tw, 0.14, 0.07)
    lapsed = (years >= 2) & (U() < lapsed_p)
    paid_days = np.where(lapsed, -rng.integers(1, 25, n), np.clip(np.round(rng.gamma(1.3, 6.0, n)), 0, 45))
    paid_days = np.where(years >= 2, paid_days, np.nan)  # first renewal with the broker: no earlier renewal

    # ---------- price ----------
    tp_tariff = np.where(car, rng.choice([2094, 3416, 7897], n, p=[0.35, 0.55, 0.10]),
                         np.where(tw, rng.choice([714, 1366], n, p=[0.75, 0.25]), rng.choice([16049, 27186, 44242], n)))
    od_rate = np.where(car, 0.028, np.where(tw, 0.022, 0.030)) * (1 + 0.02 * age)
    od = idv * od_rate * (1 - ncb / 100.0) * 1.08
    premium = np.round((np.where(third, 0, od) + tp_tariff) * 1.18, -1)
    change = rng.normal(3, 5, n) + np.where(claim == 1, rng.normal(22, 8, n), 0) - np.where((claim == 0) & (claim_free <= 5), 3, 0)
    change = np.round(np.clip(change, -25, 70), 1)
    share = np.round(premium / idv * 100, 2)
    saving = np.clip(rng.normal(5, 4, n) + 0.35 * np.maximum(change - 5, 0) - np.where(third, 2, 0), 0, 40)
    saving = np.where(U() < 0.82, np.round(saving, 1), np.nan)   # no other quote obtained for some policies
    needs_change = (U() < 0.02 + 0.04 * (age > 10) + 0.05 * com + 0.04 * unsettled_claim).astype(int)

    # ---------- relationship ----------
    n_adv = 80
    adv_q = rng.normal(0, 0.35, n_adv)
    adv_rate = np.clip(np.round(72 + 18 * adv_q + rng.normal(0, 3, n_adv)), 35, 97)
    adv = rng.integers(0, n_adv, n)
    advisor_q, advisor_rate = adv_q[adv], adv_rate[adv]
    complaint = (U() < 0.03 + 0.18 * unsettled_claim + 0.02 * (change > 15)).astype(int)

    # ---------- timing ----------
    month = rng.integers(1, 13, n)
    day = rng.integers(1, 31, n)
    part = np.where(day <= 10, 'start', np.where(day <= 20, 'middle', 'end'))
    days_left = rng.integers(0, 31, n)

    # ---------- unobserved traits ----------
    loyal = N()
    engage = 0.5 * loyal + np.sqrt(0.75) * N()

    # ---------- propensity before this cycle's contact (log-odds) ----------
    price_sens = np.where(on_loan == 1, 0.4, 1.0) * np.where(years >= 5, 0.75, 1.0)   # interactions
    price_term = -price_sens * (0.02 * change + 0.03 * np.maximum(change - 10, 0))
    age_term = np.where(tw, -0.12 * np.maximum(age - 3, 0), np.where(car, -0.04 * np.maximum(age - 7, 0), -0.03 * np.maximum(age - 8, 0)))
    paid_term = np.select([np.isnan(paid_days), paid_days < 0, paid_days >= 15, paid_days >= 3],
                          [-0.15, -0.7, 0.45, 0.2], 0.0) - np.where(lapsed & tw, 0.3, 0)
    eta0 = (np.where(tw, -0.55, np.where(com, -0.10, 0.0))
            + 0.35 * np.log(years)
            + paid_term
            - 0.45 * claim + 0.55 * settled
            + 0.010 * ncb
            + 0.30 * np.minimum(other, 3)
            + np.where(route == 'advisor', 0.20, 0.0)
            + price_term
            - 0.025 * np.nan_to_num(saving, nan=5.0)
            - 0.25 * np.maximum(share - 3.0, 0)
            - 0.60 * needs_change
            + age_term
            - 0.35 * third
            + 0.60 * on_loan
            + 0.03 * (advisor_rate - 72) + 0.4 * advisor_q
            - 0.80 * complaint
            + np.where(month == 3, 0.15, np.where((month == 10) | (month == 11), -0.15, 0.0))
            + np.where(part == 'end', -0.12, np.where(part == 'start', 0.05, 0.0))
            + 0.9 * loyal)
    c0 = eta0 - eta0.mean()

    # ---------- contact this cycle, up to the day the row was seen ----------
    phone_valid = (U() < 0.955).astype(int)
    whatsapp = (U() < np.where(tw, 0.78, 0.84)).astype(int)
    reach_p = np.where(phone_valid == 1, sigmoid(-0.1 + 0.9 * engage), 0.0)
    milestones = (days_left <= 30).astype(int) + (days_left <= 15) + (days_left <= 7)
    calls = np.zeros(n, int); answered = np.zeros(n, int)
    for m in range(1, 4):
        run = (milestones >= m) & (answered == 0) & (U() < 0.85)
        for _ in range(3):  # up to three tries per reminder, as in the product's Rules
            tryit = run & (answered == 0)
            calls += tryit
            hit = tryit & (U() < reach_p)
            answered = np.maximum(answered, hit.astype(int))
    calls = np.minimum(calls, 9)
    declined = ((answered == 1) & (U() < sigmoid(-1.6 - 1.1 * c0))).astype(int)
    callback = ((answered == 1) & (declined == 0) & (U() < 0.22)).astype(int)
    link_sent = np.where((answered == 1) & (declined == 0), U() < sigmoid(0.4 + 0.9 * c0), (whatsapp == 1) & (U() < 0.18))
    opened = link_sent & (U() < sigmoid(-0.2 + 0.7 * c0 + 0.5 * engage))
    link = np.where(opened, 'opened', np.where(link_sent, 'sent', 'none'))
    replied = ((whatsapp == 1) & (U() < sigmoid(-1.3 + 0.8 * engage + 0.3 * c0))).astype(int)

    eta = (eta0
           + 0.45 * answered + 0.35 * answered * (change > 10)      # a call helps more when the price rose
           - 2.40 * declined + 0.30 * callback
           + np.where(link == 'opened', 1.6, np.where(link == 'sent', 0.9, 0.0))
           + 0.35 * replied
           - 0.12 * calls * (1 - answered) - 0.06 * calls * answered     # needing many tries is a sign of low engagement
           - 0.80 * (1 - phone_valid) + 0.15 * whatsapp
           + 0.025 * days_left)                                        # still open with few days left: harder
    # intercept chosen so that about TARGET_RATE renew
    lo, hi = -6.0, 6.0
    for _ in range(60):
        mid = (lo + hi) / 2
        if sigmoid(eta + mid).mean() < TARGET_RATE: lo = mid
        else: hi = mid
    p_true = sigmoid(eta + (lo + hi) / 2)
    renewed = (U() < p_true).astype(int)

    df = pd.DataFrame({
        ID_COL: ['H%06d' % (i + 1) for i in range(n)],
        'years_with_us': years.astype(float), 'paid_days_before_expiry_last_year': paid_days,
        'claim_last_year': claim.astype(float), 'ncb_percent': ncb.astype(float), 'other_policies': other.astype(float),
        'last_payment_route': route.astype(object),
        'premium_change_pct': change, 'premium_to_idv_pct': share, 'best_quote_saving_pct': saving,
        'needs_insurer_change': needs_change.astype(float),
        'vehicle_class': cls.astype(object), 'vehicle_age': age.astype(float), 'idv': idv, 'cover_type': cover.astype(object),
        'on_loan': on_loan.astype(float),
        'days_left': days_left.astype(float), 'calls_attempted': calls.astype(float), 'call_answered': answered.astype(float),
        'declined_on_call': declined.astype(float), 'callback_booked': callback.astype(float), 'message_replied': replied.astype(float),
        'link_status': link.astype(object), 'whatsapp': whatsapp.astype(float), 'phone_valid': phone_valid.astype(float),
        'advisor_renewal_rate': advisor_rate.astype(float), 'complaint_last_year': complaint.astype(float),
        'claim_settled_last_year': settled.astype(float),
        'expiry_month': month.astype(float), 'expiry_month_part': part.astype(object),
        OUTCOME: renewed,
    })

    # ---------- empty cells ----------
    def blank(col, mask):
        df.loc[mask, col] = np.nan
    mcar = {'years_with_us': 0.01, 'paid_days_before_expiry_last_year': 0.04, 'claim_last_year': 0.02, 'ncb_percent': 0.01,
            'other_policies': 0.06, 'last_payment_route': 0.05, 'premium_change_pct': 0.005, 'needs_insurer_change': 0.02,
            'vehicle_class': 0.005, 'vehicle_age': 0.05, 'idv': 0.03, 'cover_type': 0.02, 'on_loan': 0.08,
            'calls_attempted': 0.01, 'call_answered': 0.01, 'declined_on_call': 0.01, 'callback_booked': 0.01,
            'message_replied': 0.10, 'link_status': 0.02, 'whatsapp': 0.03, 'phone_valid': 0.01,
            'advisor_renewal_rate': 0.05, 'complaint_last_year': 0.06, 'claim_settled_last_year': 0.04}
    for col, r in mcar.items():
        blank(col, U() < r)
    # not missing at random: payment details are lost more often for customers who lapsed last year
    blank('last_payment_route', lapsed & (U() < 0.10))
    # insured value missing means the share of insured value cannot be worked out either
    blank('premium_to_idv_pct', df['idv'].isna().values)
    # older records migrated without history: most history, vehicle and relationship fields empty together
    mig = U() < MIGRATED_SHARE
    for col in ['years_with_us', 'paid_days_before_expiry_last_year', 'claim_last_year', 'other_policies', 'last_payment_route',
                'vehicle_age', 'cover_type', 'on_loan', 'advisor_renewal_rate', 'complaint_last_year', 'claim_settled_last_year',
                'idv', 'premium_to_idv_pct', 'message_replied']:
        blank(col, mig)
    return df, p_true


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('out', nargs='?', default=os.path.join(HERE, 'data', 'history.csv'))
    ap.add_argument('--rows', type=int, default=48000)
    ap.add_argument('--seed', type=int, default=20261121)
    a = ap.parse_args()
    if a.rows < 40000:
        sys.exit('Use at least 40,000 rows.')
    df, p_true = generate(a.rows, a.seed)
    assert list(df.columns) == [ID_COL] + KEYS + [OUTCOME], 'columns out of step with factors.py'
    assert not forbidden_columns(df.columns), 'an attribute that must not be used is in the data'
    os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
    df.to_csv(a.out, index=False)
    from sklearn.metrics import roc_auc_score
    import json
    json.dump(dict(rows=len(df), seed=a.seed, renewRate=float(df[OUTCOME].mean()), ceilingAuc=round(float(roc_auc_score(df[OUTCOME], p_true)), 4)),
              open(os.path.splitext(a.out)[0] + '_meta.json', 'w'), indent=1)
    tw = df['vehicle_class'] == 'two_wheeler'
    print('wrote %s: %d rows, renewed %.1f%% (two-wheelers %.1f%%, cars %.1f%%), cells empty %.1f%%, best possible ROC AUC with the true process %.3f'
          % (a.out, len(df), 100 * df[OUTCOME].mean(), 100 * df.loc[tw, OUTCOME].mean(), 100 * df.loc[df['vehicle_class'] == 'car', OUTCOME].mean(),
             100 * df[KEYS].isna().values.mean(), __import__('sklearn.metrics', fromlist=['x']).roc_auc_score(df[OUTCOME], p_true)))


if __name__ == '__main__':
    main()
