import { describe, it, expect } from 'vitest'
import { configDefaults } from './configDefaults'
import { normalizeLoadedPreset, readPreset } from './loadedPreset'
import { toStoredConfig } from './storedConfig'

describe('readPreset', () => {
  it('reads the view start: camera inside Sway, bearing in radians', () => {
    const { config, start } = readPreset({ user: { sway: 220, cameraX: 900, cameraY: -40, bearing: 105 } }, configDefaults)
    expect(config.user.sway.value).toBe(220)
    expect(start.camera).toEqual({ x: 220, y: -40 })
    expect(start.bearing).toBeCloseTo((105 * Math.PI) / 180)
  })

  it('starts centered and straight up when the preset stores neither', () => {
    expect(readPreset({}, configDefaults).start).toEqual({ camera: { x: 0, y: 0 }, bearing: 0 })
  })
})

describe('logo Type', () => {
  const typeOf = (logo: unknown): string => normalizeLoadedPreset({ logo }).logo.type.value

  it('reads an older Zoom switch as the Type', () => {
    expect(typeOf({ zoom: true })).toBe('zoom')
    expect(typeOf({ zoom: false })).toBe('single')
  })

  it('reads the older full-item shape of the switch', () => {
    expect(typeOf({ zoom: { value: false } })).toBe('single')
  })

  it('prefers a stored Type over a leftover switch', () => {
    expect(typeOf({ type: 'spiral', zoom: true })).toBe('spiral')
  })

  it('falls back to the default for a missing or unknown Type', () => {
    expect(typeOf({})).toBe(configDefaults.logo.type.defaultValue)
    expect(typeOf({ type: 'bloom' })).toBe(configDefaults.logo.type.defaultValue)
    expect(normalizeLoadedPreset({}).logo.type.value).toBe(configDefaults.logo.type.defaultValue)
  })

  it('keeps the bloom settings and does not carry the switch into the live config', () => {
    const { logo } = normalizeLoadedPreset({ logo: { zoom: false, bloomCopies: 5, bloomCycle: true } })
    expect(logo.bloomCopies.value).toBe(5)
    expect(logo.bloomCycle.value).toBe(true)
    expect('zoom' in logo).toBe(false)
  })

  it('saves the Type and reads it back', () => {
    const config = normalizeLoadedPreset({ logo: { type: 'ring', bloomTwist: 0.35 } })
    const stored = toStoredConfig(config)
    expect(stored.logo?.type).toBe('ring')
    expect(stored.logo?.zoom).toBeUndefined()
    expect(normalizeLoadedPreset(stored as Record<string, unknown>).logo.bloomTwist.value).toBe(0.35)
  })
})
