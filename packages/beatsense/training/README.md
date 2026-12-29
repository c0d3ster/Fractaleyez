# Training and evaluation

Offline tools that train beatsense's models and score them against labelled music. They started with the song section model (`src/sections/section-model.json`) and `SectionTracker`, which most of this page is about; the drum, riser and sweep models are in [DRUM-HITS.md](DRUM-HITS.md), the key model in `key/`. Everything here is causal in the same way the live analysis is, except the look-ahead labeler: a tracker only ever sees the past.

This folder is in the repository and not in the npm package. `src/` and `test/` are the package's; paths under `docs/` are in the [Fractaleyez repository](https://github.com/c0d3ster/Fractaleyez), where the package is developed. No audio is included, and neither are the levels and features made from it: each dataset comes from its own source, under its own terms.

| Dataset | Used for | Source and terms |
|---|---|---|
| SSME | sections | OSF `eydxk` (below); Creative Commons tracks |
| Raveform | sections, bar grid, beat net, riser negatives | https://huggingface.co/datasets/taejunkim/raveform, labels CC BY 4.0; its audio is not distributed with it, so bring your own band levels (`levels.py`), one `<key>.f16` or `<key>.f32` a track |
| GiantSteps | tempo and key | https://github.com/GiantSteps |
| Ballroom | scoring beats only | see `grid-eval.mts` below |
| FMA | song changes | `data/fma-song-change-tracks.json` lists the tracks and their licenses |
| Drum one-shots | synthetic drum clips | see `drum-samples.py` |

`models/lookahead-sections.pkl` is a Python pickle, and loading a pickle runs code: only load one you trust.

## Data

The **Socially Significant Music Events** dataset (Yadati, Larson, Liem, Hanjalic, IEEE Transactions on Multimedia 2018): 402 Creative Commons EDM tracks from SoundCloud, with drop times and build and break intervals marked by experts. On OSF as project `eydxk` (`https://osf.io/eydxk`): a split zip of the mp3s plus one `.mat` per track. Audio is not committed.

- 63 tracks carry no labels at all (placeholder zeros); they are left out of training and scoring.
- 159 tracks have no drop but do have builds or breaks.
- What is left: 435 drops, 595 builds and 371 breaks over 339 tracks, all at 1 s precision.

Convert the `.mat` files to one JSON (`{ id: { drop, build_start, build_end, break_start, break_end } }`, zeros and empty intervals dropped) with `scipy.io.loadmat`. The scripts take that JSON as `<gt.json>`.

## Pipeline

Needs ffmpeg, Python 3 with numpy, scipy and scikit-learn (matplotlib for charts), and the package's node_modules (`tsx`).

```sh
cd training                                        # in packages/beatsense
# 1. Band levels, as the app measures them (Web Audio biquads, RMS per frame at 60 fps). --mic room|laptop simulates hearing it through a microphone.
python levels.py song.mp3 levels/clean/<id>.f32
python levels.py song.mp3 levels/room/<id>.f32 --mic room --seed <n>
python levels.py song.mp3 levels/laptop/<id>.f32 --mic laptop --seed <n>
# 2. Section features (src/sections/section-features.ts) for every song, and random playlists for the song change detector.
../node_modules/.bin/tsx dump-features.mts levels/clean features/clean
../node_modules/.bin/tsx dump-features.mts levels/room features/room
../node_modules/.bin/tsx dump-features.mts levels/laptop features/laptop
../node_modules/.bin/tsx dump-playlists.mts levels/clean folds.json playlists/clean --per-fold 40
../node_modules/.bin/tsx dump-playlists.mts levels/laptop folds.json playlists/laptop --per-fold 40
# 3. Train with 5-fold cross-validation (fold = track id mod 5), tune the decoder on out-of-fold output, add the song change detector.
python snap-drops.py levels/clean gt.json gt-snap.json   # the drops moved onto the moment the music lands (the labels are to the second)
python train.py features/clean,features/room,features/laptop gt-snap.json out --no-grid --drop-pos 0,1 --drop-ignore=-0.25,2.5 --export-folds --export ../src/sections/section-model.json
python decode.py out/oof.npz gt.json --grid
python train_boundary.py playlists/clean,playlists/laptop features/clean --export-folds out --export ../src/sections/section-model.json
# 4. Score the real tracker (TypeScript), each song through the fold model that never saw it.
../node_modules/.bin/tsx run.mts levels/clean out/run.json --fold-models out
python score.py out/run.json gt.json
python score.py out/run.json gt-snap.json --drop-window 0.5,1.5   # drops called on the hit: from 0.5 s before it to 1.5 s after
../node_modules/.bin/tsx run.mts levels/clean out/pl.json --playlist pl-gap0.json
python score.py out/pl.json x --playlist
# 5. Song changes by join kind and tempo difference (the tempo-change cue): playlists with known tempos, the tracker with and without it.
python make-playlists.py levels/clean tempos.json pl-tempo.json --per-fold 6
../node_modules/.bin/tsx run.mts levels/clean out/pl-before.json --playlist pl-tempo.json --no-tempo --tuning '{"outroBoundaryThreshold":null}'
../node_modules/.bin/tsx run.mts levels/clean out/pl-after.json --playlist pl-tempo.json --shard 0/4   # and 1/4 to 3/4 in parallel
python score.py out/pl-after.json x --playlist --folds 2,3,4 [--late 60]
python score.py out/single.json x --singles --folds 2,3,4
python tune_tempo_change.py out/pl-before.json out/single-before.json --folds 0,1
```

```sh
# 6. The song change model (blends, crossfades, cuts): streams of full songs and of short stretches, their features, the model, the real tracker out of fold.
../node_modules/.bin/tsx dump-pitch.mts <audio dir> pitch                 # each song's notes, twice a second
python make-streams.py levels/clean,levels/laptop folds.json streams --pitch pitch
python make-streams.py levels/clean,levels/laptop folds.json xstreams --seed 3 --excerpts 60,150 --pitch pitch
python add-room.py streams/clean streams/room && python add-room.py xstreams/clean xstreams/room --seed 8   # a room that is never quiet (copy the clean .pitch files in)
../node_modules/.bin/tsx dump-change.mts streams/clean sf/clean        # and the laptop and room copies (the room ones with --no-notes 0/3), and xstreams' three
python train_change.py sf/clean:0,sf/laptop:0,sf/room:0,xsf/clean:1,xsf/laptop:1,xsf/room:1 streams/streams.json,xstreams/streams.json --export-folds out-change
python train_change.py <the same dirs and files> --no-score --export ../src/sections/section-model.json
../node_modules/.bin/tsx run.mts streams/clean out/streams.json --fold-models out-change --folds stream-folds.json --no-grid
python score-streams.py out/streams.json streams/streams.json [--solo out/singles.json]
```

`stream-folds.json` is `{ stream id: fold }` from `streams.json`. The songs are the Free Music Archive tracks in `data/fma-song-change-tracks.json` (CC BY and CC BY-SA, from `fma_full.zip`, folds by artist).

`tempos.json` is `{ id: bpm }`: the GiantSteps labels, or for songs without labels the tracker's most common reading (`bpm` in a `run.mts` output).

`folds.json` is `{ id: id mod 5 }`. Fold models for `train_boundary.py` come from the same folds.

## Scripts

- `levels.py`: decode, optional mic simulation (room: reverb, noise floor at -48 dB, low cut at 40 Hz; laptop: almost no bass under 200 Hz, 10 kHz top, more reverb, noise at -40 dB), the five onset-band filters, RMS per frame.
- `dump-features.mts`, `dump-playlists.mts`: the real `OnsetDetector` and `SectionFeatures` over saved levels (`--cuts` adds playlists cut off mid-song). `stream.mts` joins songs with gaps, crossfades or cuts (`segments`: the part of each song that is played).
- `make-streams.py`, `dump-change.mts`, `train_change.py`, `score-streams.py`: the song change model. Streams with one kind of join each (gap, crossfade, blend, a DJ's tempo-matched blend with a bass swap, cut, cut into the middle), the section and song change features of each, the model scored out of fold, and the real tracker's song changes scored by join kind and tempo difference, with what a join does to the next song's sections (`--solo`).
- `make-playlists.py`: playlists for `run.mts` with known tempos at every join (back to back, crossfade, cut, cut into the middle), picked to cover tempo differences under 3%, 3 to 8% and over 8%.
- `tune_tempo_change.py`: a quick grid over the tempo-change cue's settings, replayed over the shown BPM a `--no-tempo` run recorded; the chosen setting is then checked with the real tracker.
- `merge-ahead.py`, `train.py --ahead --save-model`, `label-ahead.py`: the look-ahead labeler, for whole songs (see "Look-ahead labeler" in the plan). From a folder of band levels:
  `tsx dump-features.mts levels features/fwd`, `tsx dump-features.mts levels features/rev --reverse`, `python merge-ahead.py features/fwd features/rev features/ahead`, `python label-ahead.py levels features/ahead models/lookahead-sections.pkl labels.json`.
- `teacher-features.py`: adds an outside whole-song model's output to the look-ahead labeler's features (Demucs stem levels, All-In-One's JSON, note frames), one teacher at a time; results in the plan under "Outside whole-song models as inputs".
- `snap-drops.py`: moves each labelled drop to where the low end steps up the most within 3 s of it (the whole signal when the low end does not move; a drop with no 6 dB step keeps its label). On SSME 323 of 435 drops move, by 2 s either way at the 10th and 90th percentile.
- `train.py`: stage 1 (other / build / break per slot) and stage 2 (a drop just landed), gradient-boosted trees, out-of-fold probabilities to `oof.npz`, exports for the app.
- `decode.py`: the state machine that turns probabilities into labels (mirrors `sections.ts`), with a coordinate search over its thresholds on out-of-fold output.
- `train_boundary.py`: the song change detector, scored on playlists (changes found, changes invented per hour) and on single songs (every change is a false clock reset). `--test` scores on other playlists than it trained on, to compare detectors on the same ones.
- `run.mts`: replays levels through any tracker module (`--tracker`) with the shipped model (`--model` for another), single songs, fold models or playlists, with a `TempoTracker` feeding the shown BPM as `AudioFeed` does (`--no-tempo` leaves it out; `--shard k/n` splits a run over processes). Works on the old rule-based tracker too, which is how the before and after numbers were made.
- `score.py`: drop P/R/F1 (a drop counts within 1 s before to 3 s after a labelled one), build and break agreement slot by slot, how many drops had a buildup shown in the 10 s before, false song changes, and playlist boundary recall (by join kind and tempo difference when the playlist carries `joins`). `--singles` counts false resets on songs without labels; outputs can be passed comma-separated.
- `chart.py`: one song's band levels with the expert labels and each tracker's sections underneath.
- `replay-log.mts`: replays a session exported from the app (`exportSectionLog()` in the console, 50 ms ticks) through the current tracker, exactly as it ran.
- `bpm-eval.mts`, `bpm-score.py`: the BPM the Beat HUD would show every 500 ms, old estimator or `TempoTracker` (`--opts` for variants, `--fps` for the frame rate), scored against labelled tempos (the GiantSteps tempo set: https://github.com/GiantSteps/giantsteps-tempo-dataset, audio from the JKU research mirror its `audio_dl.sh` points at).
- `beat-net.py`: trains the beat network (`src/grid/beat-net.ts`, `beat-net-model.json`), a 2-layer causal GRU over the band levels that says every 10 ms how likely a beat and a downbeat are; the grid reads it for its phase. `train` (Raveform folds 0 to 4, `--extra 'levels|beats,...'` for more marked sets, `--init` to start from an earlier model, resumable), `export`, `score` (quick peak-picking check) and `fixture` (the parity data for `beat-net.test.ts`). Results: `docs/experiments/beat-net.md`.
- `teacher-beats.py`: marks beats and downbeats offline with Beat This! (CPJKU, MIT), in Raveform's beat-file shape, as extra training targets for `beat-net.py` (GiantSteps, SSME); keep only the tracks where its tempo agrees with a label or with our tracker.
- `grid-eval.mts --beat-net model.json [--ids ids.txt]`: score the grid with the beat network for its phase and downbeats.
- `madmom-eval.py`: madmom's beat tracker (online by default, `--offline --downbeats` for the whole-song ceiling) over audio files, written in `bpm-eval.mts`'s and `grid-eval.mts`'s shapes so `bpm-score.py` and `grid-score.py` score it like ours; resumable (`<prefix>.cache/`). `levels.py --wav-out` gives it the same mic-simulated audio. Results: `docs/experiments/madmom-benchmark.md`.
- `bpm-loop-eval.py`: the frozen evaluation of the stage 4 BPM loop (`docs/experiments/bpm-loop.md`): `TempoTracker` over one part of `data/bpm-loop-split.json`, clean and laptop, scored as acc1 + 0.5 x track - 0.05 x jumps per minute; `--noise` for the noise files.
- `bench-cpu.mts`: CPU time of each per-frame piece (onset detector, section tracker, tempo, beat grid, and the Beat HUD plot's 20 Hz tick without the canvas; `--view-ms` and `--mirrored` pick its view) on real songs at 60 fps: average per second of audio, slowest frame, frames over 2, 4 and 8 ms per hour. `--old <file>` adds the old rule-based tracker for comparison (`git show 5e81479:src/audioanalysis/sections.ts > src/sections/sections-old.tmp.ts`).
- `grid-eval.mts`, `grid-score.py`: the beats, bar lines and phrase lines `BeatGrid` fires, scored against hand-marked beats and downbeats (the Ballroom set: audio from https://mtg.upf.edu/ismir2004/contest/tempoContest/data1.tar.gz over https, annotations from https://github.com/CPJKU/BallroomAnnotations).
- `grid-score-raveform.py`, `grid-train.py`: the grid scored against Raveform's marked beats (beat, downbeat and 8-bar line F, section starts on the grid's lines, by genre, `--folds` for a split), and the fit of its downbeat and phrase cue weights on Raveform's folds 0 to 5 (`--export ../src/grid/beat-grid-model.json`).
- `rhythm-features.mts`, `rhythm-fit.py`, `rhythm-names.py`: the rhythm names under the Beat HUD's BPM. Features per reading from `pattern-eval.mts` dumps (through the app's own `rhythmFeatures`), the fit of `src/rhythm/rhythm-model.json` on the tune halves (`--export`), and precision, coverage, per-name and per-tempo-range accuracy on the held-out halves (see `tempo.md`).
- `raveform-sections.py`: maps Raveform's sections onto SSME's labels (buildup to build, breakdown and cooldown to break, a drop after a non-drop to a drop event) and writes its folds, for `train.py` (several label files, `--folds`, `--dir-weights`, `--no-grid`) and `score.py`.
- `dump-beats.mts`, `exp_beats.py`: beats per slot under several band selections (each band's own onsets, then the merged beat per selection), and the section model retrained with each as its beat features, scored out of fold with the decoder tuned on the default. `--mismatch` scores the default model on beats from another selection, `variant#seed` reruns one with another seed to measure the noise. Why the section tracker counts its beats on fixed settings (see the plan doc).
- `spectrum.py`: emulates the app's 512-point FFT analyser. Used to test whether spectral (timbre) features help; they did not (see the plan doc), so the model does not use them.

## Results

See `docs/implementation-plans/song-sections.md`.
