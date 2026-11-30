import { describe, expect, it } from 'vitest'

import { KICK_FULL_SPEED, kickStrength } from './orbit-kick'

describe('kickStrength', () => {
  it('grows with the final travel speed and tops out at full', () => {
    expect(kickStrength(0)).toBe(0)
    expect(kickStrength(KICK_FULL_SPEED / 2)).toBeCloseTo(0.5)
    expect(kickStrength(KICK_FULL_SPEED)).toBe(1)
    expect(kickStrength(KICK_FULL_SPEED * 3)).toBe(1)
    expect(kickStrength(-5)).toBe(0)
  })

  it('kicks gently at the default Speed of 2 with the music lifting it a little', () => {
    expect(kickStrength(2 * 1.3)).toBeLessThan(0.25)
  })
})
