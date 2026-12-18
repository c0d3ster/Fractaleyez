import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { nextEffectState, nextEffectValue } from './effectToggle'
import { ghostKey, ghostStore } from '../utils/ghostStore'

describe('effectToggle', () => {
  it('flips what is on screen: the Auto ghost when there is one, else the stored value', () => {
    expect(nextEffectValue(false, null)).toBe(true)
    expect(nextEffectValue(true, null)).toBe(false)
    expect(nextEffectValue(false, true)).toBe(false)
    expect(nextEffectValue(true, false)).toBe(true)
    expect(nextEffectValue(true, 3)).toBe(false)
  })

  describe('nextEffectState', () => {
    beforeEach(() => {
      vi.stubGlobal('window', { config: { effects: { kaleidoscope: { value: false }, glow: { value: true } } } })
    })

    afterEach(() => {
      ghostStore.clear()
      vi.unstubAllGlobals()
    })

    it('reads the live config and the effect\'s own ghost', () => {
      expect(nextEffectState('kaleidoscope')).toBe(true)
      ghostStore.set(ghostKey('effects', 'kaleidoscope'), true)
      expect(nextEffectState('kaleidoscope')).toBe(false)
      expect(nextEffectState('glow')).toBe(false)
    })
  })
})
