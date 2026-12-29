# Song Sections

## Context

The Beat HUD names the rhythm pattern from the last 12 seconds of beats, far too short to say anything about song structure. This plan adds a long-memory layer that labels the current part of a song (intro, groove, buildup, turnaround, break, drop, outro, quiet) and notices when one song ends and the next begins. It is the signal Auto reads (`docs/prd/auto-director.md`). Nothing here changes how the visuals look.

Code: `src/audioanalysis/section-features.ts` (features), `section-model.ts` and `section-model.json` (the trained model), `sections.ts` (`SectionTracker`: decoding and the song-level rules), fed by `AudioFeed` every frame, exposed as `window.getSongSection` / `getSectionHistory`, drawn by `SectionHud`. Training and evaluation: `packages/beatsense/training/` (see its README).

## How it works

1. **Features** (every 250 ms, causal). The five onset-band levels the app already measures are pooled into 50 ms ticks (so the frame rate does not matter) and 250 ms slots. 85 numbers describe the last couple of minutes, every level in dB against the song's own top level (the 90th percentile of its 2 s means over the last 90 s), so a quiet mic and a loud feed read the same. Per band: level now and over 8 s, the step from a few seconds ago, 8 and 16 s trends, how much it pumps tick to tick (a kick, sidechain), how often it jumps (snare rolls), the lowest it went lately, and the last half second against the 2 s before (a drop often lands straight out of a short stop). Plus beat rate, song age, how long the bass has been out or in, brightness tilt, silence and quiet runs, and how different the band shape is from the song's usual shape.
2. **Model** (gradient-boosted trees, about a thousand tree walks per slot, well under a millisecond). Stage 1: how much the last stretch looks like a buildup or a break. Stage 2: whether a drop just landed, from the features plus a 4, 10 and 20 s memory of stage 1. Boundary: whether a new song just started, after a gap or a fade. Change: whether a new song took over in the last 20 s with nothing going quiet (a blend, a crossfade, a cut), from the section features and the song change features (`song-change-features.ts`, see "Song changes with no gap").
3. **Decoder** (`sections.ts`, mirrored in `decode.py`, every threshold tuned on out-of-fold output). Stage 1 is smoothed (0.5 s), buildup and break are entered at 0.3 held for two slots and left under 0.2 / 0.25. A drop fires at 0.3 (0.5 while a buildup or break is still showing, because the end of a build already looks like a drop is coming and an early one would hold off the real one), at most every 6 s. After a drop the section is **drop** (the full-energy part) until the next buildup or break, for 64 s at most.
4. **Turnaround.** While a buildup is showing, the whole mix falling 10 dB or more under the song's top level with the bass 15 dB under, for half a second, is a turnaround (the music cutting out). It lasts until the music is back (over -6 dB), a drop lands, or 6 s pass. It takes priority over the short-silence quiet, since a turnaround is often near silent. It does not change drop detection (see below).
5. **Song rules.** Nothing is labelled (quiet) until a regular beat is confirmed; that also gates the song clock. Intro is the start of a song until its first buildup or drop (60 s at most). Outro is a fade late in a song that has had a drop (10 dB under, falling, after 150 s; tuned against where songs actually end). A new song starts on the boundary model (0.9, or 0.7 while an outro shows and for 20 s after it), on the change model (0.9, at most once a minute), or after 6 s of silence, never within 45 s of the last change; features, decoder and clock start over. The change model hears a change some seconds after it happened, so that song starts back where the sound changed and the music since then is run again (below).
6. **Tempo change** (`tempo-change.ts`, off by default since the change model, `tempoMinChange` turns it on). The BPM the tempo tracker shows (`TempoTracker`, `tempo.md`) is passed in with every frame. Once a song is 45 s old its tempo is the one shown (following small drifts); the shown BPM moving more than 5% away from it, not to within 3% of 2:1, 1:2, 3:2, 2:3, 4:3 or 3:4 (the same beat read at another level), and staying there for 4 s, is a new song. The BPM is recorded with each tick, so an exported session replays the same way.

`SectionState` carries `section`, `intensity`, `buildupProgress`, `sinceMs`, `songIndex`, `songMs`, plus `dropCount` (a change in it is the drop event), `sinceDropMs` and `confidence`.

## Data and method

The **Socially Significant Music Events** dataset (Yadati et al., IEEE TMM 2018): 402 Creative Commons EDM tracks with drop times and build and break intervals marked by experts (339 tracks carry labels: 435 drops, 595 builds, 371 breaks). Every number below is **out of fold**: 5 folds by track (id mod 5), and each track is scored by models that never saw it, through the real TypeScript tracker (`run.mts --fold-models`). Listening through a microphone is simulated (`levels.py --mic`): *room* (good speakers, reverb, -48 dB noise floor) and *laptop* (laptop speakers into the laptop mic: almost no bass under 200 Hz, more reverb, -40 dB noise). The model is trained on all three conditions together. The decoder thresholds (`decode.py --grid`) were tuned on this same out-of-fold output, so they saw the labels of every scored track and the F1 values below are slightly optimistic (probably by little, with 339 tracks); the old tracker was tuned on 11 songs, so the comparison is not fully symmetric.

Scoring (`score.py`): a drop counts when it fires within 1 s before to 3 s after a labelled drop; buildup and break are compared slot by slot; "buildup before drop" is the share of labelled drops with buildup shown at some point in the 10 s before; a false reset is a song change inside a single song. Song changes are scored on playlists of 5 songs back to back (gap 0 or 2 s) or crossfaded (6 s): found within -5 s to +25 s of the real change, and invented changes per hour.

## Results

The rule-based tracker this replaces (tuned by eye on 11 songs) against the current one, same tracks, same scoring:

| | Old, clean | New, clean | New, room | New, laptop | Old, laptop |
| --- | --- | --- | --- | --- | --- |
| Drop F1 (precision / recall) | 0.20 (0.15 / 0.28) | 0.39 (0.43 / 0.36) | 0.41 | 0.35 | 0.06 |
| Drops fired per real drop | 1.88 | 0.85 | 0.83 | 0.73 | 1.80 |
| Buildup F1 | 0.09 | 0.44 | 0.43 | 0.39 | 0.09 |
| Break F1 | 0.28 | 0.52 | 0.53 | 0.53 | 0.16 |
| Buildup shown before a drop | 22% | 84% | 83% | 81% | 22% |
| False song resets per song | 0.41 | 0.06 | 0.03 | 0.03 | 0.39 |
| Median drop latency | 1.0 s | 1.0 s | 1.0 s | 0.75 s | 1.1 s |

Song changes (clean feed; laptop is within a few points):

| Join | Old found / invented per hour | New found / invented per hour |
| --- | --- | --- |
| Back to back | 80% / 3.9 | 78% / 0.7 |
| 2 s gap | 82% / 6.7 | 98% / 0.5 |
| 6 s crossfade | 63% / 6.4 | 38% / 0.3 |

The crossfade row is a real regression: the old tracker reset often enough (about every 10 minutes) that some resets landed on blends. The new one almost never invents a change, so the song clock is trustworthy, but it misses most crossfaded transitions.

## Drops on the hit

A drop has to be called when it lands, or the visuals are off the music. Measured against the band levels, the expert drop times are not that precise: on the 85 drops where the low end comes in by 20 dB or more, the entrance is within half a second of the label 21% of the time, and 2.3 s before to 2.4 s after it at the 10th and 90th percentile. The drop stage was trained to fire from 0.5 s before a label to 1.25 s after it, so it learned a blurred moment, and its calls were spread the same way (within 1 s of the label for 27% of drops).

`snap-drops.py` moves each labelled drop to the frame where the low end (the two lowest bands) steps up the most within 3 s, half a second after against half a second before, the whole signal when the low end does not move. 323 of the 435 drops move; 112 have no step of 6 dB and keep their label. The drop stage is then trained on the moved times, positives from the hit to 1 s after it (`train.py --drop-pos 0,1 --drop-ignore=-1,2.5`). Nothing else changes: same features, same tree settings, same decoder thresholds. The build and break stage in the shipped file was trained again in the same run (the drop stage learns from its output), from the band levels in the Drive `ssme` set; the two song change models are the ones that were there.

The real tracker, each song through the fold model that never saw it (339 songs, 435 drops). "On the hit" counts a call from 0.5 s before the moved time to 1.5 s after; the old score is the one above (1 s before the expert label to 3 s after):

| | On the hit P / R / F1 | Delay after the hit, median / 90th | Old score F1 | Buildup F1 | Break F1 |
|---|---|---|---|---|---|
| Clean, before | 0.382 / 0.329 / 0.354 | 0.45 s / 1.00 s | 0.405 | 0.437 | 0.529 |
| Clean, after | 0.442 / 0.428 / 0.435 | 0.34 s / 0.96 s | 0.439 | 0.438 | 0.522 |
| Room, before | 0.387 / 0.313 / 0.346 | 0.40 s / 1.01 s | 0.389 | 0.433 | 0.539 |
| Room, after | 0.460 / 0.434 / 0.447 | 0.33 s / 0.88 s | 0.426 | 0.433 | 0.534 |
| Laptop, before | 0.396 / 0.267 / 0.319 | 0.39 s / 1.02 s | 0.346 | 0.394 | 0.522 |
| Laptop, after | 0.446 / 0.372 / 0.406 | 0.38 s / 0.98 s | 0.409 | 0.394 | 0.522 |

A buildup is shown before as many drops as before (84% clean). Tried and not kept: positives for only the first half second (on the hit F1 0.41 in the Python decoder against 0.43), and a larger drop model (300 trees of 31 leaves: 0.44 against 0.43 to 0.46, within noise). Other decoder thresholds did not beat the shipped 0.3 and 0.5 on all three feeds.

### The gap before a drop

With the first model trained on the moved times, 60 of the 249 drops not called on the hit had a call 0.5 to 4 s before it, most of them in the gap where the low end cuts out ahead of the drop. At the hit itself the model was sure (median output 0.92), but the 6 s wait after a drop had already begun. The cause was the training windows: the second before each hit was left out of training, neither a drop nor not one, so nothing told the model not to fire there. Now only the last 0.25 s before a moved drop is left out and everything earlier counts as not a drop (`--drop-ignore=-0.25,2.5`). A drop that could not be moved keeps the loose windows, since its time is still only to the second. `snap-drops.py` also leaves a drop alone when its step lands more than 10 dB under the song's loud level (4 drops), so a small sound in a gap is not taken for the hit.

Same check as above (fold models, 339 songs, the real tracker), against the times from the new `snap-drops.py`:

| | On the hit P / R / F1 | Delay median / 90th | Old score F1 | Buildup F1 | Break F1 |
|---|---|---|---|---|---|
| Clean, before | 0.439 / 0.425 / 0.432 | 0.33 s / 0.97 s | 0.439 | 0.438 | 0.522 |
| Clean, after | 0.496 / 0.451 / 0.472 | 0.31 s / 0.83 s | 0.443 | 0.437 | 0.515 |
| Room, before | 0.457 / 0.432 / 0.444 | 0.33 s / 0.88 s | 0.426 | 0.433 | 0.534 |
| Room, after | 0.492 / 0.469 / 0.480 | 0.32 s / 0.89 s | 0.449 | 0.433 | 0.532 |
| Laptop, before | 0.444 / 0.370 / 0.404 | 0.38 s / 0.98 s | 0.409 | 0.394 | 0.522 |
| Laptop, after | 0.478 / 0.377 / 0.422 | 0.38 s / 1.09 s | 0.406 | 0.393 | 0.526 |

Most of the gain is fewer wrong calls; the share of drops found goes up 3 points clean and room and under 1 on the laptop feed.

Why the rest are missed: the drop stage leans on the build and break stage. Every drop it found had a buildup showing in the 8 s before; of the drops with a clear step that it gave under 0.3, half had none showing and the build stage's output before them was 0.20 at the median against 0.57. With the true buildups and breaks fed in place of that stage's output, drops on the hit reach F1 0.57 to 0.59 in the Python decoder against 0.48, so better buildups are worth about 0.10. Tried for that and not kept: ending each labelled buildup on the moved drop (0.47 to 0.48, same as without, and calls 0.08 s later). A lower drop threshold finds more and is wrong more: 0.2 and 0.3 give R 0.51, P 0.43, F1 0.46 against 0.48. The band levels do not carry a riser's rising pitch; the note frames the key reader uses do, and need the audio.

What is left, on the songs the model never saw: of the 323 drops with a clear step, a third get no call within 4 s; the 112 with no step are found one time in four; and over half of the calls are not on a labelled hit (some of them returns of the bass that an expert did not count as a drop). The delay is bounded by the 250 ms slot the model runs on.

The numbers above with the shipped model on these same songs (drop F1 0.58) are higher because that model was trained on them; only the fold numbers say how it does on new music.

## Look-ahead labeler

A second model for when the whole song is on hand: a first draft of the labels to correct by ear, and later the reading for a track loaded on a deck before it plays. It is the same two stages of trees as the live tracker, with inputs the live one cannot have. `dump-features.mts --reverse` reads each song back to front, so the same 85 features describe what follows a moment, and `merge-ahead.py` puts them beside the forward ones (170 columns); stage 2 also gets stage 1's output over the next seconds (`train.py --ahead`). Same labels (drops moved onto the hit), same tree settings, same decoder, so the difference below is the look-ahead alone. To fit in memory, stage 2 trains on one slot in three away from any drop (20 s), at three times the weight.

Out of fold on SSME (339 songs, 435 drops), Python decoder at the shipped settings:

| | Drops on the hit P / R / F1 | Buildup F1 | Break F1 | Drop F1, expert labels |
|---|---|---|---|---|
| Clean, live | 0.496 / 0.451 / 0.472 | 0.442 | 0.577 | 0.443 |
| Clean, look-ahead | 0.530 / 0.547 / 0.538 | 0.539 | 0.618 | 0.516 |
| Room, live | 0.492 / 0.469 / 0.480 | 0.436 | 0.581 | 0.449 |
| Room, look-ahead | 0.533 / 0.538 / 0.535 | 0.533 | 0.619 | 0.501 |
| Laptop, live | 0.478 / 0.377 / 0.422 | 0.395 | 0.543 | 0.406 |
| Laptop, look-ahead | 0.456 / 0.409 / 0.432 | 0.497 | 0.587 | 0.434 |

Buildups gain most (about 0.10 F1 on every feed): knowing what a climb led to is what the live stage 1 lacks. Drops found on the hit go from 45% to 55% on the clean feed, which is the one a file gives.

`label-ahead.py` writes the draft labels of a folder of songs in `gt.json`'s shape, from `models/lookahead-sections.pkl` (the two stages trained on all of SSME; scikit-learn 1.9.1). It moves each drop onto the largest low-end step within 1.5 s, the rule `snap-drops.py` uses. With that, 52% of the drops are marked within 0.25 s of the moved expert time (25% as called, 18% for the live model as called), and 56% within the on-the-hit window at P 0.55. That number flatters the labeler, since both times come from the same rule; it says the mark is on a step, not that the step is the one a listener would pick.

Tried and not kept: picking the drops as the peaks of the model's output over the whole song in place of the live decoder (drop F1 on the hit 0.47 against 0.54; it finds a few more within 3 s but times them worse).

Also tried and not kept: a bar grid from Beat This! as inputs (`grid-ahead.py`; its beats and downbeats for SSME were already made by `teacher-beats.py`). Drops do land on its downbeats: of the 319 with a clear step, 58% are within 0.1 s of one and 66% within 0.2 s, against about 21% by chance. But eleven columns about the nearest downbeat (how far, the place in the bar, the tempo, the step across it over one bar and four, how its change ranks among the downbeats around it) made drops on the hit worse, one seed: clean 0.538 to 0.503, room 0.535 to 0.488, laptop 0.432 to 0.434, with buildups and breaks the same (clean 0.539 and 0.620). Picking the 8-bar phrase from where the band levels change most did not find it either (drops on that line: 13%). The downbeats are better used after the model, to put a mark on the bar line, than as more columns for these trees.

### Outside whole-song models as inputs

Three teachers run over the SSME audio (402 tracks, clean audio only), each added to the labeler's inputs on its own with `teacher-features.py`: Demucs drum and bass stems as band levels (42 columns: each stem part's level now and around, its step, hits a second in the drum stem's top and kick end, how the roll speeds up), All-In-One's segments, labels, downbeats and tempo (20), and the key reader's note frames (19: where the spectrum's centre is and how it has moved, the share at the top, how much the notes change), placed by the measured frame times (they are 0.511 s apart on average, not 0.5). Out of fold, same folds, scored against the expert labels on the clean feed (339 songs, 435 drops), Python decoder at the shipped settings. The teachers exist for the clean audio only, so these runs train on the clean feed alone; the second seed of that baseline moves drops by 0.005, buildups by 0.005 and breaks by 0.002.

| trained on the clean feed | Drops on the hit P / R / F1 | Drop F1, expert labels | Buildup F1 | Break F1 |
|---|---|---|---|---|
| labeler as it was | 0.509 / 0.522 / 0.515 | 0.477 | 0.539 | 0.616 |
| + Demucs stems | 0.536 / 0.531 / 0.533 | 0.503 | 0.547 | 0.654 |
| + All-In-One | 0.474 / 0.501 / 0.487 | 0.456 | 0.533 | 0.614 |
| + note frames | 0.532 / 0.522 / 0.527 | 0.490 | 0.541 | 0.623 |
| + Demucs stems and note frames | 0.540 / 0.540 / 0.540 | 0.506 | 0.546 | 0.662 |

- **Demucs helps breaks**, by 0.04, in every run it was in. Drops gain 0.02 here and buildups nothing outside the noise.
- **All-In-One does not help**: drops are worse by 0.03 and the rest unchanged. Its segments are pop sections (chorus, inst, intro, verse), with no buildup or drop among them.
- **The note frames barely help**: drops +0.01, breaks +0.007.

Against the saved labeler (`models/lookahead-sections.pkl`, trained on the clean, room and laptop copies: drops 0.538, buildups 0.539, breaks 0.618 on the clean feed), stems and note frames give breaks 0.662 and the same drops and buildups. Training on the mic copies was itself worth 0.02 on drops, and it does not stack: with the teachers' columns beside the clean and room copies drops come out at 0.505 (buildups 0.545, breaks 0.663); all three copies with the columns did not fit in this session's memory. So the drop figures move by about 0.03 with how a run is set up, more than any teacher moves them, and the break gain is the one result that holds. The saved model is unchanged: taking the stems in would mean running Demucs over every song to be labelled, for better breaks only.

Buildups are where the labeler is weakest and no teacher moved them, the separated drum stem's roll included. That points at the buildup labels more than at the inputs.

Not done: the teachers as training targets for the live model, and the 63 tracks with no expert labels.

## Song changes when the tempo changes

A song crossfaded into one of a clearly different tempo, or a click to another song mid-track, used to go unnoticed: the boundary model hears gaps, fades and band shape, not tempo, and was trained only on gaps and short crossfades. One session ran its song clock for 10 minutes.

**Playlists with known tempos** (`make-playlists.py`): 5 songs each, one kind of join per playlist, the next song picked so the tempo difference falls in a bin chosen at random (under 3%, 3 to 8%, over 8%; "harmonic" is a difference over 8% within 3% of 2:1, 3:2 or 4:3 and their inverses). Joins: back to back (0 to 5 s gap), crossfade (4 to 10 s), cut (the song cut off at a random point at least 60 s in, the next one starting at its own start with no gap) and cut into the middle (the next one also starting 20 to 50% in). Two sets: SSME songs (480 joins, tempo: what the tracker usually shows for that song, as they carry no tempo labels) and GiantSteps two-minute excerpts (640 joins, labelled tempos, never used for any tuning; they start and end mid-track, so they have no intros or outros). Settings were tuned on SSME folds 0 and 1 (`tune_tempo_change.py` for a quick grid, then the real tracker) and are reported on folds 2 to 4. A change counts when it lands from 5 s before to 25 s after the next song starts; with 60 s, late resets count too (still far better than none).

| | SSME before | SSME after | GiantSteps before | GiantSteps after |
| --- | --- | --- | --- | --- |
| Changes found (within 25 s) | 41% | 60% | 14% | 36% |
| Changes found (within 60 s) | 41% | 69% | 14% | 49% |
| Back to back | 94% | 96% | 51% | 56% |
| Crossfade | 51% | 69% | 2% | 28% |
| Cut | 17% | 36% | 1% | 33% |
| Cut into the middle | 3% | 38% | 1% | 27% |
| Tempo under 3% apart | 47% | 50% | 12% | 10% |
| 3 to 8% apart | 42% | 64% | 15% | 45% |
| Over 8% apart | 40% | 67% | 12% | 55% |
| Harmonic | 30% | 44% | 16% | 26% |
| Invented per hour (within 25 s / 60 s) | 0.37 / 0.37 | 2.4 / 1.2 | 0.64 / 0.46 | 4.9 / 1.1 |
| False resets per single song | 0.043 | 0.063 | 0.011 | 0.026 |
| Median delay of a found change | 0.7 s | 4.1 s | 0.2 s | 18.8 s |

Single songs: SSME folds 2 to 4 (253 songs) and all 664 GiantSteps excerpts. Through the laptop mic (`levels.py --mic laptop`, SSME folds 2 and 3: 192 joins, 179 songs) it holds: changes found 35% to 53% (36% to 61% within 60 s), cuts 10% to 31%, cuts into the middle 0% to 29%, false resets per song 0.006 to 0.017. Drop, buildup and break F1 on single songs are unchanged (0.601, 0.558, 0.629 before; 0.602, 0.558, 0.627 after). The SSME columns are with the tempo tracker and section model as retuned on main by the BPM and bar-grid loops; the GiantSteps and laptop figures, and the tuning comparisons below, were measured just before those landed (SSME then: 56% found, 0.067 false resets). Most of the "invented" changes within 25 s are real changes found late: the tempo tracker takes a median of about 20 s to show a new song's tempo even after a clean gap (its 12 s window and 8 s running score still hold the old song, then a new peak has to win for 2 s), so a tempo change is called about 20 to 30 s after the join.

What each part adds (SSME, folds 2 to 4, within 25 s / false resets per song): the outro threshold alone 48% / 0.075 at 0.5 (0.7 chosen, with the tempo cue it costs less), the tempo cue alone (5%, 4 s) 54% / 0.059, both 56% / 0.067. The false resets the tempo cue still makes are mostly the tracker settling on 5:4 or 4:5 of the beat for a while (a swing reading); counting those as the same beat too would lose real changes like 128 to 100.

Tried and left out:

- **The outro ending with the music coming back up as a new song**: 0.17 false resets per song (from 0.03). A false outro is usually a bridge into the next drop.
- **The tempo of each reading alone**, before the tracker's running score (faster to move): it found a few more changes but wobbles inside songs (0.18 false resets per song at a 4 s hold); held long enough to be steady, it is no better than the shown BPM.
- **Retraining the boundary model with cuts in its playlists** (`dump-playlists.mts --cuts 0.5`, scored on the same held-out cut playlists with `train_boundary.py --test`): cuts 23% to 29%, but crossfades 38% to 23%. Not shipped.
- **A separate cue for a sharp cut** (band shape and tempo changing together): the tempo shows up about 20 s after the band shape changes, so the two are not together in time; the tempo cue and the outro threshold already take cuts from 17% to 35%.

Songs of about the same tempo (under 3% apart) are no better found than before: in a DJ blend of matched tempos only the boundary model and the outro can hear the change, and the boundary model misses most blends.

## Song changes with no gap

Measured 2026-12-25. The boundary model only hears a gap: at a join with nothing quiet in it (a crossfade, a cut) it passed 0.9 at 2% of joins on GiantSteps excerpts, so every such change was left to the tempo cue, a median 16 to 18 s late, and to nothing at all when the two songs had about the same tempo. A change noticed late also started the song at the moment it was noticed: the features, the intro rule and the 8 s with no drops all restarted in the middle of the new song.

**Song change features** (`song-change-features.ts`, 29 numbers a slot from the same 50 ms ticks). Every 4 s a snapshot of the last 12 s goes into a bank of three minutes: the balance of the five bands, how far each swings, and the rhythm of the low and of the high bands (the autocorrelation of their rises up to 4 s, which holds the tempo and the drum pattern). Each slot the last 12 s are compared with every snapshot that ended at least 30 s ago: the closest match, the average and the newest, for each kind of distance and all together, and how long the music has gone without a match. A new section of a song usually matches an earlier one; a new song matches nothing. The bank is never reset, so the numbers are the same live as in training. Cost: 0.37 ms of CPU per second of audio.

**Change model** (`train_change.py`): 120 trees on the section features (without the song's age, which restarts live with every change heard and does not in a training stream) and the change features. Positive from 3 to 18 s after the last song is gone.

**Starting back where the sound changed** (`replayLateChanges`). On a change from the change model (or the tempo cue) the tracker looks back 45 s for the moment the band balance changed most (`changedAgoMs`), starts the song there, and runs every recorded tick since then through fresh features and the decoder. The song clock, the intro rule and the drop count are then what they would be had the change been heard at once.

**Data.** 307 full electronic tracks from the Free Music Archive under CC BY and CC BY-SA licenses (`data/fma-song-change-tracks.json`), clean and through the laptop mic simulation, joined by `make-streams.py` into streams of four songs with one kind of join each: gap, crossfade (4 to 12 s), blend (16 to 48 s), dj (16 to 64 s, the next song at the same tempo and on the beat when within 8%, mids and highs faded, the bass swapped at one moment), cut and cut into the middle; once as whole songs and once as stretches of 60 to 150 s (a model trained on whole songs alone learned that songs last four minutes and found 50% on the excerpts below, where this one finds 67%). Folds are by artist. GiantSteps' 230 two-minute excerpts were not trained on.

The real tracker with each fold's model (`run.mts --fold-models`, `score-streams.py`). Found: a change from 5 s before the next song is heard to 30 s after the last one is gone. Before is the same code with `changeThreshold: null`, `replayLateChanges: false` and the tempo cue on.

| | Full songs, clean (459 joins) | Full songs, laptop mic (231) | GiantSteps excerpts, never trained on (339) |
| --- | --- | --- | --- |
| Changes found, before to after | 60% to 83% | 57% to 85% | 46% to 67% |
| Gap | 96% to 99% | 97% to 100% | 60% to 84% |
| Crossfade | 59% to 88% | 69% to 95% | 51% to 70% |
| Blend | 64% to 82% | 67% to 92% | 49% to 74% |
| DJ blend | 43% to 73% | 33% to 79% | 32% to 51% |
| Cut | 47% to 81% | 36% to 64% | 47% to 63% |
| Cut into the middle | 51% to 76% | 44% to 82% | 37% to 57% |
| Same tempo (under 3% apart) | 29% to 56% | 13% to 50% | 14% to 36% |
| Other changes in the stream, per hour | 2.6 to 1.8 | 1.8 to 1.6 | 2.3 to 1.2 |
| Median delay after the last song is gone | 3.6 s to 0.6 s | 3.7 s to 0.5 s | 16.3 s to 4.7 s |
| Song clock error 40 s on (median) | 15 s to 2.4 s | 15 s to 2.5 s | 20 s to 5.6 s |

What the join does to the next song (full songs, clean; its first 90 s against the same song played alone through the same tracker): the same section shown 55% to 67% of the time, intro shown where it should not be 18% to 13%, the solo run's drops also found 9 of 20 to 13 of 20.

**The cost: more false changes inside a song.** On the 307 single songs: 0.117 a song before, 0.160 after (0.075 to 0.098 not counting the last 30 s of a song, where the next song is about to start anyway). The boundary model alone makes 0.052; the tempo cue made the rest before, the change model does now. At 0.95 the change model makes fewer (0.098 a song with an earlier model) and finds about ten points less. In the streams the count of other changes still falls, because many of the old ones were real changes found too late to count.

**A room that is never quiet.** `levels.py`'s microphones put their noise 40 dB or more under the music, so a gap between songs still showed. With steady noise 20 dB under the music (`add-room.py`: a party, a venue), the gap streams went from 96% found to 55% before this work, a median 16 s late, and to 46% with the noise 12 dB under: the gap never reads as quiet, so the boundary model and the silence rule have nothing to hear. The change model does not need the quiet. It was retrained with a third copy of every stream in a room 10 to 25 dB under (the shipped model), which finds 83% of the gap and crossfade joins at 20 dB (before: 53%) and 77% at 12 dB (before: 47%). On the sets in the table that model scores the same within a point or two (clean half 87%, laptop half 85%, excerpts 68%, single songs 0.166 false changes a song), with fewer other changes on clean streams (1.4 an hour).

**Buildup and drop scores** could not be measured here (the labelled set's host refuses this session). What can be said without labels: on the 307 single songs the section shown is the same as before in 97.6% of slots, the only songs that differ at all are the 37 where either version called a song change, and the drops are 41 before, 40 after, 39 of them the same. To check on a machine with the labelled levels: `run.mts levels/clean a.json --tuning '{"changeThreshold":null,"replayLateChanges":false,"tempoMinChange":0.05}'`, `run.mts levels/clean b.json`, and `score.py` on each.

**The tempo cue** is off by default: with the change model on, turning it on found no more changes on full songs (84.0% against 83.5% on half the streams) and doubled the other changes (2.4 against 1.1 an hour). The change model hears a change of tempo within seconds, as a rhythm that no longer matches.

**Notes** (2026-12-26). With the pitch frames the key reader brought (`frontend/pitch.ts`), a snapshot also holds the notes of its 12 s, folded into one octave at a third of a semitone, and the model gets how far the notes now are from the bank's (closest, average, newest, held for 8 s). The streams' notes are joined from each song's own pitch frames with the same recipe as its levels (`make-streams.py --pitch`: the same fades, a DJ's bass swap moving the notes under 220 Hz at once, a tempo-matched song moved in pitch as a turntable moves it); a third of the room copies are trained with no notes. The real tracker, out of fold, against the model before it:

| | Full songs, clean (459 joins) | Full songs, laptop mic (231) | GiantSteps excerpts, never trained on (339) |
| --- | --- | --- | --- |
| Changes found | 83% to 86% | 85% to 86% | 68% to 73% |
| DJ blend | 73% to 80% | 79% to 83% | 51% to 53% |
| Crossfade | 87% to 88% | | 70% to 81% |
| Same tempo | 56% to 62% | 53% to 58% | 36% to 39% |
| Other changes in the stream, per hour | 1.6 to 1.5 | 1.6 to 1.5 | 1.0 to 1.0 |

False changes on the 307 single songs: 0.166 a song to 0.147 (0.098 to 0.081 not counting the last 30 s). The gain is smaller than the first test promised: inside one song the notes of a break and a drop differ too, and two songs a DJ picks to go together share most of theirs. Without pitch frames (a recording replayed through `pushTick`, band levels alone) this model finds about 3 points fewer changes than the one before it did (84% against 87% on half the clean streams): the app always has the frames, a replay does not.

Earlier, before the notes: a first test on the excerpts (chroma from an 8192-point FFT, same genre and tempo) separated blends far better than band balance (AUC 0.86 against 0.65), but the app's 512-point FFT cannot resolve pitch, so it needs a new front-end output, and recorded sessions would not replay without it. Naming the key is harder than hearing that it changed: template matching on that chroma named the right key for 44% of 200 GiantSteps key excerpts (the right tonic for 58%) and changed its answer 1.3 times a minute, so a key shown in the HUD needs a trained model. Songs at the same tempo are still the weak spot (36 to 56% found), which is where key should help most.

## Turnaround

Measured live, out of fold, on the clean feed: 167 turnarounds over 339 songs (about one every other song), 23% of them followed by a labelled drop (within 3 s of the music coming back), with a median of 1.9 s between the turnaround starting and the drop; 9% of all drops get one first. On the laptop mic there are fewer (54) and more of them lead to a drop (33%). The other three quarters are stops inside a build that then carries on, or builds that turn into a break.

Looking back over whole songs, a stop after a buildup that comes back up lands on a drop about 6 times in 10. Live that cannot be known yet: of the live turnarounds where the music came back within a second, 47% were followed by a drop; of those where it did not, 4%. Whether it comes back is decided at the moment the drop would land, so it gives no warning. Variants tried (only during a buildup, deeper or longer stops, a lower drop threshold during and just after a turnaround, a higher one after other stops): the stricter ones raise precision to about 27% but warn before only 2% of drops, and the threshold changes cost up to 0.01 drop F1. So the turnaround is a moment for the visuals to react to (the music cut out), not a promise of a drop.

## Beat grid and Raveform (overnight stage 2)

Three things were tried on top of the model above, each scored out of fold the same way (SSME's 339 tracks, folds by id mod 5, the real TypeScript tracker with fold models; Raveform's tracks in their own folds, taken mod 5 so they pool with SSME's). None of them is shipped: the rule was to ship only a model that beats the current one on SSME without losing on the laptop mic, and none did.

First the current model was rebuilt from scratch (levels, features, `train.py`, the shipped decoder). It reproduces the table above within noise: drop F1 0.407 / 0.412 / 0.394 (clean / room / laptop), buildup 0.435 / 0.426 / 0.392, break 0.523 / 0.524 / 0.522. Laptop drop F1 comes out 0.04 higher than the 0.35 above; the mic simulation's random seeds differ from the first run, and 435 drops leave about that much noise.

**1. The grid as features.** `SectionFeatures` takes the `BeatGrid` state every frame (fed the same levels, in the order `AudioFeed` would feed it) and adds 11 columns: grid locked, beat in bar, bar in phrase, beats into the phrase and to the next 8-bar line, the beat's phase, both confidences, and within 1, 2 or 4 beats of the line. With the clean feed alone the grid helps (drop F1 0.367 to 0.394, Python decoder), as `exp_grid.py` found before. But the shipped model is trained on clean, room and laptop together, and that model is already at 0.397 without the grid. On top of it the grid columns make drops worse:

| TS tracker, out of fold | Current (clean / room / laptop) | With grid columns |
| --- | --- | --- |
| Drop F1 | 0.407 / 0.412 / 0.394 | 0.393 / 0.390 / 0.366 |
| Buildup F1 | 0.435 / 0.426 / 0.392 | 0.432 / 0.425 / 0.397 |
| Break F1 | 0.523 / 0.524 / 0.522 | 0.526 / 0.525 / 0.522 |

The grid is right about the 8-bar line only part of the time (stage 1: 8-bar F 0.37 on Raveform's held-out folds), and on the laptop mic, with the bass gone, less often; the trees learn line positions that do not hold on other songs.

**2. A decoder prior: drops land on phrase lines.** The drop threshold moves by one amount within 1, 2 or 4 beats of the grid's 8-bar line and by another elsewhere, when the phrase confidence is high enough (`SectionTuning.phraseLine*`, `decode.py --line`, off by default). Tuned on SSME folds 0 to 2 over 36 settings: none beat no prior. Only 40% of SSME's labelled drops fall within 2 beats of the grid's line, 3.8 times chance but not most of them, so raising the threshold off the line loses more real drops than false ones (at +0.1: precision 0.43 to 0.46, recall 0.35 to 0.33, F1 0.388 to 0.383).

**3. Raveform's 1,370 tracks in training.** Its labels mapped to ours (`raveform-sections.py`): buildup to build, breakdown and cooldown to break, the start of a drop that follows something other than a drop to a drop event (3,409 drops, 1,328 builds, 4,281 breaks). Raveform's band levels exist only for the clean feed (they were made from its audio on another machine), so it adds no mic copies. Out of fold, Python decoder:

| | SSME mean F1 | SSME drop F1 (clean / laptop) | SSME buildup F1 | Raveform mean F1 (drop F1) |
| --- | --- | --- | --- | --- |
| SSME only (current) | 0.463 | 0.397 / 0.386 | 0.427 | 0.254 (0.328), TS tracker |
| With Raveform, weight 0.5 | 0.410 | 0.399 / 0.339 | 0.319 | 0.624 (0.679), TS tracker |
| Raveform in the drop stage only | 0.455 | 0.399 / 0.327 | 0.427 | 0.383 (0.666) |
| Raveform at weight 0.1 | 0.449 | 0.389 / 0.368 | 0.403 | 0.506 (0.527) |

The two sets label differently. Raveform calls most of the rise before a drop a breakdown and marks a drop at every return to full energy after one; SSME's experts mark a build and a drop only where the music builds to a moment. A model trained on both does far better on Raveform's labels (mean F1 0.25 to 0.62) and worse on SSME's, mostly in buildups (0.43 to 0.32) and drop precision (0.44 to 0.36). Which labels the visuals should follow is a design question, not a measurement: SSME's are closer to what Auto mode wants (a buildup shown before 84% of drops; trained with Raveform, 66%).

## What was tried and did not help

- **More model capacity** (deeper trees, more of them) and class balancing: no gain out of fold. Stage 1 is limited by information, not fit.
- **Riser and sweep scores** as features (`riser-section-features.py`, branch `feat/drum-hits-riser`): the band-level riser detectors
  (pure riser B, buildup detector A, from `packages/beatsense/training/DRUM-HITS.md`) and the spectrum sweep detector, each as its smoothed score,
  its 4 s mean and its 10 s max, rebuilt from scratch on SSME (clean, room, laptop), out of fold. Measured with a paired bootstrap over
  songs (`paired-bootstrap.py`, shipped decoder settings) and a second training seed (`train.py --seed`):

  | added | mean F1 | drop F1 | build F1 | not better in (bootstrap) |
  |-------|---------|---------|----------|---------------------------|
  | B | +0.007 | +0.017 | +0.002 | 12% |
  | A | -0.002 | -0.006 | -0.001 | 60% |
  | A and B, seed 0 | +0.010 (95% +0.000 to +0.020) | +0.025 | +0.004 | 2% |
  | A and B, seed 1 | +0.009 | +0.020 | +0.005 | 6% |
  | sweep (clean and laptop only) | +0.004 | +0.004 | +0.006 | 27% (build: 3%) |

  Changing only the seed moves the baseline by 0.005 mean F1, so A and B together is a real gain of about 0.009 mean F1 and 0.02 drop
  F1, found with both seeds; B alone and the sweep alone are not clear. Not shipped yet: the app would have to run both riser models and
  feed their scores to the section features.
- **The riser score and the snare and clap roll** as features (`dump-extras.mts`): the shipped riser detector's score, its 4 s mean and 10 s max, and the roll read from `DrumHits` (snare and clap hits a second over 1, 2, 4 and 8 s, how much that has sped up, the gap between the newest hits and whether it has halved in 4 s, all drum hits in the last second, kicks in the last two). 13 columns beside the 85, both stages retrained on the moved drop times, out of fold, Python decoder at the shipped settings:

  | feed | build F1 | break F1 | drop F1 (expert labels) | drop F1 on the hit |
  |------|----------|----------|-------------------------|--------------------|
  | clean | +0.005 | +0.005 | +0.025 | +0.001 |
  | room | +0.003 | +0.003 | +0.007 | -0.026 |
  | laptop | -0.002 | +0.017 | -0.009 | -0.023 |

  One seed, and a seed alone moves these by about 0.005, so buildups are not found better and drops on the hit are not either. The detectors do fire in buildups (the riser score reaches 0.5 in 55% of the 593 labelled ones, the roll reaches 4 hits a second in 71%) but also in 22% and 38% of 16 s stretches away from any buildup, and the band-level features already carry most of what they add.
- **Spectral features** from the app's 512-point FFT (14-band shape, spectral novelty over 1 and 4 s, `spectrum.py`): break +0.004, drop -0.03 F1. Not used, so the audio pipeline is unchanged.
- **Lagged copies of the features** (2 and 4 s back): +0.002. Not used.
- **Waiting before calling a drop** (`exp_delay.py`): a detector trained on "a drop landed 1, 1.5, 2 or 3 s ago", with the features at the drop moment next to the current ones, scored 0.35, 0.32, 0.30 and 0.29 drop F1 against 0.39 for the one that answers at once. Two seconds after it fires, real drops and false alarms look the same (bass still full in 79% against 69%, same level and beat rate): most false alarms are the music really coming back to full (the end of a fill, the next phrase) where the labels have no drop. What tells them apart is where it falls in the song's phrasing, not what follows, which points at a bar and phrase grid.
- **Counting beats on other bands** (`dump-beats.mts`, `exp_beats.py`): the four beat features were trained on bass + hi beats (the default HUD toggles). Retrained with beats from all five bands, from each band's own onsets (5 x 4 features), from both, or with no beat features at all, every variant falls within seed noise: on SSME base scores 0.450 to 0.459 mean F1 over four seeds, and the others 0.446 to 0.459. On Raveform (one seed) they score 0.674 to 0.679 against 0.676. The band levels carry what the beats would add. What did matter was the model being fed beats from whatever the user had toggled: a single-band selection cost Raveform up to 0.019 build F1 (0.583 to 0.564). So the `OnsetDetector` also fires an analysis beat (`ANALYSIS_ONSET`: bass + hi, Threshold 2, Ignore Time 250 ms, no noise gates) from the same band trackers in the same pass, and the section tracker counts that one: the HUD toggles and sliders no longer change its inputs.
- **Looser drop threshold after a buildup**: worse (see the decoder note above; the opposite helps).

## Cost

Measured on 95 minutes of songs at 60 fps (`packages/beatsense/training/bench-cpu.mts`, on the tempo branch; Node 22, the same V8 as Chrome):

- 1.8 ms of CPU per second of audio, 0.18% of each frame's 16.7 ms. The rule-based tracker it replaces cost 1.5 ms; neither was microseconds.
- The work lands on the frame that closes a 250 ms slot: about 1.1 ms there (p99). Of that, the features take about 320 µs (mostly sorting each band's last 90 s for its 90th percentile) and all 630 trees of the model about 50 µs. Frames over 2 ms: about 11 an hour (the old tracker 8), over 8 ms about one; the onset detector, which does almost nothing, shows the same rare spikes, so those are garbage collection and JIT pauses rather than the tracker's own work.
- Memory: a fixed 1.6 MB for the last 40 minutes of 50 ms ticks (the session export, with the BPM shown), in typed arrays. Kept as one object per tick it was 14.7 MB after 45 minutes.
- The model is a 285 KB JSON in the bundle (about 100 KB gzipped), parsed in 2.5 ms at startup.

If the slot frame ever matters on a slow machine, the percentile sort is the place to start (keep a running histogram, or recompute the peaks once a second).

## Limits

- The labels are subjective at the edges (when a build starts), and some builds and drops are marked by feel with no change in the band levels at all; about 16% of labelled drops have no clear level step. That caps slot-level agreement.
- A drop is detected by reacting to it, about a second late. Auto mode should prefer the buildup (shown before 84% of drops) to get ready, and treat a single drop event as a cue that is right about 4 times in 10.
- Outro and a late break look alike while they happen; outro is shown only on a deep, falling fade after 150 s.
- Crossfades and DJ mixes: most are now found within seconds, but only about 60% of the blends between songs at the same tempo (sections still work across a missed one), and the joins they were measured on are simulated from band levels, not real DJ sets.
- About one song in six gets a false song change, most often near its end or at a section that sounds like nothing before it.
- Trained on EDM. Other genres are untested.
- The mic conditions are simulations. Real sessions can be checked with `exportSectionLog()` (50 ms ticks, replayed exactly by `replay-log.mts`).

## More labels

Learning curve (`exp_curve.py`, out of fold, each fold trained on a share of the other folds' songs):

| Training songs | Drop F1 | Buildup F1 | Break F1 | Mean |
| --- | --- | --- | --- | --- |
| about 68 | 0.31 | 0.39 | 0.53 | 0.41 |
| about 136 | 0.36 | 0.42 | 0.55 | 0.44 |
| about 203 | 0.36 | 0.43 | 0.57 | 0.45 |
| about 271 (all) | 0.41 | 0.45 | 0.58 | 0.48 |

Still rising, about 0.03 of mean F1 per doubling: twice the songs would be worth roughly 0.51. Worth collecting, especially sessions through a real mic, but more labels alone will not take it far past 50%.

## Next

1. Done and not shipped: the beat grid as features and as a drop prior, and Raveform's tracks in training (above). The grid would need to find the 8-bar line far more reliably (and on a laptop mic) before it can help; Raveform's labels would need mapping closer to SSME's (its breakdowns split into break and build by the level trend, say) before they can be pooled.
2. Label a handful of real mic sessions (export, mark sections) and score them, to confirm the simulations.
3. Song changes: done for blends, crossfades and cuts ("Song changes with no gap"). Left: real DJ sets and real crossfaded playlists recorded in the lab to confirm the simulated joins, and the threshold against false changes on the user's own songs.
4. Auto (`docs/prd/auto-director.md`).
5. Optional: load `section-model.json` lazily (about 100 KB gzipped) to keep it off the first paint.

## Verification

- `pnpm test`: `sections.test.ts` pins what must hold for any model (quiet and no clock without a regular beat, the clock, a new song after a long silence but not on a short stop, a new song on a held change of tempo but not on an octave, 3:2 or 4:3 reading, a blip or a drift, the same labels at a tenth of the level, a replayed recording giving the same states, bounded memory and speed) and the tree inference.
- The out-of-fold evaluation above, reproducible with `packages/beatsense/training/`.
