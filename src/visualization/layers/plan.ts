import { BlendMode, LayerId, LayerRegion, LayersConfigSection } from '../../config/configDefaults'

export type LayerPlanEntry = {
  key: LayerId
  opacity: number
  blendMode: BlendMode
  region: LayerRegion
}

/** Opacity a layer is heading toward: its configured opacity if enabled, else 0 (a layer that left the stack is never enabled). */
export const targetOpacity = (
  meta: LayersConfigSection['meta'],
  key: LayerId,
): number => (meta[key]?.enabled.value ? meta[key].opacity.value : 0)

/**
 * The layers to draw this frame, front to back (the compositor's accumulation order). A layer at zero opacity is
 * left out entirely, so it costs no render and takes no composite slot. `effective` overrides the target opacity
 * for layers mid-fade.
 */
export const planLayers = (
  order: readonly LayerId[],
  meta: LayersConfigSection['meta'],
  effective: Partial<Record<LayerId, number>> = {},
): LayerPlanEntry[] =>
  [...order]
    .reverse()
    .map((key) => ({
      key,
      opacity: effective[key] ?? targetOpacity(meta, key),
      blendMode: meta[key]?.blendMode ?? 'mask',
      region: meta[key]?.region ?? 'everywhere',
    }))
    .filter(({ opacity }) => opacity > 0)

/** Whether anything drawn this frame needs to know where the people are. */
export const usesRegions = (planned: readonly LayerPlanEntry[]): boolean => planned.some(({ region }) => region !== 'everywhere')
