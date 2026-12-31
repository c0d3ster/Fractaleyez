import { useEffect, useState } from 'react'

import { isLiveClip } from '../../config/video.config'
import { tourEvents } from '../../tour/tourEvents'
import { cameraSource } from '../../visualization/camera-source'

const isCameraChosen = (): boolean => window.config.video.clips.some(isLiveClip)

/** How long a camera that is being tried again has to come back before the clips do. */
const RETRY_GRACE_MS = 8000

/**
 * Follows the camera while `isActive`: tells the tour when it is open, and puts the clips back when it can't be, so nobody is left with an
 * empty layer. One that is being tried again gets `RETRY_GRACE_MS` first. Returns why it isn't open, until it is tried again.
 */
export const useTourCamera = (isActive: boolean): string | null => {
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!isActive) return undefined
    let timer = 0
    const stopWaiting = (): void => {
      window.clearTimeout(timer)
      timer = 0
    }
    const giveUp = (): void => {
      timer = 0
      const { status, retrying } = cameraSource.getState()
      if ((status === 'error' || retrying) && isCameraChosen()) window.toggleLiveVideo?.()
    }
    const follow = (): void => {
      const { status, error, retrying } = cameraSource.getState()
      tourEvents.emit({ type: 'camera', isLive: status === 'live' })
      // Between two tries: the note and the wait stand.
      if (status === 'starting' && retrying) return
      // Without the note that it is being retried once it isn't: the clips are back.
      const message = error ?? 'Camera unavailable'
      setProblem(status !== 'error' ? null : retrying ? message : message.replace(/, (retrying|reconnecting)…$/, ''))
      if (status !== 'error' || !retrying) stopWaiting()
      // The wait is from the first failure, so each new one leaves it running.
      if (status !== 'error' || timer) return
      // Later, even with no wait: this can run inside the change that chose the camera, and would drop it.
      timer = window.setTimeout(giveUp, retrying ? RETRY_GRACE_MS : 0)
    }
    follow()
    const stop = cameraSource.subscribe(follow)
    return () => {
      stopWaiting()
      stop()
    }
  }, [isActive])
  return problem
}
