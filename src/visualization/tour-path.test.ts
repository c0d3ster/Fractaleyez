import { describe, expect, it } from 'vitest'
import { exponentialFamily, quadraticFamily } from './fractal-families'
import { pathToSlider, sliderToPath, tourPoint } from './tour-path'

const last = exponentialFamily.tour.length - 1
const distanceToExplosion = (fraction: number): number => {
  const c = tourPoint(exponentialFamily.tour, sliderToPath(exponentialFamily, fraction))
  return Math.hypot(c.re - 1 / Math.E, c.im)
}

describe('Morph slider stretch', () => {
  it('leaves Types without an explosion even along the path', () => {
    const qLast = quadraticFamily.tour.length - 1
    expect(sliderToPath(quadraticFamily, 0.37)).toBeCloseTo(0.37 * qLast, 12)
    expect(pathToSlider(quadraticFamily, 0.37 * qLast)).toBeCloseTo(0.37, 12)
  })

  it('leaves Bouquet\'s slider as it was from 28 up, and keeps both ends', () => {
    for (const fraction of [0.28, 0.5, 0.895, 1]) expect(sliderToPath(exponentialFamily, fraction)).toBeCloseTo(fraction * last, 9)
    expect(sliderToPath(exponentialFamily, 0)).toBe(0)
  })

  it('gives the stretch around 1/e about 10 of the slider\'s 100, and maps back and forth exactly', () => {
    let within = 0
    for (let k = 0; k < 2800; k++) if (distanceToExplosion(k / 10000) < 0.02) within += 1 / 10000
    expect(within).toBeGreaterThan(0.08)
    expect(within).toBeLessThan(0.12)
    for (let fraction = 0; fraction <= 1; fraction += 0.013) {
      expect(pathToSlider(exponentialFamily, sliderToPath(exponentialFamily, fraction))).toBeCloseTo(fraction, 9)
    }
  })
})
