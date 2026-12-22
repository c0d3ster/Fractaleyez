import { describe, it, expect } from 'vitest'
import { configDefaults, type AppConfig } from '../config/configDefaults'
import { autoAreaValues, autoRootState, withAllAutoAreas, withAutoArea } from './areas'

const config = (): AppConfig => structuredClone(configDefaults)

describe('Auto areas', () => {
  it('starts with every area on', () => {
    expect(autoRootState(configDefaults.auto)).toBe('on')
    expect(autoAreaValues(configDefaults.auto)).toEqual({ effects: true })
  })

  it('switches one area and leaves the rest of the config alone', () => {
    const before = config()
    const after = withAutoArea(before, 'effects', false)
    expect(after.auto.effects.value).toBe(false)
    expect(after.effects).toBe(before.effects)
    expect(autoRootState(after.auto)).toBe('off')
  })

  it('returns the same config when the area already has that value', () => {
    const before = config()
    expect(withAutoArea(before, 'effects', true)).toBe(before)
  })

  it('turns every area on or off from the root switch', () => {
    const off = withAllAutoAreas(config(), false)
    expect(autoRootState(off.auto)).toBe('off')
    expect(autoRootState(withAllAutoAreas(off, true).auto)).toBe('on')
  })

  it('never changes a layer region, whichever way it is switched', () => {
    const before = config()
    before.layers.meta.fractal.region = 'people'
    before.layers.meta.video.region = 'background'
    const layers = structuredClone(before.layers)
    const off = withAllAutoAreas(before, false)
    const on = withAllAutoAreas(off, true)
    expect(off.layers).toBe(before.layers)
    expect(on.layers).toBe(before.layers)
    expect(on.layers).toEqual(layers)
  })
})
