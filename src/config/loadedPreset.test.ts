import { describe, it, expect } from 'vitest'
import { configDefaults } from './configDefaults'
import { readPreset } from './loadedPreset'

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
