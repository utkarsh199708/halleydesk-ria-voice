# Renewal likelihood: model comparison

**Everything below is measured on sample history.** The history is synthetic: 48,000 rows drawn from the process in `make_history.py` (assumptions in `README.md`). The models learn that process. Nothing here shows that any model predicts real customers. In live use the same comparison is run on the broker's own past renewals (`train_on_your_data.py`) and the shipped model is tested against what actually happened before anyone relies on it.

Trained 2026-11-21. Fixed split: 38400 rows for training, 9600 held out for the test (stratified, seed 7). Cross-validation: 5 folds on the training rows. Renewed share: 66.1%.

Attributes checked and absent from the data: gender, name, religion, caste, language, age of the customer, address. The training script refuses a file that has any of them.

## Comparison on the held-out test set

| Model | Explains each estimate factor by factor | ROC AUC | CV ROC AUC (mean ± sd) | PR AUC | Brier | Log loss | Worst tenth gap | Lift in top fifth | Non-renewals in lowest fifth |
|---|---|---|---|---|---|---|---|---|---|
| Logistic regression **(shipped)** | yes | 0.8897 | 0.8871 ± 0.0043 | 0.9364 | 0.1239 | 0.3889 | 2.2 pts | 1.49 | 51% |
| Scorecard (logistic regression on banded factors) | yes | 0.8892 | 0.8855 ± 0.0043 | 0.9363 | 0.1243 | 0.3899 | 1.5 pts | 1.49 | 51% |
| Decision tree | no | 0.8672 | 0.8670 ± 0.0042 | 0.9164 | 0.1358 | 0.4218 | 2.2 pts | 1.48 | 50% |
| Random forest | no | 0.8848 | 0.8824 ± 0.0043 | 0.9324 | 0.1273 | 0.4008 | 6.7 pts | 1.48 | 51% |
| Gradient boosting (histogram-based) | no | 0.8868 | 0.8843 ± 0.0042 | 0.9339 | 0.1256 | 0.3944 | 1.7 pts | 1.49 | 51% |
| Naive Bayes | yes | 0.8697 | 0.8676 ± 0.0042 | 0.9239 | 0.1438 | 0.4688 | 16.6 pts | 1.47 | 49% |
| k-nearest neighbours | no | 0.8574 | 0.8541 ± 0.0062 | 0.9085 | 0.1425 | 0.4447 | 15.1 pts | 1.45 | 49% |
| Small neural network | no | 0.8860 | 0.8834 ± 0.0043 | 0.9333 | 0.1261 | 0.3952 | 3.4 pts | 1.49 | 51% |

ROC AUC: chance that a renewer gets a higher estimate than a non-renewer (0.5 is a coin toss). PR AUC: average precision for "renews". Brier: mean squared gap between estimate and outcome (lower is better). Worst tenth gap: test rows sorted by estimate into ten equal groups; the largest gap between the average estimate and the actual renewal rate in a group. Lift in top fifth: renewal rate among the fifth with the highest estimates, divided by the overall rate (the ceiling is 1.51, so with two in three renewing this measure barely separates the models). Non-renewals in lowest fifth: share of all customers who did not renew that sit in the fifth with the lowest estimates (the advisor's call list; a random fifth would hold 20%).

## The choice

Rule, fixed before training: Only models that explain each estimate factor by factor and run in the page are eligible (logistic regression, scorecard, naive Bayes). Among them the one with the lowest Brier score on the held-out test set is shipped, provided no tenth of the test set is more than 5 points from its average estimate. If a less explainable model ranks customers better by 0.01 ROC AUC or more on the test set and in cross-validation, the gap is reported and the explainable model is still shipped.

**Shipped: Logistic regression.** Logistic regression has the lowest Brier score (0.1239) of the models that explain each estimate factor by factor, and every tenth of the test set is within 2.2 points of its estimate.

### Calibration of the shipped model, by tenth of the test set

| Tenth | Rows | Average estimate | Actually renewed | Gap |
|---|---|---|---|---|
| 1 | 960 | 6.3% | 7.2% | +0.9 pts |
| 2 | 960 | 20.4% | 19.4% | -1.0 pts |
| 3 | 960 | 43.0% | 41.8% | -1.3 pts |
| 4 | 960 | 59.7% | 58.2% | -1.5 pts |
| 5 | 960 | 71.4% | 73.6% | +2.2 pts |
| 6 | 960 | 81.0% | 82.1% | +1.1 pts |
| 7 | 960 | 88.7% | 87.8% | -0.9 pts |
| 8 | 960 | 94.1% | 94.1% | -0.1 pts |
| 9 | 960 | 97.1% | 97.6% | +0.5 pts |
| 10 | 960 | 98.7% | 99.0% | +0.2 pts |

### Calibration by tenth, every model (actual minus estimate, points)

| Model | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 |
|---|---|---|---|---|---|---|---|---|---|---|
| Logistic regression | +0.9 | -1.0 | -1.3 | -1.5 | +2.2 | +1.1 | -0.9 | -0.1 | +0.5 | +0.2 |
| Scorecard | +0.8 | -1.5 | -1.0 | -1.0 | +1.5 | +1.4 | -0.6 | -1.1 | +1.1 | +0.1 |
| Decision tree | +1.6 | +0.8 | +2.2 | -1.0 | -0.0 | -0.0 | -1.4 | -1.1 | -0.1 | +0.2 |
| Random forest | -3.1 | -5.5 | -4.2 | -0.4 | +1.2 | +6.7 | +2.6 | +1.1 | +1.6 | +0.7 |
| Gradient boosting | +0.5 | +1.7 | -0.2 | -0.2 | +0.8 | -1.4 | -1.1 | -1.7 | +0.6 | +0.2 |
| Naive Bayes | +8.7 | +16.3 | +16.6 | +7.5 | +0.6 | -5.3 | -6.9 | -5.1 | -2.9 | -1.4 |
| Nearest neighbours | -6.3 | -15.1 | -7.4 | -3.3 | -1.6 | +1.8 | +3.6 | +2.3 | +2.2 | +0.8 |
| Neural network | -0.1 | +0.9 | +1.2 | -3.4 | +0.4 | -0.3 | -1.9 | -1.5 | +1.1 | -0.5 |

## How the shipped model scores a customer

Each factor puts the customer in one band (or "not supplied" when the cell is empty). Each band has a weight. The estimate is the logistic function of the intercept plus the weights: `estimate = 1 / (1 + exp(-(intercept + sum of weights)))`. The effect shown for a factor is its weight minus a reference: for contact this cycle (calls, answered, said no, callback, payment link) the weight for "not contacted yet"; for every other factor the average weight across the training rows. The effects add up to the customer's difference from a typical customer in the history before any contact this cycle. "Not supplied" has its own weight, learned from the rows where that cell was empty, so an empty cell is never guessed. The page uses the same weights (`src/js/score-model.js`) and `tools/score-test.py` checks the page against `test_vectors.json` to 1e-6.

| Factor | Group | Band | Weight |
|---|---|---|---|
| Years with you | history | per unit above 2.87 | +0.0490 |
| Years with you | history | not supplied | -0.175 |
| When last year's renewal was paid | history | per unit above 5.41 | +0.0250 |
| When last year's renewal was paid | history | not supplied | -0.179 |
| Claim in the last policy year | history | per unit above 0.07 | -0.1848 |
| Claim in the last policy year | history | not supplied | -0.075 |
| No-claim bonus | history | per unit above 24.48 | +0.0098 |
| No-claim bonus | history | not supplied | +0.086 |
| Other policies held through you | history | per unit above 0.28 | +0.1807 |
| Other policies held through you | history | not supplied | -0.042 |
| How last year's premium was paid | history | By payment link | +0.038 |
| How last year's premium was paid | history | Through the advisor | +0.239 |
| How last year's premium was paid | history | not supplied | +0.172 |
| Change in premium against last year | price | per unit above 2.57 | -0.0176 |
| Change in premium against last year | price | not supplied | -0.101 |
| Premium as a share of insured value | price | per unit above 4.38 | -0.1583 |
| Premium as a share of insured value | price | not supplied | +0.064 |
| How much cheaper the best other quote is | price | per unit above 5.45 | -0.0168 |
| How much cheaper the best other quote is | price | not supplied | +0.038 |
| Renewal needs a change of insurer | price | per unit above 0.03 | -0.5552 |
| Renewal needs a change of insurer | price | not supplied | -0.148 |
| Vehicle type | vehicle | Two-wheeler | -0.329 |
| Vehicle type | vehicle | Car | +0.354 |
| Vehicle type | vehicle | Commercial vehicle | +0.199 |
| Vehicle type | vehicle | not supplied | +0.226 |
| Vehicle age | vehicle | per unit above 5.03 | -0.0424 |
| Vehicle age | vehicle | not supplied | +0.049 |
| Insured value | vehicle | per unit above 271549.30 | -0.0000 |
| Insured value | vehicle | not supplied | -0.016 |
| Cover | vehicle | Comprehensive | +0.229 |
| Cover | vehicle | Third-party only | -0.065 |
| Cover | vehicle | not supplied | +0.285 |
| Vehicle on a loan | vehicle | per unit above 0.17 | +0.5029 |
| Vehicle on a loan | vehicle | not supplied | -0.035 |
| Days left to expiry | contact | per unit above 14.96 | +0.0212 |
| Days left to expiry | contact | not supplied | +0.001 |
| Calls tried this cycle | contact | per unit above 1.99 | -0.1467 |
| Calls tried this cycle | contact | not supplied | +0.246 |
| Answered a call this cycle | contact | per unit above 0.76 | +0.7691 |
| Answered a call this cycle | contact | not supplied | -0.085 |
| Said no on a call this cycle | contact | per unit above 0.18 | -2.7011 |
| Said no on a call this cycle | contact | not supplied | -0.033 |
| Callback booked | contact | per unit above 0.13 | +0.2511 |
| Callback booked | contact | not supplied | -0.115 |
| Read or replied to a message | contact | per unit above 0.17 | +0.7425 |
| Read or replied to a message | contact | not supplied | +0.033 |
| Payment link | contact | No link sent | -0.774 |
| Payment link | contact | Sent, not opened | +0.239 |
| Payment link | contact | Opened | +1.333 |
| Payment link | contact | not supplied | -0.349 |
| Reachable on WhatsApp | contact | per unit above 0.82 | -0.0060 |
| Reachable on WhatsApp | contact | not supplied | -0.076 |
| Phone number works | contact | per unit above 0.96 | +0.3238 |
| Phone number works | contact | not supplied | +0.144 |
| Advisor's past renewal rate | relationship | per unit above 71.23 | +0.0383 |
| Advisor's past renewal rate | relationship | not supplied | +0.199 |
| Complaint in the last year | relationship | per unit above 0.03 | -0.5896 |
| Complaint in the last year | relationship | not supplied | -0.001 |
| Claim settled in the last year | relationship | per unit above 0.05 | +0.3061 |
| Claim settled in the last year | relationship | not supplied | -0.014 |
| Month of expiry | timing | March | +0.254 |
| Month of expiry | timing | October or November | +0.012 |
| Month of expiry | timing | Another month | +0.184 |
| Month of expiry | timing | not supplied | +0.000 |
| Start or end of the month | timing | Start of the month | +0.204 |
| Start or end of the month | timing | Middle of the month | +0.208 |
| Start or end of the month | timing | End of the month | +0.037 |
| Start or end of the month | timing | not supplied | +0.000 |

Intercept +0.4629. Bands on the screen: very likely 80% or more, likely 60 to 79%, uncertain 40 to 59%, unlikely under 40%.

## What the numbers mean and what they do not

- They say the pipeline works: the models recover a process that we wrote down, the shipped model is calibrated on data like its training data, and the page reproduces the Python model exactly.
- They do not say anything about real customers. The sample history was made to have sensible base rates and effects; real renewals will differ in size and even direction of some effects. A real model can score better or worse than this.
- The ceiling is known here: scoring each test row with the true process gives a ROC AUC near 0.91, because the process includes an unobserved loyalty trait and chance.
- The estimate describes customers like this one in the history. It is not a promise about one customer.
- Contact factors (answered, link sent, link opened) are strong because they are early signs of the outcome, not only causes of it. "Where a call helps most" uses the model's estimate with and without an answered call. That is a guide, not a measured effect of calling: only a comparison group that Ria does not call (the pilot design in finance.md) measures that.
- The sample process is mostly additive on the log-odds scale, with a few interactions, so the linear models do well here. On real renewals tree ensembles often gain a little; the rule above decides what happens then.
- The scorecard adds factor effects. It cannot represent interactions (for example, a price rise matters less when the vehicle is on a loan), which is where the tree ensembles gain. The gap above is the price of being able to explain every estimate.
- Fairness: gender, name, religion, caste, language, the customer's age and address are not inputs. Other factors can still stand in for them (vehicle value, the advisor's area). In live use, compare estimates and outcomes by language and area before relying on the model.
- Drift: retrain each quarter and compare the calibration table with the last one; premiums, insurers and customer habits change.
