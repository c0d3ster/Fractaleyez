import { afterEach, describe, expect, it } from 'vitest'

import { forgetMenuMemory, rememberedMenu, rememberedSliderItem, rememberMenu, rememberSliderItem } from './menuMemory'
import { CLOSED_MENU } from './menuSheetState'

afterEach(forgetMenuMemory)

describe('menu memory', () => {
  it('starts on the fresh closed menu', () => {
    expect(rememberedMenu()).toBe(CLOSED_MENU)
    expect(rememberedSliderItem('orbit')).toBeNull()
  })

  it('gives back the menu last left, closed', () => {
    rememberMenu({ open: true, tab: 'layers', layerPage: 'orbit', adding: false, subTab: 'particles', subTabs: { orbit: 'particles' } })
    expect(rememberedMenu()).toEqual({ open: false, tab: 'layers', layerPage: 'orbit', adding: false, subTab: 'particles', subTabs: { orbit: 'particles' } })
  })

  it('keeps one picked setting per section', () => {
    rememberSliderItem('orbit', 'c')
    rememberSliderItem('particle', 'levels')
    rememberSliderItem('orbit', 'd')
    expect(rememberedSliderItem('orbit')).toBe('d')
    expect(rememberedSliderItem('particle')).toBe('levels')
  })
})
