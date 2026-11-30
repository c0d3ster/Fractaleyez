import { userHeading } from './heading'
import { PresetStart } from './loadedPreset'

/**
 * Puts the view where a preset starts (see readPreset): its camera pad spot, centered when it stores none, and its Rotation bearing,
 * straight up when it stores none. Every preset load calls it once the preset's config is in place.
 */
export const applyPresetStart = ({ camera, bearing }: PresetStart): void => {
  window.setVirtualCameraPosition?.(camera.x, camera.y)
  userHeading.set(bearing)
}
