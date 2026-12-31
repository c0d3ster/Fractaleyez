import type { LayerType } from '../../config/configDefaults'

// The sub-tabs a layer's settings are split into: the same ones on its column in the expanded view, its page in the mobile menu and,
// for the logo, its sidebar body (docs/prd/layer-picker.md). Pure, so they are tested without a DOM.

export type LayerSubTab = 'type' | 'shape' | 'particles' | 'sprites' | 'image' | 'motion' | 'clips' | 'people'

export const SUB_TAB_LABELS: Record<LayerSubTab, string> = {
  type: 'Type',
  shape: 'Shape',
  particles: 'Particles',
  sprites: 'Sprites',
  image: 'Image',
  motion: 'Motion',
  clips: 'Clips',
  people: 'People',
}

/** Each layer's sub-tabs, in order; the first is the one it opens on. */
export const LAYER_SUB_TABS: Record<LayerType, readonly [LayerSubTab, ...LayerSubTab[]]> = {
  video: ['clips', 'people'],
  fractal: ['type', 'shape'],
  orbit: ['shape', 'particles', 'sprites'],
  // Under the logo's Type picker: which image and where it sits, how it moves, and the Bloom shape's knobs.
  logo: ['image', 'motion', 'shape'],
}

/** The sub-tab on show: the one picked if this layer has it, otherwise its first. */
export const resolveSubTab = (layer: LayerType, picked: LayerSubTab | null): LayerSubTab => {
  const tabs = LAYER_SUB_TABS[layer]
  return picked !== null && tabs.includes(picked) ? picked : tabs[0]
}
