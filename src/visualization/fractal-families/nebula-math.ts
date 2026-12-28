/**
 * The math behind Nebula, on the CPU (the shader in shaders/nebula-fragment.glsl.ts runs the same steps per pixel; the Type thumbnail
 * and the tests use this copy).
 *
 * The picture is a 3D shape seen from a camera that circles it: a kaleidoscopic iterated function system, close to a Mandelbox. A point
 * is folded up to eight times (mirrored into the positive corner, shifted, turned by the shape's two angles, and pushed out of a sphere), and
 * the distance to the shape is read off what is left. A ray is marched from the camera through each pixel in a fixed number of steps,
 * and every step adds a little light: brightest where the ray grazes the shape, colored by how near the folds came to an axis and by
 * how far the ray has gone. With few steps the light never resolves into a surface, and what is left is soft colored cloud.
 *
 * The first fold mirrors x and z, so the shape looks the same from the opposite side: half a turn of the camera is the same picture,
 * which is what lets the loop wrap with no seam.
 */
import { BUBBLE_START_RADIUS } from './bubbles-math'
import { clampedSteps, NEBULA_STEPS } from './nebula-steps'

/** The fold count runs from 1 (a few plain spheres) to 8 (soft cloud). The Tour's middle is NEBULA_DEFAULT_FOLDS. */
export const NEBULA_MIN_FOLDS = 1
export const NEBULA_MAX_FOLDS = 8
export const NEBULA_DEFAULT_FOLDS = 5
/** The two angles' ranges (radians): where the folds keep the shape together. */
export const ANGLE_XY = { middle: 0.42, reach: 0.18 }
export const ANGLE_YZ = { middle: 0.27, reach: 0.14 }
/** The corner each fold mirrors into, and the nudge after the sphere fold that keeps the shape from being symmetric in every axis. */
export const FOLD_SHIFT: readonly [number, number, number] = [0.62, 0.48, 0.71]
export const FOLD_NUDGE: readonly [number, number, number] = [0.1, -0.06, 0.04]
/** The sphere fold: a point inside the sphere is pushed out, by at least 1 and at most FOLD_MAX. */
export const FOLD_SPHERE = 1.25
export const FOLD_MAX = 2.3
export const FOLD_GROW = 1.06
export const SHAPE_RADIUS = 0.9
/** The camera: its distance from the center at the default Scale, how far it swings in and out over a loop period, and its lens. */
export const CAMERA_DISTANCE = 4.2
/** The Scale radius at its widest (0.2x): the family's wholeSetRadius. */
export const NEBULA_WIDE_RADIUS = 0.5
export const CAMERA_SWING = 0.12
export const CAMERA_LENS = 1.15
/** A step never moves less or more than this, so every pixel covers a similar stretch of the ray. */
export const STEP_MIN = 0.004
export const STEP_MAX = 0.5
export const STEP_SHARE = 0.7
/**
 * How fast the surface shade falls off away from the shape. Each step this close to the shape darkens the pixel a little, which is
 * what draws the cloud's rings and dark centers. It is a smooth falloff on purpose: counting the steps inside a hard distance (as the
 * bench shader does, within STEP_MIN) makes a pixel jump whenever the camera moves a hair, since the count changes by whole steps on
 * a surface with endless fine detail, and the whole picture boils in motion.
 */
export const SURFACE_FALLOFF = 250
/** How fast the light falls off away from the shape and along the ray, and how the color turns with each. */
export const GLOW_NEAR = 30
export const GLOW_FAR = 0.25
export const COLOR_PER_FOLD = 5
export const COLOR_PER_DISTANCE = 1.7
/** The camera's height above the shape's middle, as an angle (radians): 0 looks at it level, which mirrors every frame left to right (the camera is rolled a
 * quarter turn; unrolled, the mirror would be top to bottom). */
export const CAMERA_PITCH = 0
/**
 * The average brightness every frame is exposed to. The light a frame gathers changes a lot with the shape (thin shapes, at small turns,
 * gather less than half the light of full ones), with where the camera is on its circle and with its distance, so no one exposure
 * suits them all: the bench shader's 6 fills the screen with pale color at the full shapes, and a value low enough for those leaves
 * the thin ones murky. So the exposure is measured for each frame (frameExposure) and the shader is told it.
 */
export const EXPOSURE_TARGET = 0.62
/** The exposure is never outside these, so an empty view is not blown up into noise and a solid one keeps some shading. */
export const EXPOSURE_MIN = 1.2
export const EXPOSURE_MAX = 32
/** The limit for 3 folds and fewer, whose marbles leave most of the screen black: more exposure than this to make up for the black
 * only flattens their shading. It rises to EXPOSURE_MAX by 4 folds. */
export const EXPOSURE_MAX_MARBLES = 14
export const exposureLimit = (folds: number): number => EXPOSURE_MAX_MARBLES + (EXPOSURE_MAX - EXPOSURE_MAX_MARBLES) * Math.max(0, Math.min(1, folds - 3))
/** How much a beat adds to the exposure at full Glow, as a share of it. */
export const EXPOSURE_BEAT = 0.5
/** The rays a frame is measured on (its exposure, and how fast it is changing): a grid across the screen, marched on the CPU with the
 * Balanced tier's steps. Fewer rays (45) paced the cloud evenly but not the bubbles of 3 to 5 folds, whose big shapes fall between them. */
export const EXPOSURE_GRID: readonly [number, number] = [16, 9]
export const EXPOSURE_STEPS = NEBULA_STEPS
/** The screen the measure assumes (wider screens see a little more of the sides). */
const EXPOSURE_ASPECT = 16 / 9

/**
 * The camera's distance for a Scale radius, against CAMERA_DISTANCE: 1 at the default Scale, DISTANCE_FAR at the widest (0.2x) and
 * never nearer than DISTANCE_NEAR. The range is narrow on purpose. Nearer, the camera swings inside the shape and the screen goes
 * black; farther, the rays' steps and the fall of light along them run out before the shape, and it fades to nothing.
 */
export const DISTANCE_NEAR = 0.85
export const DISTANCE_FAR = 1.5
export const DISTANCE_POWER = Math.log(DISTANCE_FAR) / Math.log(NEBULA_WIDE_RADIUS / BUBBLE_START_RADIUS)
export const nebulaDistance = (scaleRadius: number): number =>
  CAMERA_DISTANCE * Math.max(DISTANCE_NEAR, Math.min(DISTANCE_FAR, Math.pow(scaleRadius / BUBBLE_START_RADIUS, DISTANCE_POWER)))

export { clampedSteps as nebulaSteps }

/** A shape: the two angles each fold turns by (radians), and how many folds, 1 to NEBULA_MAX_FOLDS, whole or between two counts. */
export type NebulaShape = { angleXY: number; angleYZ: number; folds: number }

/**
 * The shape for a point of the Shape pad. `across` (0 to 1) runs the two angles along one wave through the range where the folds keep
 * the shape together: the first angle steadily, the second up and down once. `folds` is the fold count.
 */
export const nebulaShape = (across: number, folds: number): NebulaShape => ({
  angleXY: ANGLE_XY.middle + ANGLE_XY.reach * (2 * across - 1),
  angleYZ: ANGLE_YZ.middle + ANGLE_YZ.reach * Math.sin(2 * Math.PI * across),
  folds: Math.max(NEBULA_MIN_FOLDS, Math.min(NEBULA_MAX_FOLDS, folds)),
})

// The two fold turns as their cosines and sines and the fold count split into its whole folds and the share of the next one, worked
// out once for a whole ray (or a whole frame's rays).
type Turns = { cosXY: number; sinXY: number; cosYZ: number; sinYZ: number; whole: number; part: number }
const turnsFor = ({ angleXY, angleYZ, folds }: NebulaShape): Turns => {
  const count = Math.max(NEBULA_MIN_FOLDS, Math.min(NEBULA_MAX_FOLDS, folds))
  return { cosXY: Math.cos(angleXY), sinXY: Math.sin(angleXY), cosYZ: Math.cos(angleYZ), sinYZ: Math.sin(angleYZ), whole: Math.floor(count), part: count - Math.floor(count) }
}

// The scene's two results for the last point asked, kept here so that marching a ray makes no objects (the exposure measure runs on
// the main thread every few frames).
let lastDistance = 0
let lastNearAxis = 0
const marchScene = (turns: Turns, x: number, y: number, z: number): void => {
  const { cosXY, sinXY, cosYZ, sinYZ, whole, part } = turns
  let px = x
  let py = y
  let pz = z
  let scale = 1
  let nearAxis = 1e3
  // Between two fold counts the next fold is applied partway: the point, the scale and the color's distance each go that share of the
  // way from before the fold to after it. So the shape moves from one count to the next without a jump, and a whole count costs
  // nothing extra.
  const passes = part > 0 ? whole + 1 : whole
  for (let i = 0; i < passes; i++) {
    const beforeX = px
    const beforeY = py
    const beforeZ = pz
    const beforeScale = scale
    const beforeNear = nearAxis
    px = Math.abs(px) - FOLD_SHIFT[0]
    py = Math.abs(py) - FOLD_SHIFT[1]
    pz = Math.abs(pz) - FOLD_SHIFT[2]
    const tx = cosXY * px - sinXY * py
    const ty = sinXY * px + cosXY * py
    const uy = cosYZ * ty - sinYZ * pz
    const uz = sinYZ * ty + cosYZ * pz
    const fold = Math.max(1, Math.min(FOLD_MAX, FOLD_SPHERE / (tx * tx + uy * uy + uz * uz))) * FOLD_GROW
    px = tx * fold + FOLD_NUDGE[0]
    py = uy * fold + FOLD_NUDGE[1]
    pz = uz * fold + FOLD_NUDGE[2]
    scale *= fold
    nearAxis = Math.min(nearAxis, Math.sqrt(px * px + pz * pz))
    if (i === whole) {
      px = beforeX + (px - beforeX) * part
      py = beforeY + (py - beforeY) * part
      pz = beforeZ + (pz - beforeZ) * part
      scale = beforeScale + (scale - beforeScale) * part
      nearAxis = beforeNear + (nearAxis - beforeNear) * part
    }
  }
  lastDistance = (Math.sqrt(px * px + py * py + pz * pz) - SHAPE_RADIUS) / scale
  lastNearAxis = nearAxis
}

/** The distance to the shape from a point (negative inside), and how near the folds brought the point to the y axis. */
export const nebulaScene = (shape: NebulaShape, x: number, y: number, z: number): { distance: number; nearAxis: number } => {
  marchScene(turnsFor(shape), x, y, z)
  return { distance: lastDistance, nearAxis: lastNearAxis }
}

export type NebulaPixel = {
  /** How bright the pixel is, 0 to 1, before the palette. */
  light: number
  /** Where on the palette the pixel's light sits on average, in turns of the color wheel. */
  hue: number
  /** The light the ray gathered per step, before the exposure. */
  gathered: number
}

/**
 * One pixel. `x`, `y` are screen coordinates with the half height as 0.5 (the center is 0), `phase` the loop's progress in periods
 * (half a turn of the camera each), `distance` the camera's distance for the Scale, `steps` the ray steps, `exposure` the frame's
 * (frameExposure).
 */
export const nebulaPixel = (shape: NebulaShape, x: number, y: number, phase: number, distance: number, steps: number, exposure = 1): NebulaPixel => {
  const gathered = marchRay(turnsFor(shape), x, y, phase, distance, steps)
  return { light: Math.pow(1 - Math.exp(-gathered * exposure), 1.5), hue: lastHue, gathered }
}

// The light a ray gathers per step, before the exposure. Leaves the ray's average palette position in lastHue.
let lastHue = 0
const marchRay = (turns: Turns, screenX: number, screenY: number, phase: number, distance: number, steps: number): number => {
  // The camera is rolled a quarter turn, which puts the level camera's mirror line down the middle of the screen.
  const x = screenY
  const y = -screenX
  const yaw = Math.PI * phase
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  const reach = distance * (1 - CAMERA_SWING * Math.cos(2 * Math.PI * phase))
  const length = Math.hypot(x, y, CAMERA_LENS)
  // The camera sits at (0, 0, -reach) looking at the center. It is lifted by the pitch (still looking at the center), then both it and
  // the ray turn about the y axis.
  const cosPitch = Math.cos(CAMERA_PITCH)
  const sinPitch = Math.sin(CAMERA_PITCH)
  const tiltedY = cosPitch * y - sinPitch * CAMERA_LENS
  const tiltedZ = sinPitch * y + cosPitch * CAMERA_LENS
  const rayX = (cosYaw * x - sinYaw * tiltedZ) / length
  const rayY = tiltedY / length
  const rayZ = (sinYaw * x + cosYaw * tiltedZ) / length
  const fromX = sinYaw * reach * cosPitch
  const fromY = reach * sinPitch
  const fromZ = -cosYaw * reach * cosPitch
  let travelled = 0
  let surface = 0
  let total = 0
  let sumCos = 0
  let sumSin = 0
  for (let i = 0; i < steps; i++) {
    marchScene(turns, fromX + rayX * travelled, fromY + rayY * travelled, fromZ + rayZ * travelled)
    const near = Math.abs(lastDistance)
    travelled += Math.max(STEP_MIN, Math.min(STEP_MAX, near * STEP_SHARE))
    surface += Math.exp(-near * SURFACE_FALLOFF)
    const weight = Math.exp(-near * GLOW_NEAR - travelled * GLOW_FAR)
    const turn = lastNearAxis * COLOR_PER_FOLD + travelled * COLOR_PER_DISTANCE
    total += weight
    sumCos += weight * Math.cos(turn)
    sumSin += weight * Math.sin(turn)
  }
  lastHue = Math.atan2(sumSin, sumCos) / (2 * Math.PI) + 0.5
  return (total * (1 - surface / steps)) / steps
}

/** How far along the loop (in periods) the second set of rays is marched, to see how fast the picture is changing. */
export const TRAVEL_STEP = 0.002

// The light each ray of the measuring grid gathers at a point of the loop.
const gatherGrid = (turns: Turns, phase: number, distance: number): number[] => {
  const [columns, rows] = EXPOSURE_GRID
  const gathered: number[] = []
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) gathered.push(marchRay(turns, ((i + 0.5) / columns - 0.5) * EXPOSURE_ASPECT, 0.5 - (j + 0.5) / rows, phase, distance, EXPOSURE_STEPS))
  }
  return gathered
}
const exposed = (light: number, exposure: number): number => Math.pow(1 - Math.exp(-light * exposure), 1.5)

// The exposure that makes the average brightness of the grid EXPOSURE_TARGET. Brightness only rises with exposure, so halving the
// range finds it.
const exposureFor = (gathered: readonly number[], limit: number): number => {
  const brightness = (exposure: number): number => gathered.reduce((sum, light) => sum + exposed(light, exposure), 0) / gathered.length
  let low = EXPOSURE_MIN
  let high = limit
  for (let k = 0; k < 14; k++) {
    const middle = 0.5 * (low + high)
    if (brightness(middle) < EXPOSURE_TARGET) low = middle
    else high = middle
  }
  return 0.5 * (low + high)
}

/**
 * The exposure for a frame: the one that makes the average brightness of a grid of rays across the screen EXPOSURE_TARGET. It moves
 * smoothly with the shape, the loop's phase and the Scale, since the rays do.
 */
export const frameExposure = (shape: NebulaShape, phase: number, distance: number): number =>
  exposureFor(gatherGrid(turnsFor(shape), phase, distance), exposureLimit(shape.folds))

/**
 * What the fractal layer asks of a frame: its exposure, and how fast the picture is changing there, as the average change of
 * brightness per pixel per loop period (the grid marched again a little further along the loop). The same turn of the camera moves the
 * picture several times more at some points of its circle than at others (where it passes close to the shape, most of all), so the
 * layer paces the loop by this to travel the shape evenly.
 */
export const frameMeasure = (shape: NebulaShape, phase: number, distance: number): { exposure: number; change: number; coverage: number } => {
  const turns = turnsFor(shape)
  const here = gatherGrid(turns, phase, distance)
  const ahead = gatherGrid(turns, phase + TRAVEL_STEP, distance)
  const exposure = exposureFor(here, exposureLimit(shape.folds))
  const change = here.reduce((sum, light, k) => sum + Math.abs(exposed(ahead[k]!, exposure) - exposed(light, exposure)), 0) / here.length / TRAVEL_STEP
  // How much of the target brightness the frame reaches, 0 to 1: under 1 only where the shape leaves most of the screen black (the
  // few-fold marbles), where the exposure is at its limit and the measure of change says little.
  const coverage = Math.min(1, here.reduce((sum, light) => sum + exposed(light, exposure), 0) / here.length / EXPOSURE_TARGET)
  return { exposure, change, coverage }
}
