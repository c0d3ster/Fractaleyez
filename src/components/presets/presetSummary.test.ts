import { describe, expect, it } from 'vitest'

import { describeFeel, describeLayers, describePack, packLayers, summarizeLayers, toOutline } from './presetSummary'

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

  it('skips clips that are not names, and reads an unknown fractal Type as Classic, as the renderer does', () => {
    const outline = { fractal: { family: 99 }, video: { clips: [1, 'earth.mp4', null] } }
    expect(summarizeLayers(outline, ALL_TYPES)).toEqual([
      { layer: 'fractal', detail: 'Classic' },
      { layer: 'video', detail: 'earth' },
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
      color: { palette: ['ember'], saturation: 0.9, rangeStart: 0 },
      effects: { glow: true, kaleidoscopeSource: 'fractal' },
      audio: { soundThreshold: 1 },
    }
    expect(toOutline(stored)).toEqual({
      user: { speed: 2 },
      color: { palette: ['ember'], saturation: 0.9 },
      effects: { glow: true },
      layers: { order: ['logo'] },
      fractal: { family: 4 },
      particle: { particles: 7500 },
      orbit: { kind: 0 },
      logo: { type: 'ring' },
    })
  })
})

describe('describeFeel', () => {
  it('tells the pace, the effects that are on and the colors', () => {
    const outline = {
      user: { speed: 5, rotationSpeed: -8 },
      color: { palette: ['ember'], saturation: 0.9, paletteHardEdge: true },
      effects: { kaleidoscope: true, kaleidoscopeCount: 6, shockwave: true, glow: true, cyclone: true },
    }
    expect(describeFeel(outline)).toBe('fast and spinning, 6-way kaleidoscope, shockwaves on drops, glowing, vivid banded Ember colors')
  })

  it('reads the defaults for what a preset does not store', () => {
    expect(describeFeel({})).toBe('steady, glowing, swirling, shape-shifting, Rainbow colors')
  })

  it('names a slow, muted preset with no effects as such', () => {
    const outline = {
      user: { speed: 0.5 },
      color: { palette: ['custom'], saturation: 0.1 },
      effects: { glow: false, cyclone: false, switcheroo: false, colorShift: false, wobWob: false },
    }
    expect(describeFeel(outline)).toBe('drifting, muted custom colors')
  })
})

describe('describeLayers and describePack', () => {
  it('lists each layer with its type, front first', () => {
    expect(describeLayers([{ layer: 'logo', detail: 'Zoom' }, { layer: 'fractal', detail: null }])).toBe('Logo (Zoom), Fractal')
  })

  it('says how many presets a pack has, which layers they use and whether it is premium', () => {
    const layers = packLayers([[{ layer: 'fractal', detail: null }], [{ layer: 'logo', detail: 'Zoom' }, { layer: 'fractal', detail: null }]])
    expect(layers).toEqual(['logo', 'fractal'])
    expect(describePack(12, layers, true)).toBe('12 presets · Logo, Fractal · Premium')
    expect(describePack(1, [], false)).toBe('1 preset')
  })
})
