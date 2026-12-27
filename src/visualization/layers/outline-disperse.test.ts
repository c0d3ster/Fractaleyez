import { describe, expect, it } from 'vitest'

import { BREAK_LOUD, BREAK_QUIET, DISPERSE_BACK_MS, DISPERSE_OUT_MS, OutlineDisperse } from './outline-disperse'
import type { OutlineBeat } from './outline-motion'

const REACH = 0.25
const QUIET: OutlineBeat = { isBeat: false, loudness: 0, level: 0, energy: 0.3 }
const beat = (loudness = 1): OutlineBeat => ({ isBeat: true, loudness, level: loudness, energy: 0.3 })

/** The spread after a beat and then `ms` of quiet, in frames of `frameMs`. */
const spreadAfter = (ms: number, frameMs: number, loudness = 1): number => {
  const disperse = new OutlineDisperse()
  disperse.step(frameMs, beat(loudness))
  for (let passed = 0; passed < ms; passed += frameMs) disperse.step(frameMs, { ...QUIET, level: loudness })
  return disperse.draw(REACH)?.spread ?? 0
}

describe('OutlineDisperse', () => {
  it('draws nothing until a beat', () => {
    const disperse = new OutlineDisperse()
    disperse.step(16, QUIET)
    expect(disperse.draw(REACH)).toBeNull()
  })

  it('spreads the whole Reach on the loudest beat, and less far on a quiet one', () => {
    expect(spreadAfter(DISPERSE_OUT_MS, 10)).toBeCloseTo(REACH)
    const quiet = spreadAfter(DISPERSE_OUT_MS, 10, 0)
    expect(quiet).toBeGreaterThan(REACH * 0.3)
    expect(quiet).toBeLessThan(REACH * 0.6)
  })

  it('is out fast and back slowly, and gone after that', () => {
    expect(spreadAfter(DISPERSE_OUT_MS / 2, 5)).toBeGreaterThan(REACH * 0.8)
    expect(spreadAfter(DISPERSE_OUT_MS + DISPERSE_BACK_MS / 2, 5)).toBeCloseTo(REACH / 2)
    expect(spreadAfter(DISPERSE_OUT_MS + DISPERSE_BACK_MS, 5)).toBe(0)
  })

  it('is at the same place after the same time at any frame rate', () => {
    expect(spreadAfter(240, 8)).toBeCloseTo(spreadAfter(240, 40))
  })

  it('breaks up 5% of the screen height into a person on the quietest hit and 25% on the heaviest at the default Reach, and more or less at others', () => {
    const depthAt = (loudness: number, reach: number): number => {
      const disperse = new OutlineDisperse()
      disperse.step(10, beat(loudness))
      for (let passed = 0; passed < DISPERSE_OUT_MS; passed += 10) disperse.step(10, { ...QUIET, level: loudness })
      return disperse.draw(reach)?.depth ?? 0
    }
    expect([BREAK_QUIET, BREAK_LOUD]).toEqual([0.05, 0.25])
    expect(depthAt(0, REACH)).toBeCloseTo(0.05)
    expect(depthAt(0.5, REACH)).toBeCloseTo(0.15)
    expect(depthAt(1, REACH)).toBeCloseTo(0.25)
    expect([depthAt(0, 0.05), depthAt(1, 0.05)].map((depth) => +depth.toFixed(3))).toEqual([0.02, 0.1])
    expect([depthAt(0, 0.5), depthAt(1, 0.5)].map((depth) => +depth.toFixed(3))).toEqual([0.08, 0.4])
    expect(depthAt(1, 0.375)).toBeCloseTo(0.325)
  })

  it('breaks up less of a shape that is smaller than the screen', () => {
    const disperse = new OutlineDisperse()
    disperse.step(10, beat())
    disperse.step(DISPERSE_OUT_MS, { ...QUIET, level: 1 })
    expect(disperse.draw(REACH, 0.4)?.depth).toBeCloseTo(0.1)
    expect(disperse.draw(REACH, 0.4)?.spread).toBeCloseTo(disperse.draw(REACH)?.spread ?? 0)
  })

  it('reaches out evenly up to the default Reach and more jaggedly the longer it is', () => {
    const disperse = new OutlineDisperse()
    disperse.step(10, beat())
    expect([0.05, 0.25, 0.375, 0.5].map((reach) => disperse.draw(reach)?.jagged)).toEqual([0, 0, 0.5, 1])
  })

  it('spreads the same pattern again from where it is when a beat comes while it is out', () => {
    const disperse = new OutlineDisperse()
    disperse.step(10, beat())
    for (let passed = 0; passed < 250; passed += 10) disperse.step(10, { ...QUIET, level: 1 })
    const before = disperse.draw(REACH)
    disperse.step(10, beat())
    const after = disperse.draw(REACH)
    expect(after?.seed).toBe(before?.seed)
    // One frame further in, and no jump back to the outline.
    expect(after?.spread).toBeCloseTo(before?.spread ?? 0, 1)
    expect(after?.spread).toBeGreaterThan(0.1)
    // Whole again, the next beat spreads a new pattern.
    for (let passed = 0; passed < 600; passed += 10) disperse.step(10, QUIET)
    disperse.step(10, beat())
    expect(disperse.draw(REACH)?.seed).not.toBe(before?.seed)
  })

  it('has nothing out once cleared', () => {
    const disperse = new OutlineDisperse()
    disperse.step(10, beat())
    disperse.clear()
    expect(disperse.draw(REACH)).toBeNull()
  })
})
