import type { LayerType } from '../../config/configDefaults'

// The sub-tabs a layer's settings are split into: the same ones on its column in the expanded view, its page in the mobile menu and,
// for the logo, its sidebar body (docs/prd/layer-picker.md). Pure, so the flag's effect is tested without a DOM.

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

/**
 * A layer's sub-tabs, in order; the first is the one it opens on. Without the fractal Types (the `fractalTypes` flag) the fractal is its
 * Shape alone. Video is its clips alone, with no sub-tabs, unless it has its People tab (showsPeopleTab).
 */
export const layerSubTabs = (layer: LayerType, { fractalTypes, peopleTab }: { fractalTypes: boolean; peopleTab: boolean }): readonly LayerSubTab[] => {
  switch (layer) {
  case 'video':
    return peopleTab ? ['clips', 'people'] : []
  case 'fractal':
    return fractalTypes ? ['type', 'shape'] : ['shape']
  case 'orbit':
    return ['shape', 'particles', 'sprites']
  case 'logo':
    // Under the logo's Type picker: which image and where it sits, how it moves, and the Bloom shape's knobs.
    return ['image', 'motion', 'shape']
  default:
    return []
  }
}

/** Sub-tabs are shown only when there is more than one to pick from. */
export const showsSubTabs = (tabs: readonly LayerSubTab[]): boolean => tabs.length > 1

/** The sub-tab on show: the one picked if this layer has it, otherwise its first. */
export const resolveSubTab = (tabs: readonly LayerSubTab[], picked: LayerSubTab | null): LayerSubTab | null =>
  (picked !== null && tabs.includes(picked) ? picked : tabs[0] ?? null)
