import { AppConfig, configDefaults } from './configDefaults'
import { StoredShape } from './storedConfig'

let config: AppConfig | null = null
let presetId: string | null = null
let shape: StoredShape | null = null

/**
 * The config the page boots with: a copy of the default look, the preset a shared link names when it loaded in time (bootPreset.ts), or
 * the look of a tour that a reload cut off (`bootOnLook`). It is made once and shared by the visuals (which start before the UI mounts)
 * and ConfigProvider, so both begin on the same object.
 */
export const bootConfig = (): AppConfig => {
  config ??= structuredClone(configDefaults)
  return config
}

/** Boots on a preset instead of the default look. Only before anything has read the boot config. */
export const bootOnPreset = (id: string, presetConfig: AppConfig, presetShape: StoredShape | null): void => {
  if (config) return
  config = presetConfig
  presetId = id
  shape = presetShape
}

/** Boots on a look that is no preset: the one a tour had made when the page was reloaded (tour/tourResume.ts). Only before anything has read the boot config. */
export const bootOnLook = (look: AppConfig, lookShape: StoredShape | null): void => {
  if (config) return
  config = look
  shape = lookShape
}

/** The preset the page booted on, if a shared link's preset loaded in time; null for the default look. */
export const bootPresetId = (): string | null => presetId

/** The fractal shape that preset was picked at by hand; null for one on the slider's path, and for the default look. */
export const bootShape = (): StoredShape | null => shape
