import { tieDyeFragmentShader } from '../shaders/tie-dye-fragment.glsl'
import { complex } from './complex'
import type { FractalFamily } from './family'
import { fixedPointResult } from './koenigs'
import { rowTour } from './row-tour'
import { dyeShare, patternAt, TIE_DYE_PATTERNS, TIE_DYE_ZOOM, tieDyePixel, triangle } from './tie-dye-math'

// The shape is (look, pattern row). The real part runs -1 to 1 (tieDyeLook): 0 is soft with no black, left of it the pleats sharpen and
// the cloth stays fully dyed, right of it the black comes in and then the pleats sharpen. The imaginary part picks the pattern by row
// (0 bullseye, 1 sunburst, 2 spiral, 3 mandala, 4 crumple). Between rows the shader mixes the two patterns.
const ROWS = TIE_DYE_PATTERNS.length - 1
// Each pattern has a fifth of the Morph slider (20 of its 100). Over the last 4 on each end it fades into its neighbor.
const TOUR_FADE = 0.2
// Across a pattern's share: soft with no black at both ends (where it fades into its neighbors, so no black shows while two patterns
// mix) and in the middle (its named shape, and the tour's default for Spiral). Between the fade and the middle it swings out to jagged
// with no black on the left and to black on the right, where it passes soft with black on the way out to jagged with black and back.
const lookAcross = (local: number): number => {
  const span = 0.5 - TOUR_FADE
  if (local <= TOUR_FADE || local >= 1 - TOUR_FADE) return 0
  const swing = local < 0.5 ? -Math.sin((Math.PI * (local - TOUR_FADE)) / span) : Math.sin((Math.PI * (local - 0.5)) / span)
  // Rounded so the stops where the swing starts and ends are a plain 0 (not -0, or a rounding error's worth of black).
  return Math.round(swing * 1e9) / 1e9 + 0
}
const { tour: TOUR, middle: MIDDLE } = rowTour(ROWS, TOUR_FADE, lookAcross)

// A pattern's four looks sit within 3 stops of its middle, so a full Switcheroo hop (2 stops at the default Speed) would flip between
// them on every beat. A quarter of it (half a stop at the default Speed, still growing with Speed) shifts the look a little instead.
const SWITCHEROO_HOP_SCALE = 0.25

// The audio and the slow drift only nudge the look, never the row: a row change is a whole other picture.
const LOOK_OFFSET_SCALE = 0.5

// The thumbnail's counts: a few steps through the palette along the bands, darker (a higher count) where the dye is deeper, and
// black (-1) on the folds the dye never reached. It is drawn jagged and with black, the look that reads best that small.
const THUMB_LOOK = { jagged: 0.85, black: 1 }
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
  description: 'A tie dyed cloth: rings, a sunburst, spiral arms, a mandala or crumpled blotches. Soft or jagged, evenly dyed or with black folds the dye never reached.',
  tour: TOUR,
  famousShapes: ['Bullseye', 'Sunburst', 'Spiral', 'Mandala', 'Crumple'].map((name, row) => {
    const tourStop = MIDDLE(row)
    const [re, im] = TOUR[tourStop]!
    return { name, re, im, tourStop }
  }),
  mapHint: 'Each row is a pattern: bullseye, sunburst, spiral, mandala and crumple. The middle is soft with no black. Left sharpens the pleats and stays fully dyed. Right brings in the black, then sharpens the pleats.',
  mapView: { reMin: -1.05, reMax: 1.05, imMin: -0.5, imMax: ROWS + 0.5 },
  // The Scale radius at 0.2x; the shader takes it to a power, like Bubbles.
  wholeSetRadius: 0.5,
  parameterScale: 1,
  switcherooHopScale: SWITCHEROO_HOP_SCALE,
  shapeOffset: (_shape, offset) => ({ re: offset.re * LOOK_OFFSET_SCALE, im: 0 }),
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
  // The pad: each row in its own colors, shaded from the jagged dyed side across to the black side.
  mapIterations: (c) => 2 + 5 * Math.max(0, Math.min(2, c.re + 1)) + 6 * Math.round(Math.max(0, Math.min(ROWS, c.im))),
  glsl: { step: 'return z;', escaped: 'return true;', smooth: 'return n;' },
  fragmentShader: tieDyeFragmentShader,
  thumbnailPixel: (x, y, pixel, c) => {
    const { position, depth } = tieDyePixel(patternAt(c.im), THUMB_LOOK, x, y, pixel, 0)
    if (dyeShare(depth) < THUMB_BLACK) return -1
    return THUMB_BAND * triangle(position) + THUMB_DEPTH * Math.max(0, depth * 2 - 1)
  },
}
