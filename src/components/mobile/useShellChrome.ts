import { useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { bootLoader } from '../../loader'
import { getGesture, subscribeGesture } from '../../input/touchController'
import { useGestureInfoActive } from './gestureReadoutStore'
import { badgeState, barState, type BadgeState, type BarState, createIdleFade, FIRST_FADE_MS, isDockPointedAt, restFade, wakeTouch } from './shellChrome'
import { CONTROLS_FADE_MS } from '../../config/mobileControls.config'
import { useControlsVisibility } from './useControlsVisibility'

const gestureActive = (): boolean => getGesture() !== null

const dockPointedAt = (): boolean => isDockPointedAt(document.documentElement.dataset.tourSpot)

const subscribeTourSpot = (listener: () => void): (() => void) => {
  const spots = new MutationObserver(listener)
  spots.observe(document.documentElement, { attributeFilter: ['data-tour-spot'] })
  return () => spots.disconnect()
}

/** A press on the sound hint or its mute icon (SoundHint.tsx) is always theirs: never a wake tap, never swallowed. */
const onSoundHint = (target: EventTarget | null): boolean => target instanceof Element && target.closest('[data-sound-hint]') !== null

/** The dock (its mute icon included) or the account badge: the only touches that restart the idle countdown. */
const onChrome = (target: EventTarget | null): boolean => target instanceof Element && target.closest('.mobile-bar, .mobile-badge') !== null

/** How soon after a wake tap its click arrives; a click later than this is a new tap. */
const WAKE_CLICK_MS = 700

/** What the bar and badge show right now: the controls mode, the idle fade, the active gesture and Full's info line together. */
export const useShellChrome = (): { bar: BarState; badge: BadgeState } => {
  const visibility = useControlsVisibility()
  const infoActive = useGestureInfoActive()
  const gesture = useSyncExternalStore(subscribeGesture, gestureActive, gestureActive)
  // scripts/bench/mobile-check.js stretches the fade (software GL there can take seconds per touch); the app never sets it. Limited
  // and None start at rest, faded.
  const [fade] = useState(() => {
    const benchMs = (window as { benchControlsFadeMs?: number }).benchControlsFadeMs
    const startIdle = !visibility.restsShown
    return benchMs ? createIdleFade(undefined, benchMs, benchMs, startIdle) : createIdleFade(undefined, CONTROLS_FADE_MS, FIRST_FADE_MS, startIdle)
  })
  // The badge's corner wakes them only where the badge shows at rest (Full); in Limited and None only the bar's strip does.
  const visibilityRef = useRef(visibility)
  visibilityRef.current = visibility
  const badgeWakes = useRef(visibility.restsShown)
  badgeWakes.current = visibility.restsShown
  const idle = useSyncExternalStore(fade.subscribe, fade.isIdle, fade.isIdle)
  const isPointedAt = useSyncExternalStore(subscribeTourSpot, dockPointedAt, dockPointedAt)

  // While the dock and badge show, a touch on them restarts the countdown (letting go too, so a long hold is not idle time); a touch
  // on the visual never does, so steering and gestures let them fade. Once they have faded, only a touch where they were brings them
  // back, and that touch is swallowed so it can't steer or start a gesture; a touch on the rest of the visual leaves them faded and steers.
  useEffect(() => {
    const swallowed = new Set<number>()
    // Pointers that went down on the dock or the badge while shown: their release restarts the countdown too.
    const onChromePointers = new Set<number>()
    // When a wake tap last landed; only the click that same tap makes right after is dropped.
    let wokeAt = -Infinity
    const swallow = (event: PointerEvent): void => {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    const down = (event: PointerEvent): void => {
      // The landing's buttons sit where the dock is underneath: a tap there is theirs, not a wake tap.
      if (bootLoader.isLanding()) return
      // The hint's text is not the dock: it neither wakes nor keeps them up, and is never swallowed. The mute icon sits in the dock.
      if (onSoundHint(event.target) && !onChrome(event.target)) return
      const bar = document.querySelector('.mobile-bar')
      const badge = document.querySelector('.mobile-badge')
      const what = wakeTouch({
        // A dock the guide points at shows though it is idle, so a press on it is its own, not a wake tap.
        idle: fade.isIdle() && !(dockPointedAt() && onChrome(event.target)),
        x: event.clientX,
        y: event.clientY,
        barTop: bar ? bar.getBoundingClientRect().top : null,
        badge: badge && badgeWakes.current ? badge.getBoundingClientRect() : null,
        onChrome: onChrome(event.target),
      })
      if (what === 'keep-faded' || what === 'pass') return
      fade.touch()
      if (what === 'restart') {
        onChromePointers.add(event.pointerId)
        return
      }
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
      if (onChromePointers.delete(event.pointerId) && !fade.isIdle()) fade.touch()
    }
    // The click a swallowed tap would still produce on a bar button must not toggle it either.
    const click = (event: MouseEvent): void => {
      if (onSoundHint(event.target)) return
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

  // Closing the menu or switching modes goes back to that mode's rest: a fresh countdown in Full, faded at once in Limited and None.
  // Only a change does this, so the first countdown after load keeps its longer FIRST_FADE_MS.
  const rest = restFade(visibility)
  const lastRest = useRef(rest)
  useEffect(() => {
    if (rest === lastRest.current) return
    lastRest.current = rest
    if (rest === 'touch') fade.touch()
    else if (rest === 'hide') fade.hide()
  }, [fade, rest])

  // The first countdown runs out behind the landing, so it starts again when that goes away.
  useEffect(() => {
    if (!bootLoader.isLanding()) return undefined
    return bootLoader.afterLanding(() => {
      if (restFade(visibilityRef.current) === 'touch') fade.touch(FIRST_FADE_MS)
    })
  }, [fade])

  const inputs = { visibility, idle, gestureActive: gesture, infoActive, dockPointedAt: isPointedAt }
  return { bar: barState(inputs), badge: badgeState(inputs) }
}
