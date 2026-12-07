import { bubblesFragmentShader } from '../shaders/bubbles-fragment.glsl'
import { BUBBLE_CELLS, bubblePixel, cellAt, zoomPerPeriod } from './bubbles-math'
import { complex, type Complex } from './complex'
import type { FractalFamily } from './family'
import { fixedPointResult } from './koenigs'

// The shape is (bubble size, cell row): the real part runs 0 (bubbles touching) to 1 (fattest), the imaginary part picks the cell
// shape by row (0 triangle, 1 square, 2 hex). Between rows the shader mixes the two cells, so the tour glides from one shape to the next.
const ROWS = BUBBLE_CELLS.length - 1

// Triangle from fat to touching, square from touching to fat (its middle stop is pi/8, the look the Type was built around), then hex from
// fat to touching. The default Tour (50%) is the middle stop.
const SIZES = [1, 0.75, 0.5, 0.25, 0]
const TOUR: readonly (readonly [number, number])[] = [
  ...SIZES.map((size) => [size, 0] as const),
  ...[0, 0.3125, 0.625, 0.8125, 1].map((size) => [size, 1] as const),
  ...SIZES.map((size) => [size, 2] as const),
]

// The audio and the slow drift only nudge the bubble size, never the row: a row change is a whole other picture.
const SIZE_OFFSET_SCALE = 0.5

/** Bubbles: rings of bubbles around a black hole, zooming endlessly out of it. */
export const bubblesFamily: FractalFamily = {
  key: 'bubbles',
  label: 'Bubbles',
  mathName: 'Reflection group',
  formula: 'mirrors and a circle',
  description: 'Rings of bubbles streaming out of a black hole, with triangle, square and hex cells.',
  tour: TOUR,
  famousShapes: [
    { name: 'Triangle', re: 0.5, im: 0, tourStop: 2 },
    { name: 'Square', re: 0.625, im: 1, tourStop: 7 },
    { name: 'Hex', re: 0.5, im: 2, tourStop: 12 },
  ],
  mapHint: 'Each row is a cell shape: triangle, square and hex. Left to right the bubbles grow from touching to fat.',
  mapView: { reMin: -0.05, reMax: 1.05, imMin: -0.5, imMax: ROWS + 0.5 },
  // The Scale radius at 0.2x; the shader takes it to a power (bubbleView), so this sets how wide the zoomed-out tunnel gets.
  wholeSetRadius: 0.5,
  parameterScale: 1,
  shapeOffset: (_shape, offset) => ({ re: offset.re * SIZE_OFFSET_SCALE, im: 0 }),
  wholeSetCenter: complex(0),
  northAngle: 0,
  // Every view loops exactly (each period shifts the picture by a translation of its lattice), so no view needs the breathing zoom.
  seamSafeRadius: Number.POSITIVE_INFINITY,
  referenceMultiplier: 4,
  diveSettlesWide: true,
  // There is no fixed point to dive into: the zoom is the shader's own, around the center. The multiplier is the cell's zoom per period,
  // which sets the loop's pace (referenceMultiplier) like any other Type's.
  fixedPoint: (c: Complex) => fixedPointResult(complex(0), complex(zoomPerPeriod(cellAt(c.im))), complex(0), complex(0)),
  // Not an escape-time set: nothing iterates on the CPU, and every point "escapes" at once, so the layout lock finds nothing to follow.
  step: () => undefined,
  escaped: () => true,
  parameterInSet: () => true,
  // The pad: each row shaded by bubble size in its own colors.
  mapIterations: (c) => 2 + 10 * Math.max(0, Math.min(1, c.re)) + 6 * Math.round(Math.max(0, Math.min(ROWS, c.im))),
  glsl: { step: 'return z;', escaped: 'return true;', smooth: 'return n;' },
  fragmentShader: bubblesFragmentShader,
  thumbnailPixel: (x, y, c) => {
    const t = bubblePixel(cellAt(c.im), c.re, x * 1.4, y * 1.4, 1.4 / 30, 0)
    return t < 0 ? -1 : (t - Math.floor(t)) * 16
  },
}
