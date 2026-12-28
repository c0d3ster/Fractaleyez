import { QUALITY_PROFILES } from '../../config/quality.config'
import { nebulaFragmentShader } from '../shaders/nebula-fragment.glsl'
import { complex } from './complex'
import type { FractalFamily } from './family'
import { fixedPointResult } from './koenigs'
import { CAMERA_DISTANCE, DISTANCE_FAR, frameExposure, frameMeasure, NEBULA_WIDE_RADIUS, nebulaDistance, nebulaPixel, nebulaSteps } from './nebula-math'

// The shape is the two angles each fold turns by, in radians: the real part turns x into y, the imaginary part y into z. The pad covers
// the angles where the folds keep the shape together as cloud.
const ANGLE_XY = { middle: 0.42, reach: 0.18 }
const ANGLE_YZ = { middle: 0.27, reach: 0.14 }

// The tour crosses the pad left to right in one slow wave, through the middle of both ranges at the slider's middle.
const TOUR_STOPS = 61
const TOUR = Array.from({ length: TOUR_STOPS }, (_, k) => {
  const x = k / (TOUR_STOPS - 1)
  return [ANGLE_XY.middle + ANGLE_XY.reach * (2 * x - 1), ANGLE_YZ.middle + ANGLE_YZ.reach * Math.sin(2 * Math.PI * x)] as const
})

// A small change of angle is a big change of shape, so the audio and the slow drift are scaled well down.
const ANGLE_OFFSET_SCALE = 0.15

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
// The multiplier only has to be a zoom the fractal layer leaves at its own pace (it equals the reference).
const PERIOD_MULTIPLIER = 4

// The thumbnail: the whole shape from the camera's farthest distance, at a point of its circle where the shape is off square. A count
// is how dim the cloud is there (the pickers draw a count c at brightness exp(-c / THUMB_COUNTS_PER_FALL), and step through the
// palette with it), so the billows show as bright shapes fading through the palette into the dark, and black (-1) where there is none.
const THUMB_STEPS = nebulaSteps(QUALITY_PROFILES.balanced.fractalIterations)
const THUMB_PHASE = 0.3
const THUMB_DISTANCE = DISTANCE_FAR * CAMERA_DISTANCE
const THUMB_COUNTS_PER_FALL = 6.25
const THUMB_MAX_COUNT = 16
const THUMB_DARK = 0.04
// The thumbnail's exposure, measured once per shape (every pixel of a thumbnail asks for the same one).
let thumbExposure: { re: number; im: number; value: number } | null = null
const exposureForThumb = (re: number, im: number): number => {
  if (thumbExposure?.re !== re || thumbExposure.im !== im) thumbExposure = { re, im, value: frameExposure(re, im, THUMB_PHASE, THUMB_DISTANCE) }
  return thumbExposure.value
}

/** Nebula: soft colored cloud around a folded 3D shape, seen from a camera that circles it. */
export const nebulaFamily: FractalFamily = {
  key: 'nebula',
  label: 'Nebula',
  pickerRow: 2,
  mathName: 'Ray-marched kaleidoscopic IFS, close to a Mandelbox',
  formula: 'fold, turn, sphere fold, nine times',
  description: 'Soft colored cloud around a folded 3D shape, lit along each ray. The camera drifts slowly round it and swings in and out.',
  tour: TOUR,
  // The right end of the tour, where the cloud gathers into rings around dark centers.
  famousShapes: [{ name: 'Cells', re: TOUR[TOUR_STOPS - 1]![0], im: TOUR[TOUR_STOPS - 1]![1], tourStop: TOUR_STOPS - 1 }],
  mapHint: 'Left to right and bottom to top are the two angles every fold turns by. Small moves reshape the whole cloud.',
  mapView: {
    reMin: ANGLE_XY.middle - 1.4 * ANGLE_XY.reach, reMax: ANGLE_XY.middle + 1.4 * ANGLE_XY.reach,
    imMin: ANGLE_YZ.middle - 1.4 * ANGLE_YZ.reach, imMax: ANGLE_YZ.middle + 1.4 * ANGLE_YZ.reach,
  },
  // The Scale radius at 0.2x; the shader turns it into the camera's distance.
  wholeSetRadius: NEBULA_WIDE_RADIUS,
  parameterScale: 1,
  shapeOffset: (_shape, offset) => ({ re: offset.re * ANGLE_OFFSET_SCALE, im: offset.im * ANGLE_OFFSET_SCALE }),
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
  // The pad: a plain wash across both angles (the cloud is too slow to draw per pad pixel).
  mapIterations: (c) => 4 + 10 * Math.max(0, Math.min(1, 0.5 + (c.re - ANGLE_XY.middle) / (2.8 * ANGLE_XY.reach))) + 6 * Math.max(0, Math.min(1, 0.5 + (c.im - ANGLE_YZ.middle) / (2.8 * ANGLE_YZ.reach))),
  glsl: { step: 'return z;', escaped: 'return true;', smooth: 'return n;' },
  fragmentShader: nebulaFragmentShader,
  // Every frame is exposed to the same average brightness, whatever the shape, the camera's place on its circle and the Scale, and
  // the loop is paced so the picture changes at an even rate.
  frameMeasure: (c, phase, scaleRadius) => {
    const { exposure, change } = frameMeasure(c.re, c.im, phase, nebulaDistance(scaleRadius))
    return { exposure, pace: Math.max(PACE_MIN, Math.min(PACE_MAX, TYPICAL_CHANGE / Math.max(change, 1e-6))) }
  },
  // The thumbnail's x, y run about -1 to 1 over its height; the camera's screen has the half height as 0.5. It is drawn with the
  // camera's roll undone (the picture it had before the roll), turned a quarter turn from what the Type shows.
  thumbnailPixel: (x, y, _pixel, c) => {
    const { light } = nebulaPixel(c.re, c.im, -0.5 * y, 0.5 * x, THUMB_PHASE, THUMB_DISTANCE, THUMB_STEPS, exposureForThumb(c.re, c.im))
    return light < THUMB_DARK ? -1 : Math.min(THUMB_MAX_COUNT, -Math.log(light) * THUMB_COUNTS_PER_FALL)
  },
}
