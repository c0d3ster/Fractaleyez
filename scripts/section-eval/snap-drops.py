"""Moves each labelled drop onto the moment the music actually lands, read from the song's band levels.

    python snap-drops.py <levels dir> <gt.json> <out.json> [--reach 3] [--min-jump 6] [--max-under 10] [--report]

The expert labels are to the second and sit, measured on drops with an unmistakable bass entrance, within half a second of it only
about one time in four (10th to 90th percentile: 2.4 s before to 2.4 s after). A model trained on those times learns a blurred moment.
For every labelled drop this looks <reach> s either side for the frame where the low end (the two lowest bands) steps up the most,
half a second after against half a second before, and falls back to the whole signal when the low end does not move. A drop with no step
of <min-jump> dB keeps its label, and so does one whose step lands more than <max-under> dB under the song's loud level (its 90th percentile). The output is the same JSON with the drop times moved and `drop_snapped` (true where a drop moved).
"""
import json
import sys

import numpy as np

FPS = 60
WINDOW = FPS // 2


def arg(name: str, default: float) -> float:
    return float(sys.argv[sys.argv.index(name) + 1]) if name in sys.argv else default


def best_step(power: np.ndarray, centre: int, reach: int) -> tuple[float, int]:
    """(jump in dB, frame) of the largest step up in mean power around `centre`."""
    total = np.concatenate([[0.0], np.cumsum(power)])
    lo, hi = max(WINDOW, centre - reach), min(len(power) - WINDOW, centre + reach)
    if hi <= lo:
        return 0.0, centre
    frames = np.arange(lo, hi + 1)
    before = (total[frames] - total[frames - WINDOW]) / WINDOW
    after = (total[frames + WINDOW] - total[frames]) / WINDOW
    jump = 10 * np.log10((after + 1e-10) / (before + 1e-10))
    at = int(np.argmax(jump))
    return float(jump[at]), int(frames[at])


def main() -> None:
    levels_dir, gt_path, out_path = sys.argv[1:4]
    reach = int(arg('--reach', 3) * FPS)
    min_jump = arg('--min-jump', 6)
    max_under = arg('--max-under', 10)
    gt = json.load(open(gt_path))
    moved, kept, shifts = 0, 0, []
    for key, truth in gt.items():
        if not truth['drop']:
            continue
        levels = np.fromfile(f'{levels_dir}/{key}.f32', dtype='<f4').reshape(-1, 5).astype(np.float64) ** 2
        total = levels.sum(axis=1)
        loud = 10 * np.log10(np.percentile(total, 90) + 1e-12)
        times, flags = [], []
        for drop in truth['drop']:
            centre = int(drop * FPS)
            jump, frame = best_step(levels[:, 0] + levels[:, 1], centre, reach)
            if jump < min_jump:
                jump, frame = best_step(levels.sum(axis=1), centre, reach)
            # A step up into something still far under the song's loud passages is a small sound in a gap, not the drop.
            landed = 10 * np.log10(total[frame:frame + FPS].mean() + 1e-12) if frame < len(total) else -200.0
            if jump < min_jump or landed < loud - max_under:
                times.append(drop); flags.append(False); kept += 1
                continue
            times.append(round(frame / FPS, 2)); flags.append(True); moved += 1
            shifts.append(frame / FPS - drop)
        truth['drop'], truth['drop_snapped'] = times, flags
    json.dump(gt, open(out_path, 'w'))
    if not shifts:
        print(f'{moved} drops moved, {kept} kept')
        return
    shifts_arr = np.array(shifts)
    print(f'{moved} drops moved, {kept} kept; shift percentiles 10/25/50/75/90:',
          np.round(np.percentile(shifts_arr, [10, 25, 50, 75, 90]), 2), f'within 0.5 s of the label: {np.mean(np.abs(shifts_arr) <= 0.5):.2f}')


if __name__ == '__main__':
    main()
