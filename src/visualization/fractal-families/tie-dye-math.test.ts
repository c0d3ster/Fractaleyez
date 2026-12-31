import { describe, expect, it } from 'vitest'
import { switcherooHopPoints } from '../julia-visualizer'
import { rowTourShape } from './row-tour'
import { tieDyeFamily } from './tie-dye'
import { BLACK_FULL, dyeShare, JAGGED_FROM, TIE_DYE_PATTERNS, TIE_DYE_ZOOM, tieDyeLook, tieDyePixel, wrappedNoise, type TieDyeLook } from './tie-dye-math'

const PIXEL = 2 / 400
// The four corners: soft or jagged, with or without black.
const SOFT: TieDyeLook = { jagged: 0, black: 0 }
const JAGGED: TieDyeLook = { jagged: 1, black: 0 }
const SOFT_BLACK: TieDyeLook = { jagged: 0, black: 1 }
const JAGGED_BLACK: TieDyeLook = { jagged: 1, black: 1 }
const LOOKS = [SOFT, JAGGED, SOFT_BLACK, JAGGED_BLACK]
// Points spread over the view, none at the center.
const points = Array.from({ length: 300 }, (_, i) => [Math.sin(i * 3.7) * 0.9, Math.cos(i * 5.3) * 0.9] as const)

describe('tie dye math', () => {
  it('loops: one period later every pixel has the same depth, and its color a whole number of palette passes on', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      LOOKS.forEach((look) => {
        points.forEach(([x, y]) => {
          const now = tieDyePixel(pattern, look, x, y, PIXEL, 0.25)
          const later = tieDyePixel(pattern, look, x, y, PIXEL, 1.25)
          expect(later.depth).toBeCloseTo(now.depth, 6)
          expect(now.position - later.position).toBeCloseTo(pattern.turns, 6)
        })
      })
    })
  })

  it('is the same picture zoomed: a point one zoom further out looks like the point did one period earlier', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      points.forEach(([x, y]) => {
        const here = tieDyePixel(pattern, JAGGED_BLACK, x * 0.1, y * 0.1, PIXEL * 0.1, 0.5)
        const zoomed = tieDyePixel(pattern, JAGGED_BLACK, x * 0.1 * TIE_DYE_ZOOM, y * 0.1 * TIE_DYE_ZOOM, PIXEL * 0.1 * TIE_DYE_ZOOM, 1.5)
        expect(zoomed.depth).toBeCloseTo(here.depth, 6)
        expect(zoomed.position).toBeCloseTo(here.position, 6)
      })
    })
  })

  it('joins up around the circle: no seam where the angle wraps', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      LOOKS.forEach((look) => {
        for (let k = 1; k <= 40; k++) {
          const r = 0.02 * k
          const above = tieDyePixel(pattern, look, -r, 1e-7, PIXEL, 0.3)
          const below = tieDyePixel(pattern, look, -r, -1e-7, PIXEL, 0.3)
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
        const { position, depth } = tieDyePixel(pattern, JAGGED_BLACK, x, y, PIXEL, 0)
        expect(Number.isFinite(position)).toBe(true)
        expect(depth).toBeGreaterThanOrEqual(0)
        expect(depth).toBeLessThanOrEqual(1)
      })
    })
  })

  it('has black only when the look has it, soft or jagged alike, so a look without black covers what is behind it', () => {
    TIE_DYE_PATTERNS.forEach((pattern) => {
      const shares = (look: TieDyeLook): number[] => points.map(([x, y]) => dyeShare(tieDyePixel(pattern, look, x, y, PIXEL, 0).depth))
      // No black: every pixel keeps at least half its color.
      ;[SOFT, JAGGED].forEach((look) => expect(Math.min(...shares(look))).toBeGreaterThan(0.5))
      // Black: some pixels are nearly black, and most still have over half their color.
      ;[SOFT_BLACK, JAGGED_BLACK].forEach((look) => {
        const dyed = shares(look)
        expect(Math.min(...dyed)).toBeLessThan(0.1)
        expect(dyed.filter((share) => share > 0.5).length).toBeGreaterThan(dyed.length * 0.5)
      })
    })
  })

  it('pushes the bands further off their line when jagged, whatever the black', () => {
    // Crumple has no bands; its jaggedness is its creases.
    TIE_DYE_PATTERNS.filter((pattern) => pattern.pleats[0] > 0).forEach((pattern) => {
      const offLine = (look: TieDyeLook): number => {
        const offsets = points.map(([x, y]) => {
          const r = Math.hypot(x, y)
          const around = Math.atan2(y, x) / (2 * Math.PI) + 0.5
          const folded = pattern.mirror > 0 ? Math.abs(2 * (pattern.mirror * around - Math.floor(pattern.mirror * around + 0.5))) : around
          const line = pattern.arms * around + (pattern.turns * Math.log(r)) / Math.log(TIE_DYE_ZOOM) + pattern.lift * Math.sin(0.5 * Math.PI * folded)
          return tieDyePixel(pattern, look, x, y, PIXEL, 0).position - line
        })
        const mean = offsets.reduce((sum, offset) => sum + offset, 0) / offsets.length
        return Math.sqrt(offsets.reduce((sum, offset) => sum + (offset - mean) ** 2, 0) / offsets.length)
      }
      expect(offLine(JAGGED)).toBeGreaterThan(offLine(SOFT) * 1.4)
      // The black changes the dye's depth only, never where the bands are.
      expect(offLine(JAGGED_BLACK)).toBeCloseTo(offLine(JAGGED), 9)
      expect(offLine(SOFT_BLACK)).toBeCloseTo(offLine(SOFT), 9)
    })
  })

  it('fades detail too fine to draw to its mean, so the center does not shimmer', () => {
    for (let i = 0; i < 50; i++) expect(wrappedNoise(i * 0.137, i * 0.291, 1, 1, 1)).toBeCloseTo(0.5, 9)
  })
})

describe('the tie dye look across the shape pad', () => {
  it('is soft with no black in the middle', () => {
    expect(tieDyeLook(0)).toEqual(SOFT)
  })

  it('sharpens the pleats to the left and stays fully dyed', () => {
    expect(tieDyeLook(-0.5)).toEqual({ jagged: 0.5, black: 0 })
    expect(tieDyeLook(-1)).toEqual(JAGGED)
    expect(tieDyeLook(-3)).toEqual(JAGGED)
  })

  it('brings the black in first to the right, while still soft, and then sharpens the pleats', () => {
    expect(tieDyeLook(BLACK_FULL / 2)).toEqual({ jagged: 0, black: 0.5 })
    expect(tieDyeLook(BLACK_FULL)).toEqual(SOFT_BLACK)
    expect(tieDyeLook(JAGGED_FROM)).toEqual(SOFT_BLACK)
    expect(tieDyeLook(1)).toEqual(JAGGED_BLACK)
  })
})

describe('the tie dye type', () => {
  // The shape at a Morph slider value, 0 to 100.
  const at = (slider: number): readonly [number, number] => tieDyeFamily.tour[slider]!

  it('starts the tour on the soft spiral, with a soft named shape in the middle of each pattern', () => {
    expect(at(50)).toEqual([0, 2])
    expect(tieDyeFamily.famousShapes.map(({ name, re, im, tourStop }) => [name, re, im, tourStop])).toEqual([
      ['Bullseye', 0, 0, 10], ['Sunburst', 0, 1, 30], ['Spiral', 0, 2, 50], ['Mandala', 0, 3, 70], ['Crumple', 0, 4, 90],
    ])
    // One stop per slider step, 20 a pattern, so a Switcheroo hop is as small a move within one as on Bubbles.
    expect(tieDyeFamily.tour).toHaveLength(101)
  })

  it('gives each pattern 20 of the Morph slider: jagged without black left of its middle, black right of it, soft where it meets its neighbors', () => {
    // Spiral's share is 40 to 60.
    ;[44, 47, 50, 53, 56].forEach((slider) => expect(at(slider)[1]).toBeCloseTo(2, 9))
    // Left of the middle: the pleats sharpen (most at 47) with no black.
    expect(tieDyeLook(at(47)[0])).toEqual(JAGGED)
    ;[45, 46, 48, 49].forEach((slider) => {
      expect(at(slider)[0]).toBeLessThan(0)
      expect(tieDyeLook(at(slider)[0]).black).toBe(0)
    })
    // Right of the middle: soft with black first (51), jagged with black at 53, and back through soft with black (55).
    ;[51, 55].forEach((slider) => {
      expect(tieDyeLook(at(slider)[0]).black).toBe(1)
      expect(tieDyeLook(at(slider)[0]).jagged).toBeLessThan(0.01)
    })
    expect(tieDyeLook(at(53)[0])).toEqual(JAGGED_BLACK)
    // Where it fades into its neighbors (the last 4 on each end) it is soft with no black, half way to each neighbor at the ends.
    ;[40, 41, 42, 43, 44, 56, 57, 58, 59, 60].forEach((slider) => expect(tieDyeLook(at(slider)[0])).toEqual(SOFT))
    expect(rowTourShape(40.0001 / 100, 4, 0.2)[1]).toBeCloseTo(1.5, 3)
    expect(rowTourShape(59.9999 / 100, 4, 0.2)[1]).toBeCloseTo(2.5, 3)
    expect(at(42)[1]).toBeGreaterThan(1.5)
    expect(at(42)[1]).toBeLessThan(2)
    // The first and last patterns have no neighbor on their outer end.
    expect(at(1)).toEqual([0, 0])
    expect(at(99)).toEqual([0, 4])
  })

  it('never shows black while two patterns are mixing', () => {
    tieDyeFamily.tour.forEach(([across, row]) => {
      if (row !== Math.round(row)) expect(tieDyeLook(across)).toEqual(SOFT)
    })
  })

  it('hops a quarter as far as other Types on Switcheroo, still growing with Speed', () => {
    expect(tieDyeFamily.switcherooHopScale).toBe(0.25)
    expect(switcherooHopPoints(2, tieDyeFamily.switcherooHopScale)).toBeCloseTo(0.5, 9)
    expect(switcherooHopPoints(2)).toBeCloseTo(2, 9)
    expect(switcherooHopPoints(20, tieDyeFamily.switcherooHopScale)).toBeCloseTo(switcherooHopPoints(20) / 4, 9)
    expect(switcherooHopPoints(20, tieDyeFamily.switcherooHopScale)).toBeGreaterThan(2)
  })

  it('lets the audio and drift move the look only, never the pattern', () => {
    expect(tieDyeFamily.shapeOffset?.({ re: 0.5, im: 1 }, { re: 0.2, im: 0.3 })).toEqual({ re: 0.1, im: 0 })
  })

  it('paints a thumbnail with a count for every pixel', () => {
    for (let i = 0; i < 100; i++) {
      const count = tieDyeFamily.thumbnailPixel!(Math.sin(i) * 0.9, Math.cos(i * 1.7) * 0.9, 2 / 48, { re: 0, im: 2 })
      expect(count).toBeGreaterThanOrEqual(-1)
      expect(count).toBeLessThanOrEqual(6)
    }
  })
})
