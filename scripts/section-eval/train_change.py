"""Trains the song change model on streams (make-streams.py, dump-change.mts) and scores it out of fold, then adds it to a model file.

    python train_change.py <features dir>[,<dir>...] <streams.json>[,<streams.json>...] [--export model.json] [--export-folds <dir>] [--drop chg]
        [--no-score]

One features dir per streams.json (several dirs can share one: `clean:0,laptop:0` names the streams file by its place in the list;
without it, dir i goes with streams file i, or with the only one).

The model answers, every 250 ms, "did a new song take over in the last few seconds?" from the section features (how a gap between songs
looks) and the song change features (whether the last 12 s sound like anything in the last three minutes). Positive slots run from 3 to
18 s after the last song is gone; the join itself and the 50 s after it are left out of training (the bank still holds the old song).
The song's age is left out: live it restarts with every change heard, in a stream it does not.

Scores are for the decoder the tracker uses: a change when the probability passes the threshold, at most one a minute. Found: within 5 s
before the next song is heard to 30 s after the last one is gone. Invented: every other change, per hour.
--drop leaves out the features whose name starts with a prefix, to see what a group is worth. --export-folds writes fold<n>.json, the
model file with the change model that did not see fold n, so run.mts --fold-models scores the real tracker out of fold. --no-score skips the folds and only fits the model to export (the
folds and the final fit together need about 8 GB with three ways of hearing every stream).
"""
import json
import os
import sys

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier

SLOT = 0.25
FOLDS = 5
PARAMS = dict(max_iter=120, learning_rate=0.08, max_leaf_nodes=15, min_samples_leaf=100, l2_regularization=1.0)
POSITIVE = (3, 18)
IGNORE = (-5, 50)
MIN_SONG_S = 60
FOUND = (-5, 30)
THRESHOLDS = (0.5, 0.7, 0.8, 0.9, 0.95, 0.97, 0.99)
LEFT_OUT = ('age',)
GRID_FROM = 'gridLocked'
GRID_TO = 'nearLine4'


def decode(p: np.ndarray, threshold: float) -> list[float]:
    changes, last = [], -1e9
    for i in np.flatnonzero(p >= threshold):
        t = (i + 1) * SLOT
        if t - last >= MIN_SONG_S:
            changes.append(t)
            last = t
    return changes


def tempo_bin(before: float, after: float) -> str:
    ratio = after / before
    ratio /= 2 ** round(np.log2(ratio))
    return 'same tempo' if abs(ratio - 1) < 0.03 else 'tempo 3-8%' if abs(ratio - 1) < 0.08 else 'tempo >8%'


def main() -> None:
    dirs = sys.argv[1].split(',')
    files = [json.load(open(path)) for path in sys.argv[2].split(',')]
    drop = tuple(sys.argv[sys.argv.index('--drop') + 1].split(',')) if '--drop' in sys.argv else ()
    names = json.load(open(os.path.join(dirs[0].split(':')[0], 'names.json')))
    grid = range(names.index(GRID_FROM), names.index(GRID_TO) + 1) if GRID_FROM in names else range(0)
    cols = [i for i, n in enumerate(names) if n not in LEFT_OUT and i not in grid and not n.startswith(drop or ('\0',))]
    xs, ys, keep, fold, metas = [], [], [], [], []
    for d, spec in enumerate(dirs):
        path, _, which = spec.partition(':')
        for stream in files[int(which) if which else min(d, len(files) - 1)]:
            x = np.fromfile(os.path.join(path, f"{stream['id']}.feat"), dtype='<f4').reshape(-1, len(names))[:, cols]
            t = (np.arange(len(x)) + 1) * SLOT
            y = np.zeros(len(x), dtype=np.int64)
            ignore = np.zeros(len(x), dtype=bool)
            for join in stream['joins']:
                ignore |= (t >= join['start'] + IGNORE[0]) & (t <= join['end'] + IGNORE[1])
                y[(t >= join['end'] + POSITIVE[0]) & (t <= join['end'] + POSITIVE[1])] = 1
            if '--no-score' in sys.argv:
                # Only the slots trained on are kept, to fit in memory.
                x, y, ignore = x[(y == 1) | ~ignore], y[(y == 1) | ~ignore], np.zeros(int(((y == 1) | ~ignore).sum()), dtype=bool)
            xs.append(x); ys.append(y); keep.append((y == 1) | ~ignore); fold.append(np.full(len(x), stream['fold'])); metas.append({**stream, 'set': os.path.basename(os.path.dirname(path.rstrip('/')))})
    starts = np.cumsum([0] + [len(x) for x in xs])
    # Filled stream by stream as float64 (what the trees are fitted on), so the features are never held twice.
    X = np.empty((int(starts[-1]), len(cols)))
    for j in range(len(xs)):
        X[starts[j]:starts[j + 1]] = xs[j]
        xs[j] = None
    Y, K, F = np.concatenate(ys), np.concatenate(keep), np.concatenate(fold)
    del xs, ys, keep, fold
    print(f'{len(metas)} streams, {len(X)} slots, {int(Y.sum())} positive, {len(cols)} features')

    from train import export_hgb
    base = sys.argv[sys.argv.index('--export') + 1] if '--export' in sys.argv else os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../packages/beatsense/src/sections/section-model.json')
    fold_dir = sys.argv[sys.argv.index('--export-folds') + 1] if '--export-folds' in sys.argv else None
    p = np.zeros(len(X))
    for f in range(0 if '--no-score' in sys.argv else FOLDS):
        # Left-out slots get no weight instead of being taken out, so the features are not copied (they are 2 GB with three ways of hearing).
        train = (F != f) & K
        model = HistGradientBoostingClassifier(**PARAMS, random_state=0).fit(X, Y, sample_weight=train.astype(np.float64))
        p[F == f] = model.predict_proba(X[F == f])[:, 1]
        if fold_dir:
            os.makedirs(fold_dir, exist_ok=True)
            data = json.load(open(base))
            data['change'] = export_hgb(model)
            data['changeFeatures'] = [names[i] for i in cols]
            json.dump(data, open(os.path.join(fold_dir, f'fold{f}.json'), 'w'), separators=(',', ':'))
    np.save(os.path.join(dirs[0].split(':')[0], 'oof-change.npy'), p.astype('<f4'))

    for threshold in () if '--no-score' in sys.argv else THRESHOLDS:
        by: dict[str, list[int]] = {}
        delays = []
        invented: dict[str, int] = {}
        hours: dict[str, float] = {}
        for j, stream in enumerate(metas):
            changes = decode(p[starts[j]:starts[j + 1]], threshold)
            used: set[int] = set()
            for join in stream['joins']:
                hit = [c for c in range(len(changes)) if c not in used and join['start'] + FOUND[0] <= changes[c] <= join['end'] + FOUND[1]]
                if hit:
                    used.add(hit[0])
                    delays.append(changes[hit[0]] - join['end'])
                for key in ('all', stream['set'], join['kind'], tempo_bin(join['bpmBefore'], join['bpmAfter'])):
                    by.setdefault(key, []).append(1 if hit else 0)
            invented[stream['set']] = invented.get(stream['set'], 0) + len(changes) - len(used)
            hours[stream['set']] = hours.get(stream['set'], 0) + (starts[j + 1] - starts[j]) * SLOT / 3600
        parts = ' '.join(f'{k}:{np.mean(v):.2f}' for k, v in by.items() if k != 'all')
        false = ' '.join(f'{k} {invented[k] / hours[k]:.2f}/h' for k in invented)
        print(f"threshold {threshold}: found {np.mean(by['all']):.2f} of {len(by['all'])}, invented {false},"
              f" median {np.median(delays) if delays else 0:.1f} s after the join ends | {parts}")

    if '--export' in sys.argv:
        model = HistGradientBoostingClassifier(**PARAMS, random_state=0).fit(X, Y, sample_weight=K.astype(np.float64))
        data = json.load(open(base))
        data['change'] = export_hgb(model)
        data['changeFeatures'] = [names[i] for i in cols]
        json.dump(data, open(base, 'w'), separators=(',', ':'))
        print('added the song change model to', base, os.path.getsize(base) // 1024, 'KB')


if __name__ == '__main__':
    main()
