import { describe, expect, it } from 'vitest'
import { SectionSample, SectionState, SectionTracker } from '../../src/sections/sections'
import { Booster, SectionModelData, boosterScores, softmaxInPlace } from '../../src/sections/section-model'
import { sigmoid } from '../../src/shared/mlp'
import { FEATURE_NAMES } from '../../src/sections/section-features'
import { loadSectionModel } from '../../src/sections/load-model'
import { DEFAULT_TEMPO_CHANGE } from '../../src/tempo/tempo-change'

const shipped = await loadSectionModel()

// How well the tracker labels real songs is measured offline against expert labels (scripts/section-eval, see the plan doc).
// These tests pin what has to hold whatever the model learned: no labels without a song, the song clock, song changes on long
// silences, the same answer for a quiet mic, a replayable recording, and bounded memory.

const FRAME_MS = 1000 / 60
const BEAT_MS = 60000 / 128

type Shape = (t: number) => { bass: number; mid: number; high: number; beats: boolean }

// A steady four-on-the-floor song: a kick every beat (the bass pumps), mids and highs held, with slow random wobble.
const groove: Shape = () => ({ bass: 1, mid: 1, high: 1, beats: true })

const render = (seconds: number, shape: Shape, { scale = 1, start = 0, seed = 1 } = {}): SectionSample[] => {
  let state = seed
  const noise = (): number => {
    state = (state * 1664525 + 1013904223) % 4294967296
    return state / 4294967296 - 0.5
  }
  const frames: SectionSample[] = []
  let nextBeat = 0
  for (let k = 0; k < (seconds * 1000) / FRAME_MS; k++) {
    const local = k * FRAME_MS
    const { bass, mid, high, beats } = shape(local / 1000)
    const sinceBeat = (local % BEAT_MS) / BEAT_MS
    const kick = beats ? Math.exp(-sinceBeat * 6) : 0.15
    const beat = beats && local >= nextBeat
    if (beat) nextBeat += BEAT_MS
    if (!beats) nextBeat = local + BEAT_MS
    const wobble = 1 + noise() * 0.2
    frames.push({
      t: start + local,
      levels: [bass * (0.3 + kick) * 12, bass * 8 * wobble, mid * 6 * wobble, high * 4 * wobble, high * 3 * wobble].map((v) => v * scale),
      beat,
    })
  }
  return frames
}

const silence = (seconds: number, start: number): SectionSample[] =>
  Array.from({ length: (seconds * 1000) / FRAME_MS }, (_, k) => ({ t: start + k * FRAME_MS, levels: [0, 0, 0, 0, 0], beat: false }))

const play = (tracker: SectionTracker, frames: SectionSample[]): SectionState[] => {
  const states: SectionState[] = []
  frames.forEach((frame) => {
    tracker.push(frame)
    states.push(tracker.getState())
  })
  return states
}

const end = (frames: SectionSample[]): number => (frames[frames.length - 1]?.t ?? 0) + FRAME_MS

describe('SectionTracker', () => {
  it('shows quiet and has no song time with no regular beat (noise, typing)', () => {
    const tracker = new SectionTracker(shipped)
    const typing: Shape = (t) => ({ bass: 0.05, mid: 0.4 + (Math.sin(t * 13.7) > 0.7 ? 1 : 0), high: 0.3, beats: false })
    // Keystrokes at irregular times: gaps drawn at random between 80 and 900 ms.
    let seed = 7
    let next = 0
    const frames = render(40, typing).map((frame) => {
      if (frame.t < next) return { ...frame, beat: false }
      seed = (seed * 1664525 + 1013904223) % 4294967296
      next = frame.t + 80 + (seed / 4294967296) * 820
      return { ...frame, beat: true }
    })
    const states = play(tracker, frames)
    expect(states.slice(-600).every((s) => s.section === 'quiet' && s.songMs === null)).toBe(true)
  })

  it('confirms a song with a steady beat and runs the song clock', () => {
    const tracker = new SectionTracker(shipped)
    const states = play(tracker, render(40, groove))
    const last = states[states.length - 1]!
    expect(last.section).not.toBe('quiet')
    expect(last.songMs).toBeGreaterThan(25000)
    expect(last.songIndex).toBe(1)
  })

  it('gives the same labels at a tenth of the level (a quiet mic)', () => {
    const shape: Shape = (t) => (t > 40 && t < 56 ? { bass: 0.1, mid: 0.5 + (t - 40) / 16, high: 0.5 + (t - 40) / 10, beats: t % 2 < 1 } : groove(t))
    const loud = play(new SectionTracker(shipped), render(90, shape)).map((s) => s.section)
    const quiet = play(new SectionTracker(shipped), render(90, shape, { scale: 0.1 })).map((s) => s.section)
    expect(quiet).toEqual(loud)
  })

  it('starts the next song after a long silence and restarts the clock', () => {
    const tracker = new SectionTracker(shipped)
    const first = render(70, groove)
    const gap = silence(8, end(first))
    const second = render(30, groove, { start: end(gap), seed: 2 })
    const states = play(tracker, [...first, ...gap, ...second])
    const last = states[states.length - 1]!
    expect(last.songIndex).toBe(2)
    expect(last.songMs).toBeLessThan(31000)
    expect(states.slice(first.length + 120, first.length + gap.length).every((s) => s.section === 'quiet')).toBe(true)
  })

  it('does not start a new song on a short stop inside a song', () => {
    const tracker = new SectionTracker(shipped)
    const first = render(70, groove)
    const stop = silence(2, end(first))
    const rest = render(40, groove, { start: end(stop), seed: 3 })
    const states = play(tracker, [...first, ...stop, ...rest])
    expect(states[states.length - 1]!.songIndex).toBe(1)
    expect(states[states.length - 1]!.songMs).toBeGreaterThan(100000)
  })

  it('does not call the app opening on silence and then music a second song', () => {
    const tracker = new SectionTracker(shipped)
    const opening = silence(10, 0)
    const states = play(tracker, [...opening, ...render(30, groove, { start: end(opening) })])
    expect(states[states.length - 1]!.songIndex).toBe(1)
  })

  it('treats a long gap in samples (the tab was in the background) as a fresh start', () => {
    const tracker = new SectionTracker(shipped)
    const first = render(30, groove)
    const later = render(20, groove, { start: end(first) + 300000 })
    play(tracker, first)
    const states = play(tracker, later)
    expect(states[states.length - 1]!.songIndex).toBe(2)
    expect(states[states.length - 1]!.songMs ?? 0).toBeLessThan(21000)
  })

  it('replays its own recording to the same states', () => {
    const live = new SectionTracker(shipped)
    const shape: Shape = (t) => (t > 30 && t < 45 ? { bass: 0.05, mid: 1, high: 1.5, beats: true } : groove(t))
    const liveStates: SectionState[] = []
    render(70, shape).forEach((frame) => {
      const before = live.getHistory().length
      live.push(frame)
      if (live.getHistory().length !== before) liveStates.push(live.getState())
    })
    const replay = new SectionTracker(shipped)
    const replayStates: SectionState[] = []
    live.getRecording().forEach((tick) => {
      const before = replay.getHistory().length
      replay.pushTick(tick)
      if (replay.getHistory().length !== before) replayStates.push(replay.getState())
    })
    expect(replayStates.map((s) => s.section)).toEqual(liveStates.map((s) => s.section))
    expect(replayStates.map((s) => s.dropCount)).toEqual(liveStates.map((s) => s.dropCount))
  })

  // The tempo cue is off by default (the change model hears a change of tempo sooner); these pin it for when it is turned on.
  const tempoCue = { tempoMinChange: DEFAULT_TEMPO_CHANGE.minChange }

  // The BPM shown by the tempo tracker, as AudioFeed passes it: one tempo up to `at` seconds, another after it.
  const withBpm = (frames: SectionSample[], before: number, after: number, at: number): SectionSample[] =>
    frames.map((frame) => ({ ...frame, bpm: frame.t < at * 1000 ? before : after }))

  it('starts a new song when the tempo moves to a clearly different one and stays there', () => {
    const tracker = new SectionTracker(shipped, tempoCue)
    const states = play(tracker, withBpm(render(100, groove), 128, 140, 60))
    expect(states.findIndex((s) => s.songIndex === 2) / 60).toBeGreaterThan(60)
    expect(states[states.length - 1]!.songIndex).toBe(2)
  })

  it('keeps the song on a tempo read at another level (double, 3:2, 4:3), a short blip, a small drift, or no BPM at all', () => {
    for (const after of [256, 192, 170.7, 132]) {
      const states = play(new SectionTracker(shipped, tempoCue), withBpm(render(100, groove), 128, after, 60))
      expect(states[states.length - 1]!.songIndex).toBe(1)
    }
    const blip = render(100, groove).map((frame) => ({ ...frame, bpm: frame.t > 60000 && frame.t < 61500 ? 140 : 128 }))
    expect(play(new SectionTracker(shipped, tempoCue), blip).at(-1)!.songIndex).toBe(1)
    expect(play(new SectionTracker(shipped, tempoCue), render(100, groove)).at(-1)!.songIndex).toBe(1)
  })

  it('does not change songs on tempo in the first stretch of a song', () => {
    const states = play(new SectionTracker(shipped, tempoCue), withBpm(render(40, groove), 128, 140, 20))
    expect(states[states.length - 1]!.songIndex).toBe(1)
  })

  it('records the BPM it was given, so a replay makes the same tempo song change', () => {
    const live = new SectionTracker(shipped, tempoCue)
    const liveStates = play(live, withBpm(render(100, groove), 128, 140, 60))
    const replay = new SectionTracker(shipped, tempoCue)
    live.getRecording().forEach((tick) => replay.pushTick(tick))
    expect(replay.getState().songIndex).toBe(liveStates[liveStates.length - 1]!.songIndex)
    expect(replay.getState().songIndex).toBe(2)
  })

  it('keeps a bounded history and stays fast', () => {
    const tracker = new SectionTracker(shipped)
    const frames = render(600, groove)
    const started = performance.now()
    play(tracker, frames)
    const msPerSecondOfAudio = (performance.now() - started) / 600
    expect(tracker.getHistory().length).toBeLessThanOrEqual(481)
    expect(tracker.getRecording().length).toBeLessThanOrEqual(48000)
    // Well under a millisecond of work for every second of audio would be fine; this leaves room for a slow CI machine or a busy laptop
    // (5.1 to 5.5 ms measured on one). scripts/section-eval/bench-cpu.mts is the real budget.
    expect(msPerSecondOfAudio).toBeLessThan(10)
  })
})

describe('SectionTracker turnaround', () => {
  // A model with no trees that always answers the same: "this is a buildup" (or "this is nothing in particular"), never a drop or a new song.
  const constant = (build: boolean): SectionModelData => ({
    features: [...FEATURE_NAMES],
    memorySeconds: [4, 10, 20],
    stage1: { baseline: build ? [0, 6, 0] : [6, 0, 0], treesPerIteration: 3, trees: [] },
    stage2: { baseline: [-10], treesPerIteration: 1, trees: [] },
    boundary: { baseline: [-10], treesPerIteration: 1, trees: [] },
  })
  // The music cuts out for 1.5 s (to about -26 dB: far under the song, but not silence) and comes back.
  const withStop: Shape = (t) => (t > 40 && t < 41.5 ? { bass: 0.05, mid: 0.05, high: 0.05, beats: false } : groove(t))

  it('shows a turnaround when the music cuts out during a buildup, then the buildup again', () => {
    const states = play(new SectionTracker(constant(true)), render(50, withStop))
    const at = (seconds: number): string => states[Math.round((seconds * 1000) / FRAME_MS)]!.section
    expect(at(39)).toBe('buildup')
    expect(at(41.2)).toBe('turnaround')
    expect(at(44)).toBe('buildup')
  })

  it('does not call the same stop a turnaround outside a buildup', () => {
    const states = play(new SectionTracker(constant(false)), render(50, withStop))
    expect(states.some((s) => s.section === 'turnaround')).toBe(false)
  })
})

describe('section model inference', () => {
  // One iteration of a three-class booster: a stump per class on feature 0.
  const booster: Booster = {
    baseline: [0.1, -0.2, 0.3],
    treesPerIteration: 3,
    trees: [
      [[0, 0.5, 1, 2], [1], [-1]],
      [[0, 0.5, 1, 2], [0], [2]],
      [[1, 0, 1, 2], [0.5], [-0.5]],
    ],
  }

  it('goes left at or under the threshold and adds each class its own trees', () => {
    expect(boosterScores(booster, [0.5, 0], [])).toEqual([1.1, -0.2, 0.8])
    expect(boosterScores(booster, [0.6, 1], [])).toEqual([-0.9, 1.8, -0.2])
  })

  it('turns scores into probabilities', () => {
    const p = softmaxInPlace([1, 1, 1])
    p.forEach((v) => expect(v).toBeCloseTo(1 / 3))
    expect(sigmoid(0)).toBe(0.5)
  })
})

describe('SectionTracker song change with no gap', () => {
  // Another song: a slower beat, the weight in the mids, no pumping bass.
  const other = (seconds: number, start: number): SectionSample[] => {
    const beatMs = 60000 / 97
    return Array.from({ length: (seconds * 1000) / FRAME_MS }, (_, k) => {
      const local = k * FRAME_MS
      const hit = Math.exp(-((local % beatMs) / beatMs) * 9)
      const offbeat = Math.exp(-(((local + beatMs / 2) % beatMs) / beatMs) * 12)
      return { t: start + local, levels: [3 + hit * 2, 14 * (0.4 + hit), 16 * (0.5 + offbeat), 2, 9 * (0.2 + offbeat)], beat: local % beatMs < FRAME_MS }
    })
  }

  it('starts the next song when the music cuts straight into another one, and counts it from the cut', () => {
    const first = render(150, groove)
    const frames = [...first, ...other(40, end(first))]
    const states = play(new SectionTracker(shipped), frames)
    const noticed = states.findIndex((s) => s.songIndex === 2) / 60
    expect(noticed).toBeGreaterThan(150)
    expect(noticed).toBeLessThan(175)
    const last = states[states.length - 1]!
    expect(last.songIndex).toBe(2)
    expect(Math.abs(last.songMs! / 1000 - 40)).toBeLessThan(6)
  })

  it('starts the song where it is noticed with the replay off, and keeps one song with the change model off', () => {
    const first = render(150, groove)
    const frames = [...first, ...other(40, end(first))]
    const late = play(new SectionTracker(shipped, { replayLateChanges: false }), frames)
    const noticed = late.findIndex((s) => s.songIndex === 2) / 60
    expect(late[late.length - 1]!.songMs! / 1000).toBeCloseTo(190 - noticed, 0)
    expect(play(new SectionTracker(shipped, { changeThreshold: null }), frames).at(-1)!.songIndex).toBe(1)
  })

  it('replays a recording with a late change to the same states', () => {
    const first = render(150, groove)
    const live = new SectionTracker(shipped)
    const liveStates = play(live, [...first, ...other(40, end(first))])
    const replay = new SectionTracker(shipped)
    live.getRecording().forEach((tick) => replay.pushTick(tick))
    expect(replay.getState().songIndex).toBe(liveStates[liveStates.length - 1]!.songIndex)
    expect(replay.getState().songMs).toBe(liveStates[liveStates.length - 1]!.songMs)
  })
})
