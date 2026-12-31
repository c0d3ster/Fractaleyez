import { describe, expect, it } from 'vitest'

import { LAYER_SUB_TABS, resolveSubTab } from './subTabs'

describe('layer sub-tabs', () => {
  it('are in the designs\' order', () => {
    expect(LAYER_SUB_TABS).toEqual({
      video: ['clips', 'people'],
      fractal: ['type', 'shape'],
      orbit: ['shape', 'particles', 'sprites'],
      logo: ['image', 'motion', 'shape'],
    })
  })

  it('shows the picked sub-tab, or the layer\'s first when it lacks it', () => {
    expect(resolveSubTab('orbit', null)).toBe('shape')
    expect(resolveSubTab('orbit', 'sprites')).toBe('sprites')
    expect(resolveSubTab('video', null)).toBe('clips')
    expect(resolveSubTab('video', 'people')).toBe('people')
    expect(resolveSubTab('video', 'shape')).toBe('clips')
  })
})
