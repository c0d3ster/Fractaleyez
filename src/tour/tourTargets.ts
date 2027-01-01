import type { LayerType } from '../config/configDefaults'
import type { EffectSwitchKey } from '../config/effects'
import type { GlobalKey } from '../config/layers'
import type { LayerSubTab } from '../components/config/subTabs'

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
  /** The icon on a layer's header that turns it on. */
  | `switch-${LayerType}`
  /** A layer's sub-tab button. */
  | `tab-${LayerType}-${LayerSubTab}`
  /** A layer's blend picker and region. */
  | `blend-${LayerType}`
  /** The button that says where a layer shows. */
  | `region-${LayerType}`
  | `types-${'fractal' | 'orbit' | 'logo'}`
  | 'shapes'
  /** The Morph slider and the Shape pad. */
  | 'morph'
  /** The orbit's five knobs. */
  | 'knobs'
  | 'logo-images'
  | 'clips'
  | 'camera'
  /** The User section's pad, which shows where the camera is. */
  | 'camera-pad'
  | 'effects'
  | 'palettes'
  | 'save'
  | 'popout'
  | `dock-${LayerType | EffectSwitchKey}`
  /** The dock's row of layer buttons, and its row of effect buttons. */
  | 'dock-layers'
  | 'dock-effects'
  | 'dock-menu'
  | 'menu-sheet'
  /** The way to the menu sheet's list of layers: its tab, or a layer page's back button. */
  | 'menu-layers'
  /** The menu sheet's other tabs that a step is under. */
  | 'menu-color'
  | 'menu-effects'
  /** The preset a tour saved, in the list. */
  | 'saved-preset'
  /** The sign-in or the avatar, top right. Shown while it is pointed at, though it hides by default. */
  | 'account'
  /** The tab that opens the closed sidebar. */
  | 'sidebar-tab'

/** Spread on the element: `<div {...tourTarget('palettes')}>`. */
export const tourTarget = (name: TourTarget): { 'data-tour': TourTarget } => ({ 'data-tour': name })
