import { describe, expect, it } from 'vitest'
import { FRACTAL_FAMILIES } from '../visualization/fractal-families'
import { ORBIT_TYPES } from '../visualization/orbit-types'
import { configDefaults } from './configDefaults'
import { isFreeOption, lockedGroupsIn, lockedOptionsIn, lockedOptionsMessage } from './freeOptions.config'
import { logoConfig } from './logo.config'
import { toStoredConfig } from './storedConfig'

describe('the free options', () => {
  it('are Classic, Hopalong, and Single, Zoom and Ring', () => {
    expect(FRACTAL_FAMILIES.filter((_, i) => isFreeOption('fractalType', i)).map(({ key }) => key)).toEqual(['quadratic'])
    expect(ORBIT_TYPES.filter((_, i) => isFreeOption('orbitType', i)).map(({ key }) => key)).toEqual(['hopalong'])
    expect(logoConfig.type_OPTIONS.filter((type) => isFreeOption('logoType', type))).toEqual(['single', 'zoom', 'ring'])
  })

  it('include every default, since a preset that leaves a type out loads it', () => {
    expect(isFreeOption('fractalType', configDefaults.fractal.family.defaultValue)).toBe(true)
    expect(isFreeOption('orbitType', configDefaults.orbit.kind.defaultValue)).toBe(true)
    expect(isFreeOption('logoType', configDefaults.logo.type.defaultValue)).toBe(true)
  })

  it('leave out anything not listed', () => {
    expect(isFreeOption('orbitType', 99)).toBe(false)
    expect(isFreeOption('logoType', 'brandNew')).toBe(false)
  })
})

describe('lockedGroupsIn', () => {
  it('finds none in the default look or an empty config', () => {
    expect(lockedGroupsIn(toStoredConfig(configDefaults))).toEqual([])
    expect(lockedGroupsIn({})).toEqual([])
  })

  it('names every group that uses a locked option', () => {
    expect(lockedGroupsIn({ fractal: { family: 3 }, orbit: { kind: 1 }, logo: { type: 'spiral' } })).toEqual(['fractalType', 'orbitType', 'logoType'])
  })

  it('reads the older full-item shape, and rounds an index the way the layers do', () => {
    expect(lockedGroupsIn({ orbit: { kind: { value: 1 } } })).toEqual(['orbitType'])
    expect(lockedGroupsIn({ orbit: { kind: 0.6 } })).toEqual(['orbitType'])
    expect(lockedGroupsIn({ orbit: { kind: 0.4 } })).toEqual([])
  })

  it('names a hand-picked fractal shape, on any Type and wherever it is, and none on the slider\'s path', () => {
    const shape = { re: -0.7, im: 0.2 }
    expect(lockedGroupsIn(toStoredConfig(configDefaults, { shape }))).toEqual(['fractalShape'])
    expect(lockedGroupsIn(toStoredConfig(configDefaults, { shape: { re: 0, im: 0 } }))).toEqual(['fractalShape'])
    expect(lockedGroupsIn(toStoredConfig(configDefaults, { shape: null }))).toEqual([])
    expect(lockedGroupsIn({ fractal: { family: 3, shapeRe: 0.1, shapeIm: 0.1 } })).toEqual(['fractalType', 'fractalShape'])
    // The same option wherever the shape is, so a preset that has one may be saved again.
    expect(lockedOptionsIn({ fractal: { shapeRe: 0.1 } })).toEqual(lockedOptionsIn({ fractal: { shapeRe: 1.9 } }))
  })

  it('leaves out a layer that is off, in either shape', () => {
    expect(lockedGroupsIn({ orbit: { kind: 1 }, layers: { meta: { orbit: { enabled: false } } } })).toEqual([])
    expect(lockedGroupsIn({ orbit: { kind: 1 }, layers: { meta: { orbit: { enabled: { value: false } } } } })).toEqual([])
    expect(lockedGroupsIn({ orbit: { kind: 1 }, layers: { meta: { orbit: { enabled: true } } } })).toEqual(['orbitType'])
  })
})

describe('lockedOptionsMessage', () => {
  it('says how to go on without the options', () => {
    expect(lockedOptionsMessage(['orbitType'])).toBe('This look uses an orbit type your plan doesn\'t include. Switch to a free one, turn that layer off, or upgrade to save it.')
    expect(lockedOptionsMessage(['fractalShape'])).toBe('This look uses a hand-picked fractal shape your plan doesn\'t include. Take the Shape pad off Manual, turn that layer off, or upgrade to save it.')
    // Both are the fractal's.
    expect(lockedOptionsMessage(['fractalType', 'fractalShape'])).toBe('This look uses a fractal type and a hand-picked fractal shape your plan doesn\'t include. Switch to a free one, take the Shape pad off Manual, turn that layer off, or upgrade to save it.')
    expect(lockedOptionsMessage(['logoType', 'fractalShape'])).toContain('turn those layers off')
  })
})
