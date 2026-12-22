import { LayerId, LayerMeta, LayerType, LayersConfigSection } from './configDefaults'
import { DEFAULT_LAYER_ORDER, layerType } from './layers'

// The stack (`layers.order`) and what can be done to it. `layers.meta` also keeps the opacity, blend mode and region of a layer that is not in the
// stack, so adding it again brings them back; `enabled` is always false for those, so reading it alone says whether a layer is on.

const withEnabled = (meta: LayerMeta, enabled: boolean): LayerMeta => ({ ...meta, enabled: { ...meta.enabled, value: enabled } })

const withMetaEnabled = ({ order, meta }: LayersConfigSection, id: LayerId, enabled: boolean): LayersConfigSection => {
  const current = meta[id]
  return current ? { order, meta: { ...meta, [id]: withEnabled(current, enabled) } } : { order, meta }
}

/** A layer's switch, opacity, blend mode and region. Only a type's first layer is sure to have its own; a later one without any reads its type's. */
export const layerMeta = ({ meta }: LayersConfigSection, id: LayerId): LayerMeta => meta[id] ?? meta[layerType(id)]

export const isLayerOn = ({ meta }: LayersConfigSection, id: LayerId): boolean => meta[id]?.enabled.value === true

/** Whether any layer of this type is on. */
export const isTypeOn = (layers: LayersConfigSection, type: LayerType): boolean =>
  layers.order.some((id) => layerType(id) === type && isLayerOn(layers, id))

export const hasType = ({ order }: LayersConfigSection, type: LayerType): boolean => order.some((id) => layerType(id) === type)

/** Puts a layer of this type at the front, on, with the opacity, blend mode and region it last had. Null when the stack already has one: for now it holds one of each type. */
export const addToStack = (layers: LayersConfigSection, type: LayerType): LayersConfigSection | null =>
  hasType(layers, type) ? null : withMetaEnabled({ ...layers, order: [...layers.order, type] }, type, true)

/** Takes a layer out of the stack. Its sections, opacity, blend mode and region stay in the config. */
export const removeFromStack = (layers: LayersConfigSection, id: LayerId): LayersConfigSection =>
  layers.order.includes(id) ? withMetaEnabled({ ...layers, order: layers.order.filter((other) => other !== id) }, id, false) : layers

/** A layer taken out of the stack, with what it takes to put it back: where it was (0 is the back) and whether it was on. Its opacity, blend mode and region stay in `layers.meta`. */
export type RemovedLayer = { id: LayerId; index: number; enabled: boolean }

/** What `restoreToStack` needs to undo removing this layer, read before it goes. Null when it is not in the stack. */
export const readRemovable = (layers: LayersConfigSection, id: LayerId): RemovedLayer | null => {
  const index = layers.order.indexOf(id)
  return index === -1 ? null : { id, index, enabled: isLayerOn(layers, id) }
}

/** Puts a removed layer back in its place, on if it was. Its opacity, blend mode and region are whatever they are now, so a change made while it was out is kept. Leaves the stack alone when a layer of its type has come in since. */
export const restoreToStack = (layers: LayersConfigSection, { id, index, enabled }: RemovedLayer): LayersConfigSection =>
  hasType(layers, layerType(id)) ? layers : moveInStack(withMetaEnabled({ ...layers, order: [...layers.order, id] }, id, enabled), id, index)

const defaultRank = (id: LayerId): number => DEFAULT_LAYER_ORDER.indexOf(layerType(id))

/** Where a layer that is not in the stack goes when it is simply switched on: the slot it holds in the default order, not the front. */
const withDefaultSlot = (order: LayerId[], id: LayerId): LayerId[] => {
  const slot = order.filter((other) => defaultRank(other) < defaultRank(id)).length
  return [...order.slice(0, slot), id, ...order.slice(slot)]
}

/**
 * Switches a layer on or off in place. Switching on one that is not in the stack brings it in at its default slot, since the surfaces that
 * still list every type (and the layer hotkeys) have a switch for it.
 */
export const setEnabledInStack = (layers: LayersConfigSection, id: LayerId, enabled: boolean): LayersConfigSection => {
  if (layers.order.includes(id)) return withMetaEnabled(layers, id, enabled)
  return enabled ? withMetaEnabled({ ...layers, order: withDefaultSlot(layers.order, id) }, id, true) : layers
}

/** Moves a layer to `toIndex` (0 is the back), held inside the stack. */
export const moveInStack = (layers: LayersConfigSection, id: LayerId, toIndex: number): LayersConfigSection => {
  if (!layers.order.includes(id)) return layers
  const order = layers.order.filter((other) => other !== id)
  order.splice(Math.min(Math.max(toIndex, 0), order.length), 0, id)
  return { ...layers, order }
}
