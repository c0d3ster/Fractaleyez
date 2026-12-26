import { AppConfig, LayerId, LayerType } from './configDefaults'
import { layerConfig } from './layers.config'

export type GlobalKey = 'user' | 'color' | 'effects' | 'audio'
export type DisplayKey = GlobalKey | LayerType

/** What the add list groups layer types by. */
export type LayerCategory = 'shapes' | 'atmosphere' | 'sound' | 'media'

/** The color of a layer's icon while the layer is on; an off layer's is grey. */
export const LAYER_CATEGORY_COLORS: Readonly<Record<LayerCategory, string>> = {
  shapes: '#a78bfa',
  atmosphere: '#d97706',
  sound: '#22d3ee',
  media: '#e5e7eb',
}

/** Names a layer type's icon; every surface draws the same one. */
export type LayerIconName = 'fractal' | 'orbit' | 'space' | 'elements' | 'frequency' | 'video' | 'logo'

export type LayerDescriptor = {
  key: LayerType
  label: string
  /** One key per layer, a key column per category. S, X and F are kept for Space, Elements and Frequency. */
  hotkey: string
  hasBody: boolean
  category: LayerCategory
  icon: LayerIconName
  /** The one line the add list shows. */
  description: string
  /** Config sections rendered in this layer's popup column. */
  popupColumn: (keyof AppConfig)[]
}

export const LAYER_REGISTRY: Record<LayerType, LayerDescriptor> = {
  video: {
    key: 'video', label: 'Video', hotkey: 'v', hasBody: true, category: 'media', icon: 'video',
    description: 'Clips or live camera, solo or mixed', popupColumn: ['video', 'people'],
  },
  fractal: {
    key: 'fractal', label: 'Fractal', hotkey: 'a', hasBody: true, category: 'shapes', icon: 'fractal',
    description: 'Julia sets and endless zoom', popupColumn: ['fractal'],
  },
  orbit: {
    key: 'orbit', label: 'Orbit', hotkey: 'z', hasBody: true, category: 'shapes', icon: 'orbit',
    description: 'Attractor particles in a tunnel', popupColumn: ['orbit', 'particle'],
  },
  logo: {
    key: 'logo', label: 'Logo', hotkey: 'g', hasBody: true, category: 'media', icon: 'logo',
    description: 'Your mark, beat-reactive', popupColumn: ['logo'],
  },
}

const LAYER_CATEGORY_LABELS: Readonly<Record<LayerCategory, string>> = {
  shapes: 'Shapes',
  atmosphere: 'Atmosphere',
  sound: 'Sound',
  media: 'Media',
}

const LAYER_CATEGORIES: readonly LayerCategory[] = ['shapes', 'atmosphere', 'sound', 'media']

export type LayerGroup = { category: LayerCategory; label: string; layers: readonly LayerDescriptor[] }

/** The layer types by category, as the add lists show them. A category without any layer is left out. */
export const LAYER_GROUPS: readonly LayerGroup[] = LAYER_CATEGORIES
  .map((category) => ({
    category,
    label: LAYER_CATEGORY_LABELS[category],
    layers: Object.values(LAYER_REGISTRY).filter((layer) => layer.category === category),
  }))
  .filter(({ layers }) => layers.length > 0)

const GROUP_COLUMNS: readonly (readonly LayerCategory[])[] = [['shapes', 'atmosphere'], ['sound', 'media']]

/** The same groups for a list wide enough for two columns: Shapes and Atmosphere, then Sound and Media. */
export const LAYER_GROUP_COLUMNS: readonly (readonly LayerGroup[])[] = GROUP_COLUMNS
  .map((categories) => LAYER_GROUPS.filter(({ category }) => categories.includes(category)))

/** Global (non-layer) entries. */
export const GLOBAL_ENTRIES: Record<GlobalKey, { key: GlobalKey; label: string; sections: (keyof AppConfig)[] }> = {
  user: { key: 'user', label: 'User', sections: ['user'] },
  color: { key: 'color', label: 'Color', sections: ['color'] },
  effects: { key: 'effects', label: 'Effects', sections: ['effects'] },
  audio: { key: 'audio', label: 'Audio', sections: ['audio'] },
}

/** The global sections, in the order every surface shows them. */
export const GLOBAL_ORDER: readonly GlobalKey[] = ['user', 'color', 'effects', 'audio']

export const isLayerType = (key: string): key is LayerType => Object.prototype.hasOwnProperty.call(LAYER_REGISTRY, key)

/** Config sections for a display entry, in render order. */
export const getEntrySections = (key: DisplayKey): (keyof AppConfig)[] =>
  isLayerType(key) ? LAYER_REGISTRY[key].popupColumn : GLOBAL_ENTRIES[key].sections

/** Every layer type, in the order a stack holds them unless it says otherwise (back to front). */
export const DEFAULT_LAYER_ORDER: LayerType[] = [...layerConfig.ORDER_DEFAULT]

/** The type of a layer instance: `orbit` for both `orbit` and `orbit-2`. */
export const layerType = (id: LayerId): LayerType => {
  if (isLayerType(id)) return id
  const type = id.slice(0, id.lastIndexOf('-'))
  if (!isLayerType(type)) throw new Error(`Unknown layer "${id}"`)
  return type
}
