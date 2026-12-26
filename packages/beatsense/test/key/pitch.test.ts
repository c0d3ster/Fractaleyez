import { describe, expect, it } from 'vitest'
import { PITCH_BINS, PitchAnalyser } from '../../src/frontend/pitch'
import { packFrame, unpackFrame } from '../../src/worklet/frame-message'

const tone = (hz: number[], seconds: number, rate: number): Float64Array =>
  Float64Array.from({ length: seconds * rate }, (_, i) => hz.reduce((sum, f) => sum + Math.sin((2 * Math.PI * f * i) / rate), 0) / hz.length)

const frames = (rate: number, signal: Float64Array): Float32Array[] => {
  const notes = new PitchAnalyser(rate)
  const out: Float32Array[] = []
  for (let from = 0; from < signal.length; from += 128) {
    notes.push(signal.subarray(from, from + 128))
    const frame = notes.read()
    if (frame) out.push(frame)
  }
  return out
}

const loudest = (frame: Float32Array): number => frame.indexOf(Math.max(...frame))

describe('PitchAnalyser', () => {
  it('gives a frame of PITCH_BINS twice a second once 0.74 s are in', () => {
    const out = frames(44100, tone([440], 3, 44100))
    expect(out.length).toBeGreaterThanOrEqual(4)
    expect(out.length).toBeLessThanOrEqual(5)
    expect(out[0]).toHaveLength(PITCH_BINS)
  })

  it.each([44100, 48000])('puts a note on its bin at %i Hz', (rate) => {
    // A4 is 36 semitones over A1, so bin 108; middle C (261.63 Hz) is 27 semitones over it, bin 81.
    expect(loudest(frames(rate, tone([440], 2, rate)).at(-1)!)).toBe(108)
    expect(loudest(frames(rate, tone([261.63], 2, rate)).at(-1)!)).toBe(81)
    // A third of a semitone sharp lands one bin up.
    expect(loudest(frames(rate, tone([440 * 2 ** (1 / 36)], 2, rate)).at(-1)!)).toBe(109)
  })

  it('leaves out noise and what is over 2.25 kHz', () => {
    let seed = 1
    const noise = Float64Array.from({ length: 2 * 44100 }, () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296
      return seed / 2147483648 - 1
    })
    const sum = (frame: Float32Array): number => frame.reduce((total, v) => total + v, 0)
    const note = sum(frames(44100, tone([220], 2, 44100)).at(-1)!)
    expect(sum(frames(44100, tone([5000], 2, 44100)).at(-1)!)).toBeLessThan(note / 100)
    const noisy = frames(44100, noise).at(-1)!
    expect(Math.max(...noisy)).toBeLessThan(Math.max(...frames(44100, tone([220], 2, 44100)).at(-1)!) / 20)
  })

  it('travels in a packed frame, with and without a spectrum', () => {
    const pitch = Float32Array.from({ length: PITCH_BINS }, (_, i) => i / 7)
    const spectrum = Uint8Array.from({ length: 40 }, (_, i) => i)
    const levels = [1, 2, 3, 4, 5]
    expect(unpackFrame(packFrame({ index: 9, levels, energy: 2, pitch })).pitch).toEqual(pitch)
    const both = unpackFrame(packFrame({ index: 9, levels, energy: 2, spectrum, pitch }))
    expect(both.pitch).toEqual(pitch)
    expect(both.spectrum).toEqual(spectrum)
    expect(unpackFrame(packFrame({ index: 9, levels, energy: 2, spectrum })).pitch).toBeUndefined()
  })
})
