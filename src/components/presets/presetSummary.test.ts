import { describe, expect, it } from 'vitest'

import { describeFeel, describeLayers, describePack, packLayers, presetPaletteStrip, presetPicture, type PresetPictureSource, summarizeLayers, toOutline } from './presetSummary'

describe('presetPicture', () => {
  const pictureOf = (outline: Record<string, unknown>): PresetPictureSource => presetPicture(outline, summarizeLayers(outline))
  const stored = { kind: 'sprite', sprite: null }

  it('is the stored sprite with nothing else to show', () => {
    expect(pictureOf({ orbit: {} })).toEqual(stored)
    expect(pictureOf({ video: { clips: ['realtime'] } })).toEqual(stored)
  })

  it('is black for a preset with no layer on', () => {
    expect(pictureOf({ layers: { meta: { orbit: { enabled: false } } } })).toEqual({ kind: 'blank' })
    expect(pictureOf({ fractal: {}, logo: {}, layers: { meta: { fractal: { enabled: false }, logo: { enabled: false } } } })).toEqual({ kind: 'blank' })
  })

  it('is the fractal, unless a logo or particles in front of it are drawn as big as the default logo', () => {
    const outline = { orbit: {}, fractal: { family: 2 }, logo: { sprite: ['kaiber.png'] } }
    expect(pictureOf(outline)).toEqual({ kind: 'sprite', sprite: 'kaiber.png' })
    expect(pictureOf({ ...outline, logo: { sprite: ['kaiber.png'], size: 0.49 } })).toMatchObject({ kind: 'fractal', family: 2 })
    expect(pictureOf({ ...outline, layers: { order: ['orbit', 'logo', 'fractal'] } })).toMatchObject({ kind: 'fractal', family: 2 })
    expect(pictureOf({ orbit: {}, fractal: { family: 2 } })).toMatchObject({ kind: 'fractal', family: 2 })
    expect(pictureOf({ orbit: {}, particle: { particleSize: 50 }, fractal: { family: 2 } })).toEqual(stored)
    // Small particles in front leave the picture to the fractal, however big the logo behind it is.
    expect(pictureOf({ ...outline, logo: { size: 2 }, layers: { order: ['logo', 'fractal', 'orbit'] } })).toMatchObject({ kind: 'fractal', family: 2 })
  })

  it('draws the fractal at a shape picked by hand', () => {
    expect(pictureOf({ fractal: { family: 2, shapeRe: 0.4, shapeIm: 0.1 } })).toMatchObject({ kind: 'fractal', shape: { re: 0.4, im: 0.1 } })
    expect(pictureOf({ fractal: { family: 2 } })).toMatchObject({ kind: 'fractal', shape: null })
  })

  it('is the clip only when Video is the front layer, or nothing else is on', () => {
    const outline = { fractal: { family: 2 }, logo: { size: 0.2 }, video: { clips: ['shuffling.mp4', 'earth.mp4'] } }
    expect(pictureOf(outline)).toMatchObject({ kind: 'fractal', family: 2 })
    expect(pictureOf({ ...outline, layers: { order: ['fractal', 'logo', 'video'] } })).toEqual({ kind: 'clip', src: '/clip-thumbs/shuffling.jpg' })
    expect(pictureOf({ orbit: {}, logo: {}, video: { clips: ['earth.mp4'] } })).toEqual({ kind: 'sprite', sprite: 'fractaleye.png' })
    expect(pictureOf({ video: { clips: ['gone.mp4', 'earth.mp4'] } })).toEqual({ kind: 'clip', src: '/clip-thumbs/earth.jpg' })
  })

  it('is the logo, the stock eye too, unless the particles are drawn bigger', () => {
    expect(pictureOf({ logo: {} })).toEqual({ kind: 'sprite', sprite: 'fractaleye.png' })
    expect(pictureOf({ orbit: {}, logo: { sprite: ['kaiber.png'] } })).toEqual({ kind: 'sprite', sprite: 'kaiber.png' })
    // At the default Size the logo is 0.3 of the view's height, which a near particle reaches at Size 50.
    expect(pictureOf({ orbit: {}, particle: { particleSize: 49 }, logo: {} })).toEqual({ kind: 'sprite', sprite: 'fractaleye.png' })
    expect(pictureOf({ orbit: {}, particle: { particleSize: 50 }, logo: {} })).toEqual(stored)
    expect(pictureOf({ orbit: {}, particle: { particleSize: 30 }, logo: { size: 0.1 } })).toEqual(stored)
  })

  it('does not count how many particles there are', () => {
    expect(pictureOf({ orbit: {}, particle: { particlesPerLayer: 1, particleSize: 200 }, logo: {} })).toEqual(stored)
    expect(pictureOf({ orbit: {}, particle: { particlesPerLayer: 15000 }, logo: {} })).toEqual({ kind: 'sprite', sprite: 'fractaleye.png' })
  })

  it('puts the people of a clip in front of a fractal that is only behind them', () => {
    const outline = { fractal: { family: 1, tour: 20 }, layers: { meta: { fractal: { region: 'background' } } } }
    expect(pictureOf({ ...outline, video: { clips: ['shuffling.mp4'] } })).toMatchObject({ kind: 'fractal', family: 1, tour: 20, people: '/clip-thumbs/shuffling-people.webp' })
    // Video in front does not change it: the clip's people are in the picture either way.
    expect(pictureOf({ ...outline, video: { clips: ['shuffling.mp4'] }, layers: { ...outline.layers, order: ['fractal', 'video'] } })).toMatchObject({ kind: 'fractal', people: '/clip-thumbs/shuffling-people.webp' })
  })

  it('reads a region against a clip with nobody in it as the visuals draw it', () => {
    const region = (name: string): Record<string, unknown> => ({ fractal: { family: 1 }, video: { clips: ['earth.mp4'] }, layers: { meta: { fractal: { region: name } } } })
    expect(pictureOf(region('background'))).toMatchObject({ kind: 'fractal', shows: 'everywhere', people: null })
    expect(pictureOf(region('people'))).toEqual({ kind: 'clip', src: '/clip-thumbs/earth.jpg' })
  })

  it('is the fractal for the live camera, with where it shows and whether the room does', () => {
    const camera = { fractal: { family: 5 }, video: { clips: ['realtime'] } }
    expect(pictureOf({ ...camera, layers: { meta: { fractal: { region: 'people' } } } })).toMatchObject({ shows: 'people', showsRoom: true, people: null })
    expect(pictureOf({ ...camera, layers: { meta: { fractal: { region: 'people' }, video: { region: 'people' } } } })).toMatchObject({ shows: 'people', showsRoom: false })
  })

  it('ignores a region with Video off, as the visuals do', () => {
    expect(pictureOf({ fractal: {}, layers: { meta: { fractal: { region: 'people' } } } })).toMatchObject({ kind: 'fractal', shows: 'everywhere' })
  })
})

describe('presetPaletteStrip', () => {
  // How bright a gray strip is along its length, 0 to 255.
  const redsOf = (outline: Record<string, unknown>): number[] => [...(presetPaletteStrip(outline) ?? '').matchAll(/rgb\((\d+)/g)].map(([, red]) => Number(red))
  const endsOf = (outline: Record<string, unknown>): number[] => {
    const reds = redsOf(outline)
    return [reds[0] ?? NaN, reds.at(-1) ?? NaN]
  }
  // How many times the strip goes from dark to bright.
  const risesOf = (outline: Record<string, unknown>): number => redsOf(outline).filter((red, i, reds) => red >= 128 && (reds[i - 1] ?? 255) < 128).length
  const ramp = { palette: ['custom'], customStops: ['#000000', '#ffffff'] }

  it('runs through a custom palette with Hard Edge, the other way when it is reversed', () => {
    const color = { ...ramp, paletteHardEdge: true }
    const [first = NaN, last = NaN] = endsOf({ color })
    expect(first).toBeLessThan(5)
    expect(last).toBeGreaterThan(250)
    const [reversedFirst = NaN, reversedLast = NaN] = endsOf({ color: { ...color, paletteReverse: true } })
    expect(reversedFirst).toBeGreaterThan(250)
    expect(reversedLast).toBeLessThan(5)
  })

  it('plays a palette that does not loop out and back, as the visuals do', () => {
    const reds = redsOf({ color: ramp })
    expect(reds[0]).toBeLessThan(5)
    expect(Math.max(...reds)).toBeGreaterThan(250)
    expect(reds.at(-1)).toBeLessThan(15)
  })

  it('runs through the palette once per Cycle, and once under one Cycle', () => {
    expect(risesOf({ color: ramp })).toBe(1)
    expect(risesOf({ color: { ...ramp, paletteCycles: 3 } })).toBe(3)
    expect(presetPaletteStrip({ color: { ...ramp, paletteCycles: 0.25 } })).toBe(presetPaletteStrip({ color: ramp }))
  })

  it('starts at the Phase', () => {
    const [first = NaN, last = NaN] = endsOf({ color: { ...ramp, palettePhase: 0.5 } })
    expect(first).toBeGreaterThan(250)
    expect(last).toBeGreaterThan(240)
  })

  it('fades with Saturation, and is gone at 0', () => {
    const stripAt = (saturation: number): string | null => presetPaletteStrip({ color: { palette: ['custom'], customStops: ['#ff0000', '#ff0000'], saturation } })
    expect(stripAt(1)).toContain('rgb(255, 0, 0)')
    expect(stripAt(0.5)).toContain('rgb(166, 38, 38)')
    expect(stripAt(0)).toBeNull()
    // Older presets store it with the particles.
    expect(presetPaletteStrip(toOutline({ particle: { saturation: 0 } }))).toBeNull()
  })

  it('shows only the range the preset takes from its palette', () => {
    const [first = NaN, last = NaN] = endsOf({ color: { palette: ['mono'], rangeStart: 0, rangeEnd: 0.5, paletteHardEdge: true } })
    expect(first).toBeLessThan(5)
    expect(last).toBeGreaterThan(80)
    expect(last).toBeLessThan(200)
  })
})

describe('summarizeLayers', () => {
  it('lists the layers that are on, front first, each with its type', () => {
    const outline = {
      fractal: { family: 2 },
      particle: {},
      orbit: { kind: 1 },
      logo: { type: 'zoom' },
      video: { clips: ['galaxy.mp4', 'earth.mp4'] },
    }
    expect(summarizeLayers(outline)).toEqual([
      { layer: 'logo', detail: 'Zoom' },
      { layer: 'orbit', detail: 'Golden' },
      { layer: 'fractal', detail: 'Quad' },
      { layer: 'video', detail: 'galaxy, earth' },
    ])
  })

  it('follows a stored order and leaves out a layer stored as off', () => {
    const outline = { fractal: {}, logo: {}, layers: { order: ['logo', 'fractal'], meta: { logo: { enabled: false } } } }
    expect(summarizeLayers(outline).map(({ layer }) => layer)).toEqual(['fractal'])
  })

  it('names the camera live, and the Type of each layer', () => {
    const outline = { fractal: { family: 3 }, orbit: { kind: 1 }, video: { clips: ['realtime'] } }
    expect(summarizeLayers(outline)).toEqual([
      { layer: 'orbit', detail: 'Golden' },
      { layer: 'fractal', detail: 'Rings' },
      { layer: 'video', detail: 'live' },
    ])
  })

  it('reads older stored shapes the way a preset loads: values wrapped in items, and the logo Zoom switch', () => {
    const outline = { fractal: { family: { value: 1 } }, logo: { zoom: { value: true } } }
    expect(summarizeLayers(outline)).toEqual([
      { layer: 'logo', detail: 'Zoom' },
      { layer: 'fractal', detail: 'Triad' },
    ])
  })

  it('skips clips that are not names, and reads an unknown fractal Type as Classic, as the renderer does', () => {
    const outline = { fractal: { family: 99 }, video: { clips: [1, 'earth.mp4', null] } }
    expect(summarizeLayers(outline)).toEqual([
      { layer: 'fractal', detail: 'Classic' },
      { layer: 'video', detail: 'earth' },
    ])
  })

  it('shows the orbit for a preset with no layer sections at all, as it loads', () => {
    expect(summarizeLayers({}).map(({ layer }) => layer)).toEqual(['orbit'])
  })
})

describe('toOutline', () => {
  it('keeps only the fields the preset list carries, and each layer section it has', () => {
    const stored = {
      user: { speed: 2 },
      fractal: { family: 4, tour: 50, lockLayout: true, shapeRe: 0.4, shapeIm: 0.1 },
      particle: { particles: 7500, particleSize: 40, sprites: ['a.png'] },
      orbit: { kind: 0, a: 5 },
      logo: { type: 'ring', size: 1, spinSpeed: 2 },
      layers: { order: ['logo'] },
      color: { palette: ['ember'], saturation: 0.9, rangeEnd: 0.8, palettePhase: 0.5, other: 1 },
      effects: { glow: true, kaleidoscopeSource: 'fractal' },
      audio: { soundThreshold: 1 },
    }
    expect(toOutline(stored)).toEqual({
      user: { speed: 2 },
      color: { palette: ['ember'], saturation: 0.9, rangeEnd: 0.8, palettePhase: 0.5 },
      effects: { glow: true },
      layers: { order: ['logo'] },
      fractal: { family: 4, tour: 50, shapeRe: 0.4, shapeIm: 0.1 },
      particle: { particles: 7500, particleSize: 40 },
      orbit: { kind: 0 },
      logo: { type: 'ring', size: 1 },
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
    expect(describeFeel({})).toBe('steady, glowing, shape-shifting, color-shifting, Rainbow colors')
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
