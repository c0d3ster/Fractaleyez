import type { LayersConfigSection, LayerType } from '../config/configDefaults'
import { ALL_EFFECT_KEYS } from '../config/effects'
import { isTypeOn } from '../config/layerStack'
import { LAYER_REGISTRY } from '../config/layers'
import { isLiveClip } from '../config/video.config'
import { ORBIT_KNOBS } from '../visualization/orbit-types'
import type { TourEvent, TourPick } from './tourEvents'

// Which config changes are something the tour follows. ConfigProvider asks as it makes them.

const PICK_ITEMS: Readonly<Record<string, TourPick>> = {
  'fractal.family': 'fractalType',
  // Morph. A named shape moves it too and says so itself (ShapePad).
  'fractal.tour': 'glide',
  'orbit.kind': 'orbitType',
  ...Object.fromEntries(ORBIT_KNOBS.map((knob) => [`orbit.${knob}`, 'knob' as const])),
  'logo.type': 'logoType',
}

const LAYER_TYPES: readonly LayerType[] = Object.values(LAYER_REGISTRY).map(({ key }) => key)

/** One config item set by its control: a Type, Morph, an orbit knob or an effect's switch. Null for the rest. */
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

/** The clips as a visitor left them. Any change is a pick, taking one out too, unless none is left. */
export const clipEvent = (after: readonly string[]): TourEvent | null => {
  if (after.length === 0) return null
  return { type: 'pick', pick: after.some(isLiveClip) ? 'camera' : 'clip' }
}
