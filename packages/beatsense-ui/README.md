# beatsense-ui

React HUDs for [beatsense](../beatsense), the real-time music analysis: what the analysers hear, drawn live on small canvases. They are
the HUDs of the Fractaleyez config window, split out so a standalone page can show the same thing. beatsense itself stays React-free (it
runs in Node too), so the HUDs live here.

Private for now, like beatsense. React 18 or 19 is a peer dependency.

## The HUDs

- **`BeatHud`**: a scrolling waveform of the five onset bands with the level each had to pass, the hits along the bottom, and the beat grid
  (beats, bars, 8-bar phrases) on a ruler on top. Above it the tempo and how steady the beats are; below it the rhythm name and the snare
  roll. Scroll to zoom, double-click to reset, click to flip between mirrored and growing up from the bottom (kept in localStorage). It
  takes an optional `onViewChange(viewMs)`, called on mount and whenever its zoom changes, for anything that should show the same window
  (the lab's drum strip), and an optional `drumRow`: a row under the hit strip marking each drum the classifier calls (from the source's
  `getDrumHits`, kept by the HUD itself), kick a red circle, snare a yellow square, clap a pink triangle, hat a teal diamond, each drum in
  a row of its own from kick at the bottom to hat on top (almost any two drums can land on one beat), small next to the waveform
  (10 units, the four rows about half its height), so the waveform stays the focus. The rows add to the HUD's height (120 to 170
  units); the waveform keeps its own. Optional `waveformHeight` and `drumRowHeight` (units, 120 and 48 by default) make either part
  shorter for a tight column; a shorter drum row has smaller marks. `DRUM_COLORS`,
  `DRUM_SHAPES` and `drawDrumMark` (filled or outlined) are exported for anything that should mark drums the same way. The Fractaleyez app turns it on; the lab leaves it off for its comparison strip.
- **`FrequencyHud`**: a bar per onset band (level, trigger level, a flash on the band that set off a beat), a light per drum the hit
  classifier names (in the drum's shape, grey until it flashes in the drum's color, as the Beat HUD's drum row marks it), and a riser
  meter. An optional `barHeight` (units, 90 by default) makes it shorter for a tight column. Clicking a band toggles whether it can set off a beat.
- **`SectionHud`**: the song's level over the last minute, colored by section (intro, groove, buildup, drop and so on), with the section
  name, the song time and the intensity. The wheel zooms it from 30 s to 2 min (double-click resets), and marks along its bottom give
  the seconds ago (`agoTicks`: every 5 s at 30 s, 10 s at a minute, 20 s at two minutes; exported with `formatAgo`). It takes the same
  optional `onViewChange(viewMs)` as the Beat HUD, and an optional `stripHeight` (units, 56 by default).

Each imports its own stylesheet. In a bundler that compiles the source (the Fractaleyez app) that is an ordinary CSS import; the built
`dist/` has the CSS inlined and adds it to the page when the package is imported.

## Usage

```tsx
import { BeatHud, FrequencyHud, HudProvider, SectionHud, type AnalysisSource } from 'beatsense-ui'

// Built once, from the page's own analysers (classes from beatsense).
const source: AnalysisSource = {
  getBeatTimeline: beatMonitor.getTimeline,
  getBeatTimes: beatMonitor.getBeatTimes,
  getTempo: tempoTracker.getReading,
  getBeatGrid: beatGrid.getState,
  getDrumHits: drumHits.getLastHits,
  getRiser: riserDetector.getScore,
  getSweep: sweepDetector.getScore,
  getSongSection: sectionTracker.getState,
  getSectionHistory: sectionTracker.getHistory,
  getEnabledBands: () => enabledBands,
}

const Huds = (): React.ReactElement => (
  <HudProvider source={source}>
    <FrequencyHud enabledBands={enabledBands} onEnabledBandsChange={setEnabledBands} />
    <BeatHud />
    <SectionHud />
  </HudProvider>
)
```

## API

### `HudProvider`

Gives every HUD under it three things, all optional. Keep them stable (module constants, or memoized): a HUD subscribes again, and starts
its history over, when its source or ticker changes.

- `source: AnalysisSource`: what the HUDs read. Defaults to an empty source, which draws nothing.
- `ticker: Ticker`: what makes them draw. Defaults to `animationFrameTicker`.
- `hint: Hint`: how a HUD describes its parts. Defaults to `titleHint`.

`useHud()` returns the nearest provider's values, or the defaults without one.

### `AnalysisSource`

An object of getters, read on every tick. Each is optional; a HUD leaves out what it has no getter for, and a getter with nothing to report
yet returns null (or an empty list). The times they report are on the `now` clock.

| Getter | Returns | Read by |
| --- | --- | --- |
| `now` | the clock, ms (defaults to `performance.now()`) | all |
| `getBeatTimeline` | `BeatTimeline \| null` (`BeatMonitor.getTimeline`) | Beat, Frequency |
| `getBeatTimes` | `readonly number[]` (`BeatMonitor.getBeatTimes`) | Beat (consistency, with `confidences`) |
| `getKey` | `MusicalKey \| null` (`KeyReader.getKey`) | Beat (Camelot code) |
| `getTempo` | `TempoReading \| null` (`TempoTracker.getReading`) | Beat (BPM) |
| `getBeatGrid` | `GridState \| null` (`BeatGrid.getState`) | Beat (ruler) |
| `getRhythmLabel` | `RhythmLabel \| null` (`RhythmLabeler.read`) | Beat |
| `getSnareRoll` | `RollLevel \| null` | Beat |
| `getDrumHits` | `Record<DrumKind, number \| null> \| null` (`DrumHits.getLastHits`) | Frequency (lights) |
| `getRiser`, `getSweep` | `number`, 0 to 1 (`RiserDetector`, `SweepDetector`) | Frequency (riser meter) |
| `getSongSection` | `SectionState \| null` (`SectionTracker.getState`) | Section |
| `getSectionHistory` | `readonly SectionSlot[]` (`SectionTracker.getHistory`) | Section |
| `getEnabledBands` | `readonly boolean[]`, the bands that can set off a beat (defaults to `DEFAULT_ENABLED_BANDS`) | Beat (dims the rest) |
| `getIgnoreMs` | the detector's ignore time after a hit, ms (defaults to 0) | Beat (shaded) |

### `Ticker`

`(listener: (now: number) => void, element?: Element) => () => void`: calls `listener` on each tick and returns the unsubscribe. `element`
is the HUD's canvas, so a ticker can skip a HUD that is off screen. `animationFrameTicker` runs one shared `requestAnimationFrame` loop
while any HUD is subscribed and ignores `element`. The Fractaleyez app passes its own: a slower shared tick whose rate follows the quality
tier and which skips HUDs scrolled out of view.

### `Hint`

`(text: string) => HintProps`: turns a description into props spread onto the element it describes (`title`, or pointer and focus
handlers). `titleHint` gives the browser's tooltip; the Fractaleyez app passes its info strip's hook result instead.

### `FrequencyHud` props

- `enabledBands: readonly boolean[]`: which bands can set off a beat, in `ONSET_BANDS` order.
- `onEnabledBandsChange: (enabledBands: boolean[]) => void`: called with the new selection when a band is clicked. The HUD is controlled:
  it shows the change once it comes back as `enabledBands`.
- `barHeight?: number`: the bars' height in units (90 by default).
- `drumThresholds?: DrumThresholds` and `onDrumThresholdsChange?: (thresholds: DrumThresholds) => void`: with both, a slider under each
  drum light for how sure the drum model has to be to call that drum (0 to 1 here, 0 to 100 on the slider; higher calls fewer). A
  double-click puts a slider back at the model's trained value, and a value off it is drawn brighter. Pass them to beatsense's
  `DrumHits.setThresholds`. Without them, no sliders.

## Lab

A standalone page with the three HUDs on a live microphone, for working on beatsense without the Fractaleyez app. It uses only beatsense
and beatsense-ui. It records labelled sessions for scoring and retraining the detectors, and has a review page for fixing the labels.

```sh
pnpm lab         # from this folder or the repo root: Vite dev server on http://localhost:4000
pnpm lab:build   # a static build in lab/dist
```

Press Start (an audio context needs a click) and allow the microphone. The page then shows:

- A bar on top with the Start button, the recording controls and the player; beside the HUDs, a column of stats: the sample rate, the frames a second actually arriving from the capture worklet
  (60 while the microphone feeds it), the microphone's state, and why a start failed (microphone denied or missing, the worklet failing to
  load).
- The Frequency and Beat HUDs side by side and the Section HUD across the bottom, as large as the window allows (their canvases keep
  their aspect ratio, so the block is capped to what fits the window's height). Their text scales with the window. The canvases draw at
  their fixed sizes (Beat 360 by 120, Frequency 180 by 142, Section 360 by 56) and are scaled up, so they look soft on a big window.

How it runs (`lab/labSession.ts`): an `AudioContext`, beatsense's `AudioSource` with the capture worklet, the microphone through a unity
gain into the worklet, and every frame pushed into an `AnalysisHost` on the page's thread, whose analysers the HUDs read. The analysis keeps
the audio clock (a frame's time is its sample count), so the HUDs' `now` is that clock too, estimated from `performance.now()` with the
same delivery-delay tracking as the app's frame clock. The snare roll is ticked on every frame and the rhythm name read on demand, as the
app does. The beat settings are beatsense's `DEFAULT_FEED_SETTINGS` (Ignore Time 250 ms); the band toggles are page state and are not
saved. The drum threshold sliders under the Frequency HUD's drum lights change the analysis's `DrumHits` live and are saved in the browser
(localStorage), and a recorded session keeps the thresholds in effect through it (`drumThresholds`, absent when recorded before the sliders).

### Recording

Once the analysis runs, Record starts a session and Stop ends it (a new Record drops the last one, so export first: Record, or Play &
record, asks before dropping a stopped session that was never exported). The section tracker keeps running through Record (start in the middle of a buildup and it is
still a buildup), and the exported section log carries its ticks from before Record as a pre-roll, so replaying it gives the recorded sections. While recording:

- Every `FrameReading` the `AnalysisHost` gives is kept (60 a second), with each drum hit the drum model calls.
- The label buttons, or their hotkeys, add labels. The drum buttons sit under the Frequency HUD's drum lights, the song labels
  and the riser toggle under the Section HUD; Record, Stop, Undo and Export stay in the bar.
  A label is stamped at the audio clock's now (the newest audio delivered, so it lands where the hit was heard plus the reaction time,
  fixed on the review page). The keys: the drums as a block on `Q` kick, `W` snare, `A` clap, `S` hat; `R` riser, which
  starts a riser and ends it on the next press (the file keeps a riser start and a riser end label; the button says which is next); and
  the song labels on `1` intro, `2` buildup, `3` turnaround, `4` drop, `5` breakdown, `6` outro, in song order. A section runs until the
  next one starts; its own key pressed again ends it with a `sectionEnd` label, for a stretch that is none of them (a groove). Intro and outro are the tracker's own
  calls too, so labelling them shows where it calls an outro mid-song. Held keys, keys with Ctrl, Cmd or Alt, and typing in a field (a
  text box, a select) add nothing; a focused seek bar, file picker or button leaves them on. Backspace (or Undo) removes the newest label,
  under the same rules (Ctrl, Cmd or Alt with Backspace does not).
- The bar warns once a recording passes 40 minutes: the section tracker keeps its last 40 minutes of ticks, so a longer session's section
  log misses its start (its first tick then comes well after `startMs`).
- Two strips compare your labels with the model's, each under the HUD whose timeline it shares and following that HUD's zoom (through
  `onViewChange`), so the times line up:
  - Under the Beat HUD (2 to 16 s), a lane per drum: your labels on the top half, the model's hits on the bottom, a pair joined by a green
    line (a hit from 350 ms before the label to 100 ms after it, one to one, nearest first) and anything unpaired hollow. Below it, how many
    of your labels paired per drum, and the median of label time minus hit time: how far behind the model you label (your reaction time).
  - Under the Section HUD (30 s to 2 min, with the same time marks), your song labels over the model's sections and your riser spans
    behind its riser score.

  Before Record and after Stop the strips show the model alone, a lane each with no top and bottom halves: the variant for a build
  without labels. The lab keeps the model's output of the last two minutes for them (`RecentHistory`) whether or not it records.

### Blind, and a queue of songs

**Blind** hides what the models hear (the sections, riser, drums and bar grid), leaving the waveform, the band levels, the tempo and key, and
your own labels. For labelling a list of songs by ear, the lab can load them one after another from local folders:

```sh
LAB_LISTS=lists.json pnpm lab
```

`lists.json` is a list of `{ name, songs, audio, sessions, results, recheck }`: `songs` is a JSON file with track ids in order, whose audio is
`<id>.mp3` in the `audio` folder; without it the list is every audio file in that folder. Each song is saved in `sessions` as `<id>.json`.
**No drops, next song** saves that answer (`noDrops`), which a song saved without labels does not give (it may have been skipped); a list
with `recheck` counts those skipped ones as still to do. Blind is then on from the
start and nothing is recorded: the whole song is a timeline under the HUDs, to scan and label anywhere. Drag it (or the seek bar) and the
song plays in pieces as you go; Space plays, the arrows step a frame (Shift: 10 s), the label keys label where the song is, labels can be dragged, nudged and
deleted, and Ctrl+Z takes back any change (on the review page too). The live result is worked out on its own: opening a song runs it whole through the live analysis in a worker (`analyseTrack`: the
worklet's measuring and the analysers, faster than playing it), so its section log heard the song once, straight through, however you
jumped around. A save waits for it.

**Mic** and **Direct** choose how the HUDs hear the song there; the saved result does not depend on it. **Song list** turns the list off, for the
lab as usual (Open track, Record).

**Review against models** keeps the labels made by ear in the file (`earLabels`), then opens the review page with every source in a lane of
its own and a checkbox each: yours, the live tracker's, and with `results` naming a JSON file by track id (`realtime`, `lookahead` and
`expert`, in `label-ahead.py`'s shape) those too. A table counts how many of your drops (within 1 s), buildups and breakdowns (sharing half
the time they cover) each lines up with, on your labels as they stand. The labels can be finished there as in the lab. `labels` may follow
what you see from there; `earLabels` never does, so score against those.

### The file player

The player row plays a local audio file (open it, or drop it on the page) through the lab's own audio context: Play, Pause, a seek bar,
**Loop A** then **B** to loop a stretch (a buildup again and again), and **Play & record** to start both at once. **Mic** sends it out
through the speakers for the microphone to hear, room and all, as the app hears music live; **Direct** feeds it straight into the
analysis too (the microphone muted to the analysis), clean and with no delay. The track is decoded whole into memory as 32-bit samples (about 23 MB a minute of stereo at 48 kHz,
so about 120 MB for a five-minute song). While a recording runs, Open track (and a dropped track) and Mic / Direct are off: a pass keeps one
track and one mode. Playing from at or past a loop's B (B set while paused past it, or a seek past it) starts at its A.

Every play, seek, loop and pause is logged on the analysis clock (`lab/player/playbackLog.ts`), and a recording made while it plays keeps
the log for its span (the session's `playback`: the file's name, length and size, the mode and the segments). A seek or loop change while
playing is logged as a pause from the moment the old sound stops to the moment the new one starts (about 30 ms). A pass then maps onto the
song exactly: song time is the position in the file, slice by slice (between seeks, and per turn of a loop), so no search for where the
pass started is needed. Two passes of the same file only need the small correction for the trip from the speakers to the mic, found by
the onset match within 300 ms (with 3 s of overlap, enough for a search that narrow; its runner-up is the best offset 200 ms or more
away inside that window). A pass of another track, or one without the player, is matched on its own song time (the file position, or its
clock without the player), so the offset is only ever added once to the log's mapping. Such a session exports as
`<track>-<date>-<time>.json`, and a song made from it is titled after the track.

Export saves the stopped session as `beatsense-session-<date>-<time>.json` (or after the track the player played), version 1 of the format in `lab/recording/sessionFile.ts`:

| Field | What |
| --- | --- |
| `format`, `version` | `'beatsense-lab-session'`, `1`. A reader refuses other versions, and a change to the shape bumps it. |
| `recordedAt`, `editedAt` | When it stopped, and when the labels were last edited on the review page (absent before). ISO 8601. |
| `sampleRate` | The audio context's, Hz. |
| `startMs`, `endMs` | When Record and Stop were pressed, on the audio clock (ms; the same clock as everything below). |
| `frames` | Every `FrameReading`: `t`, the five band `levels`, `beat`, `beatBand`, `bpm`, `section`, `riser`, `sweep`. |
| `drumHits` | `{ kind, t }` per hit the drum model called, sorted by time. |
| `labels` | `{ id, kind, t }`, sorted by time; the id stays with a label through edits. |
| `playback` | Only when the player played a file: `{ file: { name, durationMs, size }, mode: 'mic' \| 'direct', segments }`, each segment `{ atMs, songMs, loop }` (`songMs` null for a pause). |
| `sectionLog` | beatsense's `SectionLog` (version 2) with the section tracker's 50 ms ticks up to the session's end, for replaying through a fresh tracker (`SectionTracker.pushTick`, or `packages/beatsense/training/replay-log.mts`). The ticks before `startMs` are a pre-roll: the tracker keeps running through Record, so the replay needs what it heard before to give the recorded `section`s. It holds the last 40 minutes at most, so the pre-roll is complete only if the analysis had run less than 40 minutes by the end of the session. |

The **Review** link opens `review.html`: open or drop an exported session to see its timelines (the sections, the five band levels, the
beats colored by band, the drum model's hits per drum, the tempo, the riser and the sweep), with the labels as lines through every lane.
The wheel zooms around the pointer, dragging empty space pans and a double-click shows the whole session. Click a label to select it
(again, for the next label on the same spot, such as a kick and a clap on one hit), drag it to move it, the arrow keys nudge it a frame
(Shift: 100 ms) and Delete removes it. The timeline takes the keyboard focus (Tab), and `[` and `]` then select the label before or
after. A move or nudge stays inside the label's stretch of the pass (between seeks, one turn of a loop), a riser's end stays after its
start (and its start before its end), and deleting a riser's start or end deletes both. The page asks before leaving, or opening another
file, with unsaved edits.

A song can be labelled over several passes (kicks and snares in one, hats and claps in another, sections in a third): **Add pass** (or
drop another session) adds a session of the same song, aligned to the first pass by matching onset envelopes of their band levels
(`lab/recording/align.ts`; volume does not matter, and a pass may start anywhere in the song). The pass list shows how sure each
alignment is (its match against the best offset a second or more away, or 200 ms for two passes of one file through the player; "check
alignment" when it does not stand out), with nudges of 10
and 100 ms, Re-align and Remove, and a checkbox to show or hide each pass's labels. All labels sit on the song's time (the first pass's
clock), tagged with their pass number, over the first pass's model output; edits go back to the label's own pass. Labels of one kind from
different passes within 60 ms agree (`mergeLabels.ts`): the counts show how many moments all the passes that labelled that kind agree
on. Export saves a single session as before (`<name>-labelled.json`), and a song of several passes as `<title>.song.json`
(`songFile.ts`, format `beatsense-lab-song` version 1: the title, and per pass its file name, its offset onto song time, its alignment
scores and the whole session unchanged), which opens again with its passes.

The recording logic is plain TypeScript in `lab/recording/` (labels and hotkeys, `SessionRecorder`, the file format, the label edits, the
plot geometry, the label-to-hit pairing in `compareDrums.ts`, the strips' windows and tally in `liveView.ts`, the model's recent output in
`recentHistory.ts`, and the passes in `align.ts`, `songFile.ts` and `mergeLabels.ts`), tested in `test/lab/` with synthetic frames, including a run of the real `AnalysisHost` whose section log replays to the
same ticks and the recorded sections, with the analysis running before Record.

### Build

The worklet is imported as `beatsense/worklet?worker&url`, so Vite bundles it on its own (one file in `lab:build`) and serves it as a
module in dev, with nothing but Vite's `/@vite/env` defines added (no HMR client, which would throw in a worklet scope). Vite resolves the
`@fractaleyez/source` condition (`vite.config.ts`), so the page compiles both packages from source and picks up edits on save.

`lab:build` builds both pages (`index.html` and `review.html`). The lab is outside `src`, so it is never in the package build or the published files. `pnpm typecheck` checks it with its own tsconfig
(`lab/tsconfig.json`, which adds Vite's client types) and `pnpm lint` covers it.

## Development

Developed in the [Fractaleyez](https://github.com/c0d3ster/Fractaleyez) monorepo under `packages/beatsense-ui`, next to beatsense, which
it resolves to source (the `@fractaleyez/source` condition). Locally: `pnpm install`, then `pnpm test`, `pnpm typecheck`, `pnpm lint` and
`pnpm build`, and `pnpm lab` for the lab page.
