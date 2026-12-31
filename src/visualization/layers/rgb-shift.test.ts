import { describe, expect, it } from 'vitest'

import { RGB_SHIFT_BEAT, RGB_SHIFT_FADE_MS, RGB_SHIFT_STEADY, RGB_SHIFT_TURN_MS, rgbShiftAmount, stepRgbShift } from './rgb-shift'

describe('stepRgbShift', () => {
  it('fades in over the fade time and stays in', () => {
    const half = stepRgbShift({ level: 0, angle: 0 }, RGB_SHIFT_FADE_MS / 2, true)
    expect(half.level).toBeCloseTo(0.5)
    expect(stepRgbShift(half, RGB_SHIFT_FADE_MS, true).level).toBe(1)
  })

  it('fades out the same way and ends at nothing', () => {
    const half = stepRgbShift({ level: 1, angle: 1 }, RGB_SHIFT_FADE_MS / 2, false)
    expect(half.level).toBeCloseTo(0.5)
    expect(stepRgbShift(half, RGB_SHIFT_FADE_MS, false).level).toBe(0)
  })

  it('turns the directions once per turn time while it shows', () => {
    const quarter = stepRgbShift({ level: 1, angle: 0 }, RGB_SHIFT_TURN_MS / 4, true)
    expect(quarter.angle).toBeCloseTo(Math.PI / 2)
    const whole = stepRgbShift({ level: 1, angle: 0 }, RGB_SHIFT_TURN_MS, true)
    expect(whole.angle).toBeLessThan(Math.PI * 2)
  })

  it('holds still while it is off', () => {
    expect(stepRgbShift({ level: 0, angle: 2 }, 1000, false)).toEqual({ level: 0, angle: 2 })
  })

  it('takes a frame with no time, or time going backward, as no change', () => {
    expect(stepRgbShift({ level: 0.4, angle: 1 }, 0, true)).toEqual({ level: 0.4, angle: 1 })
    expect(stepRgbShift({ level: 0.4, angle: 1 }, -50, true)).toEqual({ level: 0.4, angle: 1 })
  })
})

describe('rgbShiftAmount', () => {
  it('is the steady split with no beat and widens with the beat', () => {
    expect(rgbShiftAmount(1, 0)).toBeCloseTo(RGB_SHIFT_STEADY)
    expect(rgbShiftAmount(1, 1)).toBeCloseTo(RGB_SHIFT_STEADY + RGB_SHIFT_BEAT)
    expect(rgbShiftAmount(1, 0.5)).toBeGreaterThan(rgbShiftAmount(1, 0))
  })

  it('is nothing while the effect is off, whatever the beat', () => {
    expect(rgbShiftAmount(0, 1)).toBe(0)
  })

  it('keeps a beat out of range within the widest split', () => {
    expect(rgbShiftAmount(1, 5)).toBeCloseTo(RGB_SHIFT_STEADY + RGB_SHIFT_BEAT)
    expect(rgbShiftAmount(1, -1)).toBeCloseTo(RGB_SHIFT_STEADY)
  })
})
