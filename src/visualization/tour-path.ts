import type { Complex, FractalFamily } from './fractal-families'

// Position along the tour in stop units (0 to tour.length - 1), smoothly interpolated between stops
// with a Catmull-Rom spline so dragging the slider morphs continuously instead of snapping.
export const tourPoint = (tour: FractalFamily['tour'], position: number): Complex => {
  const last = tour.length - 1
  const clamped = Math.max(0, Math.min(last, position))
  const index = Math.min(last - 1, Math.floor(clamped))
  const t = clamped - index
  const stop = (i: number): Complex => {
    const [re, im] = tour[Math.max(0, Math.min(last, i))]!
    return { re, im }
  }
  const p0 = stop(index - 1)
  const p1 = stop(index)
  const p2 = stop(index + 1)
  const p3 = stop(index + 2)
  const spline = (a: number, b: number, c: number, d: number): number =>
    0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t * t * t)
  return { re: spline(p0.re, p1.re, p2.re, p3.re), im: spline(p0.im, p1.im, p2.im, p3.im) }
}

// The Morph slider runs 0 to 1 evenly along the path, except before a family's explosion (Bouquet's 1/e), where everything changes
// within a sliver of the path. There the slider is stretched so the stretch around the explosion (within the family's window of it)
// takes `sliderShare` of the slider, all within the first `sliderEnd` of it; from sliderEnd on the slider and the path agree as before.

const SAMPLES = 4000

type Warp = { sliderEnd: number; pathEnd: number; slider: Float64Array; path: Float64Array }

const warps = new WeakMap<FractalFamily, Warp | null>()

const buildWarp = (family: FractalFamily): Warp | null => {
  const { explosion, tour } = family
  if (!explosion?.slider) return null
  const { sliderEnd, sliderShare } = explosion.slider
  const pathEnd = sliderEnd * (tour.length - 1)
  const near = Array.from({ length: SAMPLES + 1 }, (_, i) => {
    const c = tourPoint(tour, (i / SAMPLES) * pathEnd)
    const distance = Math.hypot(c.re - explosion.shape.re, c.im - explosion.shape.im)
    return explosion.window ** 2 / (distance ** 2 + explosion.window ** 2)
  })
  const inside = near.map((weight) => weight > 0.5)
  // Slider density along the path: 1, plus `boost` times a bump around the explosion; the boost is solved so the inside share is right.
  const share = (boost: number): number => {
    let all = 0
    let within = 0
    near.forEach((weight, i) => {
      const density = 1 + boost * weight
      all += density
      if (inside[i]) within += density
    })
    return within / all
  }
  const target = sliderShare / sliderEnd
  let [low, high] = [0, 1e6]
  for (let i = 0; i < 80; i++) {
    const mid = (low + high) / 2
    if (share(mid) < target) low = mid
    else high = mid
  }
  const slider = new Float64Array(SAMPLES + 1)
  const path = new Float64Array(SAMPLES + 1)
  near.forEach((weight, i) => {
    path[i] = (i / SAMPLES) * pathEnd
    if (i > 0) slider[i] = slider[i - 1]! + (1 + low * weight + 1 + low * near[i - 1]!) / 2
  })
  const total = slider[SAMPLES]!
  slider.forEach((value, i) => (slider[i] = (value / total) * sliderEnd))
  return { sliderEnd, pathEnd, slider, path }
}

const warpOf = (family: FractalFamily): Warp | null => {
  if (!warps.has(family)) warps.set(family, buildWarp(family))
  return warps.get(family)!
}

// Linear lookup in a sorted table.
const lookup = (from: Float64Array, to: Float64Array, value: number): number => {
  let [low, high] = [0, from.length - 1]
  while (high - low > 1) {
    const mid = Math.floor((low + high) / 2)
    if (from[mid]! <= value) low = mid
    else high = mid
  }
  const span = from[high]! - from[low]!
  const k = span > 0 ? (value - from[low]!) / span : 0
  return to[low]! + (to[high]! - to[low]!) * k
}

/** Where on the path (stop units) the Morph slider's fraction (0 to 1) is. */
export const sliderToPath = (family: FractalFamily, fraction: number): number => {
  const last = family.tour.length - 1
  const clamped = Math.max(0, Math.min(1, fraction))
  const warp = warpOf(family)
  if (!warp || clamped >= warp.sliderEnd) return clamped * last
  return lookup(warp.slider, warp.path, clamped)
}

/** The Morph slider's fraction (0 to 1) for a place on the path (stop units). */
export const pathToSlider = (family: FractalFamily, position: number): number => {
  const last = family.tour.length - 1
  const clamped = Math.max(0, Math.min(last, position))
  const warp = warpOf(family)
  if (!warp || clamped >= warp.pathEnd) return clamped / last
  return lookup(warp.path, warp.slider, clamped)
}
