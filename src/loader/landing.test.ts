import { afterEach, describe, expect, it, vi } from 'vitest'

import { Landing, LandingChoice } from './landing'

const setup = (overrides: { requestMicrophone?: () => void; markSeen?: () => void } = {}): { landing: Landing; calls: string[] } => {
  const calls: string[] = []
  const landing = new Landing({
    requestMicrophone: overrides.requestMicrophone ?? (() => calls.push('microphone')),
    markSeen: overrides.markSeen ?? (() => calls.push('seen')),
  }, () => calls.push('dismiss'))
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

  it.each<LandingChoice>(['explore', 'tour'])('%s asks for the microphone first, in the same call, then sets the flag and dismisses', (choice) => {
    const { landing, calls } = setup()
    landing.loaded()
    landing.choose(choice)
    expect(calls).toEqual(['microphone', 'seen', 'dismiss'])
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

  it('does not come back once it was dismissed without a choice', () => {
    const { landing } = setup()
    landing.leave()
    landing.loaded()
    expect(landing.getPhase()).toBe('leaving')
  })
})
