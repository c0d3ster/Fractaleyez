"""Trains the key model (packages/beatsense/src/key/key-model.json) on pitch frames (pitch-frames.py) with key labels.

    python train.py <frames dir> <labels.tsv> <model.json> [--test <frames dir> <labels dir>] [--hidden 24]

labels.tsv is the GiantSteps MTG key dataset's annotations.txt (id, key, confidence): tracks with one key at confidence 2 are used.
Each track gives its whole excerpt and 20 to 45 s windows of it, each as the 24 features key-reader.ts reads (keyFeatures), and every
example is used in all twelve transpositions. The model is one hidden layer; classes are major C to B, then minor C to B.
--test scores the Python features on a held-out set (labels as <id>.LOFI.key); score.py on run.mts's output is the real test.
"""
import json
import os
import sys

import numpy as np
from sklearn.neural_network import MLPClassifier

NOTE = {'C': 0, 'C#': 1, 'Db': 1, 'D': 2, 'D#': 3, 'Eb': 3, 'E': 4, 'F': 5, 'F#': 6, 'Gb': 6, 'G': 7, 'G#': 8, 'Ab': 8, 'A': 9, 'A#': 10, 'Bb': 10, 'B': 11}
BINS = 193


def features(average: np.ndarray) -> np.ndarray:
    """keyFeatures in key-reader.ts: the tuning, then the twelve notes of the mids and of the bass, each summing to one, square-rooted."""
    b = np.arange(BINS)
    tuned = [average[b % 3 == o].sum() for o in range(3)]
    shift = 1 if tuned[1] > tuned[0] and tuned[1] >= tuned[2] else -1 if tuned[2] > tuned[0] else 0
    semitone = np.floor((b - shift) / 3 + 0.5).astype(int)
    out = np.zeros(24)
    np.add.at(out, (semitone < 24) * 12 + (semitone + 9) % 12, average)
    for group in (0, 12):
        total = out[group:group + 12].sum()
        out[group:group + 12] = np.sqrt(out[group:group + 12] / total) if total > 0 else 0
    return out


def average(frames: np.ndarray) -> np.ndarray:
    totals = frames.sum(axis=1)
    frames = frames[totals > 0.05 * totals.max()] if len(frames) and totals.max() > 0 else frames
    return (frames / frames.sum(axis=1, keepdims=True)).mean(axis=0) if len(frames) else np.zeros(BINS)


def label(text: str) -> int | None:
    parts = text.strip().split()
    if len(parts) != 2 or parts[0] not in NOTE or parts[1] not in ('major', 'minor'):
        return None
    return NOTE[parts[0]] + 12 * (parts[1] == 'minor')


def main() -> None:
    frames_dir, labels, out = sys.argv[1], sys.argv[2], sys.argv[3]
    hidden = int(sys.argv[sys.argv.index('--hidden') + 1]) if '--hidden' in sys.argv else 24
    x, y, tracks = [], [], 0
    for line in open(labels).read().splitlines()[1:]:
        track, key, confidence = line.split('\t')[:3]
        k = label(key)
        path = os.path.join(frames_dir, f'{track}.npy')
        if k is None or confidence.strip() != '2' or not os.path.exists(path):
            continue
        tracks += 1
        frames = np.load(path).astype(np.float64)
        examples = [features(average(frames))]
        for start in range(0, max(1, len(frames) - 80), 60):
            examples.append(features(average(frames[start:start + int(np.random.default_rng(start).integers(40, 90))])))
        for example in examples:
            for up in range(12):
                x.append(np.concatenate([np.roll(example[:12], up), np.roll(example[12:], up)]))
                y.append((k % 12 + up) % 12 + 12 * (k // 12))
    model = MLPClassifier((hidden,), alpha=1e-3, max_iter=300, early_stopping=True, random_state=0).fit(np.array(x), np.array(y))
    assert list(model.classes_) == list(range(24))
    print(f'{tracks} tracks, {len(x)} examples')
    if '--test' in sys.argv:
        at = sys.argv.index('--test')
        rows = []
        for name in sorted(os.listdir(sys.argv[at + 1])):
            k = label(open(os.path.join(sys.argv[at + 2], name[:-4] + '.LOFI.key')).read())
            if k is not None:
                rows.append((features(average(np.load(os.path.join(sys.argv[at + 1], name)).astype(np.float64))), k))
        predicted = model.predict(np.array([f for f, _ in rows]))
        print(f'test: {len(rows)} tracks, exact {np.mean(predicted == np.array([k for _, k in rows])):.1%}')
    json.dump({'w1': np.round(model.coefs_[0].T, 4).tolist(), 'b1': np.round(model.intercepts_[0], 4).tolist(),
               'w2': np.round(model.coefs_[1].T, 4).tolist(), 'b2': np.round(model.intercepts_[1], 4).tolist()}, open(out, 'w'), separators=(',', ':'))
    print('wrote', out, os.path.getsize(out) // 1024, 'KB')


if __name__ == '__main__':
    main()
