import { describe, expect, it, vi } from 'vitest'

import { BEAT_DRIVEN, pulsingEffects, whileMotionAllowed } from './effectPulse'
import type { MotionEffects } from './useGalaxyMotion'

const ALL: MotionEffects = { cyclone: true, wobWob: true, switcheroo: true, colorShift: true, shockwave: true, rgbShift: true, glow: true }
const KEYS = ['cyclone', 'wobWob', 'switcheroo', 'colorShift', 'glow', 'shockwave', 'rgbShift'] as const

describe('pulsingEffects', () => {
  it('flashes every beat-driven effect that is on, never Cyclone', () => {
    expect(pulsingEffects(ALL, KEYS)).toEqual(['wobWob', 'switcheroo', 'colorShift', 'glow', 'shockwave', 'rgbShift'])
    expect(BEAT_DRIVEN.has('cyclone')).toBe(false)
  })

  it('skips effects that are off', () => {
    expect(pulsingEffects({ ...ALL, glow: false, wobWob: false }, KEYS)).toEqual(['switcheroo', 'colorShift', 'shockwave', 'rgbShift'])
  })

  it('keeps the order of the keys given', () => {
    expect(pulsingEffects(ALL, ['shockwave', 'glow'])).toEqual(['shockwave', 'glow'])
  })
})

describe('whileMotionAllowed', () => {
  const preference = (isReduced: boolean): { query: EventTarget & { matches: boolean }; set: (next: boolean) => void } => {
    const query = Object.assign(new EventTarget(), { matches: isReduced })
    return {
      query,
      set: (next) => {
        query.matches = next
        query.dispatchEvent(new Event('change'))
      },
    }
  }

  it('does not subscribe while less motion is asked for, and follows a change either way', () => {
    const unsubscribe = vi.fn()
    const subscribe = vi.fn(() => unsubscribe)
    const { query, set } = preference(true)
    whileMotionAllowed(query, subscribe)
    expect(subscribe).not.toHaveBeenCalled()
    set(false)
    expect(subscribe).toHaveBeenCalledOnce()
    set(true)
    expect(unsubscribe).toHaveBeenCalledOnce()
  })

  it('unsubscribes and stops following the preference when it is stopped', () => {
    const unsubscribe = vi.fn()
    const subscribe = vi.fn(() => unsubscribe)
    const { query, set } = preference(false)
    whileMotionAllowed(query, subscribe)()
    expect(unsubscribe).toHaveBeenCalledOnce()
    set(true)
    set(false)
    expect(subscribe).toHaveBeenCalledOnce()
  })
})
