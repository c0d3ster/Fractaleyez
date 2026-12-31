import { describe, expect, it, vi } from 'vitest'

import { CONTROLS_FADE_MS, controlsVisibility } from '../../config/mobileControls.config'
import type { Schedule } from './longPress'
import { badgeState, barState, ChromeInputs, createIdleFade, isDockPointedAt, restFade, wakeTouch } from './shellChrome'
import { toggleNote } from './BottomBar'

const fakeClock = (): { schedule: Schedule; advance: (ms: number) => void } => {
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
  }
}

const inputs = (patch: Partial<ChromeInputs> = {}): ChromeInputs => ({
  visibility: controlsVisibility('full', false),
  idle: false,
  gestureActive: false,
  infoActive: false,
  ...patch,
})

describe('barState', () => {
  it('shows at rest in Full and fades when idle', () => {
    expect(barState(inputs())).toBe('shown')
    expect(barState(inputs({ idle: true }))).toBe('faded')
  })

  it('slides away during a gesture and while the info line shows', () => {
    expect(barState(inputs({ gestureActive: true }))).toBe('away')
    expect(barState(inputs({ infoActive: true }))).toBe('away')
  })

  it('shows the faded dock while the tour points at it, except under a gesture or the info line', () => {
    expect(barState(inputs({ idle: true, dockPointedAt: true }))).toBe('shown')
    expect(barState(inputs({ idle: true, dockPointedAt: true, gestureActive: true }))).toBe('faded')
    expect(barState(inputs({ idle: true, dockPointedAt: true, infoActive: true }))).toBe('faded')
    expect(badgeState(inputs({ idle: true, dockPointedAt: true }))).toBe('faded')
  })

  it('knows a dock target by its name', () => {
    expect(isDockPointedAt('dock-fractal')).toBe(true)
    expect(isDockPointedAt('sidebar-tab')).toBe(false)
    expect(isDockPointedAt(undefined)).toBe(false)
  })

  it('stays faded in Full when a gesture or the info line comes while it is faded', () => {
    // Sliding off from faded would show the dock for the length of its slide.
    expect(barState(inputs({ idle: true, gestureActive: true }))).toBe('faded')
    expect(barState(inputs({ infoActive: true, idle: true }))).toBe('faded')
    expect(badgeState(inputs({ idle: true, gestureActive: true }))).toBe('faded')
  })

  it('rests faded in Limited and None, shows once woken, and is off under the menu', () => {
    for (const mode of ['limited', 'none'] as const) {
      const visibility = controlsVisibility(mode, false)
      expect(barState(inputs({ visibility, idle: true }))).toBe('faded')
      expect(barState(inputs({ visibility }))).toBe('shown')
      expect(barState(inputs({ visibility: controlsVisibility(mode, true) }))).toBe('off')
    }
  })

  it('is off in every mode while a sheet is open', () => {
    for (const mode of ['full', 'limited', 'none'] as const) {
      expect(barState(inputs({ visibility: controlsVisibility(mode, true) }))).toBe('off')
      expect(barState(inputs({ visibility: controlsVisibility(mode, true), idle: true }))).toBe('off')
    }
  })

  it('stays faded during a gesture at rest in Limited and None, and slides away once woken', () => {
    for (const mode of ['limited', 'none'] as const) {
      const visibility = controlsVisibility(mode, false)
      expect(barState(inputs({ visibility, idle: true, gestureActive: true }))).toBe('faded')
      expect(barState(inputs({ visibility, gestureActive: true }))).toBe('away')
    }
  })
})

describe('badgeState', () => {
  it('shows, fades when idle, and dims during a gesture in Full', () => {
    expect(badgeState(inputs())).toBe('shown')
    expect(badgeState(inputs({ idle: true }))).toBe('faded')
    expect(badgeState(inputs({ gestureActive: true }))).toBe('dim')
  })

  it('stays put while the info line shows', () => {
    expect(badgeState(inputs({ infoActive: true }))).toBe('shown')
  })

  it('rests faded in Limited and None, shows once woken and while the menu is open', () => {
    for (const mode of ['limited', 'none'] as const) {
      expect(badgeState(inputs({ visibility: controlsVisibility(mode, false), idle: true }))).toBe('faded')
      expect(badgeState(inputs({ visibility: controlsVisibility(mode, false), idle: true, gestureActive: true }))).toBe('faded')
      expect(badgeState(inputs({ visibility: controlsVisibility(mode, false) }))).toBe('shown')
      expect(badgeState(inputs({ visibility: controlsVisibility(mode, true), idle: true }))).toBe('shown')
    }
  })
})

describe('createIdleFade', () => {
  it('goes idle the fade time after it starts', () => {
    const clock = fakeClock()
    const fade = createIdleFade(clock.schedule)
    const listener = vi.fn()
    fade.subscribe(listener)
    clock.advance(CONTROLS_FADE_MS - 1)
    expect(fade.isIdle()).toBe(false)
    clock.advance(1)
    expect(fade.isIdle()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('a touch brings it back and restarts the countdown', () => {
    const clock = fakeClock()
    const fade = createIdleFade(clock.schedule)
    clock.advance(CONTROLS_FADE_MS)
    fade.touch()
    expect(fade.isIdle()).toBe(false)
    clock.advance(CONTROLS_FADE_MS - 1)
    fade.touch()
    clock.advance(CONTROLS_FADE_MS - 1)
    expect(fade.isIdle()).toBe(false)
    clock.advance(1)
    expect(fade.isIdle()).toBe(true)
  })

  it('a touch while shown notifies nobody', () => {
    const clock = fakeClock()
    const fade = createIdleFade(clock.schedule)
    const listener = vi.fn()
    fade.subscribe(listener)
    fade.touch()
    expect(listener).not.toHaveBeenCalled()
  })

  it('stop cancels the countdown', () => {
    const clock = fakeClock()
    const fade = createIdleFade(clock.schedule)
    fade.stop()
    clock.advance(CONTROLS_FADE_MS)
    expect(fade.isIdle()).toBe(false)
  })
})

describe('wakeTouch', () => {
  const badge = { left: 330, top: 20, right: 374, bottom: 64 }
  const base = { barTop: 700, badge }

  it('lets every touch through while the dock shows, restarting the countdown only for a touch on the dock or badge', () => {
    expect(wakeTouch({ ...base, idle: false, x: 100, y: 300 })).toBe('pass')
    expect(wakeTouch({ ...base, idle: false, x: 100, y: 300, onChrome: false })).toBe('pass')
    expect(wakeTouch({ ...base, idle: false, x: 100, y: 750, onChrome: true })).toBe('restart')
    expect(wakeTouch({ ...base, idle: false, x: 350, y: 40, onChrome: true })).toBe('restart')
  })

  it('never wakes for a touch on the visual, whatever its target says once faded', () => {
    // A faded dock takes no touches, so a touch there lands on the canvas: only its position decides.
    expect(wakeTouch({ ...base, idle: true, x: 100, y: 300, onChrome: false })).toBe('keep-faded')
    expect(wakeTouch({ ...base, idle: true, x: 100, y: 750, onChrome: false })).toBe('wake')
  })

  it('wakes only from the bar strip or the badge corner once faded', () => {
    expect(wakeTouch({ ...base, idle: true, x: 100, y: 700 })).toBe('wake')
    expect(wakeTouch({ ...base, idle: true, x: 350, y: 40 })).toBe('wake')
    expect(wakeTouch({ ...base, idle: true, x: 320, y: 75 })).toBe('wake')
  })

  it('keeps them faded for a touch on the rest of the visual', () => {
    expect(wakeTouch({ ...base, idle: true, x: 100, y: 699 })).toBe('keep-faded')
    expect(wakeTouch({ ...base, idle: true, x: 300, y: 40 })).toBe('keep-faded')
    expect(wakeTouch({ idle: true, x: 100, y: 750, barTop: null, badge: null })).toBe('keep-faded')
    // Limited and None pass no badge: only the bar's strip wakes them there.
    expect(wakeTouch({ idle: true, x: 350, y: 40, barTop: 700, badge: null })).toBe('keep-faded')
  })
})

describe('createIdleFade at rest', () => {
  it('can start idle with no countdown, and a touch then shows it for the fade time', () => {
    const clock = fakeClock()
    const fade = createIdleFade(clock.schedule, 3000, 5000, true)
    expect(fade.isIdle()).toBe(true)
    fade.touch()
    expect(fade.isIdle()).toBe(false)
    clock.advance(2999)
    expect(fade.isIdle()).toBe(false)
    clock.advance(1)
    expect(fade.isIdle()).toBe(true)
  })

  it('hide goes idle at once and cancels the countdown', () => {
    const clock = fakeClock()
    const fade = createIdleFade(clock.schedule)
    const listener = vi.fn()
    fade.subscribe(listener)
    fade.hide()
    expect(fade.isIdle()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(1)
    fade.touch()
    fade.hide()
    clock.advance(CONTROLS_FADE_MS)
    expect(fade.isIdle()).toBe(true)
    expect(listener).toHaveBeenCalledTimes(3)
  })
})

describe('restFade', () => {
  it('starts a countdown in Full, rests faded in Limited and None, and holds while the menu is open', () => {
    expect(restFade(controlsVisibility('full', false))).toBe('touch')
    expect(restFade(controlsVisibility('limited', false))).toBe('hide')
    expect(restFade(controlsVisibility('none', false))).toBe('hide')
    for (const mode of ['full', 'limited', 'none'] as const) expect(restFade(controlsVisibility(mode, true))).toBeNull()
  })
})

describe('createIdleFade first countdown', () => {
  it('waits firstMs before the first fade, then ms after each touch', () => {
    const clock = fakeClock()
    const fade = createIdleFade(clock.schedule, 3000, 5000)
    clock.advance(4999)
    expect(fade.isIdle()).toBe(false)
    clock.advance(1)
    expect(fade.isIdle()).toBe(true)
    fade.touch()
    clock.advance(3000)
    expect(fade.isIdle()).toBe(true)
  })
})

describe('toggleNote', () => {
  it('names the button and its new state', () => {
    expect(toggleNote('Glow', true)).toBe('Glow on')
    expect(toggleNote('Fractal', false)).toBe('Fractal off')
  })
})
