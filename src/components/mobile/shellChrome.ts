import { CONTROLS_FADE_MS, type ControlsVisibility } from '../../config/mobileControls.config'
import type { Schedule } from './longPress'

// What the mobile shell's bottom bar and account badge show, kept free of the DOM so it can be tested with a fake clock.

/** shown: at rest (Full) or woken. faded: idle, or at rest in Limited and None (transparent, touches pass through to the visual). away: slid off for a gesture or Full's info line. dim: the badge during a gesture. off: not rendered. */
export type BarState = 'shown' | 'faded' | 'away' | 'off'
export type BadgeState = 'shown' | 'faded' | 'dim' | 'off'

export type ChromeInputs = {
  visibility: ControlsVisibility
  /** No touch for CONTROLS_FADE_MS (or, in Limited and None, not woken since the last rest). */
  idle: boolean
  /** A gesture is being published by the touch controller. */
  gestureActive: boolean
  /** Full's one-line gesture description is showing where the bar sits. */
  infoActive: boolean
  /** The tour's guide points at a dock button (`isDockPointedAt`). */
  dockPointedAt?: boolean
}

/** Whether what the tour points at (`data-tour-spot` on the page) is in the dock. */
export const isDockPointedAt = (tourSpot: string | undefined): boolean => tourSpot?.startsWith('dock-') === true

/** Faded and staying faded: in every mode a gesture never brings the faded dock or badge into view (not even sliding off, which
 * would show the dock for the length of its slide). */
const restingHidden = ({ visibility, idle }: ChromeInputs): boolean => visibility.fadeWhenIdle && idle

export const barState = (inputs: ChromeInputs): BarState => {
  const { visibility, gestureActive, infoActive, dockPointedAt = false } = inputs
  if (!visibility.bar) return 'off'
  // Pointed at, the faded dock shows again, but not under a gesture or the info line: sliding away would lose the guide's target.
  if (restingHidden(inputs) && (!dockPointedAt || gestureActive || infoActive)) return 'faded'
  if (gestureActive || infoActive) return 'away'
  return 'shown'
}

export const badgeState = (inputs: ChromeInputs): BadgeState => {
  const { visibility, gestureActive } = inputs
  if (!visibility.badge) return 'off'
  if (restingHidden(inputs)) return 'faded'
  // The badge stays put during a gesture, dimmed, opposite the readout (docs/mobile-design/TopCGesture.html).
  if (gestureActive) return 'dim'
  return 'shown'
}

/**
 * What the idle fade does when the mode or the menu changes: in Full a fresh countdown (shown, then faded), in Limited and None
 * straight back to rest (faded), and nothing while the menu is open (the bar and badge hold still under it).
 */
export const restFade = (visibility: ControlsVisibility): 'touch' | 'hide' | null => {
  if (!visibility.fadeWhenIdle) return null
  return visibility.restsShown ? 'touch' : 'hide'
}

export type IdleFade = {
  /** A touch: not idle, and the countdown starts again (`delayMs` long, when given). */
  touch: (delayMs?: number) => void
  /** Idle now, with no countdown (Limited and None at rest). */
  hide: () => void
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

/** Turns idle `firstMs` after it starts (or starts idle with `startIdle`), then `ms` after each touch. */
export const createIdleFade = (schedule: Schedule = defaultSchedule, ms = CONTROLS_FADE_MS, firstMs = ms, startIdle = false): IdleFade => {
  const listeners = new Set<() => void>()
  let idle = startIdle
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
  if (!startIdle) arm(firstMs)

  return {
    touch: (delayMs) => {
      set(false)
      arm(delayMs)
    },
    hide: () => {
      cancel?.()
      cancel = null
      set(true)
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
 * What a touch does to the dock and badge. Once they have faded, only a touch where they were (the dock's strip along the bottom, or
 * the badge's corner when `badge` is given; Limited and None pass none) brings them back, and that touch does nothing else. A touch on
 * the rest of the visual leaves them faded and steers as usual. While they show, a touch on the dock or the badge (`onChrome`) restarts
 * the countdown ('restart'), and a touch on the visual (steer, two fingers, double-tap, long-press) goes through without touching it
 * ('pass'), so gestures never keep the dock up.
 */
export const wakeTouch = (
  { idle, x, y, barTop, badge, onChrome = false }: { idle: boolean; x: number; y: number; barTop: number | null; badge: Rect | null; onChrome?: boolean },
): 'wake' | 'restart' | 'pass' | 'keep-faded' => {
  if (!idle) return onChrome ? 'restart' : 'pass'
  if (barTop !== null && y >= barTop) return 'wake'
  if (badge && x >= badge.left - BADGE_WAKE_SLOP_PX && x <= badge.right + BADGE_WAKE_SLOP_PX
    && y >= badge.top - BADGE_WAKE_SLOP_PX && y <= badge.bottom + BADGE_WAKE_SLOP_PX) return 'wake'
  return 'keep-faded'
}
