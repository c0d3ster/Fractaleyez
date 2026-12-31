import type { ConfigSectionKey } from '../components/config/context/ConfigProvider'
import { AppConfig, ConfigItem, ParticleConfigSection, configDefaults } from './configDefaults'
import { isTypeOn } from './layerStack'
import { mergeLayers, presentLayers } from './mergeLayers'
import { particleConfig } from './particle.config'
import { StoredCamera, StoredShape, bearingStart, cameraStart, shapeStart } from './storedConfig'
import { normalizeClips } from './video.config'
import { FRACTAL_FAMILIES } from '../visualization/fractal-families'

// Turning a stored preset config into a live one. Kept out of ConfigProvider so the visuals can load a preset before the UI exists
// (bootPreset.ts) with the same reading the provider uses.

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isStringArray = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string')

/** A preset item is stored as a bare value; older presets stored the whole item object, so unwrap its `value`. */
const unwrapStoredValue = (stored: unknown): unknown => (isRecord(stored) && 'value' in stored ? stored.value : stored)

/** Applies a stored value onto a default item, or returns null when the value is the wrong type for that item. */
const withStoredValue = (item: ConfigItem, stored: unknown): ConfigItem | null => {
  const value = unwrapStoredValue(stored)
  switch (item.type) {
  case 'slider':
    return typeof value === 'number' && Number.isFinite(value) ? { ...item, value } : null
  case 'checkbox':
    return typeof value === 'boolean' ? { ...item, value } : null
  case 'multiselect':
    return isStringArray(value) ? { ...item, value } : null
  case 'select':
    return typeof value === 'string' && item.options.includes(value) ? { ...item, value } : null
  }
}

// Out-of-range slider values are kept on purpose: a preset may go beyond min/max, which only bound the UI.
const mergeConfigSection = <C extends ConfigSectionKey | 'auto'>(category: C, loaded: Record<string, unknown> | undefined | null): AppConfig[C] => {
  const def = configDefaults[category] as Record<string, ConfigItem>
  if (!loaded || typeof loaded !== 'object') {
    return configDefaults[category]
  }
  const out = { ...def } as Record<string, ConfigItem>
  for (const [key, defaultItem] of Object.entries(def)) {
    const merged = withStoredValue(defaultItem, loaded[key])
    if (merged) out[key] = merged
  }
  return out as AppConfig[C]
}

export const normalizeParticleSpritesValue = (sprites: unknown): string[] => {
  const raw = Array.isArray(sprites) ? sprites.filter((s): s is string => typeof s === 'string') : []
  const { sprites_MIN: spritesMin, sprites_MAX: spritesMax } = particleConfig
  const deduped = [...new Set(raw)].slice(0, spritesMax)
  let next = deduped
  if (next.length < spritesMin) {
    const pad = configDefaults.particle.sprites.value[0] ?? 'fractaleye.png'
    next = [...next, ...Array(spritesMin - next.length).fill(pad)].slice(0, spritesMax)
  }
  return next
}

const mergeVideo = (loaded: unknown): AppConfig['video'] => {
  const catalog = [...configDefaults.video.allClips]
  if (!loaded || typeof loaded !== 'object') {
    return { clips: [], allClips: catalog, index: 0 }
  }
  const l = loaded as Record<string, unknown>
  const clips = Array.isArray(l.clips) ? normalizeClips(l.clips as string[]) : []
  const allClips = [...new Set([...catalog, ...clips])]
  const indexRaw = typeof l.index === 'number' && Number.isFinite(l.index) ? Math.floor(l.index) : 0
  const index = clips.length === 0 ? 0 : Math.min(Math.max(0, indexRaw), clips.length - 1)
  return { clips, allClips, index }
}

/** Saturation used to live in the particle section; older presets (bundled, cached or stored) still carry it there. */
const colorSectionFrom = (cfg: Record<string, unknown>): Record<string, unknown> | undefined => {
  const legacySaturation = isRecord(cfg.particle) ? cfg.particle.saturation : undefined
  const color = isRecord(cfg.color) ? cfg.color : undefined
  if (legacySaturation === undefined) return color
  return { saturation: legacySaturation, ...color }
}

/**
 * The logo's Type replaced a Zoom switch: a preset saved before it (bare or as the older full item) stores `zoom` and no `type`, and
 * reads as Zoom when the switch was on and Single when it was off.
 */
export const logoSectionFrom = (cfg: Record<string, unknown>): Record<string, unknown> | undefined => {
  const logo = isRecord(cfg.logo) ? cfg.logo : undefined
  if (!logo || logo.type !== undefined) return logo
  const zoom = unwrapStoredValue(logo.zoom)
  if (typeof zoom !== 'boolean') return logo
  return { ...logo, type: zoom ? 'zoom' : 'single' }
}

/** Presets from disk/API may omit multiselect metadata or use older shapes — merge with defaults so UI + viz stay valid. */
export const normalizeLoadedPreset = (cfg: Record<string, unknown>): AppConfig => {
  const particle = mergeConfigSection('particle', cfg.particle as Record<string, unknown> | undefined) as ParticleConfigSection
  const video = mergeVideo(cfg.video)
  return {
    user: mergeConfigSection('user', cfg.user as Record<string, unknown> | undefined),
    fractal: mergeConfigSection('fractal', cfg.fractal as Record<string, unknown> | undefined),
    audio: mergeConfigSection('audio', cfg.audio as Record<string, unknown> | undefined),
    effects: mergeConfigSection('effects', cfg.effects as Record<string, unknown> | undefined),
    color: mergeConfigSection('color', colorSectionFrom(cfg)),
    particle: {
      ...particle,
      sprites: {
        ...particle.sprites,
        value: normalizeParticleSpritesValue(particle.sprites.value),
      },
    },
    orbit: mergeConfigSection('orbit', cfg.orbit as Record<string, unknown> | undefined),
    video,
    // An unknown Trail (one a newer version saved) is not an option, so it loads as the default; a Length out of range is kept.
    people: mergeConfigSection('people', cfg.people as Record<string, unknown> | undefined),
    layers: mergeLayers(cfg.layers, presentLayers(cfg, video.clips.length), video.clips.length > 0),
    logo: mergeConfigSection('logo', logoSectionFrom(cfg)),
    // A preset that stores no `auto` (every one saved before it existed) gets every area on.
    auto: mergeConfigSection('auto', cfg.auto as Record<string, unknown> | undefined),
  }
}

/**
 * Where the view starts when a preset loads: the camera pad spot, the Rotation bearing, the logo's Spin bearing (radians; null when the
 * preset has no logo) and the fractal shape picked by hand (null when it is on the slider's path). None of it is in the live config.
 */
export type PresetStart = { camera: StoredCamera; bearing: number; logoBearing: number | null; shape: StoredShape | null }

export type ReadPreset = { config: AppConfig; start: PresetStart }

/**
 * A stored preset, read the one way every load uses (clicking one in ConfigProvider, booting on a shared link in bootPreset.ts): the
 * live config, and where the view starts (applied with applyPresetStart). A layer the preset does not have gets its defaults, whatever was
 * loaded before, so adding it always starts the same. That includes the default clips, which an off Video layer does not play.
 */
export const readPreset = (stored: Record<string, unknown>): ReadPreset => {
  const loaded = normalizeLoadedPreset(stored)
  const config = stored.video === undefined && !isTypeOn(loaded.layers, 'video') ? { ...loaded, video: configDefaults.video, people: configDefaults.people } : loaded
  const logoBearing = config.layers.order.includes('logo') ? bearingStart(stored.logo) : null
  // A Type this version doesn't know draws as Classic, where its shape would be another one.
  const family = FRACTAL_FAMILIES[Math.round(config.fractal.family.value)]
  const shape = family && config.layers.order.includes('fractal') ? shapeStart(stored.fractal, family.mapView) : null
  return { config, start: { camera: cameraStart(stored.user, config.user.sway.value), bearing: bearingStart(stored.user), logoBearing, shape } }
}
