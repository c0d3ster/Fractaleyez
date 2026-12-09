import { ROUND_EDGE, type Edge } from './logo-bloom'

/** Directions the hull is measured in, evenly around from straight up. */
export const HULL_SAMPLES = 360

type Point = { x: number; y: number }

const cross = (o: Point, a: Point, b: Point): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x)

/** The convex hull of `points` (Andrew's monotone chain), counterclockwise. */
export const convexHull = (points: Point[]): Point[] => {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.y - b.y)
  if (sorted.length < 3) return sorted
  const lower: Point[] = []
  sorted.forEach((p) => {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop()
    lower.push(p)
  })
  const upper: Point[] = []
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i]!
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop()
    upper.push(p)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}

/** How far a ray from the origin in `direction` (clockwise from up, y up) runs before it leaves the hull. 0 when it misses. */
const rayToHull = (hull: Point[], direction: number): number => {
  const dx = Math.sin(direction)
  const dy = Math.cos(direction)
  let far = 0
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i]!
    const b = hull[(i + 1) % hull.length]!
    const ex = b.x - a.x
    const ey = b.y - a.y
    const denominator = dx * ey - dy * ex
    if (Math.abs(denominator) < 1e-12) continue
    const t = (a.x * ey - a.y * ex) / denominator
    const u = (a.x * dy - a.y * dx) / denominator
    if (t > 0 && u >= 0 && u <= 1) far = Math.max(far, t)
  }
  return far
}

/**
 * The logo's outline for the Bloom's edge shapes: the distance from the image's middle to the convex hull of its opaque pixels (alpha at or
 * over `cutoff`, 0 to 255), in HULL_SAMPLES directions, in logo heights. The hull rather than the pixels themselves, so a wordmark's gaps
 * between letters, or a hole in the middle, do not count as edge. Null for an image with nothing opaque.
 */
export const traceHull = (rgba: ArrayLike<number>, width: number, height: number, cutoff: number): Float32Array | null => {
  // Each row's leftmost and rightmost opaque pixel holds every point the hull can need; pixel corners, so a one-pixel logo has an area.
  const points: Point[] = []
  for (let y = 0; y < height; y++) {
    let left = -1
    let right = -1
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3]! < cutoff) continue
      if (left < 0) left = x
      right = x
    }
    if (left < 0) continue
    const top = (height / 2 - y) / height
    const bottom = (height / 2 - y - 1) / height
    const l = (left - width / 2) / height
    const r = (right + 1 - width / 2) / height
    points.push({ x: l, y: top }, { x: l, y: bottom }, { x: r, y: top }, { x: r, y: bottom })
  }
  if (points.length === 0) return null
  const hull = convexHull(points)
  const radii = new Float32Array(HULL_SAMPLES)
  for (let i = 0; i < HULL_SAMPLES; i++) radii[i] = rayToHull(hull, (2 * Math.PI * i) / HULL_SAMPLES)
  return radii
}

/** The traced radii as an Edge, read at the nearest sample; ROUND_EDGE when nothing was traced. */
export const edgeFromHull = (radii: Float32Array | null): Edge => {
  if (!radii) return ROUND_EDGE
  return (direction) => {
    const turns = direction / (2 * Math.PI)
    const i = Math.round((turns - Math.floor(turns)) * HULL_SAMPLES) % HULL_SAMPLES
    return radii[i]!
  }
}
