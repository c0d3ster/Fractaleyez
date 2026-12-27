import { describe, expect, it } from 'vitest'
import { rowTourShape } from './row-tour'
import { tieDyeFamily } from './tie-dye'
import { dyeShare, TIE_DYE_PATTERNS, TIE_DYE_ZOOM, tieDyePixel, wrappedNoise } from './tie-dye-math'

const PIXEL = 2 / 400
const TIGHTS = [0, 0.4, 1]
// Points spread over the view, none at the center.
const points = Array.from({ length: 300 }, (_, i) => [Math.sin(i * 3.7) * 0.9, Math.cos(i * 5.3) * 0.9] as const)

describe('tie dye math', () => {
  it('loops: one period later every pixel has the same depth, and its color a whole number of palette passes on', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      TIGHTS.forEach((tight) => {
        points.forEach(([x, y]) => {
          const now = tieDyePixel(pattern, tight, x, y, PIXEL, 0.25)
          const later = tieDyePixel(pattern, tight, x, y, PIXEL, 1.25)
          expect(later.depth).toBeCloseTo(now.depth, 6)
          expect(now.position - later.position).toBeCloseTo(pattern.turns, 6)
        })
      })
    })
  })

  it('is the same picture zoomed: a point one zoom further out looks like the point did one period earlier', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      points.forEach(([x, y]) => {
        const here = tieDyePixel(pattern, 0.7, x * 0.1, y * 0.1, PIXEL * 0.1, 0.5)
        const zoomed = tieDyePixel(pattern, 0.7, x * 0.1 * TIE_DYE_ZOOM, y * 0.1 * TIE_DYE_ZOOM, PIXEL * 0.1 * TIE_DYE_ZOOM, 1.5)
        expect(zoomed.depth).toBeCloseTo(here.depth, 6)
        expect(zoomed.position).toBeCloseTo(here.position, 6)
      })
    })
  })

  it('joins up around the circle: no seam where the angle wraps', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      TIGHTS.forEach((tight) => {
        for (let k = 1; k <= 40; k++) {
          const r = 0.02 * k
          const above = tieDyePixel(pattern, tight, -r, 1e-7, PIXEL, 0.3)
          const below = tieDyePixel(pattern, tight, -r, -1e-7, PIXEL, 0.3)
          expect(above.depth).toBeCloseTo(below.depth, 4)
          // The palette position steps by the pattern's arms across the wrap, a whole number of passes.
          expect(Math.abs(above.position - below.position)).toBeCloseTo(pattern.arms, 4)
        }
      })
    })
  })

  it('stays finite and in range everywhere, the center included', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      const spots = [[0, 0], [1e-9, 0], [0, -1e-5], [3, 2], ...points] as const
      spots.forEach(([x, y]) => {
        const { position, depth } = tieDyePixel(pattern, 0.8, x, y, PIXEL, 0)
        expect(Number.isFinite(position)).toBe(true)
        expect(depth).toBeGreaterThanOrEqual(0)
        expect(depth).toBeLessThanOrEqual(1)
      })
    })
  })

  it('gets more light and dark as the ties tighten', () => {
    const spread = (pattern: (typeof TIE_DYE_PATTERNS)[number], tight: number): number => {
      const depths = points.map(([x, y]) => tieDyePixel(pattern, tight, x, y, PIXEL, 0).depth)
      const mean = depths.reduce((sum, depth) => sum + depth, 0) / depths.length
      return Math.sqrt(depths.reduce((sum, depth) => sum + (depth - mean) ** 2, 0) / depths.length)
    }
    TIE_DYE_PATTERNS.forEach((pattern) => {
      expect(spread(pattern, 1)).toBeGreaterThan(spread(pattern, 0) * 1.4)
    })
  })

  it('has black folds when tied tight and none when tied loose, so the loose end covers what is behind it', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      const shares = (ties: number): number[] => points.map(([x, y]) => dyeShare(tieDyePixel(pattern, ties, x, y, PIXEL, 0).depth))
      // Loose: every pixel keeps at least half its color.
      expect(Math.min(...shares(0))).toBeGreaterThan(0.5)
      // Tight: some pixels are nearly black, and most still have their color.
      const tight = shares(1)
      expect(Math.min(...tight)).toBeLessThan(0.1)
      expect(tight.filter((share) => share > 0.9).length).toBeGreaterThan(tight.length * 0.5)
    })
  })

  it('fades detail too fine to draw to its mean, so the center does not shimmer', () => {
    for (let i = 0; i < 50; i++) expect(wrappedNoise(i * 0.137, i * 0.291, 1, 1, 1)).toBeCloseTo(0.5, 9)
  })
})

describe('the tie dye type', () => {
  it('starts the Tour on the spiral, with a named shape in the middle of each pattern', () => {
    const middle = tieDyeFamily.tour[Math.floor(tieDyeFamily.tour.length / 2)]!
    expect(middle).toEqual([1, 2])
    expect(tieDyeFamily.famousShapes.map(({ name, re, im }) => [name, re, im])).toEqual([
      ['Bullseye', 1, 0], ['Sunburst', 1, 1], ['Spiral', 1, 2], ['Mandala', 1, 3], ['Crumple', 1, 4],
    ])
    // 20 stops a pattern, so a Switcheroo hop is as small a move within one as on Bubbles.
    expect(tieDyeFamily.tour).toHaveLength(101)
  })

  it('gives each pattern 20 of the Tour slider, fading into its neighbor over the last 4 on each end', () => {
    const rowAt = (slider: number): number => rowTourShape(slider / 100, 4, 0.2)[1]
    // Spiral's share is 40 to 60: only Spiral from 44 to 56, half way to each neighbor at the ends.
    ;[44, 50, 56].forEach((slider) => expect(rowAt(slider)).toBeCloseTo(2, 9))
    expect(rowAt(40.0001)).toBeCloseTo(1.5, 3)
    expect(rowAt(59.9999)).toBeCloseTo(2.5, 3)
    expect(rowAt(42)).toBeGreaterThan(1.5)
    expect(rowAt(42)).toBeLessThan(2)
    // The first and last patterns have no neighbor on their outer end.
    expect(rowAt(1)).toBe(0)
    expect(rowAt(99)).toBe(4)
  })

  it('lets the audio and drift move the tightness only, never the pattern', () => {
    expect(tieDyeFamily.shapeOffset?.({ re: 0.5, im: 1 }, { re: 0.2, im: 0.3 })).toEqual({ re: 0.1, im: 0 })
  })

  it('paints a thumbnail with a count for every pixel', () => {
    for (let i = 0; i < 100; i++) {
      const count = tieDyeFamily.thumbnailPixel!(Math.sin(i) * 0.9, Math.cos(i * 1.7) * 0.9, 2 / 48, { re: 1, im: 1 })
      expect(count).toBeGreaterThanOrEqual(-1)
      expect(count).toBeLessThanOrEqual(6)
    }
  })
})
