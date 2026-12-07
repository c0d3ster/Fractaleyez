import { describe, expect, it } from 'vitest'
import { nextScale, SCALE_PER_WHEEL_PX, wheelScaleDelta } from './wheelZoom'

describe('wheel zoom', () => {
  it('zooms in when scrolling up and out when scrolling down', () => {
    expect(wheelScaleDelta(-100, 0)).toBeCloseTo(100 * SCALE_PER_WHEEL_PX)
    expect(wheelScaleDelta(100, 0)).toBeCloseTo(-100 * SCALE_PER_WHEEL_PX)
  })

  it('reads line and page deltas as pixels', () => {
    expect(wheelScaleDelta(-3, 1)).toBeGreaterThan(wheelScaleDelta(-3, 0))
    expect(wheelScaleDelta(-1, 2)).toBeGreaterThan(wheelScaleDelta(-3, 1))
  })

  it('keeps Scale inside the slider and on its steps', () => {
    expect(nextScale(1990, 40, 100, 2000, 10)).toBe(2000)
    expect(nextScale(110, -40, 100, 2000, 10)).toBe(100)
    expect(nextScale(1500, 3.7, 100, 2000, 10)).toBe(1500)
    expect(nextScale(1500, 6, 100, 2000, 10)).toBe(1510)
  })
})
