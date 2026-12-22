import { describe, it, expect } from 'vitest'
import { AppConfig, LayerType, configDefaults } from './configDefaults'
import { DEFAULT_LAYER_ORDER } from './layers'
import { normalizeLoadedPreset } from './loadedPreset'
import { mergeLayers, presentLayers } from './mergeLayers'
import { bearingStart, cameraStart, keepDisabledLayerSections, toStoredConfig } from './storedConfig'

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
    expect(Object.keys(stored)).toEqual(['user', 'fractal', 'audio', 'effects', 'color', 'particle', 'orbit', 'video', 'logo', 'auto'])
    expect(presentLayers(stored, stored.video?.clips.length ?? 0)).toEqual({ video: true, fractal: true, orbit: true, logo: true })
  })

  it('stores the video clips but not the playback index', () => {
    const config = withLayers({ ...allOff, video: true })
    config.video.index = 1
    expect(toStoredConfig(config).video).toEqual({ clips: config.video.clips })
  })

  it('stores no camera when it is centered or Sway is 0', () => {
    expect(toStoredConfig(withLayers(allOff, 200), { x: 0, y: 0 }).user).not.toHaveProperty('cameraX')
    expect(toStoredConfig(withLayers(allOff, 0), { x: 50, y: 20 }).user).not.toHaveProperty('cameraX')
    expect(toStoredConfig(withLayers(allOff, 200)).user).not.toHaveProperty('cameraX')
  })

  it('stores an off-center camera inside user, rounded and held within Sway', () => {
    const { user } = toStoredConfig(withLayers(allOff, 200), { x: 80.6, y: -900 })
    expect(user).toMatchObject({ cameraX: 81, cameraY: -200 })
  })
})

describe('bearing', () => {
  it('stores the bearing in degrees, and none when it points straight up', () => {
    expect(toStoredConfig(withLayers(allOff), undefined, (110 * Math.PI) / 180).user).toMatchObject({ bearing: 110 })
    expect(toStoredConfig(withLayers(allOff), undefined, 0).user).not.toHaveProperty('bearing')
    expect(toStoredConfig(withLayers(allOff), undefined, Math.PI * 2).user).not.toHaveProperty('bearing')
    expect(toStoredConfig(withLayers(allOff)).user).not.toHaveProperty('bearing')
  })

  it('reads it back as radians, 0 when missing or not a number', () => {
    expect(bearingStart({ bearing: 110 })).toBeCloseTo((110 * Math.PI) / 180)
    expect(bearingStart({ bearing: -90 })).toBeCloseTo((270 * Math.PI) / 180)
    expect(bearingStart({ bearing: 'a' })).toBe(0)
    expect(bearingStart(undefined)).toBe(0)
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

describe('keepDisabledLayerSections', () => {
  const previous = withLayers({ video: true, fractal: true, orbit: true, logo: true })
  previous.fractal.tour.value = 77
  previous.orbit.a.value = 9
  previous.particle.particleSize.value = 321
  previous.logo.size.value = 1.5

  it('carries the previous values for an off layer the preset left out', () => {
    const next = withLayers({ video: false, fractal: false, orbit: false, logo: false })
    const out = keepDisabledLayerSections(next, { user: {}, layers: {} }, previous)
    expect(out.fractal.tour.value).toBe(77)
    expect(out.orbit.a.value).toBe(9)
    expect(out.particle.particleSize.value).toBe(321)
    expect(out.logo.size.value).toBe(1.5)
    expect(out.layers.meta.fractal.enabled.value).toBe(false)
  })

  it('keeps the opacity, blend mode and region of a layer the preset does not have, but not of one it does', () => {
    const tuned = structuredClone(previous)
    tuned.layers.meta.fractal.opacity.value = 0.3
    tuned.layers.meta.fractal.blendMode = 'over'
    tuned.layers.meta.fractal.region = 'people'
    tuned.layers.meta.logo.opacity.value = 0.3
    const next = withLayers({ ...allOff, orbit: true, logo: true })
    next.layers.meta.logo.enabled.value = false
    const { meta } = keepDisabledLayerSections(next, { logo: {} }, tuned).layers
    expect(meta.fractal.opacity.value).toBe(0.3)
    expect(meta.fractal.blendMode).toBe('over')
    expect(meta.fractal.region).toBe('people')
    expect(meta.fractal.enabled.value).toBe(false)
    expect(meta.logo.opacity.value).toBe(1)
  })

  it('uses the preset own values when it stores the section', () => {
    const next = withLayers({ video: false, fractal: false, orbit: false, logo: false })
    next.fractal.tour.value = 10
    const out = keepDisabledLayerSections(next, { fractal: { tour: 10 } }, previous)
    expect(out.fractal.tour.value).toBe(10)
  })

  it('leaves an enabled layer on defaults when the preset omits it', () => {
    const next = withLayers({ video: false, fractal: true, orbit: false, logo: false })
    const out = keepDisabledLayerSections(next, {}, previous)
    expect(out.fractal.tour.value).toBe(configDefaults.fractal.tour.value)
  })
})
