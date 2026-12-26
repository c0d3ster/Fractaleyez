"""Scores run.mts's keys against labels: one "<Note> <major|minor>" a file, named <id>.key or <id>.LOFI.key (GiantSteps key dataset).

    python score.py <run.json>[,<run.json>...] <labels dir>

Exact, the MIREX weighted score (1 exact, 0.5 a fifth off, 0.3 relative major or minor, 0.2 parallel) and the right tonic, for the key
shown at the end of each file and 15, 30 and 60 s in, and how often the shown key changed.
"""
import json
import os
import sys

import numpy as np

NOTE = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}


def weight(est: int, true: int) -> float:
    (r, m), (R, M) = (est % 12, est // 12), (true % 12, true // 12)
    if est == true:
        return 1
    if m == M and (r - R) % 12 in (5, 7):
        return 0.5
    if m != M and (r - R) % 12 == (9 if M == 0 else 3):
        return 0.3
    if m != M and r == R:
        return 0.2
    return 0


def main() -> None:
    runs = {k: v for path in sys.argv[1].split(',') for k, v in json.load(open(path)).items()}
    rows = []
    for name in os.listdir(sys.argv[2]):
        parts = open(os.path.join(sys.argv[2], name)).read().split()
        key = name.split('.')[0]
        if key in runs and len(parts) == 2 and parts[0] in NOTE and parts[1] in ('major', 'minor'):
            rows.append((runs[key], NOTE[parts[0]] + 12 * (parts[1] == 'minor')))
    out = {'files': len(rows)}
    for at in ('final', 'at15', 'at30', 'at60'):
        got = [(r[at], t) for r, t in rows]
        out[at] = {'shown': round(float(np.mean([e is not None for e, _ in got])), 3),
                   'exact': round(float(np.mean([e == t for e, t in got])), 3),
                   'weighted': round(float(np.mean([weight(e, t) if e is not None else 0 for e, t in got])), 3),
                   'tonic': round(float(np.mean([e is not None and e % 12 == t % 12 for e, t in got])), 3)}
    out['changes_per_minute'] = round(float(np.mean([r['changes'] / (r['seconds'] / 60) for r, _ in rows])), 2)
    out['never_changed'] = round(float(np.mean([r['changes'] == 0 for r, _ in rows])), 3)
    print(json.dumps(out, indent=1))


if __name__ == '__main__':
    main()
