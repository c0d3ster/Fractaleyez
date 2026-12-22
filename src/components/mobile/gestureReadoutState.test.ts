import { describe, expect, it, vi } from 'vitest'

import type { ActiveGesture } from '../../input/touchController'
import {
  COMPACT_FADE_MS,
  createGestureReadout,
  fillFraction,
  formatReadoutValue,
  HIDDEN_READOUT,
  INFO_HOLD_MS,
  PANEL_FADE_MS,
  showsReadout,
} from './gestureReadoutState'
import type { Schedule } from './longPress'

// A clock the test advances by hand.
const fakeClock = (): { schedule: Schedule; advance: (ms: number) => void; pending: () => number } => {
  let now = 0
  let timers: { at: number; fn: () => void; live: boolean }[] = []
  return {
    schedule: (fn, ms) => {
      const timer = { at: now + ms, fn, live: true }
      timers.push(timer)
      return () => { timer.live = false }
    },
    advance: (ms) => {
      now += ms
      const due = timers.filter((t) => t.live && t.at <= now)
      timers = timers.filter((t) => !due.includes(t))
      due.forEach((t) => { t.live = false; t.fn() })
    },
    pending: () => timers.filter((t) => t.live).length,
  }
}

const speed = (value: number): ActiveGesture => ({ kind: 'speed', value })
const setup = () => {
  const clock = fakeClock()
  const readout = createGestureReadout(clock.schedule)
  return { clock, readout }
}

describe('createGestureReadout', () => {
  it('shows the Full panel and its info line while the gesture is active', () => {
    const { readout } = setup()
    readout.update(speed(1.4), 'full')
    expect(readout.get()).toEqual({ style: 'full', kind: 'speed', visible: true, info: 'speed' })
  })

  it('fades the Full panel and the info line together, PANEL_FADE_MS after release', () => {
    expect(INFO_HOLD_MS).toBe(PANEL_FADE_MS)
    const { clock, readout } = setup()
    readout.update(speed(1.4), 'full')
    readout.update(null, 'full')
    clock.advance(PANEL_FADE_MS - 1)
    expect(readout.get()).toEqual({ style: 'full', kind: 'speed', visible: true, info: 'speed' })
    clock.advance(1)
    expect(readout.get().visible).toBe(false)
    expect(readout.get().info).toBeNull()
  })

  it('fades the Limited compact readout COMPACT_FADE_MS after release, with no info line', () => {
    expect(COMPACT_FADE_MS).toBe(1000)
    const { clock, readout } = setup()
    readout.update({ kind: 'rotation', value: 0.6 }, 'compact')
    expect(readout.get()).toEqual({ style: 'compact', kind: 'rotation', visible: true, info: null })
    readout.update(null, 'compact')
    clock.advance(COMPACT_FADE_MS - 1)
    expect(readout.get().visible).toBe(true)
    clock.advance(1)
    expect(readout.get().visible).toBe(false)
  })

  it.each(['steer', 'speed', 'scale', 'rotation', 'reset'] as const)('shows %s in Limited without an info line', (kind) => {
    const { readout } = setup()
    readout.update({ kind, value: 0 }, 'compact')
    expect(readout.get()).toEqual({ style: 'compact', kind, visible: true, info: null })
  })

  it('shows nothing at all in None', () => {
    const { readout } = setup()
    readout.update(speed(2), 'none')
    expect(readout.get()).toEqual(HIDDEN_READOUT)
  })

  it('replaces a fading readout at once with a new gesture, and its timers no longer fire', () => {
    const { clock, readout } = setup()
    readout.update(speed(1.4), 'full')
    readout.update(null, 'full')
    clock.advance(PANEL_FADE_MS + 100)
    readout.update({ kind: 'scale', value: 900 }, 'full')
    expect(readout.get()).toEqual({ style: 'full', kind: 'scale', visible: true, info: 'scale' })
    clock.advance(INFO_HOLD_MS)
    expect(readout.get()).toEqual({ style: 'full', kind: 'scale', visible: true, info: 'scale' })
  })

  it('takes down a fading readout when a gesture starts in a mode that shows nothing', () => {
    const { readout } = setup()
    readout.update(speed(1.4), 'compact')
    readout.update(null, 'compact')
    readout.update({ kind: 'steer', value: 0 }, 'none')
    expect(readout.get()).toEqual(HIDDEN_READOUT)
  })

  it('replaces a fading compact readout with the steer pad at once', () => {
    const { readout } = setup()
    readout.update(speed(1.4), 'compact')
    readout.update(null, 'compact')
    readout.update({ kind: 'steer', value: 0 }, 'compact')
    expect(readout.get()).toEqual({ style: 'compact', kind: 'steer', visible: true, info: null })
  })

  it('starts each timer once however many releases arrive', () => {
    const { clock, readout } = setup()
    readout.update(speed(1.4), 'full')
    readout.update(null, 'full')
    readout.update(null, 'full')
    expect(clock.pending()).toBe(2)
  })

  it('notifies only when what shows changes', () => {
    const { readout } = setup()
    const listener = vi.fn()
    readout.subscribe(listener)
    readout.update(speed(1.4), 'full')
    readout.update(speed(1.5), 'full')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('clear drops everything and cancels the timers', () => {
    const { clock, readout } = setup()
    readout.update(speed(1.4), 'full')
    readout.update(null, 'full')
    readout.clear()
    expect(readout.get()).toEqual(HIDDEN_READOUT)
    expect(clock.pending()).toBe(0)
  })
})

describe('showsReadout', () => {
  it('Full and Limited show gestures, None does not', () => {
    expect(showsReadout('full')).toBe(true)
    expect(showsReadout('compact')).toBe(true)
    expect(showsReadout('none')).toBe(false)
  })
})

describe('formatReadoutValue', () => {
  it('formats speed to one decimal, scale whole and rotation signed to one decimal', () => {
    expect(formatReadoutValue('speed', 1.44)).toBe('1.4')
    expect(formatReadoutValue('scale', 812.6)).toBe('813')
    expect(formatReadoutValue('rotation', 0.6)).toBe('+0.6')
    expect(formatReadoutValue('rotation', -1.25)).toBe('-1.3')
    expect(formatReadoutValue('rotation', -0.04)).toBe('0.0')
    expect(formatReadoutValue('steer', 0)).toBe('')
  })
})

describe('fillFraction', () => {
  it('maps the value into 0..1, clamped', () => {
    expect(fillFraction(5, 0, 20)).toBe(0.25)
    expect(fillFraction(-3, 0, 20)).toBe(0)
    expect(fillFraction(30, 0, 20)).toBe(1)
    expect(fillFraction(1, 1, 1)).toBe(0)
  })
})
