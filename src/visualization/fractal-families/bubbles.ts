import { bubblesFragmentShader } from '../shaders/bubbles-fragment.glsl'
import { BUBBLE_CELLS, bubblePixel, cellAt, zoomPerPeriod } from './bubbles-math'
import { complex, type Complex } from './complex'
import type { FractalFamily } from './family'
import { fixedPointResult } from './koenigs'

// The shape is (bubble size, cell row): the real part runs 0 (bubbles touching) to 1 (fattest), the imaginary part picks the cell
// shape by row (0 triangle, 1 square, 2 hex). Between rows the shader mixes the two cells, so the tour glides from one shape to the next.
const ROWS = BUBBLE_CELLS.length - 1

// The tour gives each cell shape a third: the lattice is lightest (bubbles touching) at the thirds' edges, where the shapes fade into
// each other, and heaviest (fattest bubbles) in the middle of each third, at 1/6, 1/2 and 5/6 of the slider. Dense stops keep a
// Switcheroo hop (a fixed number of stops) as small a move as on the other Types.
const STOPS_PER_SHAPE = 20
const FADE = 0.12 // the share of a third on each side of a boundary over which the row changes
const smooth = (t: number): number => t * t * (3 - 2 * t)
export const bubblesTourShape = (x: number): readonly [number, number] => {
  const third = Math.min(ROWS, Math.floor(x * (ROWS + 1)))
  const local = x * (ROWS + 1) - third
  const size = Math.sin(Math.PI * Math.max(0, Math.min(1, local)))
  // Near a boundary the row slides to the neighbor's, while the size is near 0 on both sides.
  let row = third
  if (local < FADE && third > 0) row = third - 0.5 + 0.5 * smooth(local / FADE)
  if (local > 1 - FADE && third < ROWS) row = third + 0.5 * smooth((local - (1 - FADE)) / FADE)
  return [size, row]
}
const STOP_COUNT = STOPS_PER_SHAPE * (ROWS + 1) + 1
const TOUR = Array.from({ length: STOP_COUNT }, (_, k) => bubblesTourShape(k / (STOP_COUNT - 1)))
const MIDDLE = (row: number): number => Math.round(((row + 0.5) / (ROWS + 1)) * (STOP_COUNT - 1))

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
  famousShapes: ['Triangle', 'Square', 'Hex'].map((name, row) => {
    const tourStop = MIDDLE(row)
    const [re, im] = TOUR[tourStop]!
    return { name, re, im, tourStop }
  }),
  mapHint: 'Each row is a cell shape: triangle, square and hex. Left to right the lattice goes from light (bubbles touching) to heavy.',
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
