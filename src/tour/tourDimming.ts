import type { LayerMeta, LayersConfigSection, LayerType } from '../config/configDefaults'
import { isLayerOn, isTypeOn } from '../config/layerStack'
import { layerType } from '../config/layers'

/** What is left of the opacity of a layer behind the one being worked on. */
export const DIMMED = 0.22

/** What each layer's opacity is multiplied by. Nothing dims while the layer being worked on is off, or only faint layers would be left. */
export const dimMultiplier = (layers: LayersConfigSection, layer: LayerType, focus: LayerType | null): number =>
  focus === null || layer === focus || !isTypeOn(layers, focus) ? 1 : DIMMED

const withOpacity = (meta: LayerMeta, multiplier: number): LayerMeta => ({ ...meta, opacity: { ...meta.opacity, value: meta.opacity.value * multiplier } })

/**
 * The tour's dimming, applied to what the pipeline hands the compositor, which eases to it like to any other change of opacity. The config
 * itself never has it, so it can't reach a preset, the menu or a reset.
 */
export class TourDimming {
  private focus: LayerType | null = null
  private last: { layers: LayersConfigSection; focus: LayerType; meta: LayersConfigSection['meta'] } | null = null

  /** The layer being worked on, or null for every layer at its own opacity. */
  setFocus = (focus: LayerType | null): void => {
    this.focus = focus
    if (focus === null) this.last = null
  }

  /** `layers.meta` as it should be drawn. Runs every frame, so it only builds a new one when the layers or the focus changed. */
  apply = (layers: LayersConfigSection): LayersConfigSection['meta'] => {
    const { focus, last } = this
    if (focus === null) return layers.meta
    if (last?.layers === layers && last.focus === focus) return last.meta
    const meta = { ...layers.meta }
    layers.order.forEach((id) => {
      const own = meta[id]
      const multiplier = dimMultiplier(layers, layerType(id), focus)
      if (own && multiplier !== 1 && isLayerOn(layers, id)) meta[id] = withOpacity(own, multiplier)
    })
    this.last = { layers, focus, meta }
    return meta
  }
}

export const tourDimming = new TourDimming()
