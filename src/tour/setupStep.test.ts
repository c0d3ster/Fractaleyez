import { describe, expect, it } from 'vitest'

import { setupOffer } from './setupStep'

describe('setupOffer', () => {
  it('offers the second screen when there is one', () => {
    expect(setupOffer({ isPhone: false, isExtended: true })).toMatchObject({ canPopOut: true, goOn: 'Keep it here' })
    expect(setupOffer({ isPhone: false, isExtended: true }).line).toContain('You have a second screen.')
  })

  it.each([false, undefined])('explains the setup without one, or where the browser doesn\'t say (%s)', (isExtended) => {
    const offer = setupOffer({ isPhone: false, isExtended })
    expect(offer).toMatchObject({ canPopOut: true, goOn: 'Next' })
    expect(offer.line).toContain('Connect one anytime')
  })

  it.each([true, false, undefined])('a phone comes first, whatever its screen says (%s)', (isExtended) => {
    const offer = setupOffer({ isPhone: true, isExtended })
    expect(offer).toMatchObject({ canPopOut: false, goOn: 'Next' })
    expect(offer.line).toContain('On a computer')
  })
})
