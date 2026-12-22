import { describe, expect, it } from 'vitest'

import { MaskRate } from './mask-rate'

/** Draws at 100 frames a second for this long, with a new mask every `everyMs`. */
const draw = (rate: MaskRate, ms: number, everyMs: number): void => {
  for (let at = 10; at <= ms; at += 10) rate.step(10, at % everyMs === 0)
}

describe('MaskRate', () => {
  it('needs a second before it gives a rate', () => {
    const rate = new MaskRate()
    draw(rate, 900, 100)
    expect(rate.get()).toBeNull()
    draw(rate, 100, 100)
    expect(rate.get()).toBe(10)
  })

  it('follows the last two seconds, down to none', () => {
    const rate = new MaskRate()
    draw(rate, 5000, 50)
    expect(rate.get()).toBe(20)
    draw(rate, 2000, 200)
    expect(rate.get()).toBe(5)
    draw(rate, 2000, 10_000)
    expect(rate.get()).toBe(0)
  })
})
