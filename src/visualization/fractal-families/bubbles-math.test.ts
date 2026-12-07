import { describe, expect, it } from 'vitest'
import { BUBBLE_CELLS, bubblePixel, bubbleView, circleRadius, foldTriangle, zoomPerPeriod } from './bubbles-math'

const PIXEL = 2 / 400

// The view's black share along a ray from the center: where the hole ends.
const holeEdge = (cellIndex: number, view: number): number => {
  const cell = BUBBLE_CELLS[cellIndex]!
  const angles = Array.from({ length: 16 }, (_, k) => (k / 16) * Math.PI * 2 + 0.1)
  const edges = angles.map((angle) => {
    for (let r = 0.01; r < 1; r += 0.002) {
      if (bubblePixel(cell, 0.6, r * view * Math.cos(angle), r * view * Math.sin(angle), PIXEL * view, 0) !== null) return r
    }
    return 1
  })
  return edges.sort((a, b) => a - b)[8]!
}

describe('bubbles math', () => {
  it('folds any point into the kaleidoscope triangle', () => {
    BUBBLE_CELLS.forEach(({ wedge }) => {
      for (let i = 0; i < 200; i++) {
        const point: [number, number] = [Math.sin(i * 12.9898) * 6, Math.cos(i * 78.233) * 6]
        foldTriangle(point, wedge)
        const angle = Math.atan2(point[1], point[0])
        expect(point[0]).toBeLessThanOrEqual(1 + 1e-9)
        expect(angle).toBeGreaterThanOrEqual(-1e-9)
        expect(angle).toBeLessThanOrEqual(wedge + 1e-9)
      }
    })
  })

  it('loops: one period later every pixel is the same, its color half a palette cycle on', () => {
    BUBBLE_CELLS.forEach((cell) => {
      for (const size of [0, 0.4, 0.8, 1]) {
        let mismatched = 0
        for (let i = 0; i < 400; i++) {
          const x = Math.sin(i * 3.7) * 0.9
          const y = Math.cos(i * 5.3) * 0.9
          const now = bubblePixel(cell, size, x, y, PIXEL, 0.25)
          const later = bubblePixel(cell, size, x, y, PIXEL, 1.25)
          if ((now === null) !== (later === null) || (now !== null && later !== null && Math.abs(later - now - 0.5) > 1e-6)) mismatched++
        }
        // Points exactly on a mirror can fold either way after the shift's rounding; a handful at most.
        expect(mismatched).toBeLessThan(4)
      }
    })
  })

  it('keeps each cell shape symmetric around the center', () => {
    BUBBLE_CELLS.forEach((cell) => {
      let mismatched = 0
      for (let i = 0; i < 300; i++) {
        const r = 0.3 + 0.6 * Math.abs(Math.sin(i * 1.3))
        const angle = i * 0.731
        const turn = (2 * Math.PI) / cell.around
        const a = bubblePixel(cell, 0.6, r * Math.cos(angle), r * Math.sin(angle), PIXEL, 0)
        const b = bubblePixel(cell, 0.6, r * Math.cos(angle + turn), r * Math.sin(angle + turn), PIXEL, 0)
        if ((a === null) !== (b === null) || (a !== null && b !== null && Math.abs(a - b) > 1e-6)) mismatched++
      }
      expect(mismatched).toBeLessThan(4)
    })
  })

  it('opens the same hole for every cell at the default Scale', () => {
    const edges = BUBBLE_CELLS.map((_, i) => holeEdge(i, bubbleView(0.006)))
    edges.forEach((edge) => expect(edge).toBeGreaterThan(0.32))
    edges.forEach((edge) => expect(edge).toBeLessThan(0.42))
  })

  it('zooms in on every cell, and the circle grows from tangent with the bubble size', () => {
    BUBBLE_CELLS.forEach((cell) => {
      expect(zoomPerPeriod(cell)).toBeGreaterThan(2)
      expect(circleRadius(cell, 0)).toBeCloseTo(1)
      expect(circleRadius(cell, 1)).toBeGreaterThan(circleRadius(cell, 0.5))
    })
  })
})
