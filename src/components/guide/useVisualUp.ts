import { useEffect, useState } from 'react'

import { nextIdle } from '../../utils/afterStartup'
import { startupTimeline } from '../../visualization/perf/startup'

/** With the visuals running, how long to wait for a layer that is slow to load (a clip that can't play never does). */
const LAYERS_WAIT_MS = 8000

const visualUp = async (): Promise<void> => {
  await startupTimeline.reached('settled')
  await Promise.race([
    startupTimeline.reached('meaningful'),
    new Promise<void>((resolve) => { window.setTimeout(resolve, LAYERS_WAIT_MS) }),
  ])
  await nextIdle()
}

/** Whether the look is on screen and the page has gone quiet, so the eye can speak up. */
export const useVisualUp = (): boolean => {
  const [isUp, setIsUp] = useState(false)
  useEffect(() => {
    let isCancelled = false
    void visualUp().then(() => {
      if (!isCancelled) setIsUp(true)
    })
    return () => {
      isCancelled = true
    }
  }, [])
  return isUp
}
