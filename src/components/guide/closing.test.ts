import { describe, expect, it } from 'vitest'

import { closingStops, goodbyeLine } from './closing'

const free = { isSaved: true, isSignedIn: true, hasAllOptions: false, wantsPlans: false }

describe('closingStops', () => {
  it('shows a saved look, then a free account its plans', () => {
    expect(closingStops(free)).toEqual(['preset', 'plans'])
    expect(closingStops({ ...free, isSaved: false })).toEqual(['plans'])
  })

  it('has no plans to show on a plan with every option, while it loads, or when they open by themselves', () => {
    expect(closingStops({ ...free, hasAllOptions: true })).toEqual(['preset'])
    expect(closingStops({ ...free, hasAllOptions: null })).toEqual(['preset'])
    expect(closingStops({ ...free, wantsPlans: true })).toEqual(['preset'])
    expect(closingStops({ ...free, isSaved: false, hasAllOptions: true })).toEqual([])
  })

  it('shows a visitor without an account where to make one', () => {
    expect(closingStops({ isSaved: false, isSignedIn: false, hasAllOptions: null, wantsPlans: false })).toEqual(['signUp'])
  })
})

describe('goodbyeLine', () => {
  it('says the third eye stays open only when it does', () => {
    expect(goodbyeLine(true)).toContain('stays open')
    expect(goodbyeLine(false)).not.toContain('third eye')
    expect(goodbyeLine(null)).not.toContain('third eye')
  })
})
