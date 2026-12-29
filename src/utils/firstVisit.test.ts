import { describe, expect, it, vi } from 'vitest'

import { type FirstVisitSources, isFirstVisit, isSignedInCookie, markOnboardingSeen, ONBOARDING_SEEN_KEY, readOnboardingAnswer } from './firstVisit'

const memoryStorage = (initial: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> => {
  const data = { ...initial }
  return { getItem: (key) => data[key] ?? null, setItem: (key, value) => { data[key] = value } }
}

const throwing = (): never => {
  throw new Error('blocked')
}

const visit = (sources: Partial<FirstVisitSources> = {}): boolean => isFirstVisit({ search: '', cookie: '', storage: memoryStorage(), ...sources })

describe('isFirstVisit', () => {
  it('is a first visit with no flag, and not once the flag is written', () => {
    const storage = memoryStorage()
    expect(visit({ storage })).toBe(true)
    markOnboardingSeen('explore', storage)
    expect(visit({ storage })).toBe(false)
  })

  it('is a first visit when localStorage is blocked or throws', () => {
    expect(visit({ storage: null })).toBe(true)
    expect(visit({ storage: { getItem: throwing } })).toBe(true)
  })

  it('is not a first visit on a preset link', () => {
    expect(visit({ search: '?preset=dream/nebula' })).toBe(false)
    expect(visit({ search: '?perf=1' })).toBe(true)
  })

  it('is not a first visit when signed in, even with localStorage blocked', () => {
    expect(visit({ cookie: '__client_uat=1766966400', storage: null })).toBe(false)
  })
})

describe('markOnboardingSeen', () => {
  it('does not throw when localStorage is blocked', () => {
    const setItem = vi.fn(throwing)
    expect(() => markOnboardingSeen('explore', { getItem: () => null, setItem })).not.toThrow()
    expect(setItem).toHaveBeenCalledOnce()
    expect(() => markOnboardingSeen('explore', null)).not.toThrow()
  })
})

describe('readOnboardingAnswer', () => {
  it('is the last answer', () => {
    const storage = memoryStorage()
    expect(readOnboardingAnswer(storage)).toBeNull()
    markOnboardingSeen('explore', storage)
    expect(readOnboardingAnswer(storage)).toBe('explore')
    markOnboardingSeen('account', storage)
    expect(readOnboardingAnswer(storage)).toBe('account')
  })

  it('is null for a flag without an answer, and with localStorage blocked', () => {
    expect(readOnboardingAnswer(memoryStorage({ [ONBOARDING_SEEN_KEY]: '1' }))).toBeNull()
    expect(readOnboardingAnswer(null)).toBeNull()
    expect(readOnboardingAnswer({ getItem: throwing })).toBeNull()
  })
})

describe('isSignedInCookie', () => {
  it.each([
    ['', false],
    ['theme=dark', false],
    ['__client_uat=0', false],
    ['__client_uat=', false],
    ['__client_uat=0; __client_uat_a1-B2_c3=0', false],
    ['__client_uatx=1766966400', false],
    ['theme=dark; __client_uat=1766966400', true],
    ['__client_uat=0; __client_uat_a1-B2_c3=1766966400', true],
  ])('reads %j as %s', (cookie, signedIn) => {
    expect(isSignedInCookie(cookie)).toBe(signedIn)
  })
})
