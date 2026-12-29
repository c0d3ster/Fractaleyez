import type { LayerType } from '../../config/configDefaults'
import { LAYER_REGISTRY } from '../../config/layers'
import type { LayerSubTab } from '../config/subTabs'

// The menu sheet's state (docs/mobile-design/MenuHalf.html): open or not, the active tab, and the layer page open inside the
// Layers tab. Pure, so the reducer and the sheet's geometry are tested without a DOM.
//
// Closing keeps where the menu was, so the next plain open lands back there (adjust, tap the visual to look, long-press to come
// back). A fresh page starts on Presets. Each layer page remembers its last sub-tab, also when it is opened by name.

export const MENU_TABS = ['presets', 'layers', 'color', 'effects', 'audio', 'camera'] as const
export type MenuTab = (typeof MENU_TABS)[number]

export const MENU_TAB_LABELS: Record<MenuTab, string> = {
  presets: 'Presets',
  layers: 'Layers',
  color: 'Color',
  effects: 'Effects',
  audio: 'Audio',
  camera: 'Camera',
}

export type MenuSheetState = {
  open: boolean
  tab: MenuTab
  /** A layer's page, shown in place of the Layers tab's rows; null on every other tab. */
  layerPage: LayerType | null
  /** The add grid, shown in place of the Layers tab's rows. Never together with a layer page. */
  adding: boolean
  /** The layer page's sub-tab picked by the user; null shows the page's first (`resolveSubTab`). */
  subTab: LayerSubTab | null
  /** The last sub-tab picked on each layer page, restored when that page opens again. */
  subTabs: Partial<Record<LayerType, LayerSubTab>>
}

export type MenuSheetAction =
  /** `page` from `openMenu`: a layer key opens that layer's page, `ADD_LAYER_PAGE` the add grid, a tab id that tab, anything else where the menu last was. */
  | { type: 'open'; page?: string }
  | { type: 'close' }
  | { type: 'tab'; tab: MenuTab }
  | { type: 'layerPage'; layer: LayerType }
  | { type: 'add' }
  | { type: 'back' }
  /** `layer`: only while that layer's page is the one open. */
  | { type: 'subTab'; subTab: LayerSubTab; layer?: LayerType }

/** A fresh page's menu: closed, and opening on Presets. */
export const CLOSED_MENU: MenuSheetState = { open: false, tab: 'presets', layerPage: null, adding: false, subTab: null, subTabs: {} }

/** The page name that opens the add grid through `openMenu` (the dock's +). */
export const ADD_LAYER_PAGE = 'add'

export const isLayerPage = (page: string | undefined): page is LayerType => page !== undefined && Object.prototype.hasOwnProperty.call(LAYER_REGISTRY, page)

export const isMenuTab = (page: string | undefined): page is MenuTab => MENU_TABS.some((tab) => tab === page)

export const menuSheetReducer = (state: MenuSheetState, action: MenuSheetAction): MenuSheetState => {
  switch (action.type) {
  case 'open':
    // A named layer or tab opens there; anything else reopens where the menu was left.
    if (isLayerPage(action.page)) return { ...state, open: true, tab: 'layers', layerPage: action.page, adding: false, subTab: state.subTabs[action.page] ?? null }
    if (action.page === ADD_LAYER_PAGE) return { ...state, open: true, tab: 'layers', layerPage: null, adding: true, subTab: null }
    if (isMenuTab(action.page)) return { ...state, open: true, tab: action.page, layerPage: null, adding: false, subTab: null }
    return state.open ? state : { ...state, open: true }
  case 'close':
    return state.open ? { ...state, open: false } : state
  case 'tab':
    return state.tab === action.tab && state.layerPage === null && !state.adding
      ? state
      : { ...state, tab: action.tab, layerPage: null, adding: false, subTab: null }
  case 'layerPage':
    // A page opens on the sub-tab it was left on, its first the first time.
    return { ...state, tab: 'layers', layerPage: action.layer, adding: false, subTab: state.subTabs[action.layer] ?? null }
  case 'add':
    return { ...state, tab: 'layers', layerPage: null, adding: true, subTab: null }
  case 'back':
    return state.layerPage === null && !state.adding ? state : { ...state, layerPage: null, adding: false, subTab: null }
  case 'subTab':
    return state.layerPage === null || state.subTab === action.subTab || (action.layer !== undefined && action.layer !== state.layerPage)
      ? state
      : { ...state, subTab: action.subTab, subTabs: { ...state.subTabs, [state.layerPage]: action.subTab } }
  default:
    return state
  }
}

/** How far down the sheet has to be dragged for letting go to close it. */
export const DRAG_CLOSE_PX = 80
/** A press on the sheet's top has to move this far down before it counts as a drag (and stops being a tap on a pill). */
export const DRAG_START_PX = 8

/** The sheet follows the finger down, never up past where it rests. */
export const dragOffset = (startY: number, y: number): number => Math.max(0, y - startY)

export const closesOnRelease = (offset: number): boolean => offset > DRAG_CLOSE_PX

type ScrollBox = { scrollLeft: number; viewWidth: number; left: number; width: number }

/**
 * The scrollLeft that brings an item of a sideways-scrolling row fully into view, with `margin` to spare, moving the row as
 * little as it can (unchanged when the item is already in view).
 */
export const scrollLeftToShow = ({ scrollLeft, viewWidth, left, width }: ScrollBox, margin = 0): number => {
  if (left - margin < scrollLeft) return Math.max(0, left - margin)
  if (left + width + margin > scrollLeft + viewWidth) return left + width + margin - viewWidth
  return scrollLeft
}
