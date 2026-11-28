#!/usr/bin/env python3
"""Train and compare renewal-likelihood models on a renewal history, choose one by a rule fixed in
advance, and write the browser model.

Usage: python3 tools/ml/train.py [HISTORY_CSV]
Default input: tools/ml/data/history.csv (made by make_history.py: SAMPLE history, not real customers).
Writes: tools/ml/report.md, tools/ml/test_vectors.json, tools/ml/score-model.js (install it with tools/ml/install_model.py)

The rule for choosing the model to ship is fixed here, before any result is seen (see CHOICE_RULE):
  1. Only models that explain each customer's estimate factor by factor (the estimate is a sum of one
     effect per factor) and run in the page are eligible: logistic regression, the scorecard and
     naive Bayes.
  2. Among them, ship the best calibrated: the lowest Brier score on the held-out test set, provided
     no tenth of the test set has an actual renewal rate more than 5 points away from its average
     estimate. (The Brier score is the mean squared gap between the estimate and what happened.)
  3. If a less explainable model is better by a clear margin, ROC AUC higher by 0.01 or more on the
     test set and on the 5-fold cross-validation mean, say so in the report and on the screen, and
     still ship the explainable model with the gap shown.
"""
import os, sys, json, time, datetime, warnings
import numpy as np
import pandas as pd
from sklearn.model_selection import StratifiedKFold, train_test_split
from sklearn.metrics import roc_auc_score, average_precision_score, brier_score_loss, log_loss
from sklearn.linear_model import LogisticRegression
from sklearn.naive_bayes import CategoricalNB
from sklearn.tree import DecisionTreeClassifier
from sklearn.ensemble import RandomForestClassifier, HistGradientBoostingClassifier
from sklearn.neighbors import KNeighborsClassifier
from sklearn.neural_network import MLPClassifier
from sklearn.pipeline import Pipeline
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler, OneHotEncoder

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, '..', '..'))
sys.path.insert(0, HERE)
from factors import FACTORS, KEYS, GROUPS, OUTCOME, ID_COL, NOT_USED, CONTACT_BASELINE, forbidden_columns, bin_index, clipped  # noqa: E402

SEED = 7
TEST_SHARE = 0.20
FOLDS = 5
ELIGIBLE = ['logistic', 'scorecard', 'naive_bayes']
MAX_TENTH_GAP = 0.05
CLEAR_MARGIN_AUC = 0.01
CHOICE_RULE = ('Only models that explain each estimate factor by factor and run in the page are eligible (logistic regression, '
               'scorecard, naive Bayes). Among them the one with the lowest Brier score on the held-out test set is shipped, '
               'provided no tenth of the test set is more than 5 points from its average estimate. If a less explainable model '
               'ranks customers better by 0.01 ROC AUC or more on the test set and in cross-validation, the gap is reported and '
               'the explainable model is still shipped.')
LABELS = {
    'logistic': 'Logistic regression', 'scorecard': 'Scorecard (logistic regression on banded factors)',
    'tree': 'Decision tree', 'random_forest': 'Random forest', 'gbm': 'Gradient boosting (histogram-based)',
    'naive_bayes': 'Naive Bayes', 'knn': 'k-nearest neighbours', 'mlp': 'Small neural network',
}
SHORT = {'logistic': 'Logistic regression', 'scorecard': 'Scorecard', 'tree': 'Decision tree', 'random_forest': 'Random forest',
         'gbm': 'Gradient boosting', 'naive_bayes': 'Naive Bayes', 'knn': 'Nearest neighbours', 'mlp': 'Neural network'}
ORDER = ['logistic', 'scorecard', 'tree', 'random_forest', 'gbm', 'naive_bayes', 'knn', 'mlp']
BANDS = [dict(key='very', label='Very likely', min=0.80), dict(key='likely', label='Likely', min=0.60),
         dict(key='uncertain', label='Uncertain', min=0.40), dict(key='unlikely', label='Unlikely', min=0.0)]


# ---------------------------------------------------------------- data
def load_history(path, outcome=OUTCOME):
    df = pd.read_csv(path)
    bad = forbidden_columns(df.columns)
    if bad:
        raise SystemExit('Refusing to train: the file has columns that must never be used: %s. Remove them and run again.' % ', '.join(bad))
    if outcome not in df.columns:
        raise SystemExit('The file needs a column "%s" with 1 for renewed through you and 0 for not renewed.' % outcome)
    absent = [k for k in KEYS if k not in df.columns]
    for k in absent:
        df[k] = np.nan                       # a column you do not have is treated as never supplied
    extra = [c for c in df.columns if c not in KEYS + [outcome, ID_COL]]
    df = df[[c for c in [ID_COL] if c in df.columns] + KEYS + [outcome]].copy()
    y = pd.to_numeric(df[outcome], errors='coerce')
    if y.isna().any() or not set(y.unique()) <= {0, 1}:
        raise SystemExit('Column "%s" must hold only 1 (renewed) or 0 (not renewed).' % outcome)
    df[outcome] = y.astype(int)
    for f in FACTORS:
        if f['kind'] == 'bins' or isinstance(f['levels'][0][0], (int, float)):
            df[f['key']] = pd.to_numeric(df[f['key']], errors='coerce')
        else:
            df[f['key']] = df[f['key']].where(df[f['key']].notna(), None).map(lambda v: None if v is None else str(v).strip().lower().replace(' ', '_').replace('-', '_'))
    return df, absent, extra


def bins_matrix(df):
    """n x F matrix of bin indices (last index of each factor = not supplied)."""
    out = np.zeros((len(df), len(FACTORS)), dtype=int)
    for j, f in enumerate(FACTORS):
        col = df[f['key']].tolist()
        out[:, j] = [bin_index(f, v) for v in col]
    return out


def onehot_bins(B):
    blocks = []
    for j, f in enumerate(FACTORS):
        k = len(f['labels']) + 1
        m = np.zeros((B.shape[0], k)); m[np.arange(B.shape[0]), B[:, j]] = 1.0
        blocks.append(m)
    return np.hstack(blocks)


NUM_KEYS = [f['key'] for f in FACTORS if f['kind'] == 'bins']
LEV_KEYS = [f['key'] for f in FACTORS if f['kind'] == 'levels']


def plain_frame(df):
    """Numbers stay numbers (empty = NaN); categorical factors become their level index as text."""
    X = pd.DataFrame(index=df.index)
    for f in FACTORS:
        if f['kind'] == 'bins':
            X[f['key']] = df[f['key']].astype(float).clip(*f.get('clip', [None, None]))
    B = bins_matrix(df)
    for j, f in enumerate(FACTORS):
        if f['kind'] == 'levels':
            X[f['key']] = ['L%d' % b for b in B[:, j]]
    return X


def raw_matrix(df):
    """Float matrix with NaN for empty cells and level index for categorical factors (for trees)."""
    B = bins_matrix(df)
    cols = []
    for j, f in enumerate(FACTORS):
        if f['kind'] == 'bins':
            cols.append(df[f['key']].astype(float).clip(*f.get('clip', [None, None])).values)
        else:
            v = B[:, j].astype(float); v[B[:, j] == len(f['labels'])] = np.nan
            cols.append(v)
    return np.column_stack(cols)


CAT_MASK = np.array([f['kind'] == 'levels' for f in FACTORS])


def plain_pre():
    return ColumnTransformer([
        ('num', Pipeline([('imp', SimpleImputer(strategy='median', add_indicator=True, keep_empty_features=True)), ('sc', StandardScaler())]), NUM_KEYS),
        ('cat', OneHotEncoder(handle_unknown='ignore', sparse_output=False), LEV_KEYS)])


# ---------------------------------------------------------------- models
class Model:
    def __init__(self, key): self.key = key
    def fit(self, df, y): raise NotImplementedError
    def predict(self, df): raise NotImplementedError


class Scorecard(Model):
    def fit(self, df, y):
        self.m = LogisticRegression(C=1.0, max_iter=5000); self.m.fit(onehot_bins(bins_matrix(df)), y); return self
    def predict(self, df): return self.m.predict_proba(onehot_bins(bins_matrix(df)))[:, 1]
    def export(self):
        w = self.m.coef_[0]; specs = []; i = 0
        for f in FACTORS:
            k = len(f['labels']) + 1
            specs.append(dict(type='bins', weights=[float(x) for x in w[i:i + k - 1]], missing=float(w[i + k - 1]))); i += k
        return float(self.m.intercept_[0]), specs


class NaiveBayes(Model):
    def fit(self, df, y):
        self.m = CategoricalNB(alpha=1.0, min_categories=[len(f['labels']) + 1 for f in FACTORS]); self.m.fit(bins_matrix(df), y); return self
    def predict(self, df): return self.m.predict_proba(bins_matrix(df))[:, 1]
    def export(self):
        specs = []
        for j, f in enumerate(FACTORS):
            d = self.m.feature_log_prob_[j][1] - self.m.feature_log_prob_[j][0]
            specs.append(dict(type='bins', weights=[float(x) for x in d[:-1]], missing=float(d[-1])))
        return float(self.m.class_log_prior_[1] - self.m.class_log_prior_[0]), specs


class Plain(Model):
    def __init__(self, key, est): super().__init__(key); self.est = est
    def fit(self, df, y):
        self.m = Pipeline([('pre', plain_pre()), ('est', self.est)]); self.m.fit(plain_frame(df), y); return self
    def predict(self, df): return self.m.predict_proba(plain_frame(df))[:, 1]
    def export(self):  # logistic regression only
        pre, lr = self.m.named_steps['pre'], self.m.named_steps['est']
        coef = lr.coef_[0]; names = list(pre.get_feature_names_out())
        num = pre.named_transformers_['num']; imp, sc = num.named_steps['imp'], num.named_steps['sc']
        ind_feats = list(imp.indicator_.features_) if imp.indicator_ is not None else []
        nn = len(NUM_KEYS); specs = {}
        for i, k in enumerate(NUM_KEYS):
            c = coef[i] / sc.scale_[i]; mu = sc.mean_[i]; med = imp.statistics_[i]
            present, missing = 0.0, c * (med - mu)
            if i in ind_feats:
                t = nn + ind_feats.index(i); ci = coef[t]; m, s = sc.mean_[t], sc.scale_[t]
                present += ci * (0 - m) / s; missing += ci * (1 - m) / s
            specs[k] = dict(type='linear', coef=float(c), center=float(mu), present=float(present), missing=float(missing))
        off = nn + len(ind_feats)
        ohe = pre.named_transformers_['cat']
        for j, k in enumerate(LEV_KEYS):
            f = [g for g in FACTORS if g['key'] == k][0]; nb = len(f['labels'])
            cats = list(ohe.categories_[j]); vals = {c: coef[off + q] for q, c in enumerate(cats)}; off += len(cats)
            specs[k] = dict(type='bins', weights=[float(vals.get('L%d' % b, 0.0)) for b in range(nb)], missing=float(vals.get('L%d' % nb, 0.0)))
        return float(lr.intercept_[0]), [specs[f['key']] for f in FACTORS]


class Raw(Model):
    def __init__(self, key, est): super().__init__(key); self.est = est
    def fit(self, df, y):
        from sklearn.base import clone
        X = raw_matrix(df); self.dead = np.all(np.isnan(X), axis=0)   # a column never supplied carries nothing: hold it constant
        X[:, self.dead] = 0.0
        self.m = clone(self.est); self.m.fit(X, y); return self
    def predict(self, df):
        X = raw_matrix(df); X[:, self.dead] = 0.0
        return self.m.predict_proba(X)[:, 1]


def make(key):
    if key == 'scorecard': return Scorecard(key)
    if key == 'naive_bayes': return NaiveBayes(key)
    if key == 'logistic': return Plain(key, LogisticRegression(C=1.0, max_iter=5000))
    if key == 'knn': return Plain(key, KNeighborsClassifier(n_neighbors=75))
    if key == 'mlp': return Plain(key, MLPClassifier(hidden_layer_sizes=(32, 16), alpha=1e-3, early_stopping=True, max_iter=300, random_state=SEED))
    if key == 'tree': return Raw(key, DecisionTreeClassifier(max_depth=7, min_samples_leaf=80, random_state=SEED))
    if key == 'random_forest': return Raw(key, RandomForestClassifier(n_estimators=300, min_samples_leaf=10, max_features='sqrt', n_jobs=-1, random_state=SEED))
    if key == 'gbm': return Raw(key, HistGradientBoostingClassifier(max_iter=400, learning_rate=0.05, max_leaf_nodes=31, l2_regularization=1.0,
                                                                     categorical_features=CAT_MASK, early_stopping=False, random_state=SEED))
    raise KeyError(key)


# ---------------------------------------------------------------- additive model maths (same as score.js)
def contrib(spec, f, v):
    if spec['type'] == 'linear':
        b = bin_index(f, v)
        return spec['missing'] if b == len(f['labels']) else spec['coef'] * (clipped(f, v) - spec['center']) + spec['present']
    b = bin_index(f, v)
    return spec['missing'] if b == len(f['labels']) else spec['weights'][b]


def contributions(specs, df):
    out = np.zeros((len(df), len(FACTORS)))
    for j, f in enumerate(FACTORS):
        col = df[f['key']].tolist()
        out[:, j] = [contrib(specs[j], f, v) for v in col]
    return out


def sigmoid(z): return 1.0 / (1.0 + np.exp(-z))


# ---------------------------------------------------------------- metrics
def tenths(y, p):
    o = np.argsort(p, kind='stable'); parts = np.array_split(o, 10)
    return [dict(n=int(len(ix)), est=float(p[ix].mean()), actual=float(y[ix].mean())) for ix in parts]


def metrics(y, p):
    p = np.clip(p, 1e-6, 1 - 1e-6)
    t = tenths(y, p); gaps = [abs(r['est'] - r['actual']) for r in t]
    top = np.argsort(-p, kind='stable')[: int(round(len(p) * 0.2))]
    bottom = np.argsort(p, kind='stable')[: int(round(len(p) * 0.2))]
    return dict(rocAuc=float(roc_auc_score(y, p)), prAuc=float(average_precision_score(y, p)), brier=float(brier_score_loss(y, p)),
                logLoss=float(log_loss(y, p)), calGap=float(max(gaps)), ece=float(sum(g * r['n'] for g, r in zip(gaps, t)) / len(p)),
                liftTop5=float(y[top].mean() / y.mean()), topRate=float(y[top].mean()),
                lapseBottom5=float((1 - y[bottom]).sum() / max(1, (1 - y).sum())), tenths=t)


def run(history, out_dir=HERE, js_out=os.path.join(HERE, 'score-model.js'), vectors_out=None, synthetic=True, source_note=None):
    t0 = time.time()
    df, absent, extra = load_history(history)
    y = df[OUTCOME].values
    bad = forbidden_columns(df.columns)
    print('rows %d, renewed %.1f%%; columns that must not be used: %s' % (len(df), 100 * y.mean(), bad or 'none'))
    idx_tr, idx_te = train_test_split(np.arange(len(df)), test_size=TEST_SHARE, random_state=SEED, stratify=y)
    tr, te = df.iloc[idx_tr].reset_index(drop=True), df.iloc[idx_te].reset_index(drop=True)
    ytr, yte = y[idx_tr], y[idx_te]
    skf = StratifiedKFold(n_splits=FOLDS, shuffle=True, random_state=SEED)
    res, fitted = {}, {}
    for key in ORDER:
        t1 = time.time(); cv_auc, cv_brier = [], []
        with warnings.catch_warnings():
            warnings.simplefilter('ignore')
            for a, b in skf.split(np.zeros(len(tr)), ytr):
                m = make(key).fit(tr.iloc[a], ytr[a]); p = m.predict(tr.iloc[b])
                cv_auc.append(roc_auc_score(ytr[b], p)); cv_brier.append(brier_score_loss(ytr[b], p))
            m = make(key).fit(tr, ytr); p = m.predict(te)
        r = metrics(yte, p)
        r.update(cvAuc=float(np.mean(cv_auc)), cvAucSd=float(np.std(cv_auc)), cvBrier=float(np.mean(cv_brier)),
                 explainable=key in ELIGIBLE, seconds=round(time.time() - t1, 1))
        res[key], fitted[key] = r, m
        print('%-14s AUC %.4f (cv %.4f +- %.4f)  PR %.4f  Brier %.4f  logloss %.4f  worst tenth %.3f  lift %.2f  %.0fs' % (
            key, r['rocAuc'], r['cvAuc'], r['cvAucSd'], r['prAuc'], r['brier'], r['logLoss'], r['calGap'], r['liftTop5'], r['seconds']))

    # ---- the rule fixed in advance
    ok = [k for k in ELIGIBLE if res[k]['calGap'] <= MAX_TENTH_GAP]
    pool = ok or ELIGIBLE
    chosen = min(pool, key=lambda k: res[k]['brier'])
    best = max(ORDER, key=lambda k: res[k]['rocAuc'])
    gap = None
    if best not in ELIGIBLE:
        d_te = res[best]['rocAuc'] - res[chosen]['rocAuc']; d_cv = res[best]['cvAuc'] - res[chosen]['cvAuc']
        gap = dict(model=best, label=SHORT[best], aucTest=d_te, aucCv=d_cv, brier=res[chosen]['brier'] - res[best]['brier'],
                   clear=bool(d_te >= CLEAR_MARGIN_AUC and d_cv >= CLEAR_MARGIN_AUC))
    why = ('%s has the lowest Brier score (%.4f) of the models that explain each estimate factor by factor, and every tenth of the '
           'test set is within %.1f points of its estimate.' % (SHORT[chosen], res[chosen]['brier'], 100 * res[chosen]['calGap']))
    if not ok:
        why += ' No eligible model met the 5-point calibration condition, so the lowest Brier score decided.'
    if gap:
        if gap['clear']:
            why += (' %s ranks customers better by a clear margin (ROC AUC +%.3f on the test set, +%.3f in cross-validation); it cannot '
                    'explain an estimate factor by factor, so the explainable model is shipped and the gap is shown.' % (gap['label'], gap['aucTest'], gap['aucCv']))
        else:
            why += (' The best ranking overall is %s, ahead by %.3f ROC AUC on the test set and %.3f in cross-validation, which is under '
                    'the stated margin of 0.01.' % (gap['label'], gap['aucTest'], gap['aucCv']))
    print('chosen:', chosen, '|', why)

    # ---- export the chosen additive model
    model = fitted[chosen]
    intercept, specs = model.export()
    C_tr = contributions(specs, tr); refs = C_tr.mean(axis=0)
    for j, f in enumerate(FACTORS):
        if f['key'] in CONTACT_BASELINE: refs[j] = contrib(specs[j], f, CONTACT_BASELINE[f['key']])
    C_te = contributions(specs, te); p_manual = sigmoid(intercept + C_te.sum(axis=1)); p_sk = model.predict(te)
    err = float(np.max(np.abs(p_manual - p_sk)))
    assert err < 1e-9, 'exported weights do not reproduce the model (%g)' % err
    print('exported weights reproduce the model: max difference %.2e' % err)
    factors_out = []; B_tr = bins_matrix(tr)
    for j, f in enumerate(FACTORS):
        o = dict(key=f['key'], group=f['group'], label=f['label'], source=f['source'], kind=f['kind'], labels=f['labels'])
        if f['kind'] == 'bins': o['edges'] = f['edges']; o['clip'] = f.get('clip')
        else: o['levels'] = f['levels']
        o.update(score=specs[j], ref=float(refs[j]), refFrom='not contacted yet' if f['key'] in CONTACT_BASELINE else 'average',
                 suppliedShare=float(np.mean(B_tr[:, j] != len(f['labels']))))
        factors_out.append(o)
    today = datetime.date.today().isoformat()
    meta_path = os.path.splitext(history)[0] + '_meta.json'
    meta = json.load(open(meta_path)) if synthetic and os.path.exists(meta_path) else {}
    comp = [dict(key=k, label=SHORT[k], longLabel=LABELS[k], explainable=res[k]['explainable'],
                 **{m: round(res[k][m], 4) for m in ['rocAuc', 'prAuc', 'brier', 'logLoss', 'calGap', 'ece', 'liftTop5', 'lapseBottom5', 'cvAuc', 'cvAucSd']}) for k in ORDER]
    SM = dict(synthetic=bool(synthetic), trainedAt=today, rows=int(len(df)), trainRows=int(len(tr)), testRows=int(len(te)),
              folds=FOLDS, seed=SEED, renewRate=round(float(y.mean()), 4), model=chosen, modelLabel=LABELS[chosen],
              intercept=intercept, base=float(intercept + refs.sum()), groups=[dict(key=g, label=l) for g, l in GROUPS],
              factors=factors_out, notUsed=NOT_USED, bands=BANDS, comparison=comp,
              choice=dict(rule=CHOICE_RULE, why=why, gap=gap, chosenTenths=res[chosen]['tenths']),
              ceilingAuc=meta.get('ceilingAuc'), historySeed=meta.get('seed'),
              source=source_note or ('Sample history made by tools/ml/make_history.py (synthetic, not real customers)' if synthetic else os.path.basename(history)))
    js = ('/* Generated by tools/ml/train.py on %s. Do not edit by hand.\n   %s\n   %s */\nconst SCORE_MODEL = %s;\n'
          % (today, 'SYNTHETIC: trained on made-up sample history. It has not been shown to predict real customers.' if synthetic else
             'Trained on the broker\'s own history: ' + os.path.basename(history),
             'Model: %s. %d rows.' % (LABELS[chosen], len(df)), json.dumps(SM, separators=(',', ':'))))
    if js_out:
        open(js_out, 'w', encoding='utf-8').write(js); print('wrote', js_out, '%.0f KB' % (len(js) / 1024))

    # ---- test vectors for the browser test (rows from the test set, many with empty cells, plus edge values)
    if vectors_out is None: vectors_out = os.path.join(out_dir, 'test_vectors.json')
    rng = np.random.default_rng(SEED)
    pick = list(rng.choice(len(te), 50, replace=False))
    nmiss = te[KEYS].isna().sum(axis=1).values
    pick += list(np.argsort(-nmiss, kind='stable')[:10])
    rows = [te.iloc[i] for i in pick]
    edge = te.iloc[0].copy()
    for f in FACTORS:
        if f['kind'] == 'bins': edge[f['key']] = f['edges'][0]
    rows.append(edge)
    allnone = te.iloc[1].copy()
    for k in KEYS: allnone[k] = None
    rows.append(allnone)
    wild = te.iloc[2].copy()
    for f in FACTORS:
        if f['kind'] == 'bins' and f.get('clip'): wild[f['key']] = f['clip'][1] * 3 + 7
    rows.append(wild)
    vec = []
    for r in rows:
        inp = {}
        for k in KEYS:
            v = r[k]
            if v is None or (isinstance(v, float) and np.isnan(v)): inp[k] = None
            elif isinstance(v, (np.floating, float)): inp[k] = float(v)
            elif isinstance(v, (np.integer, int)): inp[k] = int(v)
            else: inp[k] = str(v)
        one = pd.DataFrame([inp])
        for f in FACTORS:
            if f['kind'] == 'bins' or isinstance(f['levels'][0][0], (int, float)): one[f['key']] = pd.to_numeric(one[f['key']], errors='coerce')
        p_one = float(sigmoid(intercept + contributions(specs, one).sum()))
        vec.append(dict(inputs=inp, prob=p_one))
    json.dump(dict(model=chosen, n=len(vec), vectors=vec), open(vectors_out, 'w'), indent=1)
    print('wrote', vectors_out, len(vec), 'rows')

    write_report(os.path.join(out_dir, 'report.md'), res, chosen, why, gap, SM, absent, extra, synthetic, history)
    print('done in %.0fs' % (time.time() - t0))
    return SM


def write_report(path, res, chosen, why, gap, SM, absent, extra, synthetic, history):
    L = []
    w = L.append
    w('# Renewal likelihood: model comparison\n')
    if synthetic:
        w('**Everything below is measured on sample history.** The history is synthetic: %s rows drawn from the process in '
          '`make_history.py` (assumptions in `README.md`). The models learn that process. Nothing here shows that any model '
          'predicts real customers. In live use the same comparison is run on the broker\'s own past renewals '
          '(`train_on_your_data.py`) and the shipped model is tested against what actually happened before anyone relies on it.\n' % format(SM['rows'], ','))
    else:
        w('Measured on the broker\'s own history: `%s`, %s rows.\n' % (os.path.basename(history), format(SM['rows'], ',')))
    w('Trained %s. Fixed split: %d rows for training, %d held out for the test (stratified, seed %d). Cross-validation: %d folds on the '
      'training rows. Renewed share: %.1f%%.\n' % (SM['trainedAt'], SM['trainRows'], SM['testRows'], SM['seed'], SM['folds'], 100 * SM['renewRate']))
    w('Attributes checked and absent from the data: %s. The training script refuses a file that has any of them.\n' % ', '.join(NOT_USED).lower())
    if absent: w('Columns not in the file, treated as never supplied: %s.\n' % ', '.join(absent))
    if extra: w('Columns in the file that are not factors, ignored: %s.\n' % ', '.join(extra))
    w('## Comparison on the held-out test set\n')
    w('| Model | Explains each estimate factor by factor | ROC AUC | CV ROC AUC (mean ± sd) | PR AUC | Brier | Log loss | Worst tenth gap | Lift in top fifth | Non-renewals in lowest fifth |')
    w('|---|---|---|---|---|---|---|---|---|---|')
    for k in ORDER:
        r = res[k]
        w('| %s%s | %s | %.4f | %.4f ± %.4f | %.4f | %.4f | %.4f | %.1f pts | %.2f | %.0f%% |' % (
            LABELS[k], ' **(shipped)**' if k == chosen else '', 'yes' if r['explainable'] else 'no', r['rocAuc'], r['cvAuc'], r['cvAucSd'],
            r['prAuc'], r['brier'], r['logLoss'], 100 * r['calGap'], r['liftTop5'], 100 * r['lapseBottom5']))
    w('\nROC AUC: chance that a renewer gets a higher estimate than a non-renewer (0.5 is a coin toss). PR AUC: average precision for '
      '"renews". Brier: mean squared gap between estimate and outcome (lower is better). Worst tenth gap: test rows sorted by '
      'estimate into ten equal groups; the largest gap between the average estimate and the actual renewal rate in a group. '
      'Lift in top fifth: renewal rate among the fifth with the highest estimates, divided by the overall rate (the ceiling is %.2f, so with two in three renewing this measure '
      'barely separates the models). Non-renewals in lowest fifth: share of all customers who did not renew that sit in the fifth '
      'with the lowest estimates (the advisor\'s call list; a random fifth would hold 20%%).\n'
      % (1 / SM['renewRate']))
    w('## The choice\n')
    w('Rule, fixed before training: ' + CHOICE_RULE + '\n')
    w('**Shipped: %s.** %s\n' % (LABELS[chosen], why))
    if gap:
        w('Gap to the best-ranking model (%s): ROC AUC %+.4f on the test set, %+.4f in cross-validation; Brier %+.4f. %s\n' % (
            gap['label'], gap['aucTest'], gap['aucCv'], gap['brier'],
            'This is a clear margin under the rule, and it is shown on the screen.' if gap['clear'] else 'This is under the stated margin.'))
    w('### Calibration of the shipped model, by tenth of the test set\n')
    w('| Tenth | Rows | Average estimate | Actually renewed | Gap |')
    w('|---|---|---|---|---|')
    for i, t in enumerate(res[chosen]['tenths']):
        w('| %d | %d | %.1f%% | %.1f%% | %+.1f pts |' % (i + 1, t['n'], 100 * t['est'], 100 * t['actual'], 100 * (t['actual'] - t['est'])))
    w('\n### Calibration by tenth, every model (actual minus estimate, points)\n')
    w('| Model | ' + ' | '.join(str(i) for i in range(1, 11)) + ' |')
    w('|---|' + '---|' * 10)
    for k in ORDER:
        w('| %s | %s |' % (SHORT[k], ' | '.join('%+.1f' % (100 * (t['actual'] - t['est'])) for t in res[k]['tenths'])))
    w('\n## How the shipped model scores a customer\n')
    w('Each factor puts the customer in one band (or "not supplied" when the cell is empty). Each band has a weight. The estimate '
      'is the logistic function of the intercept plus the weights: `estimate = 1 / (1 + exp(-(intercept + sum of weights)))`. '
      'The effect shown for a factor is its weight minus a reference: for contact this cycle (calls, answered, said no, callback, '
      'payment link) the weight for "not contacted yet"; for every other factor the average weight across the training rows. '
      'The effects add up to the customer\'s difference from a typical customer in the history before any contact this cycle. "Not supplied" has its own weight, learned from '
      'the rows where that cell was empty, so an empty cell is never guessed. The server uses the same weights '
      '(`src/core/scoring/model.ts`, installed by `tools/ml/install_model.py`); `src/core/scoring/engine.test.ts` checks it against `tools/ml/test_vectors.json` to 1e-6.\n')
    w('| Factor | Group | Band | Weight |')
    w('|---|---|---|---|')
    for f in SM['factors']:
        s = f['score']
        if s['type'] == 'bins':
            for lab, wt in zip(f['labels'], s['weights']): w('| %s | %s | %s | %+.3f |' % (f['label'], f['group'], lab, wt))
            w('| %s | %s | not supplied | %+.3f |' % (f['label'], f['group'], s['missing']))
        else:
            w('| %s | %s | per unit above %.2f | %+.4f |' % (f['label'], f['group'], s['center'], s['coef']))
            w('| %s | %s | not supplied | %+.3f |' % (f['label'], f['group'], s['missing']))
    w('\nIntercept %+.4f. Bands on the screen: very likely 80%% or more, likely 60 to 79%%, uncertain 40 to 59%%, unlikely under 40%%.\n' % SM['intercept'])
    w('## What the numbers mean and what they do not\n')
    if synthetic:
        w('- They say the pipeline works: the models recover a process that we wrote down, the shipped model is calibrated on data '
          'like its training data, and the page reproduces the Python model exactly.')
        w('- They do not say anything about real customers. The sample history was made to have sensible base rates and effects; '
          'real renewals will differ in size and even direction of some effects. A real model can score better or worse than this.')
        w('- The ceiling is known here: scoring each test row with the true process gives a ROC AUC near %.2f, because the process '
          'includes an unobserved loyalty trait and chance.' % SM.get('ceilingAuc', float('nan')))
    w('- The estimate describes customers like this one in the history. It is not a promise about one customer.')
    w('- Contact factors (answered, link sent, link opened) are strong because they are early signs of the outcome, not only causes '
      'of it. "Where a call helps most" uses the model\'s estimate with and without an answered call. That is a guide, not a measured '
      'effect of calling: only a comparison group that Ria does not call (the pilot design in finance.md) measures that.')
    w('- The sample process is mostly additive on the log-odds scale, with a few interactions, so the linear models do well here. '
      'On real renewals tree ensembles often gain a little; the rule above decides what happens then.')
    w('- The scorecard adds factor effects. It cannot represent interactions (for example, a price rise matters less when the vehicle '
      'is on a loan), which is where the tree ensembles gain. The gap above is the price of being able to explain every estimate.')
    w('- Fairness: gender, name, religion, caste, language, the customer\'s age and address are not inputs. Other factors can still '
      'stand in for them (vehicle value, the advisor\'s area). In live use, compare estimates and outcomes by language and area before '
      'relying on the model.')
    w('- Drift: retrain each quarter and compare the calibration table with the last one; premiums, insurers and customer habits change.')
    open(path, 'w', encoding='utf-8').write('\n'.join(L) + '\n')
    print('wrote', path)


if __name__ == '__main__':
    src = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, 'data', 'history.csv')
    run(src)
