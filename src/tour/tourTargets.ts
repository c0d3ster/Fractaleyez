import type { LayerType } from '../config/configDefaults'
import type { EffectSwitchKey } from '../config/effects'
import type { GlobalKey } from '../config/layers'

/**
 * What the eye can point at, by the name in `data-tour`. A control has the same name in the sidebar and in the menu sheet, so a step names it
 * once: the one that is on screen is found.
 */
export type TourTarget =
  /** A section of the sidebar, or a layer's page in the menu sheet. */
  | `section-${GlobalKey | LayerType}`
  | 'layers'
  /** A layer's own row where the stack is listed on a phone (on desktop its section is the row). */
  | `layer-${LayerType}`
  /** A layer's blend picker and region. */
  | `blend-${LayerType}`
  | `types-${'fractal' | 'orbit' | 'logo'}`
  | 'shapes'
  | 'sprites'
  | 'logo-images'
  | 'clips'
  | 'camera'
  | 'effects'
  | 'palettes'
  | 'save'
  | 'popout'
  | `dock-${LayerType | EffectSwitchKey}`
  | 'dock-menu'
  | 'menu-sheet'

/** Spread on the element: `<div {...tourTarget('palettes')}>`. */
export const tourTarget = (name: TourTarget): { 'data-tour': TourTarget } => ({ 'data-tour': name })
