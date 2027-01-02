import { describe, expect, it } from 'vitest'

import { checkoutEnded } from './checkoutEnded'

describe('checkoutEnded', () => {
  it('is paid only when Stripe says the plan is on', () => {
    expect(checkoutEnded('success', 'tier1')).toEqual({ name: 'Checkout ended', outcome: 'paid', plan: 'tier1' })
    expect(checkoutEnded('success', 'free')).toEqual({ name: 'Checkout ended', outcome: 'unconfirmed' })
    expect(checkoutEnded('success', null)).toEqual({ name: 'Checkout ended', outcome: 'unconfirmed' })
  })

  it('is left on a cancel, whatever plan they already had', () => {
    expect(checkoutEnded('cancel', 'tier1')).toEqual({ name: 'Checkout ended', outcome: 'left' })
  })
})
