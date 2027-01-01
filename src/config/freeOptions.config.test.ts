import { describe, expect, it } from 'vitest'
import { FOLLOW_KEYS, OUTLINE_KEYS } from '../components/config/peopleEffects'
import { FRACTAL_FAMILIES } from '../visualization/fractal-families'
import { ORBIT_TYPES } from '../visualization/orbit-types'
import { configDefaults } from './configDefaults'
import { isFreeOption, lockedGroupsIn, lockedOptionsIn, lockedOptionsMessage } from './freeOptions.config'
import { logoConfig } from './logo.config'
import { peopleConfig } from './people.config'
import { toStoredConfig } from './storedConfig'

describe('the free options', () => {
  it('are Color, Glow and Third eye of the people effects, and Glow around the logo', () => {
    expect(peopleConfig.trail_OPTIONS.filter((trail) => isFreeOption('peopleTrail', trail))).toEqual(['off', 'color'])
    expect(OUTLINE_KEYS.filter((key) => isFreeOption('peopleOutline', key))).toEqual(['glow'])
    expect(OUTLINE_KEYS.filter((key) => isFreeOption('logoOutline', key))).toEqual(['glow'])
    expect(FOLLOW_KEYS.filter((key) => isFreeOption('peopleFollow', key))).toEqual(['thirdEye'])
  })

  it('are Classic, Hopalong, and Single, Zoom and Ring', () => {
    expect(FRACTAL_FAMILIES.filter((_, i) => isFreeOption('fractalType', i)).map(({ key }) => key)).toEqual(['quadratic'])
    expect(ORBIT_TYPES.filter((_, i) => isFreeOption('orbitType', i)).map(({ key }) => key)).toEqual(['hopalong'])
    expect(logoConfig.type_OPTIONS.filter((type) => isFreeOption('logoType', type))).toEqual(['single', 'zoom', 'ring'])
  })

  it('include every default, since a preset that leaves a type out loads it', () => {
    expect(isFreeOption('fractalType', configDefaults.fractal.family.defaultValue)).toBe(true)
    expect(isFreeOption('orbitType', configDefaults.orbit.kind.defaultValue)).toBe(true)
    expect(isFreeOption('logoType', configDefaults.logo.type.defaultValue)).toBe(true)
    expect(isFreeOption('peopleTrail', configDefaults.people.trail.defaultValue)).toBe(true)
    const switches = [...FOLLOW_KEYS, ...OUTLINE_KEYS].map((key) => configDefaults.people[key].defaultValue)
    expect([...switches, ...OUTLINE_KEYS.map((key) => configDefaults.logo[key].defaultValue)]).not.toContain(true)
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

describe('lockedOptionsIn, the people effects', () => {
  const VIDEO = { video: { clips: ['dancer.mp4'] } }

  it('knows every switch of the People tab and the logo, so a new one cannot be forgotten', () => {
    OUTLINE_KEYS.filter((key) => key !== 'glow').forEach((key) => {
      expect(lockedOptionsIn({ ...VIDEO, people: { [key]: true } })).toEqual([{ group: 'peopleOutline', option: key }])
      expect(lockedOptionsIn({ logo: { [key]: true } })).toEqual([{ group: 'logoOutline', option: key }])
    })
    FOLLOW_KEYS.filter((key) => key !== 'thirdEye').forEach((key) => {
      expect(lockedOptionsIn({ ...VIDEO, people: { [key]: true } })).toEqual([{ group: 'peopleFollow', option: key }])
    })
  })

  it('finds every one a look uses, several of one group too', () => {
    const people = { trail: 'smear', contours: true, shockwave: false, glow: true, disperse: true, thirdEye: true, tunnel: true, lean: false }
    expect(lockedOptionsIn({ ...VIDEO, people, logo: { type: 'ring', shockwave: true, glow: true } })).toEqual([
      { group: 'peopleTrail', option: 'smear' },
      { group: 'peopleOutline', option: 'contours' },
      { group: 'peopleOutline', option: 'disperse' },
      { group: 'peopleFollow', option: 'tunnel' },
      { group: 'logoOutline', option: 'shockwave' },
    ])
  })

  it('finds none in a look with only the free ones, or with effects that are off', () => {
    expect(lockedOptionsIn({ ...VIDEO, people: { trail: 'color', glow: true, thirdEye: true, contours: false }, logo: { glow: true, disperse: false } })).toEqual([])
    expect(lockedOptionsIn({ ...VIDEO, people: { trail: 'off' } })).toEqual([])
  })

  it('reads a config as it is stored', () => {
    const on = structuredClone(configDefaults)
    on.people.contours.value = true
    on.logo.disperse.value = true
    on.layers = { ...on.layers, order: ['video', 'logo'] }
    on.layers.meta.video.enabled.value = true
    on.layers.meta.logo.enabled.value = true
    expect(lockedGroupsIn(toStoredConfig(on))).toEqual(['peopleOutline', 'logoOutline'])
    on.layers.meta.video.enabled.value = false
    expect(lockedGroupsIn(toStoredConfig(on))).toEqual(['logoOutline'])
    on.layers = { ...on.layers, order: [] }
    expect(lockedGroupsIn(toStoredConfig(on))).toEqual([])
  })

  it('leaves out those of a Video or Logo layer that is off or not in the stack', () => {
    const off = (layer: string): Record<string, unknown> => ({ layers: { meta: { [layer]: { enabled: false } } } })
    const people = { trail: 'echoes', contours: true, lean: true }
    expect(lockedOptionsIn({ ...VIDEO, people, ...off('video') })).toEqual([])
    expect(lockedOptionsIn({ people })).toEqual([])
    expect(lockedOptionsIn({ logo: { type: 'spiral', contours: true }, ...off('logo') })).toEqual([])
    // Another layer that is off does not matter.
    expect(lockedGroupsIn({ ...VIDEO, people, ...off('logo') })).toEqual(['peopleTrail', 'peopleOutline', 'peopleFollow'])
  })
})

describe('lockedOptionsMessage', () => {
  it('says how to go on without the effects, which are switches of their own', () => {
    expect(lockedOptionsMessage(['peopleTrail'])).toBe('This look uses a trail effect your plan doesn\'t include. Switch the effect off, or upgrade to save it.')
    expect(lockedOptionsMessage(['peopleOutline', 'peopleOutline'])).toBe('This look uses outline effects your plan doesn\'t include. Switch the effects off, or upgrade to save it.')
    expect(lockedOptionsMessage(['peopleOutline', 'peopleFollow', 'logoOutline'])).toBe('This look uses an outline effect, a follow effect and a logo outline effect your plan doesn\'t include. Switch the effects off, or upgrade to save it.')
    expect(lockedOptionsMessage(['orbitType', 'peopleOutline'])).toBe('This look uses an orbit type and an outline effect your plan doesn\'t include. Switch to a free one, turn that layer off, switch the effect off, or upgrade to save it.')
  })

  it('says how to go on without the options', () => {
    expect(lockedOptionsMessage(['orbitType'])).toBe('This look uses an orbit type your plan doesn\'t include. Switch to a free one, turn that layer off, or upgrade to save it.')
    expect(lockedOptionsMessage(['fractalShape'])).toBe('This look uses a hand-picked fractal shape your plan doesn\'t include. Take the Shape pad off Manual, turn that layer off, or upgrade to save it.')
    // Both are the fractal's.
    expect(lockedOptionsMessage(['fractalType', 'fractalShape'])).toBe('This look uses a fractal type and a hand-picked fractal shape your plan doesn\'t include. Switch to a free one, take the Shape pad off Manual, turn that layer off, or upgrade to save it.')
    expect(lockedOptionsMessage(['logoType', 'fractalShape'])).toContain('turn those layers off')
  })
})
