import { FRACTAL_FAMILIES, type FractalFamily } from '../../visualization/fractal-families'
import { MAP_MAX_ITER } from './escapeMapColors'

// The Shape pad's map is a picture of each Type's parameter plane. Bouquet's and Ribbon's take a few hundred milliseconds to compute, which
// froze the screen on every switch, so each map is built once, in short slices during idle time, and kept for the rest of the session.

// The most one slice may run before it hands the main thread back, so a frame is never held up for long.
const SLICE_BUDGET_MS = 6
// Wait this long after the pad first shows before building the other Types' maps, so startup settles first.
const PREWARM_DELAY_MS = 3000
const IDLE_TIMEOUT_MS = 500

type Job = {
  family: FractalFamily
  width: number
  height: number
  values: Float32Array
  row: number
  listeners: Array<(values: Float32Array) => void>
}

const done = new Map<string, Float32Array>()
const jobs = new Map<string, Job>()
const queue: string[] = []
let scheduled = false
let prewarmStarted = false

const cacheKey = (family: FractalFamily, width: number, height: number): string => `${family.key}:${width}x${height}`

type IdleWindow = { requestIdleCallback?: Window['requestIdleCallback'] }

const scheduleSlice = (): void => {
  if (scheduled || queue.length === 0) return
  scheduled = true
  const { requestIdleCallback } = window as IdleWindow
  if (requestIdleCallback) requestIdleCallback.call(window, runSlice, { timeout: IDLE_TIMEOUT_MS })
  else window.setTimeout(runSlice, 0)
}

// Computes rows of the job at the front of the queue until the slice budget is spent, then yields.
const runSlice = (): void => {
  scheduled = false
  const started = performance.now()
  while (queue.length > 0 && performance.now() - started < SLICE_BUDGET_MS) {
    const key = queue[0]!
    const job = jobs.get(key)!
    const { family: { mapView, mapIterations }, width, height, values } = job
    const viewWidth = mapView.reMax - mapView.reMin
    const viewHeight = mapView.imMax - mapView.imMin
    const cIm = mapView.imMax - (job.row / (height - 1)) * viewHeight
    for (let x = 0; x < width; x++) {
      const cRe = mapView.reMin + (x / (width - 1)) * viewWidth
      values[job.row * width + x] = mapIterations({ re: cRe, im: cIm }, MAP_MAX_ITER)
    }
    job.row++
    if (job.row < height) continue
    queue.shift()
    jobs.delete(key)
    done.set(key, values)
    job.listeners.forEach((listener) => listener(values))
  }
  scheduleSlice()
}

const enqueue = (family: FractalFamily, width: number, height: number, urgent: boolean): Job | null => {
  const key = cacheKey(family, width, height)
  if (done.has(key)) return null
  const existing = jobs.get(key)
  const job = existing ?? { family, width, height, values: new Float32Array(width * height), row: 0, listeners: [] }
  if (!existing) jobs.set(key, job)
  const at = queue.indexOf(key)
  if (at >= 0) queue.splice(at, 1)
  if (urgent) queue.unshift(key)
  else queue.push(key)
  scheduleSlice()
  return job
}

/** The map if it is already built, without starting anything. */
export const cachedEscapeMap = (family: FractalFamily, width: number, height: number): Float32Array | null =>
  done.get(cacheKey(family, width, height)) ?? null

/**
 * Calls `onReady` with the map: right away when it is cached, otherwise once its slices finish (this one goes to the front of the
 * queue). Returns a function that drops the callback.
 */
export const requestEscapeMap = (family: FractalFamily, width: number, height: number, onReady: (values: Float32Array) => void): (() => void) => {
  const cached = cachedEscapeMap(family, width, height)
  if (cached) {
    onReady(cached)
    return () => {}
  }
  const job = enqueue(family, width, height, true)!
  job.listeners.push(onReady)
  return () => {
    job.listeners = job.listeners.filter((listener) => listener !== onReady)
  }
}

/** Builds every Type's map in the background once, a few seconds after the pad first shows, so switching never waits on one. */
export const prewarmEscapeMaps = (width: number, height: number): void => {
  if (prewarmStarted) return
  prewarmStarted = true
  window.setTimeout(() => FRACTAL_FAMILIES.forEach((family) => enqueue(family, width, height, false)), PREWARM_DELAY_MS)
}
