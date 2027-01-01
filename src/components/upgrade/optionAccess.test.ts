import { describe, expect, it } from 'vitest'

import { MANUAL_SHAPE, type OptionGroup } from '../../config/freeOptions.config'
import { optionAccess } from './optionAccess'

const GUEST = null
const DREAM = { features: { allOptions: false, customFractalPath: false } }
const LUCID = { features: { allOptions: true, customFractalPath: true } }

const PREMIUM: [OptionGroup, number | string][] = [
  ['fractalType', 1], ['orbitType', 1], ['logoType', 'tree'], ['fractalShape', MANUAL_SHAPE],
  ['peopleTrail', 'smear'], ['peopleTrail', 'echoes'],
  ['peopleOutline', 'contours'], ['peopleOutline', 'shockwave'], ['peopleOutline', 'disperse'],
  ['peopleFollow', 'tunnel'], ['peopleFollow', 'lean'],
  ['logoOutline', 'contours'], ['logoOutline', 'shockwave'], ['logoOutline', 'disperse'],
]
const FREE: [OptionGroup, number | string][] = [
  ['fractalType', 0], ['orbitType', 0], ['logoType', 'ring'],
  ['peopleTrail', 'off'], ['peopleTrail', 'color'], ['peopleOutline', 'glow'], ['peopleFollow', 'thirdEye'], ['logoOutline', 'glow'],
]

describe('optionAccess', () => {
  it.each(PREMIUM)('%s %s: locked for a guest and on Dream, and marked while a tour is on', (group, option) => {
    for (const [entitlements, isSignedIn] of [[GUEST, false], [DREAM, true]] as const) {
      expect(optionAccess(group, option, { entitlements, tourUnlocked: false, isSignedIn })).toBe('locked')
      expect(optionAccess(group, option, { entitlements, tourUnlocked: true, isSignedIn })).toBe('marked')
    }
  })

  it.each(PREMIUM)('%s %s: open on Lucid, without a mark during the tour', (group, option) => {
    for (const tourUnlocked of [false, true]) expect(optionAccess(group, option, { entitlements: LUCID, tourUnlocked, isSignedIn: true })).toBe('open')
  })

  it.each(PREMIUM)('%s %s: open, without a mark during the tour, while a signed-in viewer\'s plan is unknown', (group, option) => {
    for (const tourUnlocked of [false, true]) expect(optionAccess(group, option, { entitlements: null, tourUnlocked, isSignedIn: true })).toBe('open')
  })

  it('goes by the feature that opens the group: a hand-picked fractal shape has its own', () => {
    const access = { tourUnlocked: false, isSignedIn: true }
    expect(optionAccess('fractalShape', MANUAL_SHAPE, { ...access, entitlements: { features: { allOptions: true, customFractalPath: false } } })).toBe('locked')
    expect(optionAccess('fractalShape', MANUAL_SHAPE, { ...access, entitlements: { features: { allOptions: false, customFractalPath: true } } })).toBe('open')
  })

  it.each(FREE)('%s %s: open for everyone, without a mark during the tour', (group, option) => {
    for (const entitlements of [GUEST, DREAM, LUCID]) {
      for (const tourUnlocked of [false, true]) expect(optionAccess(group, option, { entitlements, tourUnlocked, isSignedIn: entitlements !== GUEST })).toBe('open')
    }
  })
})
