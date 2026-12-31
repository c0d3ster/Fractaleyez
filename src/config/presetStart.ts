import { logoHeading, userHeading } from './heading'
import { AppConfig } from './configDefaults'
import { PresetStart } from './loadedPreset'
import { StoredShape } from './storedConfig'

/** Puts the fractal on a shape picked by hand, or with null back on the slider's path. */
export const applyShape = (shape: StoredShape | null): void => {
  if (shape) window.setJuliaShape?.(shape.re, shape.im)
  else window.clearJuliaShape?.()
}

/**
 * Puts the view where a preset starts (see readPreset): its camera pad spot, centered when it stores none, its Rotation bearing, straight up
 * when it stores none, and the fractal shape it was picked at by hand, or back on the slider's path. The logo starts at its own bearing the
 * same way, but only when the preset has a logo: one that is leaving fades out as it is. Every preset load calls it once the preset's config
 * is in place, so the shape lands on that Type's map.
 */
export const applyPresetStart = ({ camera, bearing, logoBearing, shape }: PresetStart): void => {
  window.setVirtualCameraPosition?.(camera.x, camera.y)
  applyShape(shape)
  userHeading.set(bearing)
  if (logoBearing !== null) logoHeading.place(logoBearing)
}

/** Where the view is now, to store with a preset or to put back later with applyPresetStart (after a premium preview). `config` is the look it belongs to. */
export const currentStart = (config: AppConfig): PresetStart => ({
  camera: window.getVirtualCameraPosition?.() ?? { x: 0, y: 0 },
  bearing: userHeading.angle,
  logoBearing: config.layers.order.includes('logo') ? logoHeading.angle : null,
  shape: window.getManualShape?.() ?? null,
})
