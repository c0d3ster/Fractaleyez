import { useEffect, useState } from 'react'

import { isLiveClip } from '../../config/video.config'
import { tourEvents } from '../../tour/tourEvents'
import { cameraSource } from '../../visualization/camera-source'

const isCameraChosen = (): boolean => window.config.video.clips.some(isLiveClip)

/**
 * Follows the camera while `isActive`: tells the tour when it is open, and puts the clips back when it can't be, so nobody is left with an
 * empty layer. Returns why it couldn't, until it is tried again.
 */
export const useTourCamera = (isActive: boolean): string | null => {
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!isActive) return undefined
    let timer = 0
    const follow = (): void => {
      const { status, error } = cameraSource.getState()
      tourEvents.emit({ type: 'camera', isLive: status === 'live' })
      // Without the note that it is being retried: the clips are back, so it isn't.
      setProblem(status === 'error' ? (error ?? 'Camera unavailable').replace(/, (retrying|reconnecting)…$/, '') : null)
      if (status !== 'error') return
      window.clearTimeout(timer)
      // Later: this can run inside the change that chose the camera, and would drop it.
      timer = window.setTimeout(() => {
        if (cameraSource.getState().status === 'error' && isCameraChosen()) window.toggleLiveVideo?.()
      }, 0)
    }
    follow()
    const stop = cameraSource.subscribe(follow)
    return () => {
      window.clearTimeout(timer)
      stop()
    }
  }, [isActive])
  return problem
}
