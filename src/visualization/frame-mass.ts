import { koenigsPoint, type Complex, type FixedPointResult, type FractalFamily } from './fractal-families'

// Lock Layout keeps the black area (and the set around it) at the bottom of what is actually on screen: a coarse grid over the visible frame
// (before the user's Rotation) is run through the map several times a second, and the view eases toward putting the frame's black
// area straight down. Measuring the frame itself, at the zoom depth being shown, is what keeps it down through the
// whole loop and tour: the black area's shape changes within each self-similarity period and from shape to shape, so
// a single measurement near the zoom point (below) left it tilted, wobbling and now and then upside down.
const FRAME_SAMPLES_X = 24
const FRAME_SAMPLES_Y = 15
const FRAME_MAX_ITER = 80
// A point that never escapes is part of the black area and counts fully. An escaping point counts for more the later it escapes
// compared with the rest of the frame: only the latest quarter count at all, ramping up to a full point for the frame's latest. Ranked within the frame
// rather than on a fixed scale, the set still has a side where it is only a thin line or a dust (Classic's Airplane and
// Dendrite, Rings' Lace), which a fixed scale weighed as nearly nothing, so the view did not follow it.
const ESCAPE_RANK_FROM = 0.75
const frameOrbit: [number, number] = [0, 0]
const escapes = new Int16Array(FRAME_SAMPLES_X * FRAME_SAMPLES_Y)
const sortedEscapes = new Int16Array(FRAME_SAMPLES_X * FRAME_SAMPLES_Y)

/**
 * The visible frame's black area (and the set around it): the direction from the center toward it, in the frame's own
 * coordinates (y up), and how one-sided it is, the length of the weighted mean position as a share of the samples' mean
 * distance from the center. The frame is a grid in screen units (y from -1 to 1, x scaled by the aspect), sampled the way
 * the shader samples it: turned by the angle, scaled to the zoom radius, through the inverse Koenigs coordinate.
 */
export const frameMass = (family: FractalFamily, c: Complex, fixed: FixedPointResult, angle: number, radius: number, aspect: number): { angle: number; strength: number } => {
  const cosA = Math.cos(angle)
  const sinA = Math.sin(angle)
  let escaped = 0
  for (let i = 0; i < FRAME_SAMPLES_X; i++) {
    const px = ((i + 0.5) / FRAME_SAMPLES_X * 2 - 1) * aspect
    for (let j = 0; j < FRAME_SAMPLES_Y; j++) {
      const py = (j + 0.5) / FRAME_SAMPLES_Y * 2 - 1
      const start = koenigsPoint(fixed, { re: (px * cosA - py * sinA) * radius, im: (px * sinA + py * cosA) * radius })
      frameOrbit[0] = start.re
      frameOrbit[1] = start.im
      let count = -1
      for (let n = 0; n < FRAME_MAX_ITER; n++) {
        family.step(frameOrbit, c.re, c.im)
        if (family.escaped(frameOrbit[0], frameOrbit[1])) {
          count = n
          break
        }
      }
      escapes[i * FRAME_SAMPLES_Y + j] = count
      if (count >= 0) sortedEscapes[escaped++] = count
    }
  }
  const ranked = sortedEscapes.subarray(0, escaped).sort()
  const from = escaped > 0 ? ranked[Math.min(escaped - 1, Math.floor(escaped * ESCAPE_RANK_FROM))]! : FRAME_MAX_ITER
  const span = Math.max(1, (escaped > 0 ? ranked[escaped - 1]! : FRAME_MAX_ITER) - from)
  let sumX = 0
  let sumY = 0
  let spread = 0
  for (let i = 0; i < FRAME_SAMPLES_X; i++) {
    const px = ((i + 0.5) / FRAME_SAMPLES_X * 2 - 1) * aspect
    for (let j = 0; j < FRAME_SAMPLES_Y; j++) {
      const py = (j + 0.5) / FRAME_SAMPLES_Y * 2 - 1
      spread += Math.hypot(px, py)
      const count = escapes[i * FRAME_SAMPLES_Y + j]!
      const weight = count < 0 ? 1 : Math.max(0, Math.min(1, (count - from) / span)) ** 2
      sumX += weight * px
      sumY += weight * py
    }
  }
  return { angle: Math.atan2(sumY, sumX), strength: spread > 0 ? Math.hypot(sumX, sumY) / spread : 0 }
}
