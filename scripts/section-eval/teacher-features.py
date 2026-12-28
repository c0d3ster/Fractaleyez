"""Columns for the look-ahead labeler from outside whole-song models, one teacher at a time.

    python teacher-features.py <demucs|allin1|pitch> <teacher dir> <levels dir> <merged features dir> <out dir> [--times pitch-times.json]

<merged features dir> is merge-ahead.py's output; <out dir> gets the same rows with the teacher's columns added (names.json too), so
train.py --ahead reads it as it is. Run it again on its own output to add a second teacher.

  demucs  <id>.drums.f32 and <id>.bass.f32: band levels of the separated drum and bass stems (levels.py's format, same frames as the mix).
          Per stem part (all drums, kick end, top end, bass): its level now and over the 2 and 8 s before and after, against the mix's loud
          level; the step across the slot; hits in the drum stem's top and in its kick end, a second, before and after, and how the roll speeds up.
  allin1  <id>.json from All-In-One: how far the last and next segment boundary are, the segment's label, the labels either side,
          its length and how far through it the slot is, the nearest downbeat and the tempo.
  pitch   <id>.pitch, the key reader's note frames (193 bins): the centre of the spectrum and how it has moved (a riser climbs), the share at the
          top, and how much the notes of the seconds before differ from those after. Needs --times: frame n's time (they are not evenly spaced).
"""
import json
import os
import sys

import numpy as np

FPS = 60
SLOT = 0.25
PER_SLOT = 15
LABELS = ['intro', 'verse', 'chorus', 'inst', 'break', 'bridge', 'solo', 'outro']


def before(x: np.ndarray, slots: int) -> np.ndarray:
    """Mean of the `slots` values ending at each one."""
    total = np.concatenate([[0.0], np.cumsum(x)])
    i = np.arange(len(x)) + 1
    a = np.maximum(i - slots, 0)
    return (total[i] - total[a]) / np.maximum(i - a, 1)


def after(x: np.ndarray, slots: int) -> np.ndarray:
    """Mean of the `slots` values that follow each one."""
    return before(x[::-1], slots)[::-1][np.minimum(np.arange(len(x)) + 1, len(x) - 1)]


def db(x: np.ndarray) -> np.ndarray:
    return 10 * np.log10(np.maximum(x, 1e-12))


def slot_power(frames: np.ndarray, slots: int) -> np.ndarray:
    usable = min(len(frames) // PER_SLOT, slots)
    out = np.zeros(slots)
    out[:usable] = frames[:usable * PER_SLOT].reshape(usable, PER_SLOT).mean(axis=1)
    return out


def hits(amplitude: np.ndarray, slots: int) -> np.ndarray:
    """Hits per slot: frames where the level has risen by half again in 3 frames, is within 30 dB of the stem's loud level, 45 ms apart."""
    floor = np.percentile(amplitude, 95) * 10 ** (-30 / 20)
    rise = amplitude[3:] > 1.5 * amplitude[:-3]
    at = np.where(rise & (amplitude[3:] > floor))[0] + 3
    kept, last = [], -10
    for f in at:
        if f - last >= 3:
            kept.append(f)
        last = f
    out = np.zeros(slots)
    np.add.at(out, np.minimum(np.array(kept, dtype=int) // PER_SLOT, slots - 1), 1)
    return out


def demucs(folder: str, key: str, mix: np.ndarray, slots: int) -> tuple[list[str], np.ndarray]:
    drums = np.fromfile(os.path.join(folder, f'{key}.drums.f32'), dtype='<f4').reshape(-1, 5).astype(np.float64)
    bass = np.fromfile(os.path.join(folder, f'{key}.bass.f32'), dtype='<f4').reshape(-1, 5).astype(np.float64)
    loud = db(np.percentile((mix ** 2).sum(axis=1), 90))
    parts = {
        'drums': (drums ** 2).sum(axis=1), 'kick': drums[:, 0] ** 2 + drums[:, 1] ** 2, 'top': drums[:, 3] ** 2 + drums[:, 4] ** 2,
        'bass': (bass ** 2).sum(axis=1),
    }
    names, cols = [], []
    for name, power in parts.items():
        p = slot_power(power, slots)
        for label, value in (('', p), ('Before2', before(p, 8)), ('Before8', before(p, 32)), ('After2', after(p, 8)), ('After8', after(p, 32))):
            names.append(f'dm_{name}{label}'); cols.append(np.clip(db(value) - loud, -60, 20))
        names.append(f'dm_{name}Step'); cols.append(np.clip(db(after(p, 2)) - db(before(p, 2)), -40, 40))
    for name, amplitude in (('roll', drums[:, 3] + drums[:, 4]), ('kicks', drums[:, 0] + drums[:, 1])):
        h = hits(amplitude, slots) / SLOT
        rates = {f'{w}': before(h, int(w / SLOT)) for w in (1, 2, 4, 8)}
        for w, rate in rates.items():
            names.append(f'dm_{name}Before{w}'); cols.append(rate)
        for w in (1, 2, 4):
            names.append(f'dm_{name}After{w}'); cols.append(after(h, int(w / SLOT)))
        names.append(f'dm_{name}Faster'); cols.append(np.log2((rates['1'] + 0.25) / (rates['4'] + 0.25)))
        names.append(f'dm_{name}Faster8'); cols.append(np.log2((rates['2'] + 0.25) / (rates['8'] + 0.25)))
    return names, np.stack(cols, axis=1)


def allin1(folder: str, key: str, mix: np.ndarray, slots: int) -> tuple[list[str], np.ndarray]:
    names = ['a1_sinceBoundary', 'a1_toBoundary', 'a1_nearBoundary', 'a1_length', 'a1_through', 'a1_label', 'a1_labelBefore', 'a1_labelAfter',
             'a1_stepAcrossNext', 'a1_stepAcrossLast', 'a1_downbeat', 'a1_bpm'] + [f'a1_is_{label}' for label in LABELS]
    out = np.zeros((slots, len(names)), dtype=np.float64)
    path = os.path.join(folder, f'{key}.json')
    if not os.path.exists(path):
        return names, out
    data = json.load(open(path))
    segments = [s for s in data['segments'] if s['end'] > s['start']]
    if not segments:
        return names, out
    t = (np.arange(slots) + 1) * SLOT
    starts = np.array([s['start'] for s in segments]); ends = np.array([s['end'] for s in segments])
    code = np.array([LABELS.index(s['label']) + 1 if s['label'] in LABELS else 0 for s in segments])
    i = np.clip(np.searchsorted(starts, t, side='right') - 1, 0, len(segments) - 1)
    total = np.concatenate([[0.0], np.cumsum((mix ** 2).sum(axis=1))])

    def step(at: np.ndarray) -> np.ndarray:
        f = np.clip((at * FPS).astype(int), 0, len(total) - 1)
        a, b = np.clip(f - 4 * FPS, 0, len(total) - 1), np.clip(f + 4 * FPS, 0, len(total) - 1)
        return db((total[b] - total[f]) / np.maximum(b - f, 1)) - db((total[f] - total[a]) / np.maximum(f - a, 1))

    out[:, 0] = np.clip(t - starts[i], 0, 120)
    out[:, 1] = np.clip(ends[i] - t, 0, 120)
    out[:, 2] = np.minimum(out[:, 0], out[:, 1])
    out[:, 3] = np.clip(ends[i] - starts[i], 0, 240)
    out[:, 4] = np.clip((t - starts[i]) / np.maximum(ends[i] - starts[i], 1e-3), 0, 1)
    out[:, 5] = code[i]
    out[:, 6] = code[np.maximum(i - 1, 0)]
    out[:, 7] = code[np.minimum(i + 1, len(segments) - 1)]
    out[:, 8] = np.clip(step(ends[i]), -40, 40)
    out[:, 9] = np.clip(step(starts[i]), -40, 40)
    downs = np.array(data.get('downbeats') or [0.0])
    j = np.clip(np.searchsorted(downs, t), 1, max(len(downs) - 1, 1)) if len(downs) > 1 else np.zeros(slots, dtype=int)
    if len(downs) > 1:
        j = np.where(np.abs(downs[j - 1] - t) <= np.abs(downs[j] - t), j - 1, j)
    out[:, 10] = np.clip(t - downs[j], -2, 2)
    out[:, 11] = data.get('bpm') or 0
    for k in range(len(LABELS)):
        out[:, 12 + k] = code[i] == k + 1
    return names, out


def pitch(folder: str, key: str, mix: np.ndarray, slots: int, times: np.ndarray) -> tuple[list[str], np.ndarray]:
    frames = np.fromfile(os.path.join(folder, f'{key}.pitch'), dtype='<f4').reshape(-1, 193).astype(np.float64)
    frames = np.maximum(frames, 0)
    at = times[:len(frames)]
    t = (np.arange(slots) + 1) * SLOT
    bins = np.arange(193)
    weight = frames.sum(axis=1) + 1e-9
    series = {
        'centre': (frames * bins).sum(axis=1) / weight,
        'top': frames[:, 130:].sum(axis=1) / weight,
        'peak': frames.max(axis=1) / (frames.mean(axis=1) + 1e-9),
    }
    slot = {name: np.interp(t, at, values) for name, values in series.items()}
    names, cols = [], []
    for name, values in slot.items():
        names.append(f'pt_{name}'); cols.append(values)
        for w in (4, 8, 16):
            names.append(f'pt_{name}Up{w}'); cols.append(values - before(values, int(w / SLOT) * 2))
        names.append(f'pt_{name}Next8'); cols.append(after(values, 32) - values)
    chroma = np.zeros((len(frames), 36))
    for b in range(193):
        chroma[:, b % 36] += frames[:, b]
    chroma /= np.linalg.norm(chroma, axis=1, keepdims=True) + 1e-9
    per_slot = np.stack([np.interp(t, at, chroma[:, c]) for c in range(36)], axis=1)
    for w in (4, 8):
        n = int(w / SLOT)
        past = np.stack([before(per_slot[:, c], n) for c in range(36)], axis=1)
        future = np.stack([after(per_slot[:, c], n) for c in range(36)], axis=1)
        earlier = np.concatenate([np.repeat(past[:1], n, axis=0), past[:-n]])[:slots]

        def distance(a: np.ndarray, b: np.ndarray) -> np.ndarray:
            return 1 - (a * b).sum(axis=1) / (np.linalg.norm(a, axis=1) * np.linalg.norm(b, axis=1) + 1e-9)

        names.append(f'pt_notesChange{w}'); cols.append(distance(past, future))
        names.append(f'pt_notesChanged{w}'); cols.append(distance(earlier, past))
    return names, np.stack(cols, axis=1)


def main() -> None:
    teacher, teacher_dir, levels_dir, features_dir, out_dir = sys.argv[1:6]
    times = np.array(json.load(open(sys.argv[sys.argv.index('--times') + 1]))) if '--times' in sys.argv else None
    if teacher == 'pitch' and times is None:
        sys.exit('pitch needs --times: the note frames are not evenly spaced')
    names = json.load(open(os.path.join(features_dir, 'names.json')))
    os.makedirs(out_dir, exist_ok=True)
    added = None
    for file in sorted(os.listdir(features_dir)):
        if not file.endswith('.feat'):
            continue
        key = file[:-5]
        x = np.fromfile(os.path.join(features_dir, file), dtype='<f4').reshape(-1, len(names))
        mix = np.fromfile(os.path.join(levels_dir, f'{key}.f32'), dtype='<f4').reshape(-1, 5).astype(np.float64)
        if teacher == 'demucs':
            added, rows = demucs(teacher_dir, key, mix, len(x))
        elif teacher == 'allin1':
            added, rows = allin1(teacher_dir, key, mix, len(x))
        else:
            added, rows = pitch(teacher_dir, key, mix, len(x), times)
        np.concatenate([x, np.nan_to_num(rows)], axis=1).astype('<f4').tofile(os.path.join(out_dir, file))
    json.dump(names + added, open(os.path.join(out_dir, 'names.json'), 'w'))
    print(f'{len(added)} columns added', file=sys.stderr)


if __name__ == '__main__':
    main()
