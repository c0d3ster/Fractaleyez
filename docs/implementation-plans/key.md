# Key

Status: the reading and the model are in beatsense and the Beat HUD shows it (2026-12-25). Owner: Dakota.

## What it is

`KeyReader` (`packages/beatsense/src/key/`) names the key of the music playing: a tonic, major or minor, a name ("F minor") and the Camelot code DJs mix by ("4A"), with the model's confidence. `AudioFeed` feeds it; `analysers.keyReader.getKey()` and `FrameReading.key` read it.

## Where it shows

The Beat HUD's top right shows the Camelot code where the beats' consistency was. With `confidences` (the lab page) the HUD shows how sure both readings are: the consistency after the BPM, and the key's name and the model's confidence after its code.

## How it works

1. **Notes** (`frontend/pitch.ts`, in the worklet). The frame FFT is 512 points: 86 Hz a bin, which cannot tell two notes apart below 1.5 kHz. `PitchAnalyser` brings the audio down to about 11 kHz (two lowpass stages, every fourth sample), keeps the last 8192 samples (0.74 s, 1.35 Hz a bin) and twice a second takes their spectrum, keeps what stands over the average of the 61 bins around each bin (which takes out drums and noise), and pools it into 193 bins of a third of a semitone from 55 Hz to 2.2 kHz. That pitch frame rides on the capture frame that closes it (`CaptureFrame.pitch`, `AudioFrame.pitch`).
2. **Average.** Each frame is scaled to sum to one and goes into an average over about the last 45 s. Frames under a twentieth of the loudest recent one are silence and skipped. On a song change the average keeps a fifth of its weight, so the new song takes over in a few seconds.
3. **Features** (`keyFeatures`). The tuning first: whichever third of a semitone holds the most (a track pressed a little sharp or flat puts its notes between bins). Then the twelve notes twice: the bass (under 220 Hz, where the root sits) and the rest, each summing to one, square-rooted.
4. **Model** (`key-model.json`, 8 KB): one hidden layer of 24, out to the 24 keys.
5. **Hold.** No key for the first 8 s. The key shown changes only when another has led for 6 s.

Cost: 1.2 ms of CPU per second of audio; one read is 0.2 ms (0.4 ms at the 95th percentile), inside the worklet's 2.7 ms.

## Results

Trained on 1,159 tracks of the GiantSteps MTG key dataset (two-minute Beatport excerpts with one key, confidence 2), every example in all twelve transpositions (`packages/beatsense/training/key/pitch-frames.py`, `train.py`). Tested on the GiantSteps key dataset, 604 other excerpts, with the package's own code fed 735-sample frames as the worklet feeds it (`run.mts`, `score.py`):

| Key shown | Exact | MIREX weighted | Right tonic |
| --- | --- | --- | --- |
| 15 s in | 55% | 0.64 | 59% |
| 30 s in | 58% | 0.67 | 62% |
| 60 s in | 63% | 0.71 | 66% |
| At the end (2 min) | 63% | 0.71 | 68% |

The shown key changed 0.46 times a minute; on 54% of the excerpts it never changed. Matching fixed key profiles on the same notes (Krumhansl, Temperley) got 34 to 44% exact and changed 1.3 times a minute. Published networks score about 0.67 to 0.74 weighted on this test set.

## Limits

- Wrong about one time in three, most often by the mode (the relative or parallel key) or a fifth. The Camelot code is then one step off, which still mixes.
- Clean audio only: not measured through a microphone or with a crowd.
- Electronic dance music only, mostly minor (88% of the test set).
- A recording made before this has no pitch frames, so it replays with no key.

## Next

1. Give the song change model the notes (how alike the last 12 s and the bank are in key): songs blended at the same tempo are its weak spot.
2. Measure through the laptop microphone simulation and a real room.
