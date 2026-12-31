import { afterEach, describe, expect, it, vi } from 'vitest'

import { Landing, type LandingChoice } from './landing'

const setup = (overrides: { requestMicrophone?: () => void; markSeen?: (choice: LandingChoice) => void } = {}): { landing: Landing; calls: string[] } => {
  const calls: string[] = []
  const landing = new Landing({
    requestMicrophone: overrides.requestMicrophone ?? (() => calls.push('microphone')),
    startMicrophone: () => calls.push('microphone without a click'),
    markSeen: overrides.markSeen ?? ((choice) => calls.push(`seen ${choice}`)),
  }, { dismiss: () => calls.push('dismiss'), handOff: () => calls.push('hand-off') })
  return { landing, calls }
}

const fail = (): never => {
  throw new Error('blocked')
}

describe('Landing', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  it('shows the choices once loaded, and never dismisses by itself', () => {
    vi.useFakeTimers()
    const { landing, calls } = setup()
    expect(landing.getPhase()).toBe('loading')
    landing.loaded()
    vi.advanceTimersByTime(600_000)
    expect(landing.getPhase()).toBe('landing')
    expect(calls).toEqual([])
  })

  it('hands the tour off without asking for the microphone, and stays up until the welcome is answered', () => {
    const { landing, calls } = setup()
    landing.loaded()
    landing.choose('tour')
    landing.choose('tour')
    landing.choose('explore')
    expect(calls).toEqual(['seen tour', 'hand-off'])
    expect(landing.getPhase()).toBe('guiding')
    landing.leave()
    expect(landing.getPhase()).toBe('leaving')
  })

  it('explore asks for the microphone first, in the same call, then sets the flag and dismisses', () => {
    const { landing, calls } = setup()
    landing.loaded()
    landing.choose('explore')
    expect(calls).toEqual(['microphone', 'seen explore', 'dismiss'])
    expect(landing.getPhase()).toBe('leaving')
  })

  it('takes no choice while loading, and only the first one after', () => {
    const { landing, calls } = setup()
    landing.choose('explore')
    expect(calls).toEqual([])
    landing.loaded()
    landing.choose('explore')
    landing.choose('tour')
    expect(calls).toHaveLength(3)
  })

  it('still dismisses when storage or the microphone request throws', () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const { landing, calls } = setup({ requestMicrophone: fail, markSeen: fail })
    landing.loaded()
    landing.choose('explore')
    expect(calls).toEqual(['dismiss'])
  })

  it('records a tour whose guide never came as explore, so a later visit offers it', () => {
    const { landing, calls } = setup()
    landing.loaded()
    landing.choose('tour')
    landing.giveUp()
    expect(calls).toEqual(['seen tour', 'hand-off', 'microphone without a click', 'seen explore'])
  })

  it('does not come back once it was dismissed without a choice', () => {
    const { landing } = setup()
    landing.leave()
    landing.loaded()
    expect(landing.getPhase()).toBe('leaving')
  })
})
