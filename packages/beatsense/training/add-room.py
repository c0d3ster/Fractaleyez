"""Adds the noise of a room that is never quiet to levels: a party or a venue, where the gap between two songs does not go silent.

    python add-room.py <levels dir> <out dir> [--under 10,25] [--seed 7]

levels.py's microphones put their noise 40 dB or more under the music, which a gap still shows through. Here every band gets steady noise
a random 10 to 25 dB under its own average level over the file (one draw per file, or the fixed level --under 20,20), wobbling by a couple
of dB every half second like chatter. Works on the levels, so it needs no audio.
"""
import os
import sys

import numpy as np

FPS = 60


def main() -> None:
    src, out = sys.argv[1], sys.argv[2]
    low, high = (float(v) for v in (sys.argv[sys.argv.index('--under') + 1] if '--under' in sys.argv else '10,25').split(','))
    rng = np.random.default_rng(int(sys.argv[sys.argv.index('--seed') + 1]) if '--seed' in sys.argv else 7)
    os.makedirs(out, exist_ok=True)
    for name in sorted(n for n in os.listdir(src) if n.endswith('.f32')):
        levels = np.fromfile(os.path.join(src, name), dtype='<f4').reshape(-1, 5).astype(np.float64)
        loud = np.sqrt((levels ** 2).mean(axis=0))
        wobble = np.repeat(rng.normal(0, 2, (len(levels) // (FPS // 2) + 1, 5)), FPS // 2, axis=0)[:len(levels)]
        noise = loud * 10 ** ((-rng.uniform(low, high) + wobble) / 20)
        np.sqrt(levels ** 2 + noise ** 2).astype('<f4').tofile(os.path.join(out, name))


if __name__ == '__main__':
    main()
