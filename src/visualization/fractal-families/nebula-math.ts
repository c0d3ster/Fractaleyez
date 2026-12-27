/**
 * The math behind Nebula, on the CPU (the shader in shaders/nebula-fragment.glsl.ts runs the same steps per pixel; the Type thumbnail
 * and the tests use this copy).
 *
 * The picture is a 3D shape seen from a camera that circles it: a kaleidoscopic iterated function system, close to a Mandelbox. A point
 * is folded nine times (mirrored into the positive corner, shifted, turned by the shape's two angles, and pushed out of a sphere), and
 * the distance to the shape is read off what is left. A ray is marched from the camera through each pixel in a fixed number of steps,
 * and every step adds a little light: brightest where the ray grazes the shape, colored by how near the folds came to an axis and by
 * how far the ray has gone. With few steps the light never resolves into a surface, and what is left is soft colored cloud.
 *
 * The first fold mirrors x and z, so the shape looks the same from the opposite side: half a turn of the camera is the same picture,
 * which is what lets the loop wrap with no seam.
 */
import { clampedSteps } from './nebula-steps'

export const NEBULA_FOLDS = 9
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
export const CAMERA_SWING = 0.12
export const CAMERA_LENS = 1.15
/** A step never moves less or more than this, so every pixel covers a similar stretch of the ray. */
export const STEP_MIN = 0.004
export const STEP_MAX = 0.5
export const STEP_SHARE = 0.7
/** How fast the light falls off away from the shape and along the ray, and how the color turns with each. */
export const GLOW_NEAR = 30
export const GLOW_FAR = 0.25
export const COLOR_PER_FOLD = 5
export const COLOR_PER_DISTANCE = 1.7
/** How much of the gathered light becomes brightness. The bench shader used 6, which fills the screen with pale color; this keeps the
 * cloud's colors strong and leaves dark between its billows, for the Glow effect to add to and the mask blend to show through. */
export const EXPOSURE = 2.4
/** How much a beat adds to the exposure at full Glow. */
export const EXPOSURE_BEAT = 1.2

export { clampedSteps as nebulaSteps }

/** The distance to the shape from a point (negative inside), and how near the folds brought the point to the y axis. */
export const nebulaScene = (angleXY: number, angleYZ: number, x: number, y: number, z: number): { distance: number; nearAxis: number } => {
  const cosXY = Math.cos(angleXY)
  const sinXY = Math.sin(angleXY)
  const cosYZ = Math.cos(angleYZ)
  const sinYZ = Math.sin(angleYZ)
  let px = x
  let py = y
  let pz = z
  let scale = 1
  let nearAxis = 1e3
  for (let i = 0; i < NEBULA_FOLDS; i++) {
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
    nearAxis = Math.min(nearAxis, Math.hypot(px, pz))
  }
  return { distance: (Math.hypot(px, py, pz) - SHAPE_RADIUS) / scale, nearAxis }
}

export type NebulaPixel = {
  /** How bright the pixel is, 0 to 1, before the palette. */
  light: number
  /** Where on the palette the pixel's light sits on average, in turns of the color wheel. */
  hue: number
}

/**
 * One pixel. `x`, `y` are screen coordinates with the half height as 0.5 (the center is 0), `phase` the loop's progress in periods
 * (half a turn of the camera each), `distance` the camera's distance for the Scale, `steps` the ray steps.
 */
export const nebulaPixel = (angleXY: number, angleYZ: number, x: number, y: number, phase: number, distance: number, steps: number): NebulaPixel => {
  const yaw = Math.PI * phase
  const cosYaw = Math.cos(yaw)
  const sinYaw = Math.sin(yaw)
  const reach = distance * (1 - CAMERA_SWING * Math.cos(2 * Math.PI * phase))
  const length = Math.hypot(x, y, CAMERA_LENS)
  // The camera sits at (0, 0, -reach) looking at the center, then both it and the ray turn about the y axis.
  const rayX = (cosYaw * x - sinYaw * CAMERA_LENS) / length
  const rayY = y / length
  const rayZ = (sinYaw * x + cosYaw * CAMERA_LENS) / length
  const fromX = sinYaw * reach
  const fromZ = -cosYaw * reach
  let travelled = 0
  let surface = 0
  let total = 0
  let sumCos = 0
  let sumSin = 0
  for (let i = 0; i < steps; i++) {
    const { distance: d, nearAxis } = nebulaScene(angleXY, angleYZ, fromX + rayX * travelled, rayY * travelled, fromZ + rayZ * travelled)
    const near = Math.abs(d)
    travelled += Math.max(STEP_MIN, Math.min(STEP_MAX, near * STEP_SHARE))
    if (near < STEP_MIN) surface += 1
    const weight = Math.exp(-near * GLOW_NEAR - travelled * GLOW_FAR)
    const turn = nearAxis * COLOR_PER_FOLD + travelled * COLOR_PER_DISTANCE
    total += weight
    sumCos += weight * Math.cos(turn)
    sumSin += weight * Math.sin(turn)
  }
  const shade = 1 - surface / steps
  const light = Math.pow(1 - Math.exp((-total * shade * EXPOSURE) / steps), 1.5)
  return { light, hue: Math.atan2(sumSin, sumCos) / (2 * Math.PI) + 0.5 }
}
