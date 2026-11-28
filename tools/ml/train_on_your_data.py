#!/usr/bin/env python3
"""Run the same comparison on a broker's own renewal history, to show how the live model would be made.

Usage:
  python3 tools/ml/train_on_your_data.py YOUR_HISTORY.csv [--outcome renewed] [--out tools/ml/your_model] [--use-in-page]

The file: one row per past renewal, seen on one day in the last 30 days before expiry, with what was known that day,
and the outcome. Column names are the factor keys in tools/ml/README.md ("Expected columns"); a column you do not have
can be left out and is treated as never supplied. The outcome column (default "renewed") holds 1 if the policy was
renewed through you and 0 if not. The script refuses a file with any column for gender, name, religion, caste, language,
the customer's age or address.

What it writes, in --out (default tools/ml/your_model/):
  report.md          the comparison table, the choice by the same fixed rule, calibration by tenth
  score-model.js     the model, marked synthetic: false
  test_vectors.json  rows and the Python probability
With --use-in-page it also installs the model where the product reads it (tools/ml/install_model.py):
src/core/scoring/model.ts for the server, marked trainedOn: "your_history", and web-src/js/score-model.js for the
screens. Then type-check, run the tests, build the web app and restart the server (docs/MODEL.md).

Before anyone relies on it: check report.md, then score the next month's renewals with it, wait for the outcomes and compare
(the calibration table should hold on that later month too, not only on the held-out rows of the same period).
"""
import os, sys, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import pandas as pd  # noqa: E402
import train  # noqa: E402
import install_model  # noqa: E402
from factors import forbidden_columns  # noqa: E402

MIN_ROWS = 2000


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('history')
    ap.add_argument('--outcome', default='renewed', help='name of the outcome column (1 renewed through you, 0 not)')
    ap.add_argument('--out', default=os.path.join(HERE, 'your_model'))
    ap.add_argument('--use-in-page', action='store_true', help='also install it as src/core/scoring/model.ts and web-src/js/score-model.js')
    a = ap.parse_args()
    head = pd.read_csv(a.history, nrows=5)
    bad = forbidden_columns(head.columns)
    if bad:
        sys.exit('Refusing to train: remove these columns first, they must never be used: ' + ', '.join(bad))
    n = sum(1 for _ in open(a.history, encoding='utf-8', errors='replace')) - 1
    if n < MIN_ROWS:
        sys.exit('Only %d rows. Use at least %d past renewals (a year of a mid-sized book) so that every factor and every tenth '
                 'of the calibration table has enough rows.' % (n, MIN_ROWS))
    path = a.history
    if a.outcome != 'renewed':
        df = pd.read_csv(a.history).rename(columns={a.outcome: 'renewed'})
        os.makedirs(a.out, exist_ok=True); path = os.path.join(a.out, os.path.basename(a.history)); df.to_csv(path, index=False)
    os.makedirs(a.out, exist_ok=True)
    js = os.path.join(a.out, 'score-model.js')
    train.run(path, out_dir=a.out, js_out=js, vectors_out=os.path.join(a.out, 'test_vectors.json'), synthetic=False,
              source_note='Your history: ' + os.path.basename(a.history))
    print('Report:', os.path.join(a.out, 'report.md'))
    if a.use_in_page:
        for p in install_model.install(install_model.read_browser_model(js)):
            print('installed', p)


if __name__ == '__main__':
    main()
