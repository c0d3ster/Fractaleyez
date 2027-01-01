import { useEffect, useState } from 'react'

import { isTypeOn } from '../../config/layerStack'
import { tour, type TourSnapshot } from '../../tour'
import { stepAdvance } from '../../tour/stepAdvance'
import { type PartOffer, wantedBeat } from '../../tour/tourPlaces'
import { useMobileShell } from '../../utils/useMobileShell'
import { showsPeople } from '../../visualization/layers/clip-focus'
import { canFindPeople } from '../../visualization/person-mask'
import { QUIET_MS } from './useStepPlace'

/** How long an effect's description is left to be read on a phone, before anything moves on. */
export const READ_EFFECT_MS = 4000
/** No event says which clip has come on. */
const LOOK_MS = 500

/**
 * Whether the Video has somebody in it to find. It takes a clip that shows somebody as it plays, or the camera, and then stays true for as
 * long as one of them is on: the clips take turns.
 */
const usePeopleInVideo = (isActive: boolean): boolean => {
  const [hasPeople, setHasPeople] = useState(false)
  useEffect(() => {
    if (!isActive) return undefined
    const look = (): void => {
      const { layers, video: { clips, index } } = window.config
      const canHave = isTypeOn(layers, 'video') && canFindPeople(clips)
      setHasPeople((had) => canHave && (had ? clips : clips.slice(index, index + 1)).some(showsPeople))
    }
    look()
    const timer = window.setInterval(look, LOOK_MS)
    return () => {
      window.clearInterval(timer)
      setHasPeople(false)
    }
  }, [isActive])
  return hasPeople
}

export type StepPartView = PartOffer & {
  /** The step is about to ask for another of its parts, once the visitor has let go. */
  isMovingOn: boolean
}

/** Has the step ask for its next part once the visitor has done this one and let go. Returns what it has to offer. */
export const useStepPart = (snapshot: TourSnapshot, isOnScreen: boolean): StepPartView => {
  const { status, step, beat, run, progress } = snapshot
  const isPhone = useMobileShell()
  const hasPeople = usePeopleInVideo(status === 'active' && step.id === 'video')
  const wanted = wantedBeat(snapshot, { hasPeople })
  // There the eye says what the effect they just tapped does.
  const quietMs = isPhone && progress.lastEffect ? READ_EFFECT_MS : QUIET_MS
  useEffect(() => {
    if (!isOnScreen || wanted === beat) return undefined
    return stepAdvance.whenQuiet(quietMs, () => tour.showPart(wanted))
  }, [isOnScreen, step, run, beat, wanted, quietMs])
  return { hasPeople, isMovingOn: isOnScreen && wanted !== beat }
}
