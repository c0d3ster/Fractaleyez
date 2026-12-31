import { describe, it, expect } from 'vitest'
import { AppConfig, LayerType, configDefaults } from './configDefaults'
import { DEFAULT_LAYER_ORDER } from './layers'
import { normalizeLoadedPreset, readPreset } from './loadedPreset'
import { mergeLayers, presentLayers } from './mergeLayers'
import { bearingStart, cameraStart, shapeStart, toStoredConfig } from './storedConfig'

// The stack holds exactly the layers given as true, all on.
const withLayers = (stacked: Record<LayerType, boolean>, bound = configDefaults.user.sway.value): AppConfig => {
  const config = structuredClone(configDefaults)
  DEFAULT_LAYER_ORDER.forEach((key) => {
    config.layers.meta[key].enabled.value = stacked[key]
  })
  config.layers.order = DEFAULT_LAYER_ORDER.filter(key => stacked[key])
  config.user.sway.value = bound
  return config
}

const allOff = { video: false, fractal: false, orbit: false, logo: false }

describe('toStoredConfig', () => {
  it('leaves out the sections of layers that are not in the stack', () => {
    const stored = toStoredConfig(withLayers({ ...allOff, orbit: true }))
    expect(Object.keys(stored)).toEqual(['user', 'audio', 'effects', 'color', 'particle', 'orbit', 'auto'])
  })

  it('stores which Auto areas are on, whatever the layers', () => {
    const config = withLayers(allOff)
    expect(toStoredConfig(config).auto).toEqual({ effects: true })
    config.auto.effects.value = false
    expect(toStoredConfig(config).auto).toEqual({ effects: false })
  })

  it('stores no enabled flags and no layers section when everything is default', () => {
    expect(toStoredConfig(withLayers({ video: true, fractal: true, orbit: true, logo: true })).layers).toBeUndefined()
  })

  it('stores a layer that is off but in the stack, marked off, and reads it back the same', () => {
    const config = withLayers({ video: true, fractal: true, orbit: true, logo: false })
    config.layers.order = ['orbit', 'fractal', 'video']
    config.layers.meta.fractal.enabled.value = false
    config.layers.meta.fractal.opacity.value = 0.5
    config.fractal.tour.value = 12
    const stored = toStoredConfig(config)
    expect(stored.layers).toEqual({ order: ['orbit', 'fractal', 'video'], meta: { fractal: { enabled: false, opacity: 0.5 } } })
    const loaded = normalizeLoadedPreset({ ...stored })
    expect(loaded.layers.order).toEqual(['orbit', 'fractal', 'video'])
    expect(loaded.layers.meta.fractal.enabled.value).toBe(false)
    expect(loaded.layers.meta.fractal.opacity.value).toBe(0.5)
    expect(loaded.layers.meta.orbit.enabled.value).toBe(true)
    expect(loaded.fractal.tour.value).toBe(12)
  })

  it('marks orbit off when the stack is empty, so the preset loads with nothing in it', () => {
    const stored = toStoredConfig(withLayers(allOff))
    expect(stored.layers).toEqual({ meta: { orbit: { enabled: false } } })
    const merged = mergeLayers(stored.layers, presentLayers(stored, 0))
    expect(merged.order).toEqual([])
    expect(Object.values(merged.meta).map(meta => meta.enabled.value)).toEqual([false, false, false, false])
  })

  it('stores opacity and blend mode only for layers in the stack, and only when they differ', () => {
    const config = withLayers({ video: true, fractal: false, orbit: true, logo: false })
    config.layers.meta.orbit.opacity.value = 0.4
    config.layers.meta.video.blendMode = 'over'
    config.layers.meta.fractal.opacity.value = 0.2
    expect(toStoredConfig(config).layers).toEqual({ meta: { orbit: { opacity: 0.4 }, video: { blendMode: 'over' } } })
  })

  it('stores a region only when it is not Everywhere, and loads it back', () => {
    const config = withLayers({ video: true, fractal: true, orbit: true, logo: false })
    config.layers.meta.video.region = 'people'
    config.layers.meta.fractal.region = 'background'
    const stored = toStoredConfig(config).layers
    expect(stored).toEqual({ meta: { video: { region: 'people' }, fractal: { region: 'background' } } })
    const { meta } = mergeLayers(stored, { video: true, fractal: true, orbit: true, logo: false })
    expect([meta.video.region, meta.fractal.region, meta.orbit.region]).toEqual(['people', 'background', 'everywhere'])
  })

  it('stores the relative order of the included layers only when it differs from the default', () => {
    const config = withLayers({ video: false, fractal: true, orbit: true, logo: true })
    config.layers.order = ['logo', 'orbit', 'fractal']
    expect(toStoredConfig(config).layers).toEqual({ order: ['logo', 'orbit', 'fractal'] })
    config.layers.order = ['fractal', 'logo', 'orbit']
    expect(toStoredConfig(config).layers).toEqual({ order: ['fractal', 'logo', 'orbit'] })
    config.layers.order = ['fractal', 'orbit', 'logo']
    expect(toStoredConfig(config).layers).toBeUndefined()
  })

  it('keeps the sections of layers in the stack', () => {
    const stored = toStoredConfig(withLayers({ video: true, fractal: true, orbit: false, logo: true }))
    expect(stored.video).toBeDefined()
    expect(stored.fractal).toBeDefined()
    expect(stored.logo).toBeDefined()
    expect(stored.orbit).toBeUndefined()
    expect(stored.particle).toBeUndefined()
  })

  it('stores the default config with every layer included and no layers section', () => {
    const stored = toStoredConfig(configDefaults)
    expect(stored.layers).toBeUndefined()
    expect(Object.keys(stored)).toEqual(['user', 'fractal', 'audio', 'effects', 'color', 'particle', 'orbit', 'video', 'people', 'logo', 'auto'])
    expect(presentLayers(stored, stored.video?.clips.length ?? 0)).toEqual({ video: true, fractal: true, orbit: true, logo: true })
  })

  it('stores the video clips but not the playback index', () => {
    const config = withLayers({ ...allOff, video: true })
    config.video.index = 1
    expect(toStoredConfig(config).video).toEqual({ clips: config.video.clips })
  })

  it('stores no camera when it is centered or Sway is 0', () => {
    expect(toStoredConfig(withLayers(allOff, 200), { camera: { x: 0, y: 0 } }).user).not.toHaveProperty('cameraX')
    expect(toStoredConfig(withLayers(allOff, 0), { camera: { x: 50, y: 20 } }).user).not.toHaveProperty('cameraX')
    expect(toStoredConfig(withLayers(allOff, 200)).user).not.toHaveProperty('cameraX')
  })

  it('stores an off-center camera inside user, rounded and held within Sway', () => {
    const { user } = toStoredConfig(withLayers(allOff, 200), { camera: { x: 80.6, y: -900 } })
    expect(user).toMatchObject({ cameraX: 81, cameraY: -200 })
  })
})

describe('bearing', () => {
  it('stores the bearing in degrees, and none when it points straight up', () => {
    expect(toStoredConfig(withLayers(allOff), { bearing: (110 * Math.PI) / 180 }).user).toMatchObject({ bearing: 110 })
    expect(toStoredConfig(withLayers(allOff), { bearing: 0 }).user).not.toHaveProperty('bearing')
    expect(toStoredConfig(withLayers(allOff), { bearing: Math.PI * 2 }).user).not.toHaveProperty('bearing')
    expect(toStoredConfig(withLayers(allOff)).user).not.toHaveProperty('bearing')
  })

  it('stores the logo its own bearing, only with the logo in the stack', () => {
    const logoBearing = (40 * Math.PI) / 180
    const stored = toStoredConfig(withLayers({ ...allOff, logo: true }), { logoBearing })
    expect(stored.logo).toMatchObject({ bearing: 40 })
    expect(stored.user).not.toHaveProperty('bearing')
    expect(toStoredConfig(withLayers(allOff), { logoBearing })).not.toHaveProperty('logo')
  })

  it('reads it back as radians, 0 when missing or not a number', () => {
    expect(bearingStart({ bearing: 110 })).toBeCloseTo((110 * Math.PI) / 180)
    expect(bearingStart({ bearing: -90 })).toBeCloseTo((270 * Math.PI) / 180)
    expect(bearingStart({ bearing: 'a' })).toBe(0)
    expect(bearingStart(undefined)).toBe(0)
  })
})

describe('a shape picked by hand', () => {
  const shape = { re: -0.7436438870371587, im: 0.13182590420531198 }
  const classic = { reMin: -2.2, reMax: 0.8, imMin: -1, imMax: 1 }

  it('is stored beside the fractal items as it is, and loads back the same', () => {
    const stored = toStoredConfig(withLayers({ ...allOff, fractal: true }), { shape })
    expect(stored.fractal).toMatchObject({ tour: configDefaults.fractal.tour.value, shapeRe: shape.re, shapeIm: shape.im })
    expect(readPreset(JSON.parse(JSON.stringify(stored))).start.shape).toEqual(shape)
  })

  it('is stored with a fractal that is off, but not without one', () => {
    const off = withLayers({ ...allOff, fractal: true })
    off.layers.meta.fractal.enabled.value = false
    expect(toStoredConfig(off, { shape }).fractal).toMatchObject({ shapeRe: shape.re, shapeIm: shape.im })
    expect(toStoredConfig(withLayers({ ...allOff, orbit: true }), { shape })).not.toHaveProperty('fractal')
  })

  it('leaves nothing in a preset on the slider\'s path', () => {
    const { fractal } = toStoredConfig(withLayers({ ...allOff, fractal: true }), { shape: null })
    expect(Object.keys(fractal ?? {})).toEqual(Object.keys(configDefaults.fractal))
  })

  it('is read only as a whole point on the map', () => {
    expect(shapeStart({ shapeRe: -2.2, shapeIm: 1 }, classic)).toEqual({ re: -2.2, im: 1 })
    for (const stored of [undefined, null, {}, { shapeRe: 0.1 }, { shapeIm: 0.1 }, { shapeRe: '0.1', shapeIm: 0 }, { shapeRe: NaN, shapeIm: 0 }, { shapeRe: 0, shapeIm: Infinity }, { shapeRe: 0.81, shapeIm: 0 }, { shapeRe: 0, shapeIm: -1.01 }]) {
      expect(shapeStart(stored, classic)).toBeNull()
    }
  })
})

describe('rounding', () => {
  it('rounds stored numbers to 3 decimals', () => {
    const config = withLayers({ ...allOff, orbit: true })
    config.orbit.a.value = 1.23456789
    config.layers.meta.orbit.opacity.value = 0.123456
    const stored = toStoredConfig(config)
    expect(stored.orbit?.a).toBe(1.235)
    expect(stored.layers?.meta?.orbit?.opacity).toBe(0.123)
  })
})

describe('cameraStart', () => {
  it('centers when the preset has no camera', () => {
    expect(cameraStart(undefined, 200)).toEqual({ x: 0, y: 0 })
    expect(cameraStart({ speed: 2 }, 200)).toEqual({ x: 0, y: 0 })
    expect(cameraStart({ cameraX: 'a', cameraY: NaN }, 200)).toEqual({ x: 0, y: 0 })
  })

  it('reads cameraX/cameraY and keeps them inside Sway', () => {
    expect(cameraStart({ cameraX: 120, cameraY: -40 }, 200)).toEqual({ x: 120, y: -40 })
    expect(cameraStart({ cameraX: 900, cameraY: -900 }, 200)).toEqual({ x: 200, y: -200 })
    expect(cameraStart({ cameraX: 120 }, 200)).toEqual({ x: 120, y: 0 })
  })
})
