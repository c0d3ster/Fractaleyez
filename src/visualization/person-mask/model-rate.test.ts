import { describe, expect, it } from 'vitest'

import { ModelRate } from './model-rate'

/** Draws at 100 frames a second for this long, with a camera picture and a mask every so many ms (0 for none). */
const draw = (rate: ModelRate, ms: number, pictureEveryMs: number, maskEveryMs: number): void => {
  for (let at = 10; at <= ms; at += 10) rate.step(10, pictureEveryMs > 0 && at % pictureEveryMs === 0, maskEveryMs > 0 && at % maskEveryMs === 0)
}

describe('ModelRate', () => {
  it('leaves out the first slow masks', () => {
    const rate = new ModelRate()
    draw(rate, 3000, 30, 500)
    expect(rate.get()).toBeNull()
    draw(rate, 2000, 30, 50)
    expect(rate.get()).toBeCloseTo(20)
  })

  it.each([[200, 5], [140, 7.14], [100, 10], [80, 12.5]])('gives the steady rate of a mask every %i ms', (everyMs, perSecond) => {
    const rate = new ModelRate()
    draw(rate, 6000, 30, everyMs)
    expect(rate.get()).toBeCloseTo(perSecond, 1)
  })

  it.each([100, 150, 200])('does not blame the model for a camera with a picture every %i ms', (everyMs) => {
    const rate = new ModelRate()
    for (let at = 10; at <= 10_000; at += 10) {
      // Each mask comes 60 ms after its picture.
      rate.step(10, at % everyMs === 0, at > everyMs && at % everyMs === 60 % everyMs)
      if (at > 5000) expect(rate.get()).toBe(Infinity)
    }
  })

  it('does blame a model that skips the pictures of a slow camera', () => {
    const rate = new ModelRate()
    draw(rate, 6000, 100, 200)
    expect(rate.get()).toBeCloseTo(5)
  })

  it('falls while the next mask is late', () => {
    const rate = new ModelRate()
    draw(rate, 6000, 30, 50)
    draw(rate, 1500, 30, 0)
    expect(rate.get()).toBeLessThan(1)
  })

  it('does not take a hidden tab for a slow model', () => {
    const rate = new ModelRate()
    draw(rate, 6000, 30, 50)
    rate.step(60_000, true, true)
    expect(rate.get()).toBeGreaterThan(12)
  })

  it('warms up again after a reset', () => {
    const rate = new ModelRate()
    draw(rate, 6000, 30, 50)
    rate.reset()
    draw(rate, 1000, 30, 50)
    expect(rate.get()).toBeNull()
  })
})
