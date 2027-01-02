import { afterEach, describe, expect, it, vi } from 'vitest'

import { reportProblem, trackEvent, withoutQuery } from './trackEvent'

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
      ['beforeSend', withoutQuery],
      ['event', { name: 'Landing shown', data: {} }],
      ['event', { name: 'Landing choice', data: { choice: 'tour' } }],
    ])
  })

  it('sends no query string, which can name a preset', () => {
    const url = 'https://fractaleyez.com/?preset=reddit%2Ffractal-dive&x=1'
    expect(withoutQuery({ type: 'event', url })).toEqual({ type: 'event', url: 'https://fractaleyez.com/' })
    expect(withoutQuery({ type: 'pageview', url: `${url}#/sign-up` })).toEqual({ type: 'pageview', url: 'https://fractaleyez.com/#/sign-up' })
  })

  it('hands them to the analytics once they are there', () => {
    const va = vi.fn()
    const page: Pick<Window, 'va' | 'vaq'> = { va }
    vi.stubGlobal('window', page)
    trackEvent({ name: 'Tour step skipped', step: 'orbit', how: 'next', run: 'first' })
    expect(va).toHaveBeenCalledWith('event', { name: 'Tour step skipped', data: { step: 'orbit', how: 'next', run: 'first' } })
    expect(page.vaq).toBeUndefined()
  })

  it('reports each problem once', () => {
    const va = vi.fn()
    vi.stubGlobal('window', { va })
    reportProblem('graphics lost')
    reportProblem('graphics lost')
    reportProblem('preset not saved')
    expect(va.mock.calls).toEqual([
      ['event', { name: 'Problem', data: { what: 'graphics lost' } }],
      ['event', { name: 'Problem', data: { what: 'preset not saved' } }],
    ])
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
