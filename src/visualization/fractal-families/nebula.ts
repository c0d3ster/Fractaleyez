import { QUALITY_PROFILES } from '../../config/quality.config'
import { nebulaFragmentShader } from '../shaders/nebula-fragment.glsl'
import { complex } from './complex'
import type { FractalFamily } from './family'
import { fixedPointResult } from './koenigs'
import { CAMERA_DISTANCE, frameExposure, NEBULA_WIDE_RADIUS, nebulaDistance, nebulaPixel, nebulaSteps } from './nebula-math'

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

// The camera circles half a turn per loop period. This multiplier per period, against the reference below, halves the loop's pace, so
// a full circle takes about 50 s at the default Speed.
const PERIOD_MULTIPLIER = 16
const REFERENCE_MULTIPLIER = 4

// The thumbnail's counts: a few steps through the palette for the hue, and black (-1) where the cloud is too thin to see.
const THUMB_STEPS = nebulaSteps(QUALITY_PROFILES.balanced.fractalIterations)
const THUMB_HUE = 5
const THUMB_DARK = 0.06
// The thumbnail's exposure, measured once per shape (every pixel of a thumbnail asks for the same one).
let thumbExposure: { re: number; im: number; value: number } | null = null
const exposureForThumb = (re: number, im: number): number => {
  if (thumbExposure?.re !== re || thumbExposure.im !== im) thumbExposure = { re, im, value: frameExposure(re, im, 0, CAMERA_DISTANCE) }
  return thumbExposure.value
}

/** Nebula: soft colored cloud around a folded 3D shape, seen from a camera that circles it. */
export const nebulaFamily: FractalFamily = {
  key: 'nebula',
  label: 'Nebula',
  pickerRow: 2,
  mathName: 'Ray-marched kaleidoscopic IFS, close to a Mandelbox',
  formula: 'fold, turn, sphere fold, nine times',
  description: 'Soft colored cloud around a folded 3D shape, lit along each ray. The camera circles it and swings in and out.',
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
  referenceMultiplier: REFERENCE_MULTIPLIER,
  diveSettlesWide: true,
  lockLayoutUnused: true,
  // There is no fixed point to dive into: the motion is the shader's own camera. The multiplier only sets the loop's pace.
  fixedPoint: () => fixedPointResult(complex(0), complex(PERIOD_MULTIPLIER), complex(0), complex(0)),
  // Not an escape-time set: nothing iterates on the CPU, and every point "escapes" at once, so the layout lock finds nothing to follow.
  step: () => undefined,
  escaped: () => true,
  parameterInSet: () => true,
  // The pad: a plain wash across both angles (the cloud is too slow to draw per pad pixel).
  mapIterations: (c) => 4 + 10 * Math.max(0, Math.min(1, 0.5 + (c.re - ANGLE_XY.middle) / (2.8 * ANGLE_XY.reach))) + 6 * Math.max(0, Math.min(1, 0.5 + (c.im - ANGLE_YZ.middle) / (2.8 * ANGLE_YZ.reach))),
  glsl: { step: 'return z;', escaped: 'return true;', smooth: 'return n;' },
  fragmentShader: nebulaFragmentShader,
  // Every frame is exposed to the same average brightness, whatever the shape, the camera's place on its circle and the Scale.
  frameExposure: (c, phase, scaleRadius) => frameExposure(c.re, c.im, phase, nebulaDistance(scaleRadius)),
  // The thumbnail's x, y run about -1 to 1 over its height; the camera's screen has the half height as 0.5.
  thumbnailPixel: (x, y, _pixel, c) => {
    const { light, hue } = nebulaPixel(c.re, c.im, 0.5 * x, 0.5 * y, 0, CAMERA_DISTANCE, THUMB_STEPS, exposureForThumb(c.re, c.im))
    return light < THUMB_DARK ? -1 : THUMB_HUE * hue
  },
}
