import type { LayersConfigSection, LayerType } from '../config/configDefaults'
import { ALL_EFFECT_KEYS } from '../config/effects'
import { isTypeOn } from '../config/layerStack'
import { LAYER_REGISTRY } from '../config/layers'
import { isLiveClip } from '../config/video.config'
import type { TourEvent, TourPick } from './tourEvents'

// Which config changes are something the tour follows. ConfigProvider asks as it makes them.

const PICK_ITEMS: Readonly<Record<string, TourPick>> = {
  'fractal.family': 'fractalType',
  'fractal.tour': 'shape',
  'orbit.kind': 'orbitType',
  'logo.type': 'logoType',
}

const LAYER_TYPES: readonly LayerType[] = Object.values(LAYER_REGISTRY).map(({ key }) => key)

/** One config item set by its control: a Type, a shape or an effect's switch. Null for the rest. */
export const itemEvent = (category: string, item: string, value: string | boolean | number): TourEvent | null => {
  if (category === 'effects') {
    const effect = ALL_EFFECT_KEYS.find((key) => key === item)
    return effect && typeof value === 'boolean' ? { type: 'effect', effect, on: value } : null
  }
  const pick = PICK_ITEMS[`${category}.${item}`]
  return pick ? { type: 'pick', pick } : null
}

/** The layers a change of the stack switched on or off. */
export const layerEvents = (before: LayersConfigSection, after: LayersConfigSection): TourEvent[] =>
  LAYER_TYPES
    .filter((layer) => isTypeOn(before, layer) !== isTypeOn(after, layer))
    .map((layer) => ({ type: 'layer', layer, on: isTypeOn(after, layer) }))

/** A clip or the camera that was not on before. Taking one out is not a pick. */
export const clipEvent = (before: readonly string[], after: readonly string[]): TourEvent | null => {
  const added = after.filter((clip) => !before.includes(clip))
  if (added.length === 0) return null
  return { type: 'pick', pick: added.some(isLiveClip) ? 'camera' : 'clip' }
}
