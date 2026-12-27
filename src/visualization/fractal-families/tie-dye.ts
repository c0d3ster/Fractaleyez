import { tieDyeFragmentShader } from '../shaders/tie-dye-fragment.glsl'
import { complex } from './complex'
import type { FractalFamily } from './family'
import { fixedPointResult } from './koenigs'
import { rowTour } from './row-tour'
import { dyeShare, patternAt, TIE_DYE_PATTERNS, TIE_DYE_ZOOM, tieDyePixel, triangle } from './tie-dye-math'

// The shape is (how tight the ties were, pattern row): the real part runs 0 (loose: wide soft bands, even color) to 1 (tight: sharp
// jagged pleats, strong light and dark), the imaginary part picks the pattern by row (0 bullseye, 1 sunburst, 2 spiral, 3 mandala,
// 4 crumple). Between rows the shader mixes the two patterns, so the tour glides from one to the next where both are at their softest.
const ROWS = TIE_DYE_PATTERNS.length - 1
// Each pattern has a fifth of the Tour slider (20 of its 100). Over the last 4 on each end it fades into its neighbor.
const TOUR_FADE = 0.2
const { tour: TOUR, middle: MIDDLE } = rowTour(ROWS, TOUR_FADE)

// The audio and the slow drift only nudge the tightness, never the row: a row change is a whole other picture.
const TIGHT_OFFSET_SCALE = 0.5

// The thumbnail's counts: a few steps through the palette along the bands, darker (a higher count) where the dye is deeper, and
// black (-1) on the folds the dye never reached.
const THUMB_TIGHT = 0.85
const THUMB_BAND = 3
const THUMB_DEPTH = 3
const THUMB_BLACK = 0.5

/** Tie Dye: a pleated, dyed cloth in rings, wedges, spirals, stars or blotches, zooming endlessly into its center. */
export const tieDyeFamily: FractalFamily = {
  key: 'tieDye',
  label: 'Tie Dye',
  pickerRow: 2,
  mathName: 'Self-similar bands in log-polar coordinates',
  formula: 'pleated bands over wrapped noise',
  description: 'A tie dyed cloth: rings, a sunburst, spiral arms, a mandala star or crumpled blotches, with jagged pleats, black folds the dye never reached and deep pools where it sat.',
  tour: TOUR,
  famousShapes: ['Bullseye', 'Sunburst', 'Spiral', 'Mandala', 'Crumple'].map((name, row) => {
    const tourStop = MIDDLE(row)
    const [re, im] = TOUR[tourStop]!
    return { name, re, im, tourStop }
  }),
  mapHint: 'Each row is a pattern: bullseye, sunburst, spiral, mandala and crumple. Left to right the ties go from loose (soft bands) to tight (jagged pleats).',
  mapView: { reMin: -0.05, reMax: 1.05, imMin: -0.5, imMax: ROWS + 0.5 },
  // The Scale radius at 0.2x; the shader takes it to a power, like Bubbles.
  wholeSetRadius: 0.5,
  parameterScale: 1,
  shapeOffset: (_shape, offset) => ({ re: offset.re * TIGHT_OFFSET_SCALE, im: 0 }),
  wholeSetCenter: complex(0),
  northAngle: 0,
  // Every view loops exactly (each piece of the picture repeats once per period), so no view needs the breathing zoom.
  seamSafeRadius: Number.POSITIVE_INFINITY,
  referenceMultiplier: 4,
  diveSettlesWide: true,
  lockLayoutUnused: true,
  // There is no fixed point to dive into: the zoom is the shader's own, around the center, by TIE_DYE_ZOOM per period with no turn.
  fixedPoint: () => fixedPointResult(complex(0), complex(TIE_DYE_ZOOM), complex(0), complex(0)),
  // Not an escape-time set: nothing iterates on the CPU, and every point "escapes" at once, so the layout lock finds nothing to follow.
  step: () => undefined,
  escaped: () => true,
  parameterInSet: () => true,
  // The pad: each row shaded by tightness in its own colors.
  mapIterations: (c) => 2 + 10 * Math.max(0, Math.min(1, c.re)) + 6 * Math.round(Math.max(0, Math.min(ROWS, c.im))),
  glsl: { step: 'return z;', escaped: 'return true;', smooth: 'return n;' },
  fragmentShader: tieDyeFragmentShader,
  thumbnailPixel: (x, y, pixel, c) => {
    const { position, depth } = tieDyePixel(patternAt(c.im), THUMB_TIGHT, x, y, pixel, 0)
    if (dyeShare(depth) < THUMB_BLACK) return -1
    return THUMB_BAND * triangle(position) + THUMB_DEPTH * Math.max(0, depth * 2 - 1)
  },
}
