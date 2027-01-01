import { describe, expect, it } from 'vitest'

import {
  RGB_SHIFT_AT_REST, RGB_SHIFT_BACK_MS, RGB_SHIFT_BEAT, RGB_SHIFT_FADE_BELOW, RGB_SHIFT_FADE_MS, RGB_SHIFT_OWN_PACE, RGB_SHIFT_REACH_WOBBLE, RGB_SHIFT_SOFTEST, RGB_SHIFT_TURN_MAX,
  RGB_SHIFT_TURN_MIN, RGB_SHIFT_TURN_MS, RGB_SHIFT_TURN_WOBBLE, rgbShiftAmount, rgbShiftPace, rgbShiftStrength, stepRgbShift,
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
    const half = stepRgbShift({ ...ON, angle: 1 }, RGB_SHIFT_FADE_MS / 2, false)
    expect(half.level).toBeCloseTo(0.5)
    expect(stepRgbShift(half, RGB_SHIFT_FADE_MS, false)).toEqual({ ...RGB_SHIFT_AT_REST, angle: half.angle })
  })

  it('turns the directions once per turn time while it shows', () => {
    expect(stepRgbShift(ON, RGB_SHIFT_TURN_MS / 4, true).angle).toBeCloseTo(Math.PI / 2)
    expect(stepRgbShift(ON, RGB_SHIFT_TURN_MS, true).angle).toBeLessThan(Math.PI * 2)
  })

  it('holds still while it is off', () => {
    expect(stepRgbShift({ ...RGB_SHIFT_AT_REST, angle: 2 }, 1000, false, 1)).toEqual({ ...RGB_SHIFT_AT_REST, angle: 2 })
  })

  it('takes time going backward as no time', () => {
    const state = { ...ON, level: 0.4, angle: 1 }
    expect(stepRgbShift(state, -50, true)).toEqual(state)
  })

  it('throws the copies out to the strength of the hit, a soft hit less far than a hard one', () => {
    expect(furthest(ON, 300, 1)).toBeGreaterThan(0.9)
    expect(furthest(ON, 300, 0.4)).toBeLessThan(0.7)
    expect(furthest(ON, 300, 0.01)).toBeGreaterThan(RGB_SHIFT_SOFTEST * 0.9)
    expect(atPeak(ON, 0.01).top).toBeGreaterThan(RGB_SHIFT_SOFTEST)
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

  it('gives each color its own reach and turn on each hit, within the wobble', () => {
    const rolls = [0, 1, 0.5, 1, 0, 0.25]
    let next = 0
    const state = run(ON, 400, 1, () => rolls[next++ % rolls.length]!)
    expect(state.reachTo).toEqual([1 - RGB_SHIFT_REACH_WOBBLE, 1 + RGB_SHIFT_REACH_WOBBLE, 1])
    expect(state.turnTo[0]).toBeCloseTo(RGB_SHIFT_TURN_WOBBLE)
    expect(state.turnTo[1]).toBeCloseTo(-RGB_SHIFT_TURN_WOBBLE)
    state.reach.forEach((reach, index) => expect(reach).toBeCloseTo(state.reachTo[index]!, 2))
    state.turn.forEach((turn, index) => expect(turn).toBeCloseTo(state.turnTo[index]!, 2))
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
  it('is the effect\'s own pace at the default Speed and Rotation', () => {
    const pace = rgbShiftPace(2, 2)
    expect(pace.backMs).toBeCloseTo(RGB_SHIFT_OWN_PACE.backMs)
    expect(pace.turn).toBeCloseTo(1)
  })

  it('brings the copies back sooner on a faster visual and later on a slower one, within half and double', () => {
    expect(rgbShiftPace(8, 2).backMs).toBeCloseTo(RGB_SHIFT_BACK_MS / 2)
    expect(rgbShiftPace(20, 2).backMs).toBeCloseTo(RGB_SHIFT_BACK_MS / 2)
    expect(rgbShiftPace(0.5, 2).backMs).toBeCloseTo(RGB_SHIFT_BACK_MS * 2)
    expect(rgbShiftPace(0, 2).backMs).toBeCloseTo(RGB_SHIFT_BACK_MS * 2)
    expect(rgbShiftPace(4, 2).backMs).toBeLessThan(RGB_SHIFT_BACK_MS)
  })

  it('turns the directions the way Rotation does, a little faster the faster it turns, within its limits', () => {
    expect(rgbShiftPace(2, 6).turn).toBeGreaterThan(1)
    expect(rgbShiftPace(2, 6).turn).toBeLessThan(2)
    expect(rgbShiftPace(2, -6).turn).toBeCloseTo(-rgbShiftPace(2, 6).turn)
    expect(rgbShiftPace(2, 0).turn).toBeCloseTo(RGB_SHIFT_TURN_MIN)
    expect(rgbShiftPace(2, 20).turn).toBeCloseTo(RGB_SHIFT_TURN_MAX)
  })

  it('falls back to the defaults for a value that is not a number', () => {
    expect(rgbShiftPace(Number.NaN, Number.NaN)).toEqual(rgbShiftPace(2, 2))
  })

  it('steps the state at that pace: a quicker way back, and a turn that can run backward and stays in range', () => {
    const peak = { ...RGB_SHIFT_AT_REST, level: 1, spread: 1 }
    const fast = stepRgbShift(peak, 200, true, null, Math.random, rgbShiftPace(8, 2))
    const slow = stepRgbShift(peak, 200, true, null, Math.random, rgbShiftPace(0.5, 2))
    expect(fast.spread).toBeLessThan(slow.spread)
    const back = stepRgbShift(peak, 1000, true, null, Math.random, rgbShiftPace(2, -2))
    expect(back.angle).toBeGreaterThan(Math.PI)
    expect(back.angle).toBeLessThan(Math.PI * 2)
  })
})

describe('rgbShiftAmount and rgbShiftStrength', () => {
  it('leaves the picture untouched with no hit: no distance and no brightness', () => {
    expect(rgbShiftAmount(0)).toBe(0)
    expect(rgbShiftStrength(1, 0, 1)).toBe(0)
  })

  it('throws the copies further the wider the spread, within the furthest distance', () => {
    expect(rgbShiftAmount(1)).toBeCloseTo(RGB_SHIFT_BEAT)
    expect(rgbShiftAmount(0.5)).toBeCloseTo(RGB_SHIFT_BEAT / 2)
    expect(rgbShiftAmount(5)).toBeCloseTo(RGB_SHIFT_BEAT)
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
