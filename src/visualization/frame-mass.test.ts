import { describe, expect, it } from 'vitest'
import { FRACTAL_FAMILIES, quadraticFamily, type FractalFamily } from './fractal-families'
import { frameMass } from './frame-mass'

// Turns the view the way Lock Layout does until the frame's set sits straight down, and returns that turn in degrees.
const settle = (family: FractalFamily, re: number, im: number, start: number): number => {
  const c = { re, im }
  const fixed = family.fixedPoint(c, null)
  let angle = start
  for (let i = 0; i < 80; i++) {
    const seen = frameMass(family, c, fixed, angle, 0.006, 1.6)
    if (seen.strength < 0.003) break
    angle += Math.atan2(Math.sin(seen.angle + Math.PI / 2), Math.cos(seen.angle + Math.PI / 2)) * 0.3
  }
  return (((angle * 180) / Math.PI) % 360 + 360) % 360
}

describe('frameMass', () => {
  it('turns Airplane so its line points straight down', () => {
    // The set runs left from the zoom point along the real axis, so a quarter turn puts it below.
    expect(settle(quadraticFamily, -1.7549, 0, 0)).toBeCloseTo(270, 0)
  })

  it('settles on the same turn wherever it starts, for a stop of every Type', () => {
    FRACTAL_FAMILIES.forEach((family) => {
      const [re, im] = family.tour[Math.round(family.tour.length * 0.4)]!
      const turns = [0, 2, 4].map((start) => settle(family, re, im, start))
      const spread = Math.max(...turns.map((turn) => Math.abs(((turn - turns[0]! + 540) % 360) - 180)))
      expect(spread).toBeLessThan(12)
    })
  })
})
