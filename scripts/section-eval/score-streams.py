"""Scores a run.mts output over streams (make-streams.py) for song changes, and for what a join does to the next song's sections.

    python score-streams.py <run.json>[,<run.json>...] <streams.json> [--folds 2,3,4] [--solo <run.json of the single songs> <levels dir>]

Song changes: found is a change from 5 s before the next song is first heard to 30 s after the last one is gone (--late for another
limit); invented is every other change, per hour; by kind of join and by tempo difference (same: under 3% at any octave). Clock error is
how far the song clock is from the truth 40 s after the join (the truth: counted from the middle of the join), over the joins found.

--solo compares each song's first 90 s after its join with the same song played alone through the same tracker (joins where the next
song plays from its start at its own speed: gap, crossfade, blend, cut): the share of slots with the same section, the share showing
intro in the stream but not alone, and the share of the solo run's drops that the stream run also has (within 3 s).
"""
import json
import sys

import numpy as np

SLOT = 0.25
FOUND = (-5, 30)


def tempo_bin(before: float, after: float) -> str:
    ratio = after / before
    ratio /= 2 ** round(np.log2(ratio))
    return 'same tempo' if abs(ratio - 1) < 0.03 else 'tempo 3-8%' if abs(ratio - 1) < 0.08 else 'tempo >8%'


def main() -> None:
    runs = {r['id']: r for path in sys.argv[1].split(',') for r in json.load(open(path))['runs']}
    streams = [s for s in json.load(open(sys.argv[2])) if s['id'] in runs]
    if '--folds' in sys.argv:
        folds = {int(f) for f in sys.argv[sys.argv.index('--folds') + 1].split(',')}
        streams = [s for s in streams if s['fold'] in folds]
    late = float(sys.argv[sys.argv.index('--late') + 1]) if '--late' in sys.argv else FOUND[1]
    by: dict[str, list[int]] = {}
    delays, clock_errors = [], []
    invented = 0
    hours = 0.0
    for stream in streams:
        run = runs[stream['id']]
        songs, clock = run['songs'], run['clock']
        changes = [(i + 1) * SLOT for i in range(1, len(songs)) if songs[i] != songs[i - 1]]
        used: set[int] = set()
        for join in stream['joins']:
            hit = [c for c in range(len(changes)) if c not in used and join['start'] + FOUND[0] <= changes[c] <= join['end'] + late]
            if hit:
                used.add(hit[0])
                delays.append(changes[hit[0]] - join['end'])
                at = int((join['end'] + 40) / SLOT)
                if at < len(clock) and clock[at] is not None:
                    clock_errors.append(clock[at] - (at * SLOT - (join['start'] + join['end']) / 2))
            for key in ('all', join['kind'], tempo_bin(join['bpmBefore'], join['bpmAfter'])):
                by.setdefault(key, []).append(1 if hit else 0)
        invented += len(changes) - len(used)
        hours += run['seconds'] / 3600
    out = {'joins': len(by['all']), 'found': round(float(np.mean(by['all'])), 3), 'invented_per_hour': round(invented / hours, 2),
           'median_delay_s': round(float(np.median(delays)), 1) if delays else None,
           'clock_error_median_s': round(float(np.median(np.abs(clock_errors))), 1) if clock_errors else None,
           'clock_within_5s': round(float(np.mean(np.abs(clock_errors) <= 5)), 2) if clock_errors else None}
    for key in sorted(k for k in by if k != 'all'):
        out[key] = f'{np.mean(by[key]):.2f} of {len(by[key])}'

    if '--solo' in sys.argv:
        solo = {r['id']: r for r in json.load(open(sys.argv[sys.argv.index('--solo') + 1]))['runs']}
        same = intro = slots = drops = kept = 0
        for stream in streams:
            if stream['kind'] not in ('gap', 'crossfade', 'blend', 'cut'):
                continue
            run = runs[stream['id']]
            for song, join, nxt in zip(stream['songs'][1:], stream['joins'], stream['joins'][1:] + [None]):
                alone = solo.get(song)
                if alone is None:
                    continue
                # Where the song's own start falls in the stream, and the stretch compared: from where the last song is gone.
                origin = join['start']
                upto = min(join['end'] + 90, nxt['start'] - 5 if nxt else run['seconds'])
                a, b = int(join['end'] / SLOT), int(upto / SLOT)
                shift = int(origin / SLOT)
                n = min(b - a, len(alone['sections']) - (a - shift))
                if n <= 0:
                    continue
                here = run['sections'][a:a + n]
                there = alone['sections'][a - shift:a - shift + n]
                same += sum(1 for x, y in zip(here, there) if x == y)
                intro += sum(1 for x, y in zip(here, there) if x == 'intro' and y != 'intro')
                slots += n
                for d in alone.get('drops') or []:
                    if join['end'] - origin + 8 <= d <= upto - origin:
                        drops += 1
                        kept += any(abs(e - origin - d) <= 3 for e in run.get('drops') or [])
        out['solo_slots_h'] = round(slots * SLOT / 3600, 2)
        out['same_section_as_alone'] = round(same / max(1, slots), 3)
        out['intro_shown_wrongly'] = round(intro / max(1, slots), 3)
        out['solo_drops'] = drops
        out['solo_drops_kept'] = round(kept / max(1, drops), 3)
    print(json.dumps(out))


if __name__ == '__main__':
    main()
