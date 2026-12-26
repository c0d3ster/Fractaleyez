import { describe, expect, it } from 'vitest'
import { PITCH_BINS } from '../../src/frontend/pitch'
import { KeyReader, keyFeatures, keyOf, keyProbabilities } from '../../src/key/key-reader'
import type { KeyModelData } from '../../src/key/key-reader'

// A pitch frame with these notes (semitones over A1), each `detune` thirds of a semitone off.
const frame = (semitones: number[], detune = 0): Float32Array => {
  const out = new Float32Array(PITCH_BINS)
  semitones.forEach((s) => {
    out[s * 3 + detune]! += 1
  })
  return out
}

// A minor the way a track plays it: the scale from A3, the root heavy in the bass and the root, third and fifth heavy above it.
const A_MINOR = [0, 0, 0, 0, 7, 12, 12, 24, 24, 24, 26, 27, 27, 29, 31, 31, 32, 34, 36, 36]
const up = (semitones: number[], by: number): number[] => semitones.map((s) => s + by)

describe('keyFeatures', () => {
  it('folds the mids and the bass into twelve notes each, C first', () => {
    const features = keyFeatures(frame([0, 36]))
    // A1 is bass, A4 is not; A is note 9.
    expect(features[9]).toBeCloseTo(1)
    expect(features[12 + 9]).toBeCloseTo(1)
    expect(features.reduce((sum, v) => sum + v, 0)).toBeCloseTo(2)
  })

  it('reads a track tuned a third of a semitone sharp or flat as the same notes', () => {
    const tuned = keyFeatures(frame(A_MINOR))
    expect(Array.from(keyFeatures(frame(A_MINOR, 1)))).toEqual(Array.from(tuned))
    expect(Array.from(keyFeatures(frame(up(A_MINOR, 1), -1)))).toEqual(Array.from(keyFeatures(frame(up(A_MINOR, 1)))))
  })
})

describe('keyOf', () => {
  it('names keys and their Camelot codes', () => {
    expect(keyOf(0, 1)).toMatchObject({ name: 'C major', camelot: '8B', tonic: 0, minor: false })
    expect(keyOf(12 + 9, 1)).toMatchObject({ name: 'A minor', camelot: '8A' })
    expect(keyOf(12 + 5, 1)).toMatchObject({ name: 'F minor', camelot: '4A' })
    expect(keyOf(7, 1).camelot).toBe('9B')
    expect(keyOf(12 + 8, 1)).toMatchObject({ name: 'Ab minor', camelot: '1A' })
  })
})

describe('KeyReader', () => {
  it('hears A minor, and the same notes moved up as the key moved up (shipped model)', () => {
    const reader = new KeyReader()
    for (let k = 0; k < 40; k++) reader.push(frame(A_MINOR))
    expect(reader.getKey()?.name).toBe('A minor')
    const higher = new KeyReader()
    for (let k = 0; k < 40; k++) higher.push(frame(up(A_MINOR, 3)))
    expect(higher.getKey()?.name).toBe('C minor')
  })

  it('shows nothing for the first 8 s, and skips silence', () => {
    const reader = new KeyReader()
    for (let k = 0; k < 10; k++) reader.push(frame(A_MINOR))
    expect(reader.getKey()).toBeNull()
    for (let k = 0; k < 40; k++) reader.push(new Float32Array(PITCH_BINS))
    expect(reader.getKey()).toBeNull()
  })

  it('holds the key until another has led for 6 s, sooner after a song change', () => {
    const steps = (prepare: (reader: KeyReader) => void): number => {
      const reader = new KeyReader()
      for (let k = 0; k < 120; k++) reader.push(frame(A_MINOR))
      prepare(reader)
      let n = 0
      while (reader.getKey()?.name === 'A minor' && n < 400) {
        reader.push(frame(up(A_MINOR, 5)))
        n++
      }
      expect(reader.getKey()?.name).toBe('D minor')
      return n
    }
    const slow = steps(() => undefined)
    const fast = steps((reader) => reader.songChanged())
    expect(slow).toBeGreaterThanOrEqual(12)
    expect(fast).toBeLessThan(slow)
  })

  it('runs any model of the same shape', () => {
    const model: KeyModelData = { w1: [Array.from({ length: 24 }, (_, i) => (i === 9 ? 1 : 0))], b1: [0], w2: Array.from({ length: 24 }, (_, k) => [k === 21 ? 5 : 0]), b2: new Array<number>(24).fill(0) }
    const probabilities = keyProbabilities(model, keyFeatures(frame([36])))
    expect(probabilities.indexOf(Math.max(...probabilities))).toBe(21)
    expect(probabilities.reduce((sum, p) => sum + p, 0)).toBeCloseTo(1)
  })
})
