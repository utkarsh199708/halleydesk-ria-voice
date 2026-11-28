# The renewal estimate and how the broker's own history replaces the starter model

## What the estimate is for

The Renewal likelihood screen shows, for every customer due this cycle, how likely they are to renew with the broker,
what moves that figure up or down, and a suggested way to handle them. Its purpose is order: whom the team reaches first,
and where a call helps most (the estimate with and without an answered call, times the premium). The server works it out
(`src/core/scoring`) from the model in `src/core/scoring/model.ts`; the screens take the labels from
`web-src/js/score-model.js`.

## The starter model

The model that ships was trained on 48,000 made-up past renewals (`tools/ml/make_history.py`), not on any broker's
customers. `trainedOn: "made_up_history"` in `model.ts` says so, and the screen says it in one plain sentence. Its
percentages are not forecasts until it is replaced.

## Replacing it with the broker's own history

You need Python 3 with pandas, numpy and scikit-learn, and a CSV of past renewals.

1. **The file.** One row per past renewal, as it stood on one day in the 30 days before expiry, with the outcome:
   `renewed` is 1 if it renewed through the broker and 0 if not (another column name can be given with `--outcome`).
   The other columns are the factor names listed in `tools/ml/README.md` ("Expected columns for `train_on_your_data.py`"); a column you do not have
   is left out and scored as "not supplied", never guessed. At least 2,000 rows (a year of a mid-sized book). The tool
   refuses a file with a column for gender, name, religion, caste, language, the customer's age or address.
2. **Train and compare.** From the repository root:
   ```
   python3 tools/ml/train_on_your_data.py renewals-2025.csv --out tools/ml/your_model
   ```
   It compares the same eight algorithms on a fixed split and 5-fold cross-validation and chooses one by the rule fixed
   in advance (explainable input by input, lowest Brier score, no tenth more than 5 points off). Read
   `tools/ml/your_model/report.md`.
3. **Install.** When the report is acceptable, run the same command with `--use-in-page`, or install the model already
   made:
   ```
   python3 tools/ml/install_model.py tools/ml/your_model/score-model.js
   ```
   This writes `src/core/scoring/model.ts` (marked `trainedOn: "your_history"`) and `web-src/js/score-model.js`. The
   screen then says the estimate is trained on the broker's own renewals, and the made-up-history sentence goes.
4. **Check and deploy.** `npx tsc --noEmit -p tsconfig.json`, `npx vitest run src/core/scoring` (copy
   `tools/ml/your_model/test_vectors.json` over `tools/ml/test_vectors.json` first, so the server is checked against the
   new model to 1e-6), `npm run build:web`, then restart the server.
5. **Before anyone relies on it.** Score the next month's renewals, wait for the outcomes and compare them with the
   calibration table in the report. Check the estimates by language and area too: inputs that are not used (see the
   list above) can still be stood in for by others.

`src/core/scoring/install-model.test.ts` checks that the installer writes the file the server reads, in the shape it
reads, and marks where the model came from.
