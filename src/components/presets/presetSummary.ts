import { type ColorConfigSection, type LayerRegion, type LayerType } from '../../config/configDefaults'
import { LAYER_REGISTRY, layerType } from '../../config/layers'
import { logoConfig } from '../../config/logo.config'
import { buildColorState } from '../../config/colorState'
import { lutToCssGradient } from '../../config/paletteLut'
import { CUSTOM_PALETTE, PALETTE_BY_ID } from '../../config/palettes'
import { normalizeLoadedPreset, readPreset } from '../../config/loadedPreset'
import type { StoredShape } from '../../config/storedConfig'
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
    fractal: pick(stored.fractal, ['family', 'tour', 'shapeRe', 'shapeIm']),
    particle: pick(stored.particle, ['particles', 'particleSize', 'saturation']),
    orbit: pick(stored.orbit, ['kind']),
    logo: pick(stored.logo, ['type', 'zoom', 'sprite', 'size']),
    video: pick(stored.video, ['clips']),
    user: pick(stored.user, ['speed', 'rotationSpeed']),
    color: pick(stored.color, ['palette', 'saturation', 'paletteHardEdge', 'customStops', 'rangeStart', 'rangeEnd', 'paletteReverse', 'paletteCycles', 'palettePhase']),
    effects: pick(stored.effects, ['kaleidoscope', 'kaleidoscopeCount', 'shockwave', 'rgbShift', 'glow', 'cyclone', 'wobWob', 'switcheroo', 'colorShift']),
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

/** A small drawing of a preset's fractal Type, at its shape and in its colors. */
export type FractalPicture = {
  kind: 'fractal'
  family: number
  tour: number
  /** The shape it was picked at by hand, in place of `tour`. */
  shape: StoredShape | null
  color: ColorConfigSection
  /** Where the fractal shows. The camera has no picture to show in a list, so a drawn person stands in for it. */
  shows: LayerRegion
  /** Whether the camera's picture shows around a fractal that is only on people. */
  showsRoom: boolean
  /** The people cut out of the preset's clip, to put in front of a fractal that is only behind them. */
  people: string | null
}

/** What stands for a preset in the list. A `sprite` of null is the one stored with it, and `blank` is a black square. */
export type PresetPictureSource = { kind: 'sprite'; sprite: string | null } | { kind: 'clip'; src: string } | { kind: 'blank' } | FractalPicture

// How far ahead of the camera the particles that Orbit's size is judged by are, in the scene's units: the near ones, which the fog has
// barely dimmed. Set so that particles of Size 50 are as big as a logo of the default Size.
const NEAR_PARTICLE_DEPTH = 83

/** How tall a near particle is drawn, as a share of the view's height: three.js draws a point `size * viewHeight / 2 / depth` pixels across. */
export const particleRenderedSize = (particleSize: number): number => particleSize / (2 * NEAR_PARTICLE_DEPTH)

/** How tall the logo is drawn, as a share of the view's height. Zoom and the Bloom shapes are built around a logo of this size too. */
export const logoRenderedSize = (logoSize: number): number => logoConfig.baseHeightFraction * logoSize

// How big a logo or the particles in front of the fractal must be drawn to take the picture from it: the logo at its default Size.
const LEAD_SIZE = logoRenderedSize(logoConfig.size_DEFAULT)

/**
 * Picks what a preset's small picture shows, from what fills most of the frame. A clip leads only when Video is the front layer: further
 * back it is seen through whatever is in front of it. Then the fractal (with the clip's people cut out in front when it is only behind
 * them), unless a logo or particles in front of it are drawn at least LEAD_SIZE. Then the logo or the particles, whichever is drawn bigger
 * (how many particles there are does not count), then a clip further back. A preset with no layer on shows nothing, so its picture is black.
 */
export const presetPicture = (outline: Outline, layers: readonly LayerSummary[]): PresetPictureSource => {
  const has = (type: LayerType): boolean => layers.some(({ layer }) => layer === type)
  const stored: PresetPictureSource = { kind: 'sprite', sprite: null }
  if (layers.length === 0) return { kind: 'blank' }
  const { color, fractal, layers: { meta }, logo, particle, video } = normalizeLoadedPreset(outline)
  const clip = has('video') ? video.clips.map((name) => (typeof name === 'string' ? clipThumbOf(name) : undefined)).find((thumb) => thumb !== undefined) : undefined
  const clipPicture: PresetPictureSource | undefined = clip && { kind: 'clip', src: `/${clip.thumb}` }
  // A clip with nobody in it has no people to draw on or around: a fractal behind them fills the frame, and one on them is not seen.
  const nobody = clip !== undefined && !clip.people
  const { region } = meta.fractal
  // With no Video layer there is nobody to find, so a region draws as Everywhere.
  const shows = !has('video') || (nobody && region === 'background') ? 'everywhere' : region
  const people = has('fractal') && shows === 'background' && clip?.people ? `/${clip.people}` : null
  if (clipPicture && layers[0]?.layer === 'video' && !people) return clipPicture
  const fractalAt = has('fractal') && !(nobody && shows === 'people') ? layers.findIndex(({ layer }) => layer === 'fractal') : -1
  const [logoSprite] = logo.sprite.value
  // How big each is drawn, or 0 when it is off or the fractal keeps the picture from it: behind the fractal, or too small in front of it.
  const sizeOf = (type: LayerType, size: number): number => {
    const at = layers.findIndex(({ layer }) => layer === type)
    if (at === -1) return 0
    return fractalAt === -1 || (at < fractalAt && size >= LEAD_SIZE) ? size : 0
  }
  const logoSize = logoSprite ? sizeOf('logo', logoRenderedSize(logo.size.value)) : 0
  const particleSize = sizeOf('orbit', particleRenderedSize(particle.particleSize.value))
  // The stored sprite is the preset's first particle.
  if (particleSize > 0 && particleSize >= logoSize) return stored
  if (logoSize > 0 && logoSprite) return { kind: 'sprite', sprite: logoSprite }
  if (fractalAt !== -1) return { kind: 'fractal', family: fractal.family.value, tour: fractal.tour.value, shape: readPreset(outline).start.shape, color, shows, showsRoom: meta.video.region !== 'people', people }
  return clipPicture ?? stored
}

/**
 * The colors a preset plays as a CSS gradient, for the strip along its image, read the way the fractal reads them: the range it takes from
 * its palette, out and back unless Hard Edge leaves the seam, starting at its Phase and run through once per Cycle, as strong as its
 * Saturation makes it. Under one Cycle it still shows the whole pass, since the visuals drift through all of it. Null at Saturation 0,
 * where no palette color is left and particles show in their image's own colors.
 */
export const presetPaletteStrip = (outline: Outline): string | null => {
  const { lut, phase, cycles, saturation } = buildColorState(normalizeLoadedPreset(outline).color)
  return saturation > 0 ? lutToCssGradient(lut, phase, Math.max(cycles, 1), saturation) : null
}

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
  ['rgbShift', 'split colors'],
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
