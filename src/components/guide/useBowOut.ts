import { useEffect, useState } from 'react'

import { tour } from '../../tour'
import { closeMenu } from '../mobile/menuBus'
import { bowOutPose, DRIFT_MS, FADE_MS, followTarget, SAY_MS, SHRINK_MS } from './bowOut'
import type { EyeGuideHandle } from './EyeGuide'
import { isReduced } from './useReducedMotion'

/** Plays the end of the tour while `isOn`, then finishes it. Returns whether the eye is leaving, when its bubble fades. */
export const useBowOut = (isOn: boolean, guideRef: React.RefObject<EyeGuideHandle>): boolean => {
  const [isLeaving, setIsLeaving] = useState(false)

  useEffect(() => {
    if (!isOn) return undefined
    closeMenu()
    const isStill = isReduced()
    let request = 0

    const leave = (): void => {
      setIsLeaving(true)
      const guide = guideRef.current
      guide?.shut(isStill ? FADE_MS : DRIFT_MS)
      if (isStill || !guide) return
      const readTarget = followTarget(() => window.getLogoOutline?.() ?? null, () => ({ width: window.innerWidth, height: window.innerHeight }))
      const startedAt = performance.now()
      const step = (): void => {
        guide.setPose(bowOutPose(performance.now() - startedAt, guide.getSpot(), readTarget()))
        request = requestAnimationFrame(step)
      }
      step()
    }

    // Timers, since frames stop in a hidden tab.
    const leaving = window.setTimeout(leave, SAY_MS)
    const ending = window.setTimeout(tour.finishBowOut, SAY_MS + (isStill ? FADE_MS : DRIFT_MS + SHRINK_MS))
    return () => {
      window.clearTimeout(leaving)
      window.clearTimeout(ending)
      cancelAnimationFrame(request)
      setIsLeaving(false)
      // Still there when the tour was started again halfway: it opens for the first step.
      guideRef.current?.setPose(null)
      guideRef.current?.awaken()
    }
  }, [isOn, guideRef])

  return isLeaving
}
