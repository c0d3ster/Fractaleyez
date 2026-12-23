import { LAYER_REGIONS, LayerRegion, LayersConfigSection } from '../../config/configDefaults'
import { layerMeta } from '../../config/layerStack'
import type { CameraStatus } from '../../visualization/camera-source'

// What the region button says and when it shows, kept apart from the component (LayerRegionButton.tsx) so it can be tested without a page.

const REGION_LABELS: Record<LayerRegion, string> = {
  everywhere: 'Everywhere',
  people: 'People',
  background: 'Background',
}

const REGION_INFO: Record<LayerRegion, string> = {
  everywhere: 'Region: Everywhere. This layer fills the whole frame. Click to show it only on people',
  people: 'Region: People. This layer shows only on the people on camera. Click to show it only behind them',
  background: 'Region: Background. This layer shows everywhere but on the people on camera. Click to fill the whole frame',
}

/** The region a click moves to: Everywhere, People, Background, and round again. */
export const nextRegion = (region: LayerRegion): LayerRegion =>
  LAYER_REGIONS[(LAYER_REGIONS.indexOf(region) + 1) % LAYER_REGIONS.length] ?? 'everywhere'

/** The button's name for a screen reader, which holds its state: "Fractal region: People". */
export const regionButtonLabel = (layerLabel: string, region: LayerRegion): string => `${layerLabel} region: ${REGION_LABELS[region]}`

export const regionInfo = (region: LayerRegion): string => REGION_INFO[region]

/** Whether any layer in the stack is limited to a region. One out of the stack keeps its region but doesn't count. */
export const stackUsesRegion = (layers: LayersConfigSection): boolean =>
  layers.order.some((id) => layerMeta(layers, id).region !== 'everywhere')

type RegionButtonConditions = {
  flagOn: boolean
  /** 'retrying' is a wanted camera that is down and being tried again. */
  camera: CameraStatus | 'retrying'
  /** The layers now. */
  current: LayersConfigSection
  /** The layers as the loaded preset had them. They keep the button in place when a click takes its only region back to Everywhere. */
  loaded: LayersConfigSection
}

// The loaded layers under which a region was last in use. A preset load brings other ones, which ends it.
let regionUsedUnder: LayersConfigSection | null = null

/** Whether the layers show their region button. It is the same answer for every layer. */
export const showsRegionButton = ({ flagOn, camera, current, loaded }: RegionButtonConditions): boolean => {
  if (!flagOn) return false
  // Remembered so that a click back to Everywhere doesn't take the button from under the pointer.
  if (stackUsesRegion(current) || stackUsesRegion(loaded)) regionUsedUnder = loaded
  return camera === 'starting' || camera === 'live' || camera === 'retrying' || regionUsedUnder === loaded
}
