import {
  AppConfig,
  AudioConfigSection,
  AutoConfigSection,
  BlendMode,
  ColorConfigSection,
  ConfigItem,
  EffectsConfigSection,
  FractalConfigSection,
  LayerRegion,
  LayerType,
  LayersConfigSection,
  LogoConfigSection,
  OrbitConfigSection,
  ParticleConfigSection,
  StoredVideoSection,
  UserConfigSection,
  configDefaults,
} from './configDefaults'
import { TAU, wrapAngle } from './heading'
import { DEFAULT_LAYER_ORDER, LAYER_REGISTRY, isLayerType } from './layers'

/** Where the camera pad starts when a preset loads, in pad units (within +/- Sway). Absent means centered. */
export type StoredCamera = { x: number; y: number }

/**
 * `order` lists only the layers in the stack, and only when their relative order differs from the default. `meta` holds a layer's
 * non-default opacity, blend mode and region. Whether a layer is in the stack comes from its sections being stored, and it is on unless `enabled`
 * says otherwise: it is written only as false, for a layer that is in the stack but off, and as `orbit: { enabled: false }` for an empty
 * stack (a preset with no layer at all would otherwise load with orbit). Older presets stored it for every layer.
 */
export type StoredLayerMeta = { enabled?: boolean; opacity?: number; blendMode?: BlendMode; region?: LayerRegion }

export type StoredLayersSection = {
  order?: LayerType[]
  meta?: Partial<Record<LayerType, StoredLayerMeta>>
}

type ItemValues<S> = { [K in keyof S]: S[K] extends { value: infer V } ? V : never }

/**
 * What a preset persists: just each item's value. Labels, ranges, steps and the video clip catalog come from
 * `configDefaults` at load time (see normalizeLoadedPreset), so none of that is stored. Every section is optional;
 * the loader fills whatever a preset omits from `configDefaults`.
 */
export type StoredConfig = {
  // The camera pad's starting spot and the Rotation bearing (degrees clockwise from up) ride along in user; they are not
  // sliders, so the loader reads them separately.
  user?: Partial<ItemValues<UserConfigSection>> & { cameraX?: number; cameraY?: number; bearing?: number }
  fractal?: Partial<ItemValues<FractalConfigSection>>
  audio?: Partial<ItemValues<AudioConfigSection>>
  effects?: Partial<ItemValues<EffectsConfigSection>>
  color?: Partial<ItemValues<ColorConfigSection>>
  // Saturation moved to the color section; older presets still carry it here and the loader reads it from there.
  particle?: Partial<ItemValues<ParticleConfigSection>> & { saturation?: number }
  orbit?: Partial<ItemValues<OrbitConfigSection>>
  video?: StoredVideoSection
  // `zoom` is the switch the Type replaced; older presets still carry it and the loader reads it as the Type (logoSectionFrom).
  logo?: Partial<ItemValues<LogoConfigSection>> & { zoom?: boolean }
  layers?: StoredLayersSection
  // Which areas Auto steers when the preset loads. Older presets have none, and the loader turns every area on (the default).
  auto?: Partial<ItemValues<AutoConfigSection>>
}

const DECIMALS = 1000

/** Three decimals is finer than any slider's step (0.01 at the smallest), and keeps stored presets small. */
export const roundStored = (n: number): number => Math.round(n * DECIMALS) / DECIMALS || 0

const roundDeep = (value: unknown): unknown => {
  if (typeof value === 'number') return Number.isFinite(value) ? roundStored(value) : value
  if (Array.isArray(value)) return value.map(roundDeep)
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, roundDeep(v)]))
  return value
}

// Object.fromEntries widens to an index signature, so the one cast lives here instead of at each section.
const valuesOf = <S extends Record<string, ConfigItem>>(section: S): ItemValues<S> =>
  Object.fromEntries(Object.entries(section).map(([key, item]) => [key, roundDeep(item.value)])) as ItemValues<S>

/** Only what differs from the defaults, for the layers in the stack; undefined when that is nothing. */
const toStoredLayers = ({ order, meta }: LayersConfigSection): StoredLayersSection | undefined => {
  const includedOrder = order.filter(isLayerType)
  const included = DEFAULT_LAYER_ORDER.filter(key => includedOrder.includes(key))
  if (included.length === 0) return { meta: { orbit: { enabled: false } } }
  const storedOrder = includedOrder.some((key, i) => key !== included[i]) ? includedOrder : undefined
  const storedMeta: Partial<Record<LayerType, StoredLayerMeta>> = {}
  included.forEach((key) => {
    const base = configDefaults.layers.meta[key]
    const { enabled, opacity, blendMode, region } = meta[key]
    const changed: StoredLayerMeta = {
      ...(!enabled.value && { enabled: false }),
      ...(opacity.value !== base.opacity.defaultValue && { opacity: roundStored(opacity.value) }),
      ...(blendMode !== base.blendMode && { blendMode }),
      ...(region !== base.region && { region }),
    }
    if (Object.keys(changed).length > 0) storedMeta[key] = changed
  })
  const hasMeta = Object.keys(storedMeta).length > 0
  if (!storedOrder && !hasMeta) return undefined
  return { ...(storedOrder && { order: storedOrder }), ...(hasMeta && { meta: storedMeta }) }
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null

const finiteNumber = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0)

const clampToBound = (v: number, bound: number): number => Math.max(-bound, Math.min(bound, v))

/** The camera a preset starts at: `cameraX`/`cameraY` from its stored user section kept inside Sway, 0 for whichever is missing. */
export const cameraStart = (storedUser: unknown, bound: number): StoredCamera => {
  const { cameraX, cameraY } = isRecord(storedUser) ? storedUser : {}
  return { x: clampToBound(finiteNumber(cameraX), bound), y: clampToBound(finiteNumber(cameraY), bound) }
}

/** Only a camera that is off center, with room to be off center (Sway above 0), is worth storing. */
export const toStoredCamera = (position: StoredCamera | undefined, bound: number): { cameraX: number; cameraY: number } | undefined => {
  if (!position || bound <= 0) return undefined
  const x = Math.round(clampToBound(position.x, bound)) || 0
  const y = Math.round(clampToBound(position.y, bound)) || 0
  return x === 0 && y === 0 ? undefined : { cameraX: x, cameraY: y }
}

const DEGREES_PER_RADIAN = 360 / TAU

/** The bearing a preset starts at, in radians: its stored `bearing` (degrees), 0 when it has none. */
export const bearingStart = (storedUser: unknown): number => {
  const { bearing } = isRecord(storedUser) ? storedUser : {}
  return wrapAngle(finiteNumber(bearing) / DEGREES_PER_RADIAN)
}

/** A bearing (radians) as stored: degrees clockwise from up, left out when it points straight up. */
export const toStoredBearing = (angle: number | undefined): { bearing: number } | undefined => {
  if (angle === undefined) return undefined
  const degrees = roundStored(wrapAngle(angle) * DEGREES_PER_RADIAN) % 360
  return degrees === 0 ? undefined : { bearing: degrees }
}

/**
 * Only the layers in the stack are stored: the sections of any other are left out, and the loader keeps whatever the previous preset had for
 * them (see keepDisabledLayerSections). A layer that is off but in the stack is stored like the rest, marked off.
 */
export const toStoredConfig = (config: AppConfig, camera?: StoredCamera, bearing?: number): StoredConfig => {
  const { user, fractal, audio, effects, color, particle, orbit, video, logo, layers, auto } = config
  const stacked = (key: LayerType): boolean => layers.order.includes(key)
  const storedLayers = toStoredLayers(layers)
  return {
    user: { ...valuesOf(user), ...toStoredCamera(camera, user.sway.value), ...toStoredBearing(bearing) },
    ...(stacked('fractal') && { fractal: valuesOf(fractal) }),
    audio: valuesOf(audio),
    effects: valuesOf(effects),
    color: valuesOf(color),
    ...(stacked('orbit') && { particle: valuesOf(particle), orbit: valuesOf(orbit) }),
    // The clip list only: `index` is the playback cursor, which the video layer resets on creation, so a stored one does nothing (older presets still carry it)
    ...(stacked('video') && { video: { clips: video.clips } }),
    ...(stacked('logo') && { logo: valuesOf(logo) }),
    ...(storedLayers && { layers: storedLayers }),
    auto: valuesOf(auto),
  }
}

/**
 * A preset that leaves out a layer's sections keeps the current config's values for them while that layer is off, so switching presets does not
 * wipe what was tuned for a layer and bringing it back finds it as it was. A layer that is not in the loaded stack keeps its opacity,
 * blend mode and region the same way.
 */
export const keepDisabledLayerSections = (next: AppConfig, stored: Record<string, unknown>, previous: AppConfig): AppConfig =>
  DEFAULT_LAYER_ORDER.reduce((acc, key) => {
    if (next.layers.meta[key].enabled.value) return acc
    const kept = LAYER_REGISTRY[key].popupColumn.reduce((a, section) => (stored[section] === undefined ? { ...a, [section]: previous[section] } : a), acc)
    if (next.layers.order.includes(key)) return kept
    const { enabled } = next.layers.meta[key]
    return { ...kept, layers: { ...kept.layers, meta: { ...kept.layers.meta, [key]: { ...previous.layers.meta[key], enabled } } } }
  }, next)
