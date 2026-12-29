import { describe, expect, it } from 'vitest'

import {
  ADD_LAYER_PAGE,
  CLOSED_MENU,
  closesOnRelease,
  DRAG_CLOSE_PX,
  dragOffset,
  isLayerPage,
  isMenuTab,
  type MenuSheetState,
  menuSheetReducer,
  scrollLeftToShow,
} from './menuSheetState'

const opened = (page?: string): MenuSheetState => menuSheetReducer(CLOSED_MENU, { type: 'open', page })

describe('menu sheet reducer', () => {
  const fresh = { subTabs: {} }

  it('opens on the Presets tab the first time, with no page given', () => {
    expect(opened()).toEqual({ open: true, tab: 'presets', layerPage: null, adding: false, subTab: null, ...fresh })
  })

  it('opens straight onto a layer page for a layer key', () => {
    expect(opened('orbit')).toEqual({ open: true, tab: 'layers', layerPage: 'orbit', adding: false, subTab: null, ...fresh })
  })

  it('opens on a named tab, and where it was for an unknown page', () => {
    expect(opened('camera')).toEqual({ open: true, tab: 'camera', layerPage: null, adding: false, subTab: null, ...fresh })
    expect(opened('nowhere')).toEqual({ open: true, tab: 'presets', layerPage: null, adding: false, subTab: null, ...fresh })
  })

  it('reopens on the tab it was closed on', () => {
    let state = menuSheetReducer(opened(), { type: 'tab', tab: 'audio' })
    state = menuSheetReducer(state, { type: 'close' })
    expect(state.open).toBe(false)
    expect(menuSheetReducer(state, { type: 'open' })).toEqual({ open: true, tab: 'audio', layerPage: null, adding: false, subTab: null, ...fresh })
  })

  it('reopens on the layer page and sub-tab it was closed on', () => {
    let state = menuSheetReducer(opened(), { type: 'layerPage', layer: 'orbit' })
    state = menuSheetReducer(state, { type: 'subTab', subTab: 'particles' })
    state = menuSheetReducer(state, { type: 'close' })
    expect(menuSheetReducer(state, { type: 'open' })).toEqual({ open: true, tab: 'layers', layerPage: 'orbit', adding: false, subTab: 'particles', subTabs: { orbit: 'particles' } })
  })

  it('opening again while open lands on the new page, and a plain open changes nothing', () => {
    const state = menuSheetReducer(opened('fractal'), { type: 'open', page: 'video' })
    expect(state).toEqual({ open: true, tab: 'layers', layerPage: 'video', adding: false, subTab: null, ...fresh })
    expect(menuSheetReducer(state, { type: 'open' })).toBe(state)
  })

  it('a tab switch leaves any layer page', () => {
    const state = menuSheetReducer(opened('logo'), { type: 'tab', tab: 'color' })
    expect(state).toEqual({ open: true, tab: 'color', layerPage: null, adding: false, subTab: null, ...fresh })
  })

  it('opens a layer page from the Layers tab, and back returns to the rows', () => {
    const page = menuSheetReducer(opened('layers'), { type: 'layerPage', layer: 'fractal' })
    expect(page).toEqual({ open: true, tab: 'layers', layerPage: 'fractal', adding: false, subTab: null, ...fresh })
    expect(menuSheetReducer(page, { type: 'back' })).toEqual({ open: true, tab: 'layers', layerPage: null, adding: false, subTab: null, ...fresh })
  })

  it('opens the add grid from the dock or the Layers tab, and back returns to the rows', () => {
    const grid = opened(ADD_LAYER_PAGE)
    expect(grid).toEqual({ open: true, tab: 'layers', layerPage: null, adding: true, subTab: null, ...fresh })
    expect(menuSheetReducer(opened('layers'), { type: 'add' })).toEqual(grid)
    expect(menuSheetReducer(opened('logo'), { type: 'add' })).toEqual(grid)
    expect(menuSheetReducer(grid, { type: 'back' })).toEqual(opened('layers'))
  })

  it('leaves the add grid for a layer page, a named page or a tab', () => {
    const grid = opened(ADD_LAYER_PAGE)
    expect(menuSheetReducer(grid, { type: 'layerPage', layer: 'logo' })).toEqual(opened('logo'))
    expect(menuSheetReducer(grid, { type: 'open', page: 'orbit' })).toEqual(opened('orbit'))
    expect(menuSheetReducer(grid, { type: 'open', page: 'camera' })).toEqual(opened('camera'))
    expect(menuSheetReducer(grid, { type: 'tab', tab: 'layers' })).toEqual(opened('layers'))
  })

  it('a page starts on its first sub-tab, then on the one it was left on', () => {
    const page = menuSheetReducer(opened('orbit'), { type: 'subTab', subTab: 'sprites' })
    expect(page.subTab).toBe('sprites')
    expect(menuSheetReducer(page, { type: 'layerPage', layer: 'logo' }).subTab).toBeNull()
    const back = menuSheetReducer(page, { type: 'back' })
    expect(back.subTab).toBeNull()
    expect(menuSheetReducer(back, { type: 'layerPage', layer: 'orbit' }).subTab).toBe('sprites')
    const away = menuSheetReducer(menuSheetReducer(page, { type: 'tab', tab: 'color' }), { type: 'close' })
    expect(menuSheetReducer(away, { type: 'open', page: 'orbit' }).subTab).toBe('sprites')
    expect(menuSheetReducer(away, { type: 'open', page: 'fractal' }).subTab).toBeNull()
  })

  it('remembers a sub-tab per page', () => {
    let state = menuSheetReducer(opened('orbit'), { type: 'subTab', subTab: 'particles' })
    state = menuSheetReducer(state, { type: 'layerPage', layer: 'logo' })
    state = menuSheetReducer(state, { type: 'subTab', subTab: 'shape' })
    expect(state.subTabs).toEqual({ orbit: 'particles', logo: 'shape' })
  })

  it('ignores a sub-tab with no layer page open', () => {
    const state = opened()
    expect(menuSheetReducer(state, { type: 'subTab', subTab: 'shape' })).toBe(state)
  })

  it('keeps the same state object for no-op actions', () => {
    const state = opened()
    expect(menuSheetReducer(state, { type: 'back' })).toBe(state)
    expect(menuSheetReducer(state, { type: 'tab', tab: 'presets' })).toBe(state)
    expect(menuSheetReducer(CLOSED_MENU, { type: 'close' })).toBe(CLOSED_MENU)
  })
})

describe('menu pages', () => {
  it('knows the layer keys and the tabs', () => {
    expect(['fractal', 'orbit', 'logo', 'video'].every(isLayerPage)).toBe(true)
    expect(isLayerPage('layers')).toBe(false)
    expect(isLayerPage('toString')).toBe(false)
    expect(isLayerPage(undefined)).toBe(false)
    expect(isMenuTab('presets')).toBe(true)
    expect(isMenuTab('fractal')).toBe(false)
  })
})

describe('drag to close', () => {
  it('follows the finger down only', () => {
    expect(dragOffset(100, 160)).toBe(60)
    expect(dragOffset(100, 40)).toBe(0)
  })

  it('closes only past the threshold', () => {
    expect(closesOnRelease(DRAG_CLOSE_PX)).toBe(false)
    expect(closesOnRelease(DRAG_CLOSE_PX + 1)).toBe(true)
  })
})

describe('scrollLeftToShow', () => {
  const view = { scrollLeft: 0, viewWidth: 300 }

  it('leaves the row alone when the item is in view', () => {
    expect(scrollLeftToShow({ ...view, left: 100, width: 80 }, 16)).toBe(0)
  })

  it('scrolls right just enough to show an item past the right edge', () => {
    expect(scrollLeftToShow({ ...view, left: 280, width: 80 }, 16)).toBe(76)
  })

  it('scrolls left to show an item before the left edge, never below 0', () => {
    expect(scrollLeftToShow({ scrollLeft: 200, viewWidth: 300, left: 120, width: 80 }, 16)).toBe(104)
    expect(scrollLeftToShow({ scrollLeft: 200, viewWidth: 300, left: 0, width: 80 }, 16)).toBe(0)
  })
})

describe('a sub-tab asked for by layer', () => {
  it('only shows on that layer\'s page', () => {
    const onOrbit = menuSheetReducer(CLOSED_MENU, { type: 'open', page: 'orbit' })
    expect(menuSheetReducer(onOrbit, { type: 'subTab', subTab: 'sprites', layer: 'orbit' }).subTab).toBe('sprites')
    expect(menuSheetReducer(onOrbit, { type: 'subTab', subTab: 'image', layer: 'logo' })).toBe(onOrbit)
  })
})
