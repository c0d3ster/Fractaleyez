import { useEffect, useState } from 'react'

import { micRequest } from '../../audioanalysis/mic-request'
import { tour, type TourSnapshot } from '../../tour'
import { BEAT_WAIT_MS, soundOffer } from '../../tour/soundStep'
import type { SpeechBubbleProps } from './SpeechBubble'

/** Step 1's line and buttons, or null on any other step. */
export const useSoundStep = ({ status, step, run, mic }: TourSnapshot): Partial<SpeechBubbleProps> | null => {
  const isActive = status === 'active' && step.id === 'sound'
  const [askedRun, setAskedRun] = useState<number | null>(null)
  const hasAsked = askedRun === run
  // What it is waiting for: anything new starts the wait over.
  const waitKey = `${run}-${mic}-${hasAsked}`
  const [waitedKey, setWaitedKey] = useState<string | null>(null)
  useEffect(() => {
    if (!isActive) return undefined
    const timer = window.setTimeout(() => setWaitedKey(waitKey), BEAT_WAIT_MS)
    return () => window.clearTimeout(timer)
  }, [isActive, waitKey])

  if (!isActive) return null
  const { line, ask, goOn } = soundOffer({ mic, hasAsked, hasWaited: waitedKey === waitKey })
  // In the click itself, or the browser doesn't count it as one.
  const askForMic = (): void => {
    micRequest.request('tour')
    setAskedRun(run)
  }
  // Going on without ever asking still leaves the sound hint, to turn sound on later.
  const leave = (): void => {
    micRequest.standBy()
    tour.next()
  }
  const goOnButton = goOn && { label: goOn, onClick: leave }
  return {
    ...(line !== undefined && { line }),
    primary: ask ? { label: ask, onClick: askForMic } : goOnButton,
    secondary: ask ? goOnButton : undefined,
  }
}
