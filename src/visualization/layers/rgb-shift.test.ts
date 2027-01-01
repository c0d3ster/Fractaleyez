import { describe, expect, it } from 'vitest'

import {
  RGB_SHIFT_AT_REST, RGB_SHIFT_BACK_MS, RGB_SHIFT_BEAT, RGB_SHIFT_FADE_BELOW, RGB_SHIFT_FADE_MS, RGB_SHIFT_FURTHEST, RGB_SHIFT_LOUDEST, RGB_SHIFT_OWN_PACE, RGB_SHIFT_PER_MUSIC,
  RGB_SHIFT_REACH_WOBBLE, RGB_SHIFT_SLOWEST_THROW, RGB_SHIFT_SOFTEST, RGB_SHIFT_TURN_WOBBLE_MAX, RGB_SHIFT_TURN_WOBBLE_MIN, rgbShiftAmount, rgbShiftPace, rgbShiftStrength, stepRgbShift,
} from './rgb-shift'
import type { RgbShiftState } from './rgb-shift'

const ON: RgbShiftState = { ...RGB_SHIFT_AT_REST, level: 1 }
const FRAME = 1000 / 60

/** The state after `ms` of frames, with a hit of `hit` on the first one. */
const run = (from: RgbShiftState, ms: number, hit: number | null = null, random: () => number = () => 0.5): RgbShiftState => {
  let state = stepRgbShift(from, FRAME, true, hit, random)
  for (let elapsed = FRAME; elapsed < ms; elapsed += FRAME) state = stepRgbShift(state, FRAME, true, null, random)
  return state
}

/** The furthest out the copies get in the `ms` after a hit of `hit` lands on `from`. */
const furthest = (from: RgbShiftState, ms: number, hit: number): number => {
  let state = stepRgbShift(from, FRAME, true, hit, () => 0.5)
  let peak = state.spread
  for (let elapsed = FRAME; elapsed < ms; elapsed += FRAME) {
    state = stepRgbShift(state, FRAME, true, null, () => 0.5)
    peak = Math.max(peak, state.spread)
  }
  return peak
}

/** The state when the copies from a hit of `hit` on `from` are furthest out: the frame they start back in. */
const atPeak = (from: RgbShiftState, hit: number): RgbShiftState => {
  let state = stepRgbShift(from, FRAME, true, hit, () => 0.5)
  while (state.pull > 0) state = stepRgbShift(state, FRAME, true, null, () => 0.5)
  return state
}

describe('stepRgbShift', () => {
  it('fades in over the fade time and stays in', () => {
    const half = stepRgbShift(RGB_SHIFT_AT_REST, RGB_SHIFT_FADE_MS / 2, true)
    expect(half.level).toBeCloseTo(0.5)
    expect(stepRgbShift(half, RGB_SHIFT_FADE_MS, true).level).toBe(1)
  })

  it('fades out the same way and ends at rest', () => {
    const half = stepRgbShift(ON, RGB_SHIFT_FADE_MS / 2, false)
    expect(half.level).toBeCloseTo(0.5)
    expect(stepRgbShift(half, RGB_SHIFT_FADE_MS, false)).toEqual(RGB_SHIFT_AT_REST)
  })

  it('holds still while it is off, a hit included', () => {
    expect(stepRgbShift(RGB_SHIFT_AT_REST, 1000, false, 1)).toEqual(RGB_SHIFT_AT_REST)
  })

  it('takes time going backward as no time', () => {
    const state = { ...ON, level: 0.4 }
    expect(stepRgbShift(state, -50, true)).toEqual(state)
  })

  it('throws the copies out by how hard the hit is: a slight shift for the softest, all the way for the hardest', () => {
    expect(furthest(ON, 300, 1)).toBeGreaterThan(0.9)
    expect(furthest(ON, 300, 0.01)).toBeLessThan(0.25)
    expect(furthest(ON, 300, 0.01)).toBeGreaterThan(RGB_SHIFT_SOFTEST * 0.9)
    expect(furthest(ON, 300, 0.5)).toBeGreaterThan(furthest(ON, 300, 0.01))
    expect(furthest(ON, 300, 0.5)).toBeLessThan(furthest(ON, 300, 1))
    expect(atPeak(ON, 0.01).top).toBeGreaterThan(RGB_SHIFT_SOFTEST)
  })

  it('throws every hit further in louder music', () => {
    const loud = { ...RGB_SHIFT_OWN_PACE, throwBy: 1.5 }
    const throwAt = (hit: number): number => stepRgbShift(ON, FRAME, true, hit, () => 0.5, loud).top
    expect(throwAt(1)).toBeCloseTo(1.5)
    expect(throwAt(0.01)).toBeCloseTo(stepRgbShift(ON, FRAME, true, 0.01, () => 0.5).top * 1.5)
  })

  it('gets there quickly: most of the way out within 50 ms of the hit', () => {
    expect(run(ON, 50, 1).spread).toBeGreaterThan(0.7)
  })

  it('comes back in over the back time: over half the throw is still out half a back time after the hit peaks, and it is gone soon after', () => {
    const peak = atPeak(ON, 1)
    const later = run(peak, RGB_SHIFT_BACK_MS / 2)
    expect(later.spread).toBeLessThan(peak.spread)
    expect(later.spread).toBeGreaterThan(peak.spread * 0.5)
    expect(run(peak, RGB_SHIFT_BACK_MS * 8).spread).toBeLessThan(0.01)
  })

  it('goes back out from where it is when a hit lands while it is coming in', () => {
    const comingIn = run(atPeak(ON, 1), RGB_SHIFT_BACK_MS / 2)
    const next = stepRgbShift(comingIn, FRAME, true, 1)
    expect(next.spread).toBeGreaterThan(comingIn.spread)
    expect(furthest(comingIn, 200, 1)).toBeGreaterThan(0.9)
  })

  it('gives each color its own reach and turn on each hit: reach within its wobble, turn 5 to 15 degrees either way', () => {
    const rolls = [0, 1, 0.5, 0, 0.4999, 0.75]
    let next = 0
    const state = run(ON, 400, 1, () => rolls[next++ % rolls.length]!)
    expect(state.reachTo[0]).toBeCloseTo(1 - RGB_SHIFT_REACH_WOBBLE)
    expect(state.reachTo[1]).toBeCloseTo(1 + RGB_SHIFT_REACH_WOBBLE)
    expect(state.reachTo[2]).toBeCloseTo(1)
    expect(state.turnTo[0]).toBeCloseTo(-RGB_SHIFT_TURN_WOBBLE_MIN)
    expect(state.turnTo[1]).toBeCloseTo(-RGB_SHIFT_TURN_WOBBLE_MAX, 3)
    expect(state.turnTo[2]).toBeCloseTo((RGB_SHIFT_TURN_WOBBLE_MIN + RGB_SHIFT_TURN_WOBBLE_MAX) / 2)
    state.reach.forEach((reach, index) => expect(reach).toBeCloseTo(state.reachTo[index]!, 2))
    state.turn.forEach((turn, index) => expect(turn).toBeCloseTo(state.turnTo[index]!, 2))
  })

  it('never turns a color less than 5 or more than 15 degrees, whatever the roll', () => {
    for (let roll = 0; roll < 1; roll += 0.01) {
      const { turnTo } = stepRgbShift(ON, FRAME, true, 1, () => roll)
      turnTo.forEach((turn) => {
        expect(Math.abs(turn)).toBeGreaterThanOrEqual(RGB_SHIFT_TURN_WOBBLE_MIN - 1e-9)
        expect(Math.abs(turn)).toBeLessThanOrEqual(RGB_SHIFT_TURN_WOBBLE_MAX + 1e-9)
      })
    }
  })

  it('keeps the last wobble until the next hit, then eases to a new one without a jump', () => {
    const first = run(ON, 400, 1, () => 0)
    const held = run(first, 400)
    expect(held.reachTo).toEqual(first.reachTo)
    const second = stepRgbShift(held, FRAME, true, 1, () => 1)
    expect(second.reachTo).not.toEqual(held.reachTo)
    expect(Math.abs(second.reach[0] - held.reach[0])).toBeLessThan(RGB_SHIFT_REACH_WOBBLE)
  })
})

describe('successive hits', () => {
  /** The brightest the copies get in the `ms` after a hit of `hit` lands on `from`, and the state at the end. */
  const brightest = (from: RgbShiftState, ms: number, hit: number): { peak: number; state: RgbShiftState } => {
    let state = stepRgbShift(from, FRAME, true, hit, () => 0.5)
    let peak = rgbShiftStrength(state.level, state.spread, state.top)
    for (let elapsed = FRAME; elapsed < ms; elapsed += FRAME) {
      state = stepRgbShift(state, FRAME, true, null, () => 0.5)
      peak = Math.max(peak, rgbShiftStrength(state.level, state.spread, state.top))
    }
    return { peak, state }
  }

  it('shows every hit of a steady beat at full brightness, soft ones included', () => {
    let state = ON
    for (const hit of [1, 0.25, 0.25, 0.6, 0.25, 0.25]) {
      const beat = brightest(state, 470, hit)
      expect(beat.peak).toBeGreaterThan(0.95)
      state = beat.state
    }
  })

  it('shows them on a fast beat too, where each lands while the last is still coming in', () => {
    let state = ON
    for (const hit of [1, 0.25, 0.25, 0.25]) {
      const beat = brightest(state, 180, hit)
      expect(beat.peak).toBeGreaterThan(0.95)
      state = beat.state
    }
  })

  it('brings the copies back to full brightness on a hit softer than where they already are', () => {
    const fading = run(atPeak(ON, 1), RGB_SHIFT_BACK_MS / 4)
    expect(fading.spread).toBeGreaterThan(RGB_SHIFT_SOFTEST)
    const next = stepRgbShift(fading, FRAME, true, 0.01, () => 0.5)
    expect(rgbShiftStrength(next.level, next.spread, next.top)).toBeGreaterThan(0.9)
  })
})

describe('rgbShiftPace', () => {
  it('is the effect\'s own pace at the default Speed in quiet music', () => {
    expect(rgbShiftPace(2, 1)).toEqual(RGB_SHIFT_OWN_PACE)
  })

  it('brings the copies back sooner on a faster visual and later on a slower one, within half and double', () => {
    expect(rgbShiftPace(8, 1).backMs).toBeCloseTo(RGB_SHIFT_BACK_MS / 2)
    expect(rgbShiftPace(20, 1).backMs).toBeCloseTo(RGB_SHIFT_BACK_MS / 2)
    expect(rgbShiftPace(0.5, 1).backMs).toBeCloseTo(RGB_SHIFT_BACK_MS * 2)
    expect(rgbShiftPace(0, 1).backMs).toBeCloseTo(RGB_SHIFT_BACK_MS * 2)
    expect(rgbShiftPace(4, 1).backMs).toBeLessThan(RGB_SHIFT_BACK_MS)
  })

  it('throws further the louder the music, up to twice as far', () => {
    expect(rgbShiftPace(2, 3).throwBy).toBeCloseTo(1 + 2 * RGB_SHIFT_PER_MUSIC)
    expect(rgbShiftPace(2, 5).throwBy).toBeGreaterThan(rgbShiftPace(2, 3).throwBy)
    expect(rgbShiftPace(2, 100).throwBy).toBe(RGB_SHIFT_LOUDEST)
    expect(rgbShiftPace(2, 0.2).throwBy).toBe(1)
  })

  it('throws further the faster the visual, and a little less far on a slow one', () => {
    expect(rgbShiftPace(4.5, 1).throwBy).toBeCloseTo(1.5)
    expect(rgbShiftPace(8, 1).throwBy).toBeCloseTo(2)
    expect(rgbShiftPace(20, 1).throwBy).toBeCloseTo(2)
    expect(rgbShiftPace(1, 1).throwBy).toBeCloseTo(Math.SQRT1_2)
    expect(rgbShiftPace(0, 1).throwBy).toBeCloseTo(RGB_SHIFT_SLOWEST_THROW)
  })

  it('multiplies the two, within the furthest throw', () => {
    expect(rgbShiftPace(4.5, 3).throwBy).toBeCloseTo(1.5 * (1 + 2 * RGB_SHIFT_PER_MUSIC))
    expect(rgbShiftPace(20, 100).throwBy).toBe(RGB_SHIFT_FURTHEST)
  })

  it('falls back to the defaults for a value that is not a number', () => {
    expect(rgbShiftPace(Number.NaN, Number.NaN)).toEqual(RGB_SHIFT_OWN_PACE)
  })

  it('steps the state at that pace: a quicker way back on a faster visual', () => {
    const peak = { ...ON, spread: 1 }
    const fast = stepRgbShift(peak, 200, true, null, Math.random, rgbShiftPace(8, 1))
    const slow = stepRgbShift(peak, 200, true, null, Math.random, rgbShiftPace(0.5, 1))
    expect(fast.spread).toBeLessThan(slow.spread)
  })
})

describe('rgbShiftAmount and rgbShiftStrength', () => {
  it('leaves the picture untouched with no hit: no distance and no brightness', () => {
    expect(rgbShiftAmount(0)).toBe(0)
    expect(rgbShiftStrength(1, 0, 1)).toBe(0)
  })

  it('throws the copies further the wider the spread, up to the furthest music and Speed reach', () => {
    expect(rgbShiftAmount(1)).toBeCloseTo(RGB_SHIFT_BEAT)
    expect(rgbShiftAmount(0.5)).toBeCloseTo(RGB_SHIFT_BEAT / 2)
    expect(rgbShiftAmount(1.5)).toBeCloseTo(RGB_SHIFT_BEAT * 1.5)
    expect(rgbShiftAmount(50)).toBeCloseTo(RGB_SHIFT_BEAT * RGB_SHIFT_FURTHEST)
    expect(rgbShiftAmount(-1)).toBe(0)
  })

  it('shows the copies at full brightness while they are well out and fades them as they come back', () => {
    expect(rgbShiftStrength(1, 1, 1)).toBe(1)
    expect(rgbShiftStrength(1, RGB_SHIFT_FADE_BELOW, 1)).toBe(1)
    expect(rgbShiftStrength(1, RGB_SHIFT_FADE_BELOW / 2, 1)).toBeCloseTo(0.5)
  })

  it('measures the fade against where the hit threw them, so a soft hit is as bright as a hard one', () => {
    expect(rgbShiftStrength(1, 0.5, 0.5)).toBe(1)
    expect(rgbShiftStrength(1, 0.125, 0.5)).toBeCloseTo(0.5)
    expect(rgbShiftStrength(1, 0, 0)).toBe(0)
  })

  it('shows nothing while the effect is off, whatever the spread, and fades with it', () => {
    expect(rgbShiftStrength(0, 1, 1)).toBe(0)
    expect(rgbShiftStrength(0.5, 1, 1)).toBeCloseTo(0.5)
  })
})
