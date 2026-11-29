import { koenigsPoint, type Complex, type FixedPointResult, type FractalFamily } from './fractal-families'

// Which way the set on screen "stands": the side its black area (or, with little black, its densest detail) is on, refined to the
// set's own mirror axis near that side, so a shape that is symmetric looks exactly upright and not tipped by how the frame crops it.
//
// The view is sampled on a polar grid around the zoom point (in the complex plane, before any turn), out to the frame's half height.
// On a polar grid, turning is just shifting the angle index, so the mirror test for every candidate axis costs a few multiplies and
// the result does not depend on the view's current turn (the earlier rectangular grid read a little differently at each turn).
export const AXIS_DIRECTIONS = 72
const AXIS_RINGS = [0.2, 0.36, 0.52, 0.68, 0.84, 1] as const
// Points escaping in the latest quarter of the frame count toward the set's side, ramping up to a full point (see frame-mass.ts).
const ESCAPE_RANK_FROM = 0.75
// The mirror axis is looked for within this far of the mass direction, and replaces it only when the frame is clearly symmetric
// about it (a mirror correlation of at least AXIS_MIN_SYMMETRY); otherwise the mass direction stands.
const AXIS_SEARCH = Math.PI / 3
const AXIS_MIN_SYMMETRY = 0.6

const orbit: [number, number] = [0, 0]
const counts = new Float32Array(AXIS_RINGS.length * AXIS_DIRECTIONS)
const sorted = new Float32Array(AXIS_RINGS.length * AXIS_DIRECTIONS)
const levels = new Float32Array(AXIS_RINGS.length * AXIS_DIRECTIONS)

export type FrameAxis = {
  /** Direction from the zoom point toward the set's side, in the complex plane (radians). */
  angle: number
  /** How one-sided the set is: the weighted mean position's length as a share of the samples' mean distance (0 to 1). */
  strength: number
  /** The mirror correlation about the chosen axis (-1 to 1), or null when the mass direction was kept. */
  symmetry: number | null
}

/**
 * Measures the set on screen around the zoom point out to `radius` (the frame's half height), with the escape count capped at
 * `maxIter`: the shader's own cap, so what counts as black here is what shows as black.
 */
export const frameAxis = (family: FractalFamily, c: Complex, fixed: FixedPointResult, radius: number, maxIter = 128): FrameAxis => {
  const rings = AXIS_RINGS.length
  let escaped = 0
  for (let r = 0; r < rings; r++) {
    const distance = AXIS_RINGS[r]! * radius
    for (let k = 0; k < AXIS_DIRECTIONS; k++) {
      const theta = (k / AXIS_DIRECTIONS) * Math.PI * 2
      const start = koenigsPoint(fixed, { re: Math.cos(theta) * distance, im: Math.sin(theta) * distance })
      orbit[0] = start.re
      orbit[1] = start.im
      let count = -1
      for (let n = 0; n < maxIter; n++) {
        family.step(orbit, c.re, c.im)
        if (family.escaped(orbit[0], orbit[1])) {
          count = n
          break
        }
      }
      counts[r * AXIS_DIRECTIONS + k] = count
      if (count >= 0) sorted[escaped++] = count
    }
  }
  const ranked = sorted.subarray(0, escaped).sort()
  const from = escaped > 0 ? ranked[Math.min(escaped - 1, Math.floor(escaped * ESCAPE_RANK_FROM))]! : maxIter
  const latest = escaped > 0 ? ranked[escaped - 1]! : maxIter
  const span = Math.max(1, latest - from)

  // The mass direction: each sample weighted by how much it counts as set, and by its ring's share of the area.
  let sumX = 0
  let sumY = 0
  let spread = 0
  for (let r = 0; r < rings; r++) {
    const ring = AXIS_RINGS[r]!
    for (let k = 0; k < AXIS_DIRECTIONS; k++) {
      const count = counts[r * AXIS_DIRECTIONS + k]!
      const weight = count < 0 ? 1 : Math.max(0, Math.min(1, (count - from) / span)) ** 2
      const theta = (k / AXIS_DIRECTIONS) * Math.PI * 2
      sumX += weight * ring * ring * Math.cos(theta)
      sumY += weight * ring * ring * Math.sin(theta)
      spread += ring * ring
      // The mirror test compares how deep the detail goes (black as the deepest), per ring with the ring's mean taken out.
      levels[r * AXIS_DIRECTIONS + k] = Math.log1p(count < 0 ? maxIter : count)
    }
  }
  const massAngle = Math.atan2(sumY, sumX)
  const strength = spread > 0 ? Math.hypot(sumX, sumY) / spread : 0
  for (let r = 0; r < rings; r++) {
    let mean = 0
    for (let k = 0; k < AXIS_DIRECTIONS; k++) mean += levels[r * AXIS_DIRECTIONS + k]!
    mean /= AXIS_DIRECTIONS
    for (let k = 0; k < AXIS_DIRECTIONS; k++) levels[r * AXIS_DIRECTIONS + k]! -= mean
  }

  // Mirror correlation about the axis through direction index t: each sample against its reflection across that axis.
  const symmetryAbout = (t: number): number => {
    let product = 0
    let energy = 0
    for (let r = 0; r < rings; r++) {
      const base = r * AXIS_DIRECTIONS
      for (let k = 0; k < AXIS_DIRECTIONS; k++) {
        const a = levels[base + k]!
        const b = levels[base + (((2 * t - k) % AXIS_DIRECTIONS) + AXIS_DIRECTIONS) % AXIS_DIRECTIONS]!
        product += a * b
        energy += a * a
      }
    }
    return energy > 0 ? product / energy : 0
  }
  const step = (Math.PI * 2) / AXIS_DIRECTIONS
  const centre = Math.round(massAngle / step)
  const reach = Math.round(AXIS_SEARCH / step)
  let best = centre
  let bestScore = -Infinity
  for (let t = centre - reach; t <= centre + reach; t++) {
    const score = symmetryAbout(t)
    if (score > bestScore) {
      bestScore = score
      best = t
    }
  }
  if (bestScore < AXIS_MIN_SYMMETRY) return { angle: massAngle, strength, symmetry: null }
  // Refine between grid directions with a parabola through the best score and its neighbours.
  const left = symmetryAbout(best - 1)
  const right = symmetryAbout(best + 1)
  const curve = left - 2 * bestScore + right
  const offset = curve < 0 ? Math.max(-0.5, Math.min(0.5, (left - right) / (2 * curve))) : 0
  return { angle: (best + offset) * step, strength, symmetry: bestScore }
}
