"""Joins each song's forward section features with the ones read back to front (dump-features.mts --reverse), for the look-ahead labeler.

    python merge-ahead.py <forward dir> <reverse dir> <out dir>

Row k of the output (the slot ending at (k + 1) * 0.25 s) is the forward row k, what led up to that moment, followed by the reverse row that
starts there, what follows it, under the same names with `ahead_` in front. The beat grid columns are left out, as in the shipped model.
"""
import json
import os
import sys

import numpy as np


def main() -> None:
    forward_dir, reverse_dir, out_dir = sys.argv[1:4]
    names = json.load(open(os.path.join(forward_dir, 'names.json')))
    width = len(names)
    keep = names.index('gridLocked') if 'gridLocked' in names else width
    os.makedirs(out_dir, exist_ok=True)
    json.dump(names[:keep] + [f'ahead_{name}' for name in names[:keep]], open(os.path.join(out_dir, 'names.json'), 'w'))
    for file in sorted(os.listdir(forward_dir)):
        if not file.endswith('.feat'):
            continue
        forward = np.fromfile(os.path.join(forward_dir, file), dtype='<f4').reshape(-1, width)[:, :keep]
        reverse = np.fromfile(os.path.join(reverse_dir, file), dtype='<f4').reshape(-1, width)[:, :keep]
        # Reverse row j covers the last (j + 1) * 0.25 s of the song, so the row that starts where forward row k ends is len - 2 - k.
        rows = np.clip(len(reverse) - 2 - np.arange(len(forward)), 0, len(reverse) - 1)
        np.concatenate([forward, reverse[rows]], axis=1).astype('<f4').tofile(os.path.join(out_dir, file))


if __name__ == '__main__':
    main()
