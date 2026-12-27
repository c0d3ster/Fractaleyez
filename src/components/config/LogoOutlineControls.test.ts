import { describe, expect, it } from 'vitest'

import { configDefaults } from '../../config/configDefaults'
import { ONE_SLIDER_SETS } from '../mobile/layerPages'
import { logoOutlineShown, showsLogoOutlines } from './LogoOutlineControls'
import { OUTLINE_KEYS, OutlineKey } from './peopleEffects'

const logoWith = (...on: OutlineKey[]): typeof configDefaults.logo => {
  const logo = structuredClone(configDefaults.logo)
  on.forEach((key) => {
    logo[key].value = true
  })
  return logo
}

describe('the logo\'s outline effects', () => {
  it('are the people\'s four, all off by default, with the same Reach', () => {
    expect(OUTLINE_KEYS.map((key) => configDefaults.logo[key].value)).toEqual([false, false, false, false])
    const { reach } = configDefaults.logo
    const { reach: peopleReach } = configDefaults.people
    expect([reach.min, reach.max, reach.value]).toEqual([peopleReach.min, peopleReach.max, peopleReach.value])
    expect(configDefaults.logo.contoursDirection.value).toBe('out')
  })

  it('show on the Motion tab with the flag, or in a look that has one on', () => {
    expect(showsLogoOutlines(false, logoWith())).toBe(false)
    expect(showsLogoOutlines(true, logoWith())).toBe(true)
    expect(showsLogoOutlines(false, logoWith('disperse'))).toBe(true)
  })

  it('take no room for the Out / In switch and the Reach until an effect reads them', () => {
    expect(logoOutlineShown(logoWith())).toEqual({ direction: false, reach: false })
    expect(logoOutlineShown(logoWith('glow'))).toEqual({ direction: false, reach: true })
    expect(logoOutlineShown(logoWith('disperse'))).toEqual({ direction: false, reach: true })
    expect(logoOutlineShown(logoWith('contours'))).toEqual({ direction: true, reach: true })
    expect(logoOutlineShown(logoWith('shockwave', 'glow'))).toEqual({ direction: true, reach: true })
  })

  it('have their Reach on the mobile Motion page\'s one slider', () => {
    expect(ONE_SLIDER_SETS.logoMotion.items).toEqual(['size', 'spinSpeed', 'shake', 'reach'])
  })
})
