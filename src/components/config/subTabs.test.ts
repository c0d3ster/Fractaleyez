import { describe, expect, it } from 'vitest'

import { layerSubTabs, resolveSubTab, showsSubTabs } from './subTabs'

const ON = { fractalTypes: true, peopleTab: false }

describe('layer sub-tabs', () => {
  it('gives each layer its sub-tabs in the designs\' order', () => {
    expect(layerSubTabs('fractal', ON)).toEqual(['type', 'shape'])
    expect(layerSubTabs('orbit', ON)).toEqual(['shape', 'particles', 'sprites'])
    expect(layerSubTabs('logo', ON)).toEqual(['image', 'motion', 'shape'])
    expect(layerSubTabs('video', ON)).toEqual([])
  })

  it('drops the fractal Type tab, and with it the sub-tabs, when the Types are off', () => {
    const tabs = layerSubTabs('fractal', { ...ON, fractalTypes: false })
    expect(tabs).toEqual(['shape'])
    expect(showsSubTabs(tabs)).toBe(false)
    expect(showsSubTabs(layerSubTabs('fractal', ON))).toBe(true)
    expect(showsSubTabs(layerSubTabs('video', ON))).toBe(false)
  })

  it('gives Video its Clips and People tabs only when it has the People tab, and opens on Clips', () => {
    const tabs = layerSubTabs('video', { ...ON, peopleTab: true })
    expect(tabs).toEqual(['clips', 'people'])
    expect(showsSubTabs(tabs)).toBe(true)
    expect(resolveSubTab(tabs, null)).toBe('clips')
    // People was open, then a preset without an effect loaded with the flag off: back to the clips.
    expect(resolveSubTab(layerSubTabs('video', ON), 'people')).toBeNull()
  })

  it('shows the picked sub-tab, or the layer\'s first when it lacks it', () => {
    expect(resolveSubTab(['shape', 'particles', 'sprites'], null)).toBe('shape')
    expect(resolveSubTab(['shape', 'particles', 'sprites'], 'sprites')).toBe('sprites')
    // Picked Type, then the flag turned off: Shape is all there is.
    expect(resolveSubTab(['shape'], 'type')).toBe('shape')
    expect(resolveSubTab([], 'shape')).toBeNull()
  })
})
