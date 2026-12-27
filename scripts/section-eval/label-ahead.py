"""Labels whole songs with the look-ahead model: drops, buildups and breaks, as a first draft to correct by ear.

    python label-ahead.py <levels dir> <merged features dir> <model.pkl> <out.json> [--no-snap]

The model (train.py --ahead --save-model) reads what follows each moment as well as what led up to it, so it needs the whole song and is not
the live tracker. The features come from dump-features.mts run forward and with --reverse, joined by merge-ahead.py. Each drop is then moved
onto the largest step up of the low end within 1.5 s (the whole signal when the low end does not move; left where it is with no 6 dB step),
the rule snap-drops.py uses on the expert labels. The output has gt.json's shape (drop, build_start, build_end, break_start, break_end per
song, in seconds), so score.py reads it, plus `drop_snapped`.

These are machine labels: on songs the model never saw it marks about 56% of the drops on the hit, and about 45% of its marks are not one.
"""
import json
import os
import pickle
import sys

import numpy as np

import train
from decode import DEFAULT, decode

FPS = 60
SLOT = 0.25
WINDOW = FPS // 2
REACH = 1.5
MIN_JUMP = 6.0
# A drop is called a slot or so after it lands; the search for the step starts from there.
CALL_DELAY = 0.3
MIN_BETWEEN = 2.0


def step_near(power: np.ndarray, centre: int) -> tuple[float, int]:
    total = np.concatenate([[0.0], np.cumsum(power)])
    lo, hi = max(WINDOW, centre - int(REACH * FPS)), min(len(power) - WINDOW, centre + int(REACH * FPS))
    if hi <= lo:
        return 0.0, centre
    frames = np.arange(lo, hi + 1)
    jump = 10 * np.log10((total[frames + WINDOW] - total[frames] + 1e-10) / (total[frames] - total[frames - WINDOW] + 1e-10))
    at = int(np.argmax(jump))
    return float(jump[at]), int(frames[at])


def snap(levels: np.ndarray, t: float) -> tuple[float, bool]:
    centre = int((t - CALL_DELAY) * FPS)
    for power in (levels[:, 0] + levels[:, 1], levels.sum(axis=1)):
        jump, frame = step_near(power, centre)
        if jump >= MIN_JUMP:
            return round(frame / FPS, 2), True
    return round(t, 2), False


def intervals(labels: list[str], names: tuple[str, ...]) -> tuple[list[float], list[float]]:
    starts, ends = [], []
    inside = False
    for k, label in enumerate(labels + ['']):
        if (label in names) and not inside:
            starts.append(round(k * SLOT, 2)); inside = True
        elif (label not in names) and inside:
            ends.append(round(k * SLOT, 2)); inside = False
    return starts, ends


def main() -> None:
    levels_dir, features_dir, model_path, out_path = sys.argv[1:5]
    model = pickle.load(open(model_path, 'rb'))
    import sklearn
    if sklearn.__version__ != model['sklearn']:
        print(f"warning: the model was saved with scikit-learn {model['sklearn']}, this is {sklearn.__version__}", file=sys.stderr)
    names = json.load(open(os.path.join(features_dir, 'names.json')))
    if names != model['names']:
        sys.exit('the features are not the ones the model was trained on (dump-features.mts forward and --reverse, then merge-ahead.py)')
    out = {}
    for file in sorted(os.listdir(features_dir)):
        if not file.endswith('.feat'):
            continue
        key = file[:-5]
        x = np.fromfile(os.path.join(features_dir, file), dtype='<f4').reshape(-1, len(names))
        if len(x) < 8:
            continue
        p1 = model['stage1'].predict_proba(x)
        whole = np.array([0, len(x)])
        x2 = np.concatenate([x, p1, train.memory(p1, whole), train.memory_ahead(p1, whole)], axis=1).astype(np.float32)
        p2 = model['stage2'].predict_proba(x2)[:, 1]
        labels, drops = decode(p1, p2, DEFAULT)
        levels = np.fromfile(os.path.join(levels_dir, f'{key}.f32'), dtype='<f4').reshape(-1, 5).astype(np.float64) ** 2
        times, moved = [], []
        for t in drops:
            at, snapped = (round(t, 2), False) if '--no-snap' in sys.argv else snap(levels, t)
            if times and at - times[-1] < MIN_BETWEEN:
                continue
            times.append(at); moved.append(snapped)
        build_start, build_end = intervals(list(labels), ('buildup', 'turnaround'))
        break_start, break_end = intervals(list(labels), ('break',))
        out[key] = {'drop': times, 'drop_snapped': moved, 'build_start': build_start, 'build_end': build_end, 'break_start': break_start, 'break_end': break_end}
    json.dump(out, open(out_path, 'w'))
    print(f'{len(out)} songs, {sum(len(v["drop"]) for v in out.values())} drops', file=sys.stderr)


if __name__ == '__main__':
    main()
