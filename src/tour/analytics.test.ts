import { afterEach, describe, expect, it, vi } from 'vitest'

import { trackEvent } from './analytics'

describe('trackEvent', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('queues what comes before the analytics are there, in order', () => {
    const page: Pick<Window, 'va' | 'vaq'> = {}
    vi.stubGlobal('window', page)
    trackEvent({ name: 'Landing shown' })
    trackEvent({ name: 'Landing choice', choice: 'tour' })
    expect(page.vaq).toEqual([
      ['event', { name: 'Landing shown', data: {} }],
      ['event', { name: 'Landing choice', data: { choice: 'tour' } }],
    ])
  })

  it('hands them to the analytics once they are there', () => {
    const va = vi.fn()
    const page: Pick<Window, 'va' | 'vaq'> = { va }
    vi.stubGlobal('window', page)
    trackEvent({ name: 'Tour step skipped', step: 'orbit', how: 'next', run: 'first' })
    expect(va).toHaveBeenCalledWith('event', { name: 'Tour step skipped', data: { step: 'orbit', how: 'next', run: 'first' } })
    expect(page.vaq).toBeUndefined()
  })

  it('never throws, whatever is wrong with them', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    expect(() => trackEvent({ name: 'Landing shown' })).not.toThrow()
    vi.stubGlobal('window', { va: () => { throw new Error('blocked') } })
    expect(() => trackEvent({ name: 'Landing shown' })).not.toThrow()
    vi.stubGlobal('window', Object.freeze({}))
    expect(() => trackEvent({ name: 'Landing shown' })).not.toThrow()
    vi.restoreAllMocks()
  })
})
