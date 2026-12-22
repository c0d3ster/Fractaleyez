import { BLEND_MODES, BlendMode, LAYER_REGIONS, LayerMeta, LayerRegion, LayerType, LayersConfigSection, configDefaults } from './configDefaults'
import { DEFAULT_LAYER_ORDER, isLayerType } from './layers'

/** Which layers a stored preset includes. */
export type LayerPresence = Record<LayerType, boolean>

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

const isStoredLayer = (value: unknown): value is LayerType => typeof value === 'string' && isLayerType(value)

const isBlendMode = (value: unknown): value is BlendMode => typeof value === 'string' && BLEND_MODES.some(mode => mode === value)

const isLayerRegion = (value: unknown): value is LayerRegion => typeof value === 'string' && LAYER_REGIONS.some(region => region === value)

/** Presets store bare values; older ones stored the whole item object, so unwrap its `value`. */
const unwrapStoredValue = (stored: unknown): unknown => (isRecord(stored) && 'value' in stored ? stored.value : stored)

/**
 * A layer is in the stack when the preset stores its sections (a video section counts with an empty clip list too, so an off, clipless Video keeps its place), and on unless the preset says it is off. Layers not
 * in the stack are left out of a stored preset, so presence says which layers it includes.
 */
export const presentLayers = (stored: Record<string, unknown>, clipCount: number): LayerPresence => ({
  video: clipCount > 0 || (isRecord(stored.video) && Array.isArray(stored.video.clips)),
  fractal: isRecord(stored.fractal),
  orbit: isRecord(stored.orbit) || isRecord(stored.particle),
  logo: isRecord(stored.logo),
})

/** A preset with no layer sections at all still shows something: orbit, as every pre-layers preset did. */
const withOrbitFloor = (present: LayerPresence): LayerPresence =>
  DEFAULT_LAYER_ORDER.some(key => present[key]) ? present : { ...present, orbit: true }

/**
 * Puts `relative` (the stored order of the layers a preset includes) into the slots those layers hold in `base`, so a
 * layer left out of `relative` keeps its place. Unknown and repeated keys are dropped; a full order replaces `base`.
 */
export const applyRelativeOrder = (base: LayerType[], relative: unknown): LayerType[] => {
  const wanted = Array.isArray(relative) ? [...new Set(relative.filter(isStoredLayer))] : []
  const queue = [...wanted]
  return base.map(key => (wanted.includes(key) ? (queue.shift() ?? key) : key))
}

const mergeMeta = (key: LayerType, loaded: unknown, onByDefault: boolean): LayerMeta => {
  const base = configDefaults.layers.meta[key]
  const l = isRecord(loaded) ? loaded : {}
  const storedEnabled = unwrapStoredValue(l.enabled)
  const storedOpacity = unwrapStoredValue(l.opacity)
  const storedBlend = unwrapStoredValue(l.blendMode)
  const storedRegion = unwrapStoredValue(l.region)
  // Older presets stored `enabled` for every layer and win over presence; newer ones store it only for a layer that is off.
  const enabled = typeof storedEnabled === 'boolean' ? storedEnabled : onByDefault
  const opacity = typeof storedOpacity === 'number' && Number.isFinite(storedOpacity) ? storedOpacity : base.opacity.defaultValue
  return {
    enabled: { ...base.enabled, value: enabled },
    opacity: { ...base.opacity, value: opacity },
    blendMode: isBlendMode(storedBlend) ? storedBlend : base.blendMode,
    region: isLayerRegion(storedRegion) ? storedRegion : base.region,
  }
}

/**
 * Merges a loaded `layers` section over defaults. `present` says which layers the preset includes: those are the stack, with any an older
 * preset only marks as enabled, and they are on wherever the section does not store `enabled`. `order` may list only some of them (see
 * applyRelativeOrder). A video section with no clips keeps its place in the stack but is off unless the preset stores `enabled: true`
 * for it (`videoHasClips` false), since a Video layer with nothing to play never shows a frame.
 */
export const mergeLayers = (loaded: unknown, present: LayerPresence, videoHasClips = true): LayersConfigSection => {
  const l = isRecord(loaded) ? loaded : {}
  const meta = isRecord(l.meta) ? l.meta : {}
  const on = withOrbitFloor(present)
  const merged: Record<LayerType, LayerMeta> = {
    video: mergeMeta('video', meta.video, on.video && videoHasClips),
    fractal: mergeMeta('fractal', meta.fractal, on.fractal),
    orbit: mergeMeta('orbit', meta.orbit, on.orbit),
    logo: mergeMeta('logo', meta.logo, on.logo),
  }
  return {
    order: applyRelativeOrder(DEFAULT_LAYER_ORDER, l.order).filter(type => present[type] || merged[type].enabled.value),
    meta: merged,
  }
}
