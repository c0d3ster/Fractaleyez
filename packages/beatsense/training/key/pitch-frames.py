"""Pitch frames for training the key model: the same numbers frontend/pitch.ts makes (11.025 kHz, an 8192-point FFT every 0.5 s, each bin
over the average of the 61 around it, pooled to a third of a semitone from 55 Hz), computed with numpy for a folder of audio.

    python pitch-frames.py <audio dir> <out dir>

Writes <out>/<id>.npy (frames x 193, float16). Needs ffmpeg, numpy and scipy. run.mts runs the package's own code and is what the
reported scores come from; this is only the fast way to make training data.
"""
import os
import subprocess
import sys
from multiprocessing import Pool

import numpy as np
from scipy.ndimage import uniform_filter1d
from scipy.signal import resample_poly, stft

RATE = 11025
FFT = 8192
BINS = 193
freqs = np.fft.rfftfreq(FFT, 1 / RATE)
kept = (freqs >= 53) & (freqs <= 2250)
bin_of = np.round(36 * np.log2(freqs[kept] / 55)).astype(int)


def frames(path: str) -> np.ndarray:
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', '44100', '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    audio = resample_poly(np.frombuffer(raw, dtype='<f4'), 1, 4)
    _, _, spectrum = stft(audio, RATE, window='hann', nperseg=FFT, noverlap=FFT - RATE // 2, boundary=None)
    magnitude = np.abs(spectrum)[kept].T
    over = np.maximum(0, magnitude - uniform_filter1d(magnitude, 61, axis=1, mode='nearest'))
    out = np.zeros((len(over), BINS), dtype=np.float32)
    for b in range(BINS):
        if (bin_of == b).any():
            out[:, b] = over[:, bin_of == b].sum(axis=1)
    return out


def one(job: tuple[str, str]) -> int:
    src, dst = job
    if os.path.exists(dst):
        return 1
    try:
        np.save(dst, frames(src).astype(np.float16))
        return 1
    except Exception as error:  # a file ffmpeg cannot read
        print(src, repr(error)[:100])
        return 0


if __name__ == '__main__':
    src, out = sys.argv[1], sys.argv[2]
    os.makedirs(out, exist_ok=True)
    jobs = [(os.path.join(src, name), os.path.join(out, name.split('.')[0] + '.npy')) for name in sorted(os.listdir(src))]
    with Pool() as pool:
        print(sum(pool.imap_unordered(one, jobs, chunksize=4)), 'of', len(jobs))
