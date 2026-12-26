import type { LayerType } from '../../config/configDefaults'
import { LAYER_REGISTRY, layerType } from '../../config/layers'
import { buildRangeLut } from '../../config/colorState'
import { lutToCssGradient } from '../../config/paletteLut'
import { CUSTOM_PALETTE, PALETTE_BY_ID } from '../../config/palettes'
import { normalizeLoadedPreset } from '../../config/loadedPreset'
import { isLiveClip } from '../../config/video.config'
import { clipThumbOf } from '../../utils/clipThumb'
import { getFractalFamily } from '../../visualization/fractal-families'
import { getOrbitType } from '../../visualization/orbit-types'

// What the info strip says about a preset or a pack on hover: its layers, front first, each with its type. A preset is described from
// its outline (the few config fields the preset list carries: see OUTLINE_FIELDS in server/repositories/PresetRepository.ts), read
// the way a loaded preset is, so older stored shapes describe the same as they load.

export type Outline = Record<string, unknown>

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const pick = (section: unknown, keys: readonly string[]): Record<string, unknown> | undefined => {
  if (!isRecord(section)) return undefined
  return Object.fromEntries(keys.filter((key) => key in section).map((key) => [key, section[key]]))
}

/** The outline of a stored config: the same fields the server's list reads, so a just-saved preset is described like a listed one. */
export const toOutline = (stored: Outline): Outline => {
  const sections: Record<string, Record<string, unknown> | undefined> = {
    layers: isRecord(stored.layers) ? stored.layers : undefined,
    fractal: pick(stored.fractal, ['family']),
    particle: pick(stored.particle, ['particles']),
    orbit: pick(stored.orbit, ['kind']),
    logo: pick(stored.logo, ['type', 'zoom']),
    video: pick(stored.video, ['clips']),
    user: pick(stored.user, ['speed', 'rotationSpeed']),
    color: pick(stored.color, ['palette', 'saturation', 'paletteHardEdge', 'customStops', 'rangeStart', 'rangeEnd', 'paletteReverse']),
    effects: pick(stored.effects, ['kaleidoscope', 'kaleidoscopeCount', 'shockwave', 'glow', 'cyclone', 'wobWob', 'switcheroo', 'colorShift']),
  }
  return Object.fromEntries(Object.entries(sections).filter(([, value]) => value !== undefined))
}

export type LayerSummary = { layer: LayerType; detail: string | null }

const clipName = (clip: string): string => (isLiveClip(clip) ? 'live' : clip.replace(/\.[^.]+$/, ''))

/** The preset's layers that are on, front first, each with its type. */
export const summarizeLayers = (outline: Outline): LayerSummary[] => {
  const config = normalizeLoadedPreset(outline)
  const { order, meta } = config.layers
  const detail = (layer: LayerType): string | null => {
    switch (layer) {
    case 'fractal':
      return getFractalFamily(config.fractal.family.value).label
    case 'orbit':
      return getOrbitType(config.orbit.kind.value).label
    case 'logo': {
      const { options, labels, value } = config.logo.type
      return labels?.[options.indexOf(value)] ?? null
    }
    case 'video':
      // Anyone can save a preset, so a clip that is not a name is skipped rather than trusted.
      return config.video.clips.filter((clip): clip is string => typeof clip === 'string').map(clipName).join(', ') || null
    default:
      return null
    }
  }
  const on = [...order].reverse().filter((id) => meta[id]?.enabled.value).map(layerType)
  return [...new Set(on)].map((layer) => ({ layer, detail: detail(layer) }))
}

/**
 * The clip screenshot that stands for a preset in the list: with Video on and no Orbit there are no particles, so its sprite says nothing
 * about the look. Null when Orbit is on, Video is off, or none of its clips has a screenshot (the live camera).
 */
export const presetVideoThumb = (outline: Outline, layers: readonly LayerSummary[]): string | null => {
  const has = (type: LayerType): boolean => layers.some(({ layer }) => layer === type)
  if (has('orbit') || !has('video')) return null
  const { clips } = normalizeLoadedPreset(outline).video
  const [thumb] = clips.flatMap((clip) => (typeof clip === 'string' ? clipThumbOf(clip)?.thumb ?? [] : []))
  return thumb ? `/${thumb}` : null
}

/** The colors a preset uses as a CSS gradient, for the strip under its image: the range it takes from its palette, at full strength like the palette picker. */
export const presetPaletteStrip = (outline: Outline): string => lutToCssGradient(buildRangeLut(normalizeLoadedPreset(outline).color))

/** How fast it moves: Speed sets the pace (0 to 20, default 2), and a strong Rotation either way spins it. */
const paceOf = (speed: number, rotation: number): string => {
  const pace = speed < 1 ? 'drifting' : speed < 3.5 ? 'steady' : speed < 8 ? 'fast' : 'frantic'
  return Math.abs(rotation) >= 6 ? `${pace} and spinning` : pace
}

/** The colors: muted or vivid by Saturation, banded with Hard Edge, and the palette's name. */
const colorsOf = (palette: string | undefined, saturation: number, hardEdge: boolean): string => {
  const name = palette === CUSTOM_PALETTE ? 'custom' : (palette && PALETTE_BY_ID[palette]?.label) ?? 'Rainbow'
  const strength = saturation < 0.3 ? 'muted ' : saturation > 0.75 ? 'vivid ' : ''
  return `${strength}${hardEdge ? 'banded ' : ''}${name} colors`
}

// The effects that are on, most telling first; only the first few are named, so the line stays two lines.
const EFFECT_WORDS = [
  ['shockwave', 'shockwaves on drops'],
  ['glow', 'glowing'],
  ['cyclone', 'swirling'],
  ['switcheroo', 'shape-shifting'],
  ['colorShift', 'color-shifting'],
  ['wobWob', 'wobbly'],
] as const
const MOST_EFFECTS = 3

/** Its feel, told from a few of its values: the pace, the effects that are on (the kaleidoscope first, with its mirror count) and the colors. */
export const describeFeel = (outline: Outline): string => {
  const { user, color, effects } = normalizeLoadedPreset(outline)
  const effectWords = [
    ...(effects.kaleidoscope.value ? [`${Math.round(effects.kaleidoscopeCount.value)}-way kaleidoscope`] : []),
    ...EFFECT_WORDS.filter(([key]) => effects[key].value).map(([, word]) => word),
  ].slice(0, MOST_EFFECTS)
  return [
    paceOf(user.speed.value, user.rotationSpeed.value),
    ...effectWords,
    colorsOf(color.palette.value[0], color.saturation.value, color.paletteHardEdge.value),
  ].join(', ')
}

/** What follows the preset's name on its line: each layer with its type, front first. Its feel goes on the line below. */
export const describeLayers = (layers: readonly LayerSummary[]): string =>
  layers.map(({ layer, detail }) => (detail ? `${LAYER_REGISTRY[layer].label} (${detail})` : LAYER_REGISTRY[layer].label)).join(', ')

/** Every layer any of the pack's presets uses, in the stack's usual order (front first). */
export const packLayers = (presetLayers: readonly (readonly LayerSummary[])[]): LayerType[] => {
  const used = new Set(presetLayers.flatMap((layers) => layers.map(({ layer }) => layer)))
  return (['logo', 'orbit', 'fractal', 'video'] as const).filter((layer) => used.has(layer))
}

/** The line after a pack's name: how many presets, the layers they use, and whether it is premium. */
export const describePack = (presetCount: number, layers: readonly LayerType[], premium: boolean): string => {
  const parts = [
    `${presetCount} preset${presetCount === 1 ? '' : 's'}`,
    ...(layers.length > 0 ? [layers.map((layer) => LAYER_REGISTRY[layer].label).join(', ')] : []),
    ...(premium ? ['Premium'] : []),
  ]
  return parts.join(' · ')
}
