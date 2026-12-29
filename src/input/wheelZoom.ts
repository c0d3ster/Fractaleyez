// The mouse wheel (or a trackpad's two-finger scroll) over the visual zooms it: it moves the Scale setting (user.scaleFactor), the
// same one the pinch gesture and the Scale slider set, so every layer follows, presets save it and double-clicking the slider resets
// it. Scrolling up zooms in. Writes go through window.updateConfigItem at most once per animation frame, like the touch gestures.

import { tourEvents } from '../tour/tourEvents'

/** Scale units per pixel of wheel delta: one notch of a mouse wheel (about 100 px) moves Scale by 0.04x of its 0.1x to 2.0x range. */
export const SCALE_PER_WHEEL_PX = 0.4
/** Pixels per line, for wheels that report lines (Firefox) instead of pixels. */
const LINE_PX = 33
/** Pixels per page, for wheels that report pages. */
const PAGE_PX = 800

/** The Scale change for one wheel event: positive (zoom in) when scrolling up. */
export const wheelScaleDelta = (deltaY: number, deltaMode: number): number => {
  const pixels = deltaMode === 1 ? deltaY * LINE_PX : deltaMode === 2 ? deltaY * PAGE_PX : deltaY
  return -pixels * SCALE_PER_WHEEL_PX
}

/** Scale after a change, kept inside the slider's range and on its steps. */
export const nextScale = (current: number, delta: number, min: number, max: number, step: number): number =>
  Math.max(min, Math.min(max, Math.round((current + delta) / step) * step))

let pendingScale: number | null = null
let writeFrame: number | null = null

const flushWrite = (): void => {
  writeFrame = null
  if (pendingScale === null) return
  window.updateConfigItem?.('user', 'scaleFactor', pendingScale)
  pendingScale = null
}

const onWheel = (event: WheelEvent): void => {
  const item = window.config?.user.scaleFactor
  if (!item || event.ctrlKey) return
  // Not passive, so the page itself never scrolls or zooms under the visual.
  event.preventDefault()
  const current = pendingScale ?? item.value
  // Also at the end of the range: the visitor has found the wheel.
  if (event.deltaY !== 0) tourEvents.emit({ type: 'steer', input: 'wheel' })
  const next = nextScale(current, wheelScaleDelta(event.deltaY, event.deltaMode), item.min, item.max, item.step)
  if (next === current) return
  pendingScale = next
  if (writeFrame === null) writeFrame = window.requestAnimationFrame(flushWrite)
}

/** Starts wheel zoom on the visual's canvas. Returns the stop. */
export const startWheelZoom = (canvas: HTMLCanvasElement): (() => void) => {
  canvas.addEventListener('wheel', onWheel, { passive: false })
  return () => {
    canvas.removeEventListener('wheel', onWheel)
    if (writeFrame !== null) window.cancelAnimationFrame(writeFrame)
    writeFrame = null
    pendingScale = null
  }
}
