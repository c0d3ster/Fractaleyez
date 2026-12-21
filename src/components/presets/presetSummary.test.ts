import { describe, expect, it } from 'vitest'

import { describePack, describePreset, packLayers, summarizeLayers, toOutline } from './presetSummary'

const ALL_TYPES = { fractalTypes: true, orbitTypes: true }

describe('summarizeLayers', () => {
  it('lists the layers that are on, front first, each with its type', () => {
    const outline = {
      fractal: { family: 2 },
      particle: {},
      orbit: { kind: 1 },
      logo: { type: 'zoom' },
      video: { clips: ['galaxy.mp4', 'earth.mp4'] },
    }
    expect(summarizeLayers(outline, ALL_TYPES)).toEqual([
      { layer: 'logo', detail: 'Zoom' },
      { layer: 'orbit', detail: 'Golden' },
      { layer: 'fractal', detail: 'Quad' },
      { layer: 'video', detail: 'galaxy, earth' },
    ])
  })

  it('follows a stored order and leaves out a layer stored as off', () => {
    const outline = { fractal: {}, logo: {}, layers: { order: ['logo', 'fractal'], meta: { logo: { enabled: false } } } }
    expect(summarizeLayers(outline, ALL_TYPES).map(({ layer }) => layer)).toEqual(['fractal'])
  })

  it('names the camera live, and leaves out Types that are not released yet', () => {
    const outline = { fractal: { family: 3 }, orbit: { kind: 1 }, video: { clips: ['realtime'] } }
    expect(summarizeLayers(outline, { fractalTypes: false, orbitTypes: false })).toEqual([
      { layer: 'orbit', detail: null },
      { layer: 'fractal', detail: null },
      { layer: 'video', detail: 'live' },
    ])
  })

  it('reads older stored shapes the way a preset loads: values wrapped in items, and the logo Zoom switch', () => {
    const outline = { fractal: { family: { value: 1 } }, logo: { zoom: { value: true } } }
    expect(summarizeLayers(outline, ALL_TYPES)).toEqual([
      { layer: 'logo', detail: 'Zoom' },
      { layer: 'fractal', detail: 'Triad' },
    ])
  })

  it('shows the orbit for a preset with no layer sections at all, as it loads', () => {
    expect(summarizeLayers({}, ALL_TYPES).map(({ layer }) => layer)).toEqual(['orbit'])
  })
})

describe('toOutline', () => {
  it('keeps only the fields the preset list carries, and each layer section it has', () => {
    const stored = {
      user: { speed: 2 },
      fractal: { family: 4, tour: 50 },
      particle: { particles: 7500, sprites: ['a.png'] },
      orbit: { kind: 0, a: 5 },
      logo: { type: 'ring', size: 1 },
      layers: { order: ['logo'] },
    }
    expect(toOutline(stored)).toEqual({
      layers: { order: ['logo'] },
      fractal: { family: 4 },
      particle: { particles: 7500 },
      orbit: { kind: 0 },
      logo: { type: 'ring' },
    })
  })
})

describe('describePreset and describePack', () => {
  it('puts the name before each layer and its type', () => {
    expect(describePreset('Glow', [{ layer: 'logo', detail: 'Zoom' }, { layer: 'fractal', detail: null }])).toBe('Glow · Logo (Zoom), Fractal')
    expect(describePreset('Empty', [])).toBe('Empty')
  })

  it('says how many presets a pack has, which layers they use and whether it is premium', () => {
    const layers = packLayers([[{ layer: 'fractal', detail: null }], [{ layer: 'logo', detail: 'Zoom' }, { layer: 'fractal', detail: null }]])
    expect(layers).toEqual(['logo', 'fractal'])
    expect(describePack('Ambient', 12, layers, true)).toBe('Ambient · 12 presets · Logo, Fractal · Premium')
    expect(describePack('Solo', 1, [], false)).toBe('Solo · 1 preset')
  })
})
