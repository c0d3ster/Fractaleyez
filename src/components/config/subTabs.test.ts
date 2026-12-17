import { describe, expect, it } from 'vitest'

import { layerSubTabs, resolveSubTab, showsSubTabs } from './subTabs'

describe('layer sub-tabs', () => {
  it('gives each layer its sub-tabs in the designs\' order', () => {
    expect(layerSubTabs('fractal', true)).toEqual(['type', 'shape'])
    expect(layerSubTabs('orbit', true)).toEqual(['shape', 'particles', 'sprites'])
    expect(layerSubTabs('logo', true)).toEqual(['image', 'motion', 'shape'])
    expect(layerSubTabs('video', true)).toEqual([])
  })

  it('drops the fractal Type tab, and with it the sub-tabs, when the Types are off', () => {
    const tabs = layerSubTabs('fractal', false)
    expect(tabs).toEqual(['shape'])
    expect(showsSubTabs(tabs)).toBe(false)
    expect(showsSubTabs(layerSubTabs('fractal', true))).toBe(true)
    expect(showsSubTabs(layerSubTabs('video', true))).toBe(false)
  })

  it('shows the picked sub-tab, or the layer\'s first when it lacks it', () => {
    expect(resolveSubTab(['shape', 'particles', 'sprites'], null)).toBe('shape')
    expect(resolveSubTab(['shape', 'particles', 'sprites'], 'sprites')).toBe('sprites')
    // Picked Type, then the flag turned off: Shape is all there is.
    expect(resolveSubTab(['shape'], 'type')).toBe('shape')
    expect(resolveSubTab([], 'shape')).toBeNull()
  })
})
