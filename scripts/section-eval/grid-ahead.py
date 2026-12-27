"""Adds a bar grid from an outside beat tracker to the look-ahead labeler's features.

    python grid-ahead.py <levels dir> <beats dir> <merged features dir> <out dir>

<beats dir> holds <id>.beat.csv (time, place in the bar; teacher-beats.py writes them with Beat This!, which hears the whole track). Drops land on
downbeats: of the SSME drops with a clear step, 58% are within 0.1 s of a Beat This! downbeat. Each 250 ms slot gets, about its nearest downbeat:
how far it is (seconds, beats), the place in the bar, the tempo, how much the low end and the whole signal step up across that downbeat over one
bar and over four, how that downbeat's change ranks among the downbeats 8 bars either side, and how many bars away the biggest one is.
A song with no beat file gets zeros and bt_has 0.
"""
import json
import os
import sys

import numpy as np

FPS = 60
SLOT = 0.25
NAMES = ['bt_has', 'bt_dbSeconds', 'bt_dbBeats', 'bt_barPlace', 'bt_bpm', 'bt_stepLow1', 'bt_stepAll1', 'bt_stepLow4', 'bt_stepAll4', 'bt_rank', 'bt_barsToBiggest']
AROUND = 8


def mean_db(total: np.ndarray, a: np.ndarray, b: np.ndarray) -> np.ndarray:
    a, b = np.clip(a, 0, len(total) - 1), np.clip(b, 0, len(total) - 1)
    return 10 * np.log10((total[b] - total[a]) / np.maximum(b - a, 1) + 1e-9)


def grid_rows(levels: np.ndarray, beats: np.ndarray, slots: int) -> np.ndarray:
    out = np.zeros((slots, len(NAMES)), dtype=np.float32)
    times, place = beats[:, 0], beats[:, 1].astype(int)
    downs = times[place == 1]
    if len(times) < 8 or len(downs) < 4:
        return out
    beat = float(np.median(np.diff(times)))
    bar = float(np.median(np.diff(downs)))
    low = np.concatenate([[0.0], np.cumsum(levels[:, 0] + levels[:, 1])])
    everything = np.concatenate([[0.0], np.cumsum(levels.sum(axis=1))])
    at = (downs * FPS).astype(int)
    steps = {}
    for bars in (1, 4):
        w = int(bars * bar * FPS)
        for name, total in (('low', low), ('all', everything)):
            steps[name, bars] = mean_db(total, at, at + w) - mean_db(total, at - w, at)
    change = np.abs(steps['all', 4]) + np.abs(steps['low', 4])
    rank = np.zeros(len(downs))
    to_biggest = np.zeros(len(downs))
    for i in range(len(downs)):
        a, b = max(0, i - AROUND), min(len(downs), i + AROUND + 1)
        biggest = a + int(np.argmax(change[a:b]))
        rank[i] = change[i] / max(change[biggest], 1e-6)
        to_biggest[i] = biggest - i
    t = (np.arange(slots) + 1) * SLOT
    nearest = np.clip(np.searchsorted(downs, t), 1, len(downs) - 1)
    nearest = np.where(np.abs(downs[nearest - 1] - t) <= np.abs(downs[nearest] - t), nearest - 1, nearest)
    since = t - downs[nearest]
    last = np.clip(np.searchsorted(downs, t, side='right') - 1, 0, len(downs) - 1)
    out[:, 0] = 1
    out[:, 1] = np.clip(since, -2, 2)
    out[:, 2] = np.clip(np.abs(since) / beat, 0, 4)
    out[:, 3] = np.clip((t - downs[last]) / bar, 0, 1.5)
    out[:, 4] = 60 / beat
    out[:, 5], out[:, 6] = steps['low', 1][nearest], steps['all', 1][nearest]
    out[:, 7], out[:, 8] = steps['low', 4][nearest], steps['all', 4][nearest]
    out[:, 9], out[:, 10] = rank[nearest], to_biggest[nearest]
    return out


def main() -> None:
    levels_dir, beats_dir, features_dir, out_dir = sys.argv[1:5]
    names = json.load(open(os.path.join(features_dir, 'names.json')))
    os.makedirs(out_dir, exist_ok=True)
    json.dump(names + NAMES, open(os.path.join(out_dir, 'names.json'), 'w'))
    missing = 0
    for file in sorted(os.listdir(features_dir)):
        if not file.endswith('.feat'):
            continue
        key = file[:-5]
        x = np.fromfile(os.path.join(features_dir, file), dtype='<f4').reshape(-1, len(names))
        levels = np.fromfile(os.path.join(levels_dir, f'{key}.f32'), dtype='<f4').reshape(-1, 5).astype(np.float64) ** 2
        path = os.path.join(beats_dir, f'{key}.beat.csv')
        if os.path.exists(path):
            rows = grid_rows(levels, np.loadtxt(path, delimiter=',', skiprows=1, usecols=(0, 1), ndmin=2), len(x))
        else:
            rows = np.zeros((len(x), len(NAMES)), dtype=np.float32); missing += 1
        np.concatenate([x, rows], axis=1).astype('<f4').tofile(os.path.join(out_dir, file))
    print(f'{missing} songs had no beat file', file=sys.stderr)


if __name__ == '__main__':
    main()
