import { useEffect, useMemo, useSyncExternalStore } from 'react'

import { getGesture, subscribeGesture } from '../../input/touchController'
import { useGestureInfoActive } from './gestureReadoutStore'
import { badgeState, barState, type BadgeState, type BarState, createIdleFade, FIRST_FADE_MS, wakeTouch } from './shellChrome'
import { CONTROLS_FADE_MS } from '../../config/mobileControls.config'
import { useControlsVisibility } from './useControlsVisibility'

const gestureActive = (): boolean => getGesture() !== null

/** How soon after a wake tap its click arrives; a click later than this is a new tap. */
const WAKE_CLICK_MS = 700

/** What the bar and badge show right now: the controls mode, the idle fade, the active gesture and Full's info line together. */
export const useShellChrome = (): { bar: BarState; badge: BadgeState } => {
  const visibility = useControlsVisibility()
  const infoActive = useGestureInfoActive()
  const gesture = useSyncExternalStore(subscribeGesture, gestureActive, gestureActive)
  // scripts/bench/mobile-check.js stretches the fade (software GL there can take seconds per touch); the app never sets it.
  const fade = useMemo(() => {
    const benchMs = (window as { benchControlsFadeMs?: number }).benchControlsFadeMs
    return benchMs ? createIdleFade(undefined, benchMs, benchMs) : createIdleFade(undefined, CONTROLS_FADE_MS, FIRST_FADE_MS)
  }, [])
  const idle = useSyncExternalStore(fade.subscribe, fade.isIdle, fade.isIdle)

  // While the bar and badge show, every touch restarts the countdown (letting go too, so a long hold is not idle time). Once they
  // have faded, only a touch where they were brings them back, and that touch is swallowed so it can't steer or start a gesture;
  // a touch on the rest of the visual leaves them faded and steers.
  useEffect(() => {
    const swallowed = new Set<number>()
    // When a wake tap last landed; only the click that same tap makes right after is dropped.
    let wokeAt = -Infinity
    const swallow = (event: PointerEvent): void => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const down = (event: PointerEvent): void => {
      const bar = document.querySelector('.mobile-bar')
      const badge = document.querySelector('.mobile-badge')
      const what = wakeTouch({
        idle: fade.isIdle(),
        x: event.clientX,
        y: event.clientY,
        barTop: bar ? bar.getBoundingClientRect().top : null,
        badge: badge ? badge.getBoundingClientRect() : null,
      })
      if (what === 'keep-faded') return
      fade.touch()
      if (what !== 'wake') return
      swallowed.add(event.pointerId)
      wokeAt = performance.now()
      swallow(event)
    }
    const follow = (event: PointerEvent): void => {
      if (swallowed.has(event.pointerId)) swallow(event)
    }
    const up = (event: PointerEvent): void => {
      if (swallowed.delete(event.pointerId)) {
        swallow(event)
        return
      }
      if (!fade.isIdle()) fade.touch()
    }
    // The click a swallowed tap would still produce on a bar button must not toggle it either.
    const click = (event: MouseEvent): void => {
      if (performance.now() - wokeAt < WAKE_CLICK_MS) {
        wokeAt = -Infinity
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
    const options = { capture: true, passive: false }
    document.addEventListener('pointerdown', down, options)
    document.addEventListener('pointermove', follow, options)
    document.addEventListener('pointerup', up, options)
    document.addEventListener('pointercancel', up, options)
    document.addEventListener('click', click, options)
    return () => {
      document.removeEventListener('pointerdown', down, options)
      document.removeEventListener('pointermove', follow, options)
      document.removeEventListener('pointerup', up, options)
      document.removeEventListener('pointercancel', up, options)
      document.removeEventListener('click', click, options)
      fade.stop()
    }
  }, [fade])

  // Closing the menu, or switching to Full, starts a fresh countdown rather than fading at once.
  useEffect(() => {
    if (visibility.fadeWhenIdle) fade.touch()
  }, [fade, visibility.fadeWhenIdle])

  const inputs = { visibility, idle, gestureActive: gesture, infoActive }
  return { bar: barState(inputs), badge: badgeState(inputs) }
}
