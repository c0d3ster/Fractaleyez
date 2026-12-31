import { QUALITY_PROFILES } from '../../config/quality.config'
import { nebulaFragmentShader } from '../shaders/nebula-fragment.glsl'
import { complex } from './complex'
import type { FractalFamily } from './family'
import { fixedPointResult } from './koenigs'
import { CAMERA_DISTANCE, cameraAt, DISTANCE_FAR, DISTANCE_NEAR, frameExposure, frameMeasure, NEBULA_MAX_FOLDS, NEBULA_MIN_FOLDS, NEBULA_WIDE_RADIUS, nebulaDistance, nebulaPixel, nebulaShape, nebulaSteps, stepCamera } from './nebula-math'

// The shape is (across, folds) (nebulaShape): the real part, 0 to 1, runs the two angles every fold turns by along one wave, and the
// imaginary part is the fold count, 1 to 8. Few folds are a handful of marbles on black, the middle counts bubbles and cells, and the
// most are soft cloud. Fewer folds also cost less to draw.
//
// The tour gives each fold count a share of the Morph slider's 100, fewest at the bottom. One fold looks the same at every angle, so it
// only has the bottom 3. The other seven share the rest evenly (about 14 each), which puts the middle of 5 folds on the slider's
// middle. A share holds its whole count through its middle and, over the 2 stops either side of a boundary, the count glides to the
// neighbor's (the next fold applied partway). Within a share the angles run from the pad's left edge to its middle and back, so they
// never jump and every share has the middle angles in its middle. The tour stays out of the pad's right half, where most fold counts
// blur into a flat wash.
const SHARE = 100 / 7
const SHARE_EDGES = [0, 3, ...Array.from({ length: 7 }, (_, k) => (k + 1) * SHARE)]
const FOLD_GLIDE = 2
const smoothstep = (edge0: number, edge1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}
const tourShape = (slider: number): readonly [number, number] => {
  const share = Math.min(SHARE_EDGES.length - 2, SHARE_EDGES.filter((edge) => edge <= slider).length - 1)
  const within = (slider - SHARE_EDGES[share]!) / (SHARE_EDGES[share + 1]! - SHARE_EDGES[share]!)
  const folds = NEBULA_MIN_FOLDS + SHARE_EDGES.slice(1, -1).reduce((sum, edge) => sum + smoothstep(edge - FOLD_GLIDE, edge + FOLD_GLIDE, slider), 0)
  return [0.5 * (1 - Math.abs(2 * within - 1)), folds]
}
const TOUR_STOPS = 101
const TOUR = Array.from({ length: TOUR_STOPS }, (_, slider) => tourShape(slider))
const named = (name: string, tourStop: number): { name: string; re: number; im: number; tourStop: number } => ({ name, re: TOUR[tourStop]![0], im: TOUR[tourStop]![1], tourStop })

// A small change of angle is a big change of shape, so the audio and the slow drift are scaled well down. They never move the fold
// count: that is a whole other picture.
const ACROSS_OFFSET_SCALE = 0.4

// The camera circles half a turn per loop period, and a loop is two periods, so one loop is one full circle. A zoom's loop takes 25 s
// at the default Speed with no music (the fractal layer's base loop speed), which is far too fast for a camera drifting round a cloud:
// this is how long the circle takes instead. The Speed slider and the music's speed multiplier shorten it as they do every Type's loop.
const ZOOM_LOOP_SECONDS = 25
const CIRCLE_SECONDS = 120
// The same turn of the camera changes the picture several times more at some points of its circle than at others, so the loop is paced
// by how fast the picture is changing (frameMeasure): slower where it changes fast, faster where it barely moves, so the shape is
// travelled evenly. This is the change the pace aims for (the typical one around the circle, so a circle still takes about
// CIRCLE_SECONDS), and how far the pace may go either way.
const TYPICAL_CHANGE = 16
const PACE_MIN = 0.4
const PACE_MAX = 2.5
const PLAIN_PACE_FOLDS = 3
// The multiplier only has to be a zoom the fractal layer leaves at its own pace (it equals the reference).
const PERIOD_MULTIPLIER = 4

// The thumbnail: the whole shape from the camera's farthest distance, at a point of its circle where the shape is off square. A count
// is how dim the cloud is there (the pickers draw a count c at brightness exp(-c / THUMB_COUNTS_PER_FALL), and step through the
// palette with it), so the billows show as bright shapes fading through the palette into the dark, and black (-1) where there is none.
const THUMB_STEPS = nebulaSteps(QUALITY_PROFILES.balanced.fractalIterations)
const THUMB_PHASE = 0.3
// From the far distance the marbles of a fold or two are specks, so the camera comes in to its nearest for 1 fold and is out at its
// farthest by 4.
const thumbDistance = (folds: number): number => CAMERA_DISTANCE * (DISTANCE_NEAR + (DISTANCE_FAR - DISTANCE_NEAR) * Math.max(0, Math.min(1, (folds - 1) / 3)))
const THUMB_COUNTS_PER_FALL = 6.25
const THUMB_MAX_COUNT = 16
const THUMB_DARK = 0.04
// The thumbnail's exposure, measured once per shape (every pixel of a thumbnail asks for the same one).
let thumbExposure: { re: number; im: number; value: number } | null = null
const exposureForThumb = (re: number, im: number): number => {
  if (thumbExposure?.re !== re || thumbExposure.im !== im) thumbExposure = { re, im, value: frameExposure(nebulaShape(re, im), THUMB_PHASE, thumbDistance(im)) }
  return thumbExposure.value
}

/** Nebula: soft colored cloud around a folded 3D shape, seen from a camera that circles it. */
export const nebulaFamily: FractalFamily = {
  key: 'nebula',
  label: 'Nebula',
  pickerRow: 2,
  mathName: 'Ray-marched kaleidoscopic IFS, close to a Mandelbox',
  formula: 'fold, turn, sphere fold, one to eight times',
  description: 'A folded 3D shape lit along each ray: marbles with a few folds, bubbles and cells with more, soft cloud with the most. The camera drifts slowly round it.',
  tour: TOUR,
  // In the middle of the shares of 2, 5 and 8 folds.
  famousShapes: [named('Marbles', 9), named('Cells', 50), named('Cloud', 93)],
  mapHint: 'Bottom to top is the fold count, 1 to 8: marbles, then bubbles and cells, then cloud. Left to right turns the two angles every fold uses. Fewer folds are lighter to draw.',
  mapView: { reMin: -0.05, reMax: 1.05, imMin: NEBULA_MIN_FOLDS - 0.5, imMax: NEBULA_MAX_FOLDS + 0.5 },
  // The Scale radius at 0.2x; the shader turns it into the camera's distance.
  wholeSetRadius: NEBULA_WIDE_RADIUS,
  parameterScale: 1,
  shapeOffset: (_shape, offset) => ({ re: offset.re * ACROSS_OFFSET_SCALE, im: 0 }),
  wholeSetCenter: complex(0),
  northAngle: 0,
  // Every view loops exactly (half a turn of the camera is the same picture), so no view needs the breathing zoom.
  seamSafeRadius: Number.POSITIVE_INFINITY,
  referenceMultiplier: PERIOD_MULTIPLIER,
  loopPace: ZOOM_LOOP_SECONDS / CIRCLE_SECONDS,
  diveSettlesWide: true,
  lockLayoutUnused: true,
  // There is no fixed point to dive into: the motion is the shader's own camera, at the pace loopPace sets.
  fixedPoint: () => fixedPointResult(complex(0), complex(PERIOD_MULTIPLIER), complex(0), complex(0)),
  // Not an escape-time set: nothing iterates on the CPU, and every point "escapes" at once, so the layout lock finds nothing to follow.
  step: () => undefined,
  escaped: () => true,
  parameterInSet: () => true,
  // The pad: a row per fold count, shaded across the angles (the shape is too slow to draw per pad pixel).
  mapIterations: (c) => 3 + 5 * Math.max(0, Math.min(1, c.re)) + 1.5 * Math.round(Math.max(NEBULA_MIN_FOLDS, Math.min(NEBULA_MAX_FOLDS, c.im))),
  glsl: { step: 'return z;', escaped: 'return true;', smooth: 'return n;' },
  fragmentShader: nebulaFragmentShader,
  // Every frame is exposed to the same average brightness, whatever the shape, the camera's place on its circle and the Scale, and
  // the loop is paced so the picture changes at an even rate.
  // The camera starts on its own path and the fractal layer steps it from there, steered by the Camera Position pad.
  camera: { start: () => cameraAt(0), step: stepCamera },
  frameMeasure: (c, phase, scaleRadius, camera, steer) => {
    const { exposure, change, coverage } = frameMeasure(nebulaShape(c.re, c.im), phase, nebulaDistance(scaleRadius), camera, steer)
    const pace = Math.max(PACE_MIN, Math.min(PACE_MAX, TYPICAL_CHANGE / Math.max(change, 1e-6)))
    // Three folds and fewer (marbles on a mostly black frame) are paced plainly: the camera turns at one steady rate. Smooth marbles
    // change the picture so little that an even rate of change would send the camera round at its fastest, and at 3 folds the
    // measure made the travel less even, not more. The measured pace comes in from 3 folds to 4.
    const measured = coverage * Math.max(0, Math.min(1, c.im - PLAIN_PACE_FOLDS))
    return { exposure, pace: 1 + (pace - 1) * measured }
  },
  // The thumbnail's x, y run about -1 to 1 over its height; the camera's screen has the half height as 0.5.
  thumbnailPixel: (x, y, _pixel, c) => {
    const { light } = nebulaPixel(nebulaShape(c.re, c.im), 0.5 * x, 0.5 * y, THUMB_PHASE, thumbDistance(c.im), THUMB_STEPS, exposureForThumb(c.re, c.im))
    return light < THUMB_DARK ? -1 : Math.min(THUMB_MAX_COUNT, -Math.log(light) * THUMB_COUNTS_PER_FALL)
  },
}
