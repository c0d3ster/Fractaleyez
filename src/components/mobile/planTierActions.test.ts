import { describe, expect, it } from 'vitest'

import { type BillingStatus } from '../../config/plans.config'
import { sheetTierAction } from './planTierActions'

const billing = (patch: Partial<BillingStatus>): BillingStatus => ({
  plan: 'free', status: null, currentPeriodEnd: null, cancelAtPeriodEnd: false, canManageBilling: false, available: true, ...patch,
})

describe('sheetTierAction', () => {
  it('offers both upgrades to a free account and marks nothing to do on Dream', () => {
    const free = billing({})
    expect(sheetTierAction('free', free)).toBeNull()
    expect(sheetTierAction('tier1', free)).toEqual({ kind: 'upgrade', plan: 'tier1' })
    expect(sheetTierAction('tier2', free)).toEqual({ kind: 'upgrade', plan: 'tier2' })
  })

  it('offers Lucid only the upgrade above it, Manage billing on its own tier and nothing below', () => {
    const lucid = billing({ plan: 'tier1', canManageBilling: true })
    expect(sheetTierAction('free', lucid)).toBeNull()
    expect(sheetTierAction('tier1', lucid)).toEqual({ kind: 'manage' })
    expect(sheetTierAction('tier2', lucid)).toEqual({ kind: 'upgrade', plan: 'tier2' })
  })

  it('offers Third Eye no upgrade, only Manage billing', () => {
    const thirdEye = billing({ plan: 'tier2', canManageBilling: true })
    expect(sheetTierAction('free', thirdEye)).toBeNull()
    expect(sheetTierAction('tier1', thirdEye)).toBeNull()
    expect(sheetTierAction('tier2', thirdEye)).toEqual({ kind: 'manage' })
  })

  it('shows no upgrade while billing is not set up', () => {
    const off = billing({ available: false })
    expect(['free', 'tier1', 'tier2'].map((tier) => sheetTierAction(tier as 'free', off))).toEqual([null, null, null])
  })
})
