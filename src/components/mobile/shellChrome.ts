import { CONTROLS_FADE_MS, type ControlsVisibility } from '../../config/mobileControls.config'
import type { Schedule } from './longPress'

// What the mobile shell's bottom bar and account badge show, kept free of the DOM so it can be tested with a fake clock.

/** shown: at rest. faded: idle in Full (transparent, touches pass through to the visual). away: slid off for a gesture or Full's info line. dim: the badge during a gesture. off: not rendered in this mode. */
export type BarState = 'shown' | 'faded' | 'away' | 'off'
export type BadgeState = 'shown' | 'faded' | 'dim' | 'off'

export type ChromeInputs = {
  visibility: ControlsVisibility
  /** No touch for CONTROLS_FADE_MS. */
  idle: boolean
  /** A gesture is being published by the touch controller. */
  gestureActive: boolean
  /** Full's one-line gesture description is showing where the bar sits. */
  infoActive: boolean
}

export const barState = ({ visibility, idle, gestureActive, infoActive }: ChromeInputs): BarState => {
  if (!visibility.bar) return 'off'
  if (gestureActive || infoActive) return 'away'
  if (visibility.fadeWhenIdle && idle) return 'faded'
  return 'shown'
}

export const badgeState = ({ visibility, idle, gestureActive }: ChromeInputs): BadgeState => {
  if (!visibility.badge) return 'off'
  // The badge stays put during a gesture, dimmed, opposite the readout (docs/mobile-design/TopCGesture.html).
  if (gestureActive) return 'dim'
  if (visibility.fadeWhenIdle && idle) return 'faded'
  return 'shown'
}

export type IdleFade = {
  /** A touch: not idle, and the countdown starts again. */
  touch: () => void
  isIdle: () => boolean
  subscribe: (listener: () => void) => () => void
  stop: () => void
}

const defaultSchedule: Schedule = (fn, ms) => {
  const timer = setTimeout(fn, ms)
  return () => clearTimeout(timer)
}

/** The first countdown after the page loads is longer, so the bar is seen before it fades. */
export const FIRST_FADE_MS = 5000

/** Turns idle `firstMs` after it starts, then `ms` after each touch. */
export const createIdleFade = (schedule: Schedule = defaultSchedule, ms = CONTROLS_FADE_MS, firstMs = ms): IdleFade => {
  const listeners = new Set<() => void>()
  let idle = false
  let cancel: (() => void) | null = null

  const set = (next: boolean): void => {
    if (next === idle) return
    idle = next
    listeners.forEach((listener) => listener())
  }
  const arm = (delay = ms): void => {
    cancel?.()
    cancel = schedule(() => {
      cancel = null
      set(true)
    }, delay)
  }
  arm(firstMs)

  return {
    touch: () => {
      set(false)
      arm()
    },
    isIdle: () => idle,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    stop: () => {
      cancel?.()
      cancel = null
      listeners.clear()
    },
  }
}

export type Rect = { left: number; top: number; right: number; bottom: number }

/** Extra reach around the badge for a wake tap, since a faded badge can't be aimed at precisely. */
export const BADGE_WAKE_SLOP_PX = 16

/**
 * What a touch does to the faded bar and badge. Once they have faded, only a touch where they were (the bar's strip along the
 * bottom, or the badge's corner) brings them back, and that touch does nothing else. A touch on the rest of the visual leaves them
 * faded and steers as usual. While they show, every touch restarts the countdown and goes through.
 */
export const wakeTouch = (
  { idle, x, y, barTop, badge }: { idle: boolean; x: number; y: number; barTop: number | null; badge: Rect | null },
): 'wake' | 'pass' | 'keep-faded' => {
  if (!idle) return 'pass'
  if (barTop !== null && y >= barTop) return 'wake'
  if (badge && x >= badge.left - BADGE_WAKE_SLOP_PX && x <= badge.right + BADGE_WAKE_SLOP_PX
    && y >= badge.top - BADGE_WAKE_SLOP_PX && y <= badge.bottom + BADGE_WAKE_SLOP_PX) return 'wake'
  return 'keep-faded'
}
