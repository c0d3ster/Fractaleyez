import { fillFromEdges } from './edge-fill'
import { traceWalls, WallMesh } from './logo-walls'

/** What the logo's 3D sides are made of: the traced walls, and the caps' copy of the image recolored from its edges. */
export type LogoSides = { walls: WallMesh; filled: Uint8ClampedArray }

export type SidesRequest = { id: number; data: Uint8ClampedArray; width: number; height: number; cutoff: number }
export type SidesResult = { id: number } & LogoSides

/**
 * Traces the walls and fills the caps' copy from the image's RGBA pixels (alpha at least `cutoff`, 0 to 255, is solid). The caps draw
 * blended (so a fading zoom copy fades them too), so their solid part is made fully opaque; the alpha test still cuts them at the cutoff.
 */
export const computeSides = (data: Uint8ClampedArray, width: number, height: number, cutoff: number): LogoSides => {
  const walls = traceWalls(data, width, height, cutoff)
  const filled = fillFromEdges(data, width, height, cutoff)
  for (let i = 3; i < filled.length; i += 4) {
    if ((filled[i] ?? 0) >= cutoff) filled[i] = 255
  }
  return { walls, filled }
}

/** Checks a message from the worker (structured-clone data, so only its shape is known). */
export const isSidesResult = (value: unknown): value is SidesResult => {
  if (typeof value !== 'object' || value === null || !('id' in value) || !('walls' in value) || !('filled' in value)) return false
  const { id, walls, filled } = value
  if (typeof id !== 'number' || !(filled instanceof Uint8ClampedArray) || typeof walls !== 'object' || walls === null) return false
  return 'positions' in walls && walls.positions instanceof Float32Array && 'colors' in walls && walls.colors instanceof Float32Array
    && 'indices' in walls && (walls.indices instanceof Uint16Array || walls.indices instanceof Uint32Array)
}

export const isSidesRequest = (value: unknown): value is SidesRequest =>
  typeof value === 'object' && value !== null && 'id' in value && typeof value.id === 'number' && 'data' in value && value.data instanceof Uint8ClampedArray
  && 'width' in value && typeof value.width === 'number' && 'height' in value && typeof value.height === 'number'
  && 'cutoff' in value && typeof value.cutoff === 'number'

type Pending = { request: SidesRequest; resolve: (sides: LogoSides) => void }

const pending = new Map<number, Pending>()
let worker: Worker | null | undefined
let nextId = 0

// Without a worker (it failed to start, or it errored) whatever is waiting is computed here instead.
const fallBack = (): void => {
  worker = null
  pending.forEach(({ request: { data, width, height, cutoff }, resolve }) => resolve(computeSides(data, width, height, cutoff)))
  pending.clear()
}

const getWorker = (): Worker | null => {
  if (worker !== undefined) return worker
  if (typeof Worker === 'undefined') {
    worker = null
    return worker
  }
  try {
    const started = new Worker(new URL('./logo-sides.worker.ts', import.meta.url))
    started.onmessage = ({ data }: MessageEvent<unknown>): void => {
      if (!isSidesResult(data)) return
      const waiting = pending.get(data.id)
      pending.delete(data.id)
      waiting?.resolve({ walls: data.walls, filled: data.filled })
    }
    started.onerror = fallBack
    worker = started
  } catch {
    worker = null
  }
  return worker
}

/** Starts the worker now, so its script downloads while the logo image does instead of after it. */
export const prepareSidesWorker = (): void => {
  getWorker()
}

/**
 * computeSides in a worker, so tracing a new logo image (about 100 ms) never holds up a frame. Falls back to the main thread where
 * workers are not available. `data` is copied, so the caller keeps its pixels.
 */
export const computeSidesOffThread = (data: Uint8ClampedArray, width: number, height: number, cutoff: number): Promise<LogoSides> => {
  const sidesWorker = getWorker()
  if (!sidesWorker) return Promise.resolve(computeSides(data, width, height, cutoff))
  const request: SidesRequest = { id: ++nextId, data: data.slice(), width, height, cutoff }
  return new Promise((resolve) => {
    pending.set(request.id, { request: { ...request, data: data.slice() }, resolve })
    sidesWorker.postMessage(request, [request.data.buffer])
  })
}
