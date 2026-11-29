import { describe, expect, it } from 'vitest'
import { FRACTAL_FAMILIES, quadraticFamily, quarticFamily } from './fractal-families'
import { frameAxis } from './frame-axis'

// The turn Lock Layout settles on for a stop (degrees): the set's side straight down.
const turnFor = (family: typeof quadraticFamily, re: number, im: number): number => {
  const c = { re, im }
  const { angle } = frameAxis(family, c, family.fixedPoint(c, null), 0.006)
  return ((((angle + Math.PI / 2) * 180) / Math.PI) % 360 + 360) % 360
}

describe('frameAxis', () => {
  it('turns Airplane so its line points straight down', () => {
    // The set runs left from the zoom point along the real axis, so a quarter turn puts it below.
    expect(turnFor(quadraticFamily, -1.7549, 0)).toBeCloseTo(270, 0)
  })

  it('stands Quad\'s first stop on its mirror axis', () => {
    const [re, im] = quarticFamily.tour[0]!
    expect(Math.abs(turnFor(quarticFamily, re, im) - 207)).toBeLessThan(6)
  })

  it('measures every Type without depending on anything but the frame', () => {
    FRACTAL_FAMILIES.forEach((family) => {
      const [re, im] = family.tour[Math.round(family.tour.length * 0.4)]!
      const c = { re, im }
      const fixed = family.fixedPoint(c, null)
      expect(frameAxis(family, c, fixed, 0.006)).toEqual(frameAxis(family, c, fixed, 0.006))
    })
  })
})
