/**
 * The math behind Bubbles, on the CPU (the shader in shaders/bubbles-fragment.glsl.ts runs the same steps per pixel; the Type thumbnail
 * and the tests use this copy).
 *
 * The picture is a reflection group: a kaleidoscope of mirrors (a wedge of angle A at the origin plus the line x = 1, which tile the
 * plane with square, hex or triangle cells) and a circle of radius R around the origin. Folding a point into the kaleidoscope's
 * triangle and inverting it out of the circle, over and over, either lands it outside the circle (a bubble, colored) or keeps it
 * inverting forever (the black lacework between bubbles). R = 1 / cos(theta) sets where the circle meets the line x = 1, at the angle
 * theta: 0 is tangent (bubbles touching at points), larger angles give rounder, fatter bubbles with wider lacework.
 *
 * That picture lives in a plane zeta, which the screen sees through zeta = s log z + hole / z^12. The s log z part wraps the cells into
 * rings around the screen's center, `around` cells to a ring. Shifting zeta along the real axis by one translation of the lattice
 * gives the same picture, so sliding it along by phase * periodShift zooms into the center endlessly, and every whole phase is exactly
 * the starting picture (the loop). The hole / z^12 part opens a black hole in the middle that stays put on screen while the rings
 * stream out of its rim. The steep power keeps its pull to a thin rim, so everything past it is a true zoom; 12 is a multiple of every
 * cell's symmetry (3, 4 and 6), so the hole keeps the picture symmetric.
 */
export type BubbleCell = {
  key: 'triangle' | 'square' | 'hex'
  /** The kaleidoscope's angle at the origin (the circle's center): pi/3 triangle, pi/4 square, pi/6 hex. */
  wedge: number
  /** A box of the lattice's translations (real, imaginary), for folding a far point back near the origin in one step. */
  boxRe: number
  boxIm: number
  /** The circle's widest angle with the line x = 1 (the bubble size slider's top); past it the circle swallows the cell's corner. */
  maxTheta: number
  /** Cells around each ring. */
  around: number
  /** The shift along zeta's real axis per loop period: a translation of the lattice. */
  periodShift: number
  /** The hole's strength, so the hole is the same size on screen for every cell (about 37% of the half height at Scale 1.5). */
  hole: number
}

const SQRT3 = Math.sqrt(3)

/** In tour order: index 0, 1 and 2 are the shape pad's rows and the tour's thirds. */
export const BUBBLE_CELLS: readonly BubbleCell[] = [
  { key: 'triangle', wedge: Math.PI / 3, boxRe: 6, boxIm: 2 * SQRT3, maxTheta: Math.PI / 4, around: 3, periodShift: 6, hole: 2.33e-6 },
  { key: 'square', wedge: Math.PI / 4, boxRe: 2, boxIm: 2, maxTheta: Math.PI / 5, around: 4, periodShift: 2, hole: 1.835e-6 },
  // Hex shifts two translations per period: one alone zooms only 1.8x, slow next to the others.
  { key: 'hex', wedge: Math.PI / 6, boxRe: 2, boxIm: 2 * SQRT3, maxTheta: Math.PI / 7, around: 6, periodShift: 4, hole: 1.22e-6 },
]

/** The hole's power (see above). */
export const HOLE_POWER = 12
/** How many times the fold may run per inversion; folding from anywhere in the translation box into the triangle takes fewer. */
export const FOLD_STEPS = 12
/** The most inversions per point; a point still inverting by then is in the lacework (black). */
export const MAX_INVERSIONS = 48
/** A bubble fades to black once it is smaller than about this many pixels (log): the lacework stays crisp instead of haloed. */
export const LACE_LOG_PX = 0.35

/** The cell drawn at the shape's imaginary part (rounded; the shader blends two cells between rows). */
export const cellAt = (row: number): BubbleCell => BUBBLE_CELLS[Math.max(0, Math.min(BUBBLE_CELLS.length - 1, Math.round(row)))]!

/** The ring constant s: `around` cells span one full turn, and a cell is boxIm tall. */
export const ringScale = (cell: BubbleCell): number => (cell.around * cell.boxIm) / (2 * Math.PI)

/** The zoom per loop period: zeta shifts by periodShift, which is log(zoom) * s. */
export const zoomPerPeriod = (cell: BubbleCell): number => Math.exp(cell.periodShift / ringScale(cell))

/**
 * The circle's radius for bubble size `size` (0 to 1, the shape's real part). The angle goes with the square root of the size: the
 * lattice's width grows with the angle squared, so this spreads the change evenly over the slider instead of piling it at the top.
 */
export const circleRadius = (cell: BubbleCell, size: number): number => 1 / Math.cos(Math.sqrt(Math.max(0, Math.min(1, size))) * cell.maxTheta)

/** Folds a point into the kaleidoscope's triangle (the wedge [0, wedge] with x at most 1). */
export const foldTriangle = (point: [number, number], wedge: number): void => {
  for (let i = 0; i < FOLD_STEPS; i++) {
    const r = Math.hypot(point[0], point[1])
    let angle = Math.atan2(point[1], point[0])
    angle -= Math.floor(angle / (2 * wedge)) * 2 * wedge
    if (angle > wedge) angle = 2 * wedge - angle
    point[0] = r * Math.cos(angle)
    point[1] = r * Math.sin(angle)
    if (point[0] <= 1) return
    point[0] = 2 - point[0]
  }
}

const mod = (value: number, by: number): number => value - Math.floor(value / by) * by

/**
 * One pixel of the picture: null in the black (the hole or the lacework), otherwise the palette position (one palette cycle per two loop
 * periods, so it can follow the bubbles as they zoom). `x`, `y` are screen coordinates in view units (the center is 0), `pixel` one
 * pixel's size in the same units, `phase` the loop's progress in periods.
 */
export const bubblePixel = (cell: BubbleCell, size: number, x: number, y: number, pixel: number, phase: number): number | null => {
  const r2 = x * x + y * y
  if (r2 === 0) return null
  const s = ringScale(cell)
  // zeta = s log z - periodShift * phase + hole / z^12
  const logR = 0.5 * Math.log(r2)
  const theta = Math.atan2(y, x)
  const holeMag = cell.hole * Math.exp(-HOLE_POWER * logR)
  const zetaRe = s * logR - cell.periodShift * phase + holeMag * Math.cos(-HOLE_POWER * theta)
  const zetaIm = s * theta + holeMag * Math.sin(-HOLE_POWER * theta)
  // |dzeta/dz| = |s / z - 12 hole / z^13|, so a pixel covers pixel * that much of zeta.
  const r = Math.sqrt(r2)
  const dRe = (s / r) * Math.cos(-theta) - (HOLE_POWER * holeMag / r) * Math.cos(-(HOLE_POWER + 1) * theta)
  const dIm = (s / r) * Math.sin(-theta) - (HOLE_POWER * holeMag / r) * Math.sin(-(HOLE_POWER + 1) * theta)
  const sizePx0 = -Math.log(pixel * Math.hypot(dRe, dIm))
  if (sizePx0 < LACE_LOG_PX) return null
  const point: [number, number] = [mod(zetaRe, cell.boxRe), mod(zetaIm, cell.boxIm)]
  const radius = circleRadius(cell, size)
  const R2 = radius * radius
  let grow = 0
  for (let i = 0; i < MAX_INVERSIONS; i++) {
    foldTriangle(point, cell.wedge)
    const d2 = point[0] * point[0] + point[1] * point[1]
    if (d2 >= R2) {
      return sizePx0 - grow < LACE_LOG_PX ? null : 0.5 * (phase - (s * logR) / cell.periodShift)
    }
    grow += Math.log(R2 / d2)
    point[0] *= R2 / d2
    point[1] *= R2 / d2
    if (sizePx0 - grow < LACE_LOG_PX) return null
  }
  return null
}

/**
 * The view radius Bubbles shows for the fractal layer's Scale radius: the Julia families' radius runs from 0.006 at the default Scale
 * down to a third of that at 2.0 and out to the whole set's at 0.2, far more range than the tunnel needs, so it is taken to a power.
 */
export const BUBBLE_START_RADIUS = 0.006
export const BUBBLE_DEFAULT_VIEW = 0.85
export const BUBBLE_VIEW_POWER = 0.317
export const bubbleView = (scaleRadius: number): number => BUBBLE_DEFAULT_VIEW * Math.pow(scaleRadius / BUBBLE_START_RADIUS, BUBBLE_VIEW_POWER)
