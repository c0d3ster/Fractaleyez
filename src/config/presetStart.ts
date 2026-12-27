import { logoHeading, userHeading } from './heading'
import { AppConfig } from './configDefaults'
import { PresetStart } from './loadedPreset'

/**
 * Puts the view where a preset starts (see readPreset): its camera pad spot, centered when it stores none, and its Rotation bearing,
 * straight up when it stores none. The logo starts at its own bearing the same way, but only when the preset has a logo: one that is
 * leaving fades out as it is. Every preset load calls it once the preset's config is in place.
 */
export const applyPresetStart = ({ camera, bearing, logoBearing }: PresetStart): void => {
  window.setVirtualCameraPosition?.(camera.x, camera.y)
  userHeading.set(bearing)
  if (logoBearing !== null) logoHeading.place(logoBearing)
}

/** Where the view is now, to put back later with applyPresetStart (after a premium preview). `config` is the look it belongs to. */
export const currentStart = (config: AppConfig): PresetStart => ({
  camera: window.getVirtualCameraPosition?.() ?? { x: 0, y: 0 },
  bearing: userHeading.angle,
  logoBearing: config.layers.order.includes('logo') ? logoHeading.angle : null,
})
