"""Joins songs into streams the way they are really played one after another, for training and scoring the song change model.

    python make-streams.py <levels dir>[,<levels dir>...] <folds.json> <out dir> [--uses 2] [--songs 4] [--seed 1] [--tempos tempos.json]
        [--excerpts 60,150] [--pitch <pitch dir>]

The levels dirs hold the same songs heard different ways (clean, laptop mic): every stream is built once and written for each, so the
copies stay in one fold. folds.json is { id: fold }; a stream only holds songs of one fold. Each stream has one kind of join:

  gap        back to back, 0 to 5 s of silence
  crossfade  4 to 12 s overlap, linear fades (a player's crossfade)
  blend      16 to 48 s overlap, linear fades, tempos as they are
  dj         16 to 64 s overlap the way a DJ mixes: the songs ordered by tempo, the next one brought to the same tempo (when within 8%, by resampling its levels) and
             onto the beat (its bass rises lined up with the playing song's), the mids and highs faded across, the bass swapped at one moment
  cut        the song cut off at a random point (at least 60 s in), the next from its start, no gap
  cutmid     the same, the next song starting 20 to 50% in

Writes <out>/<levels dir name>/<n>.f32 (frames x 5 at 60 fps, as levels.py) and <out>/streams.json: [{ id, fold, kind, songs, seconds,
joins: [{ kind, start, end, bpmBefore, bpmAfter }] }], start being where the next song is first heard and end where the last one is gone.
--excerpts plays only a stretch of each song, that many seconds long, from a random place in it: songs that are skipped through, or a
DJ moving on every couple of minutes, so the model does not learn that a song always lasts four minutes.
--pitch also joins the songs' pitch frames (dump-pitch.mts: <id>.pitch, 193 thirds of a semitone twice a second) the same way, into
<out>/<levels dir name>/<n>.pitch: faded with the same gains (a DJ's bass swap moving the notes under 220 Hz at once), a song brought to
another tempo also moved in pitch, as a turntable does. A levels dir named laptop gets its notes under 150 Hz turned down, like its bass.
A song's tempo comes from --tempos ({ id: bpm }) or, without one, from the rises of its bass band.
"""
import json
import os
import sys

import numpy as np

FPS = 60
PITCH_BINS = 193
PITCH_FIRST_S = 0.74
PITCH_HOP_S = 0.5
BASS_BINS = 72
KINDS = ('gap', 'crossfade', 'blend', 'dj', 'cut', 'cutmid')
MIN_PLAYED_S = 60


def option(name: str, fallback: str) -> str:
    return sys.argv[sys.argv.index(f'--{name}') + 1] if f'--{name}' in sys.argv else fallback


def load(root: str, key: str) -> np.ndarray:
    return np.fromfile(os.path.join(root, f'{key}.f32'), dtype='<f4').reshape(-1, 5).astype(np.float64)


def rises(levels: np.ndarray) -> np.ndarray:
    db = 20 * np.log10(np.maximum(levels[:, 0], 1e-3))
    return np.maximum(0, np.diff(db, prepend=db[0]))


def tempo_of(levels: np.ndarray) -> float:
    """The tempo from the bass band's rises: the strongest autocorrelation lag between 70 and 180 BPM."""
    x = rises(levels)
    x = x - x.mean()
    spectrum = np.fft.rfft(x, 2 * len(x))
    acf = np.fft.irfft(spectrum * np.conj(spectrum))[: FPS * 2]
    lags = np.arange(int(FPS * 60 / 180), int(FPS * 60 / 70) + 1)
    return 60 * FPS / lags[np.argmax(acf[lags])]


def stretch(levels: np.ndarray, rate: float) -> np.ndarray:
    """The levels played `rate` times as fast."""
    at = np.arange(0, len(levels) - 1, rate)
    return np.stack([np.interp(at, np.arange(len(levels)), levels[:, b]) for b in range(5)], axis=1)


def on_beat(tail: np.ndarray, head: np.ndarray, bpm: float) -> int:
    """How many frames to skip of `head` so its bass rises fall on those of `tail` (within one beat)."""
    beat = int(FPS * 60 / bpm)
    a, b = rises(tail), rises(head)
    n = min(len(a), len(b) - beat)
    if n <= beat:
        return 0
    return int(np.argmax([np.dot(a[:n], b[shift:shift + n]) for shift in range(beat)]))


def pitch_stream(songs: list[np.ndarray], timeline: list[dict], joins: list[dict], kind: str, frames: int, laptop: bool) -> np.ndarray:
    """The pitch frames of a stream, from its songs' own frames and where each song sits in it (see the timeline in main)."""
    count = max(0, int((frames / FPS - PITCH_FIRST_S) / PITCH_HOP_S) + 1)
    times = PITCH_FIRST_S + PITCH_HOP_S * np.arange(count)
    out = np.zeros((count, PITCH_BINS))
    for j, (song, place) in enumerate(zip(songs, timeline)):
        # Where in the song each stream frame falls, and the song's frame there (none before its start or past its end).
        source = (place['src'] + (times * FPS - place['at']) * place['rate']) / FPS
        index = np.round((source - PITCH_FIRST_S) / PITCH_HOP_S).astype(int)
        heard = (times * FPS >= place['at']) & (index >= 0) & (index < len(song))
        gain = np.ones((count, 2))
        for edge, join in ((0, joins[j - 1] if j > 0 else None), (1, joins[j] if j < len(joins) else None)):
            if join is None:
                continue
            start, end = join['start'], join['end']
            if edge == 0:
                gain[times < start] = 0
            else:
                gain[times >= end] = 0
            inside = (times >= start) & (times < end)
            if end > start and inside.any():
                ramp = (times[inside] - start) / (end - start)
                rest = ramp if edge == 0 else 1 - ramp
                swap = np.clip((times[inside] - start) - join['swap'] * (end - start) + 0.5, 0, 1) if kind == 'dj' else ramp
                gain[inside, 0] = rest
                gain[inside, 1] = swap if edge == 0 else 1 - swap
        moved = song[np.clip(index, 0, max(0, len(song) - 1))] if len(song) else np.zeros((count, PITCH_BINS))
        shift = int(round(36 * np.log2(place['rate'])))
        if shift:
            moved = np.roll(moved, shift, axis=1)
            if shift > 0:
                moved[:, :shift] = 0
            else:
                moved[:, shift:] = 0
        moved = moved * heard[:, None]
        out[:, BASS_BINS:] += moved[:, BASS_BINS:] * gain[:, :1]
        out[:, :BASS_BINS] += moved[:, :BASS_BINS] * gain[:, 1:]
    if laptop:
        out[:, :52] *= 0.15
    return out


def main() -> None:
    roots, folds_path, out = sys.argv[1].split(','), sys.argv[2], sys.argv[3]
    uses, per = int(option('uses', '2')), int(option('songs', '4'))
    rng = np.random.default_rng(int(option('seed', '1')))
    excerpts = [float(v) for v in option('excerpts', '').split(',')] if '--excerpts' in sys.argv else None
    pitch_dir = option('pitch', '') or None
    folds = json.load(open(folds_path))
    keys = sorted(k for k in folds if os.path.exists(os.path.join(roots[0], f'{k}.f32')))
    tempos = json.load(open(option('tempos', ''))) if '--tempos' in sys.argv else {}
    for k in keys:
        if k not in tempos:
            tempos[k] = float(tempo_of(load(roots[0], k)))
    by_fold: dict[int, list[str]] = {}
    for k in keys:
        by_fold.setdefault(folds[k], []).append(k)
    for root in roots:
        os.makedirs(os.path.join(out, os.path.basename(root.rstrip('/'))), exist_ok=True)
    streams = []
    for fold, ids in sorted(by_fold.items()):
        pool = [k for k in ids for _ in range(uses)]
        rng.shuffle(pool)
        for at in range(0, len(pool) - per + 1, per):
            songs = pool[at:at + per]
            kind = KINDS[len(streams) % len(KINDS)]
            if kind == 'dj':
                # A DJ picks the next song for its tempo: each one is the closest in tempo (at any octave) of those left for this stream.
                apart = lambda a, b: abs(np.log2(tempos[a] / tempos[b]) - round(np.log2(tempos[a] / tempos[b])))
                left, songs = songs[1:], songs[:1]
                while left:
                    songs.append(left.pop(int(np.argmin([apart(songs[-1], k) for k in left]))))
            # The recipe is drawn once and applied to every way the songs were heard.
            recipe = []
            for a, b in zip(songs, songs[1:]):
                ratio = tempos[a] / tempos[b]
                ratio /= 2 ** round(np.log2(ratio))
                recipe.append({
                    'gap': float(rng.choice([0, 0, 0.5, 1, 2, 3, 5])), 'fade': float(rng.uniform(4, 12) if kind == 'crossfade' else rng.uniform(16, 48) if kind == 'blend' else rng.uniform(16, 64)),
                    'played': float(rng.uniform(0.3, 0.85)), 'from': float(rng.uniform(0.2, 0.5)), 'swap': float(rng.uniform(0.3, 0.7)),
                    'rate': float(ratio) if kind == 'dj' and abs(ratio - 1) <= 0.08 else 1.0,
                })
            pieces = [(float(rng.uniform(*excerpts)), float(rng.uniform(0, 1))) for _ in songs] if excerpts else None
            meta = None
            for root in roots:
                parts = [load(root, k) for k in songs]
                # Where each song sits in the stream: the stream frame its part starts at, the frame of the whole song that is, and its speed.
                timeline = [{'at': 0, 'src': 0.0, 'rate': 1.0} for _ in songs]
                if pieces:
                    # The same stretch of each song for every way it was heard.
                    lengths = [min(len(part), int(seconds * FPS)) for part, (seconds, _) in zip(parts, pieces)]
                    for place, part, n, (_, where) in zip(timeline, parts, lengths, pieces):
                        place['src'] = float(int(where * (len(part) - n)))
                    parts = [part[int(where * (len(part) - n)):][:n] for part, n, (_, where) in zip(parts, lengths, pieces)]
                stream = parts[0] ** 2
                began = 0
                joins = []
                for j, step in enumerate(recipe):
                    nxt = parts[j + 1]
                    place = timeline[j + 1]
                    if kind == 'cutmid':
                        place['src'] += int(step['from'] * len(nxt))
                        nxt = nxt[int(step['from'] * len(nxt)):]
                    if kind in ('cut', 'cutmid') and (len(stream) - began) / FPS > MIN_PLAYED_S:
                        left = len(stream) - began
                        stream = stream[:began + max(MIN_PLAYED_S * FPS, int(step['played'] * left))]
                    if kind == 'gap':
                        start = end = len(stream) + int(step['gap'] * FPS)
                        stream = np.concatenate([stream, np.zeros((int(step['gap'] * FPS), 5)), nxt ** 2])
                    elif kind in ('cut', 'cutmid'):
                        start = end = len(stream)
                        stream = np.concatenate([stream, nxt ** 2])
                    else:
                        if step['rate'] != 1.0:
                            nxt = stretch(nxt, step['rate'])
                            place['rate'] = step['rate']
                        fade = int(min(step['fade'] * FPS, len(nxt) // 2, (len(stream) - began) // 2))
                        if kind == 'dj':
                            # Lined up on the first way the songs were heard, and the same for the others.
                            if 'skip' not in step:
                                step['skip'] = on_beat(np.sqrt(stream[-fade:]), nxt, tempos[songs[j]])
                            nxt = nxt[step['skip']:]
                            place['src'] += step['skip'] * place['rate']
                        ramp = np.linspace(0, 1, fade)[:, None]
                        down, up = np.repeat(1 - ramp, 5, axis=1), np.repeat(ramp, 5, axis=1)
                        if kind == 'dj':
                            swap = np.clip((np.arange(fade) - step['swap'] * fade) / FPS + 0.5, 0, 1)
                            down[:, :2], up[:, :2] = (1 - swap)[:, None], swap[:, None]
                        start, end = len(stream) - fade, len(stream)
                        mixed = stream[-fade:] * down ** 2 + nxt[:fade] ** 2 * up ** 2
                        stream = np.concatenate([stream[:-fade], mixed, nxt[fade:] ** 2])
                    began = start
                    place['at'] = start
                    joins.append({'kind': kind, 'start': round(start / FPS, 2), 'end': round(end / FPS, 2), 'swap': step['swap'],
                                  'bpmBefore': round(tempos[songs[j]], 1), 'bpmAfter': round(tempos[songs[j + 1]] * step['rate'], 1)})
                name = os.path.basename(root.rstrip('/'))
                np.sqrt(stream).astype('<f4').tofile(os.path.join(out, name, f'{len(streams)}.f32'))
                if pitch_dir:
                    notes = [np.fromfile(os.path.join(pitch_dir, f'{k}.pitch'), dtype='<f4').reshape(-1, PITCH_BINS) for k in songs]
                    pitch_stream(notes, timeline, joins, kind, len(stream), name == 'laptop').astype('<f4').tofile(os.path.join(out, name, f'{len(streams)}.pitch'))
                meta = meta or {'id': str(len(streams)), 'fold': fold, 'kind': kind, 'songs': songs, 'seconds': round(len(stream) / FPS, 1), 'joins': joins}
            streams.append(meta)
    json.dump(streams, open(os.path.join(out, 'streams.json'), 'w'))
    print(f'{len(streams)} streams, {sum(len(s["joins"]) for s in streams)} joins, {sum(s["seconds"] for s in streams) / 3600:.1f} h')


if __name__ == '__main__':
    main()
