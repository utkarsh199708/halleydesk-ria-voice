# Renewal likelihood: training pipeline

The "Renewal likelihood" screen estimates how likely each customer is to renew through the broker this cycle.
**There is no real customer history in this demo.** The model in the page is trained on a synthetic history that we
generate from a process written down below, so it learns that process and nothing about real customers. In live use the
same comparison runs on the broker's own past renewals (`train_on_your_data.py`), and the model is tested against what
actually happened before anyone relies on it.

| File | What it does |
|---|---|
| `factors.py` | The 29 factors: group, label, where each comes from in a broker's records, bands, fixed input ranges, and the attributes that must never appear. Shared by every script and copied into the page model. |
| `make_history.py` | Writes `data/history.csv`: 48,000 synthetic past renewals (seed 20261121) and `data/history_meta.json`. |
| `train.py` | Compares eight algorithms on a fixed split and 5-fold cross-validation, chooses one by a rule fixed in advance, and writes `report.md`, `test_vectors.json` and `src/js/score-model.js`. |
| `train_on_your_data.py` | The same comparison on a broker's own history CSV (expected columns below). |
| `shots.py` | Screenshots of the screen at 1440, 1024 and 390 px (sample list, after calls, imported list, 200 policies). |
| `../score-test.py` | Browser test: the page matches `test_vectors.json` to 1e-6, bands, ordering, missing inputs, POSP visibility, export. |

Run, from the project root:

```
python3 tools/ml/make_history.py           # about 5 s
python3 tools/ml/train.py                  # about 3 to 4 minutes on 2 cores; writes tools/ml/score-model.js
python3 tools/ml/install_model.py tools/ml/score-model.js   # into src/core/scoring/model.ts and web-src/js/score-model.js
npx vitest run src/core/scoring
```

In this repository (the product) the browser does not score: the server does, from `src/core/scoring/model.ts`.
`shots.py` and `tools/score-test.py` belong to the demo and are not used here. For a broker's own history, follow
`docs/MODEL.md`.

## The factors

Inputs come from three places on the page. **Page**: what the policy already carries (premiums, quotes, insured value,
expiry, calls in the call log, WhatsApp consent). **Sample value**: for the built-in sample list only, history the page
does not hold is made up from a hash of the policy number, consistent with the rest of the record (a no-claim bonus of 0
after several years means a claim last year; vehicle age is at least the claim-free years), and labelled "Sample value"
on screen. **From your list**: an imported CSV may carry any factor as a column with the factor's name (for example
`years_with_us`, `claim_last_year`, `paid_days_before_expiry_last_year`, `other_policies`, `vehicle_age`, `on_loan`,
`cover_type`, `advisor_renewal_rate`, `complaint_last_year`); anything not supplied is scored as "not supplied", never
guessed.

| Group | Factor (column) | Where it comes from in a broker's records | Sample list | Imported list |
|---|---|---|---|---|
| History | `years_with_us` | Policy system: first policy date | sample value | from list or not supplied |
| History | `paid_days_before_expiry_last_year` (negative = lapsed and revived) | Last year's payment date against expiry | sample value (empty in the first year) | from list or not supplied |
| History | `claim_last_year` | Claims register, or NCB reset on the renewal notice | sample value, from NCB | from list or not supplied |
| History | `ncb_percent` | Insurer's renewal notice | page | page (the NCB column) |
| History | `other_policies` | Policy system: other active policies | sample value | from list or not supplied |
| History | `last_payment_route` (link, advisor) | Payment records | sample value | from list or not supplied |
| Price | `premium_change_pct` | Renewal premium against last year's | page | page |
| Price | `premium_to_idv_pct` | Renewal premium / insured declared value | page | from `idv` column or not supplied |
| Price | `best_quote_saving_pct` | Other insurers' quotes | page (quotes) | page if quotes are in the list |
| Price | `needs_insurer_change` | Renewal notice: current insurer not renewing | page: the current insurer quoted a renewal premium, so 0 | page |
| Vehicle | `vehicle_class` (two_wheeler, car, commercial) | Policy schedule | page (vehicle type) | page, from the vehicle text |
| Vehicle | `vehicle_age` | Year of manufacture | sample value | from list or not supplied |
| Vehicle | `idv` | Renewal notice | page | from list or not supplied |
| Vehicle | `cover_type` (comprehensive, third_party) | Policy schedule | sample value | from list or not supplied |
| Vehicle | `on_loan` | Hypothecation on the schedule | sample value | from list or not supplied |
| Contact | `days_left` | Expiry date | page | page |
| Contact | `calls_attempted` | Call log (a sample no-answer counts as the attempts it records) | page | page |
| Contact | `call_answered`, `declined_on_call`, `callback_booked` | Call log outcomes | page | page |
| Contact | `message_replied` | WhatsApp/SMS provider receipts | not supplied: the demo does not track replies | not supplied |
| Contact | `link_status` (none, sent, opened) | Payment link provider | page; "opened" for links already out in the sample is a sample value | page (sent or none) |
| Contact | `whatsapp`, `phone_valid` | Customer record, call log | page | page |
| Relationship | `advisor_renewal_rate` | Last year's renewals by owner | sample value (by advisor name) | from list or not supplied |
| Relationship | `complaint_last_year` | Grievance register | sample value | from list or not supplied |
| Relationship | `claim_settled_last_year` | Claims register | sample value | from list or not supplied |
| Timing | `expiry_month`, `expiry_month_part` | Expiry date | page | page |

**Never used, and absent from the data:** gender, name, religion, caste, language, the customer's age, address.
`train.py` refuses a file with any column whose name looks like one of them (`factors.forbidden_columns`). The
customer's language is on the page for the call; the model does not read it.

## The sample history (data-generating process)

Each row is one policy seen on one day in its last 30 days before expiry, with what was known that day, and whether it
was then renewed through the broker. Effects are on the log-odds scale; an intercept is set so that 66% renew.

| Assumption | Value in `make_history.py` |
|---|---|
| Rows, seed | 48,000; seed 20261121 |
| Mix of vehicles | 40% two-wheeler, 52% car, 8% commercial |
| Renewed through the broker | 66% overall; about 55% of two-wheelers and 77% of cars (two-wheelers lapse more) |
| Vehicle age | gamma, mean about 5 years, 1 to 18 |
| Third-party only | two-wheelers 15% + 5% a year of age (up to 70%), cars 4% + 2.5% a year, commercial 20%; never when on a loan |
| On a loan | cars 45% up to 3 years old, 25% at 4 to 5, 5% after; two-wheelers 30% up to 2 years; commercial 55% up to 4 |
| Insured value | new value (car about 7.5 lakh, two-wheeler 85,000, commercial 14 lakh) less the depreciation schedule (20% at 1 year to 50% at 4, then 5% a year to 80%) |
| Premium | own-damage rate times insured value times (1 − NCB) plus add-ons, plus the third-party tariff, plus 18% GST |
| Claim last year | two-wheeler 4%, car 10%, commercial 16%; a claim resets NCB to 0 and adds about 22% to the premium |
| Claim settled | 72% of claims; an unsettled claim raises the chance of a complaint by 18 points |
| Years with the broker | 1 to vehicle age; about a third are in their first renewal with the broker (no earlier renewal to time) |
| Lapsed last year and revived | 7% (two-wheelers 14%) of customers with an earlier renewal |
| Other quotes | obtained for 82%; saving about 5% plus 0.35 × any premium rise above 5% |
| Advisors | 80 advisors; past renewal rates 35% to 97%, centred on 72% |
| Effects (log-odds) | two-wheeler −0.55; +0.35 × log(years); paid 15+ days early +0.45, 3 to 14 days +0.2, lapsed −0.7 (−1.0 for two-wheelers); claim −0.45, settled +0.55; NCB +0.01 a point; other policies +0.3 each (up to 3); paid through advisor +0.2; premium rise −0.02 a point and −0.03 more a point above 10%; saving −0.025 a point; premium above 3% of insured value −0.25 a point; needs a new insurer −0.6; old two-wheelers −0.12 a year after 3, old cars −0.04 a year after 7; third-party only −0.35; on a loan +0.6; advisor's rate +0.03 a point; complaint −0.8; March +0.15, October and November −0.15; end of month −0.12 |
| Interactions | price rise matters 60% less on a loan and 25% less after 5 years with the broker; an answered call adds 0.35 more when the premium rose over 10%; lapsing hurts two-wheelers more; claim and settled claim together; many tries before an answer is a sign of low engagement |
| Unobserved | a loyalty trait (+0.9 per standard deviation) and an engagement trait correlated with it (0.5) that drives answering, replies and opening links. No model can see these, so the best possible ROC AUC with the true process is about 0.91 (`data/history_meta.json`). |
| Contact this cycle | reminders at 30, 15 and 7 days before expiry, up to 3 tries each; answering depends on engagement; a "no" on the call depends on the propensity; links follow a yes (or go by message to 18% of WhatsApp customers); effects: answered +0.45, said no −2.4, callback +0.3, link sent +0.9, opened +1.6, replied +0.35, each unanswered try −0.12, no valid phone −0.8; still open with few days left is a bad sign (+0.025 per day left) |
| Empty cells, at random | 0.5% to 10% depending on the field (message receipts 10%, on a loan 8%, other policies 6%, vehicle age 5%, complaint 6%) |
| Empty cells, not at random | last year's payment route is lost more often for customers who lapsed last year |
| Migrated records | 8% of rows are older records moved over without history: years, last year's payment, claims, other policies, route, vehicle age, cover, loan, insured value, advisor's rate, complaint and message receipts are empty together (like an imported list) |

These are plausible, not measured. The real sizes of these effects, and even some directions, are what a broker's own
history would tell us.

## The comparison and the choice

`train.py` splits the history once (80% training, 20% held out, stratified, seed 7), runs 5-fold cross-validation on the
training part, and reports for logistic regression, a scorecard (logistic regression on banded factors), a decision tree,
a random forest, histogram gradient boosting, naive Bayes, k-nearest neighbours and a small neural network: ROC AUC,
precision-recall AUC, Brier score, log loss, calibration by tenth, lift in the top fifth and the share of non-renewals
in the lowest fifth. Trees and boosting take empty cells natively; the others get median filling plus a "was empty"
indicator, and the scorecard and naive Bayes have a "not supplied" band.

**Rule, fixed before training.** Only models that explain each estimate factor by factor (the estimate is the logistic
of a sum of one effect per factor) and run in the page are eligible: logistic regression, the scorecard and naive Bayes.
Among them ship the lowest Brier score on the held-out set, provided no tenth is more than 5 points from its estimate. If
a less explainable model ranks better by 0.01 ROC AUC or more on the test set and in cross-validation, say so in the
report and on the screen, and still ship the explainable one with the gap shown. Results and the choice are in
`report.md`.

## How the page scores

`src/js/score-model.js` holds, per factor: its bands or levels, fixed input range, the weight per band (or, for a linear
factor, the coefficient, centre and the constant for "supplied"), the weight for "not supplied", and the reference used
to show effects (the training average; for contact this cycle, "not contacted yet"). Plus the intercept, the comparison
summary, the training date, row counts and `synthetic: true`. `renewalScore(p)` in `src/js/score.js` adds the weights
exactly as `train.py` does; `tools/score-test.py` checks 63 rows of `test_vectors.json` (including every input missing,
values on band edges and values far outside the ranges) to 1e-6.

Bands on the screen: very likely 80% or more, likely 60 to 79%, uncertain 40 to 59%, unlikely under 40%.

## Expected columns for `train_on_your_data.py`

One row per past renewal, as seen on one day in the last 30 days before expiry (take one snapshot per policy, for
example the day the first reminder went out, so that no policy counts twice), with `renewed` = 1 if it was renewed through
you and 0 if not. The other columns are the factor keys above, with these values:

| Column | Values |
|---|---|
| `years_with_us`, `other_policies`, `vehicle_age`, `days_left`, `calls_attempted` | whole numbers |
| `paid_days_before_expiry_last_year` | days before last year's expiry the premium was paid; negative if paid after expiry; empty in the first year |
| `ncb_percent`, `premium_change_pct`, `premium_to_idv_pct`, `best_quote_saving_pct`, `advisor_renewal_rate` | numbers in percent |
| `idv` | rupees |
| `claim_last_year`, `needs_insurer_change`, `on_loan`, `call_answered`, `declined_on_call`, `callback_booked`, `message_replied`, `whatsapp`, `phone_valid`, `complaint_last_year`, `claim_settled_last_year` | 1 or 0 |
| `last_payment_route` | `link` or `advisor` |
| `vehicle_class` | `two_wheeler`, `car` or `commercial` |
| `cover_type` | `comprehensive` or `third_party` |
| `link_status` | `none`, `sent` or `opened` |
| `expiry_month` | 1 to 12 |
| `expiry_month_part` | `start` (day 1 to 10), `middle` (11 to 20), `end` (21 on) |

A column you do not have can be left out: it is treated as never supplied. An empty cell is "not supplied". The script
needs at least 2,000 rows and refuses any column for gender, name, religion, caste, language, the customer's age or
address. Its output goes to `tools/ml/your_model/` and replaces the page model only with `--use-in-page`.

Before relying on a model trained this way: read `report.md`; score the next month's renewals and compare with what
happened; check estimates and outcomes by language and area for unequal treatment through other inputs; retrain each
quarter.
