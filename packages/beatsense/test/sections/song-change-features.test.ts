import { describe, expect, it } from 'vitest'
import { CHANGE_FEATURE_COUNT, CHANGE_FEATURE_NAMES, SongChangeFeatures } from '../../src/sections/song-change-features'
import { TickRecorder } from '../../src/sections/tick-recorder'

const TICKS_PER_SECOND = 20
const at = (name: string): number => CHANGE_FEATURE_NAMES.indexOf(name)

type Song = { bpm: number; balance: readonly number[]; offbeat: boolean }

// A drum pattern as 50 ms ticks of band power: a kick on the beat in the low bands and, for some songs, a hat between beats up top.
const songA: Song = { bpm: 128, balance: [40, 20, 10, 6, 4], offbeat: true }
const songB: Song = { bpm: 100, balance: [8, 30, 25, 3, 12], offbeat: false }

const tickOf = ({ bpm, balance, offbeat }: Song, k: number, gain = 1): number[] => {
  const beat = ((k / TICKS_PER_SECOND) * bpm) / 60
  const kick = Math.exp(-(beat % 1) * 5)
  const hat = offbeat ? Math.exp(-((beat + 0.5) % 1) * 8) : 0.2
  return balance.map((level, b) => ((level * (b < 2 ? 0.2 + kick : 0.3 + hat)) * gain) ** 2)
}

// Plays the songs one after another (seconds each) and returns the features of every slot.
const play = (features: SongChangeFeatures, parts: Array<[Song, number]>, gain = 1): number[][] => {
  const rows: number[][] = []
  let k = 0
  parts.forEach(([song, seconds]) => {
    for (let n = 0; n < seconds * TICKS_PER_SECOND; n++, k++) {
      const row = features.tick(tickOf(song, k, gain))
      if (row) rows.push(Array.from(row))
    }
  })
  return rows
}

describe('SongChangeFeatures', () => {
  it('gives one vector a slot, all zero until there is something to compare with', () => {
    const rows = play(new SongChangeFeatures(), [[songA, 60]])
    expect(rows).toHaveLength(240)
    expect(rows[0]).toHaveLength(CHANGE_FEATURE_COUNT)
    expect(rows[100]![at('chgRefs')]).toBe(0)
    expect(rows[100]![at('chgJointMin')]).toBe(0)
    expect(rows[239]![at('chgRefs')]).toBeGreaterThan(0)
  })

  it('finds a steady song like itself, and another song like nothing before it', () => {
    const rows = play(new SongChangeFeatures(), [[songA, 120], [songB, 25]])
    const same = rows[4 * 115]![at('chgJointMin')]!
    const other = rows[4 * 140]![at('chgJointMin')]!
    expect(same).toBeLessThan(0.3)
    expect(other).toBeGreaterThan(same + 2)
    expect(rows[4 * 144]![at('chgJointHeld8')]).toBeGreaterThan(same + 1)
  })

  it('stops finding the new song new once it has been playing for a while', () => {
    const rows = play(new SongChangeFeatures(), [[songA, 120], [songB, 90]])
    expect(rows[4 * 205]![at('chgJointMin')]).toBeLessThan(0.3)
  })

  it('reads the same at a tenth of the level', () => {
    const loud = play(new SongChangeFeatures(), [[songA, 100], [songB, 20]])
    const quiet = play(new SongChangeFeatures(), [[songA, 100], [songB, 20]], 0.1)
    loud[loud.length - 1]!.forEach((value, i) => expect(quiet[quiet.length - 1]![i]).toBeCloseTo(value, 6))
  })

  it('places the change where the sound changed', () => {
    const features = new SongChangeFeatures()
    play(features, [[songA, 90], [songB, 14]])
    expect(Math.abs(features.changedAgoMs() - 14000)).toBeLessThanOrEqual(1500)
  })
})

describe('TickRecorder', () => {
  it('gives the ticks since a time, oldest first, across the ring edge', () => {
    const recorder = new TickRecorder(8)
    for (let k = 0; k < 11; k++) recorder.push(k * 50, [k, 0, 0, 0, 0], k % 2, k === 10 ? 128 : null)
    const ticks = recorder.since(400)
    expect(ticks.map((tick) => tick.t)).toEqual([400, 450, 500])
    expect(ticks[2]).toEqual({ t: 500, power: [10, 0, 0, 0, 0], beats: 0, bpm: 128 })
    expect(recorder.since(0)).toHaveLength(8)
    expect(recorder.since(1000)).toHaveLength(0)
  })
})

describe('SongChangeFeatures notes', () => {
  // A pitch frame with these notes (semitones over A1).
  const chord = (semitones: number[]): Float32Array => {
    const out = new Float32Array(193)
    semitones.forEach((s) => {
      out[s * 3]! += 1
    })
    return out
  }
  const A_MINOR = [0, 12, 24, 27, 31, 36]
  const E_FLAT = [6, 18, 30, 34, 37, 42]

  // The same drums throughout; the notes change (or not) after `seconds`.
  const playNotes = (first: number[], second: number[], seconds: number, total: number): number[][] => {
    const features = new SongChangeFeatures()
    const rows: number[][] = []
    for (let k = 0; k < total * TICKS_PER_SECOND; k++) {
      if (k % 10 === 0) features.notes(chord(k < seconds * TICKS_PER_SECOND ? first : second))
      const row = features.tick(tickOf(songA, k))
      if (row) rows.push(Array.from(row))
    }
    return rows
  }

  it('is zero without pitch frames', () => {
    const rows = play(new SongChangeFeatures(), [[songA, 100]])
    const last = rows[rows.length - 1]!
    expect(last[at('chgNotes')]).toBe(0)
    expect(last[at('chgNotesMin')]).toBe(0)
  })

  it('hears the notes change under the same drums', () => {
    const same = playNotes(A_MINOR, A_MINOR, 120, 140)
    const changed = playNotes(A_MINOR, E_FLAT, 120, 140)
    expect(same[same.length - 1]![at('chgNotes')]).toBe(1)
    expect(same[same.length - 1]![at('chgNotesMin')]).toBeLessThan(0.05)
    expect(changed[changed.length - 1]![at('chgNotesMin')]).toBeGreaterThan(0.5)
    // The levels did not change, so the other distances stay small.
    expect(changed[changed.length - 1]![at('chgJointMin')]).toBeLessThan(0.3)
  })
})
