import React, { Suspense, useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { useUser } from '@clerk/clerk-react'

import { isFeatureEnabled } from '../../config/featureFlags'
import { hasPresetLink } from '../../config/bootPreset'
import { startTour, tour } from '../../tour'
import { nextIdle } from '../../utils/afterStartup'
import { answerAtLoad, markOnboardingSeen } from '../../utils/firstVisit'
import { startupTimeline } from '../../visualization/perf/startup'
import { usePreviewLocked } from '../presets/previewLock'
import type { EyeGuideHandle } from './EyeGuide'
import { EyeGuide, loadEyeGuide } from './lazyEyeGuide'
import { canNudge, isNudgeVisit } from './nudge'
import { useDialogOpen } from './useDialogOpen'
import './TourNudge.css'

/** As long as the fade in TourNudge.css. */
const CLOSING_MS = 400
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

const useVisualUp = (): boolean => {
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

const isTouring = (): boolean => tour.getSnapshot().status !== 'idle'

const wakeUp = (guide: EyeGuideHandle | null): void => guide?.awaken()

/** The offer until it is answered. A sheet, a modal or a preview takes it off the screen at once, and it comes back after. */
const NudgeOffer = ({ onOver }: { onOver: () => void }): React.ReactElement | null => {
  const { isSignedIn } = useUser()
  const isVisualUp = useVisualUp()
  const isPreviewing = usePreviewLocked()
  const isDialogOpen = useDialogOpen()
  const [isLoaded, setIsLoaded] = useState(false)
  const [isDeclined, setIsDeclined] = useState(false)
  const [isClosing, setIsClosing] = useState(false)
  const hasTour = useSyncExternalStore(tour.subscribe, isTouring)
  const isWanted = canNudge({ isVisualUp, isSignedIn, isPreviewing, isDialogOpen })

  useEffect(() => {
    if (!isWanted || isLoaded) return
    loadEyeGuide().then(() => setIsLoaded(true), (error: unknown) => console.error('The eye guide could not load:', error))
  }, [isWanted, isLoaded])

  // An account ends it for good (ConfigProvider remembers that), also when they sign out again on this visit.
  useEffect(() => {
    if (isSignedIn) onOver()
  }, [isSignedIn, onOver])

  // Taken, from here or from the account menu.
  useEffect(() => {
    if (hasTour) setIsClosing(true)
  }, [hasTour])

  useEffect(() => {
    if (!isClosing) return undefined
    const timer = window.setTimeout(onOver, CLOSING_MS)
    return () => window.clearTimeout(timer)
  }, [isClosing, onOver])

  // Remembered as it is ticked, so it counts even if the page is closed without an answer.
  const decline = (declined: boolean): void => {
    setIsDeclined(declined)
    markOnboardingSeen(declined ? 'declined' : 'explore')
  }

  if (!isWanted || !isLoaded) return null
  return (
    <div className={`tour-nudge${isClosing ? ' tour-nudge--closing' : ''}`}>
      <Suspense fallback={null}>
        <EyeGuide
          ref={wakeUp}
          bubble={{
            line: 'Want me to show you around?',
            primary: { label: 'Show me the way', onClick: startTour },
            option: { label: 'Don\'t show again', checked: isDeclined, onChange: decline },
            skipLabel: 'Not now',
            onSkip: () => setIsClosing(true),
          }}
        />
      </Suspense>
    </div>
  )
}

/** The eye's offer of the tour, on later visits of somebody who chose Explore on the landing and has no account (nudge.ts). */
export const TourNudge = (): React.ReactElement | null => {
  const [isOver, setIsOver] = useState(() => !isNudgeVisit({
    isEnabled: isFeatureEnabled('onboarding'),
    answer: answerAtLoad,
    isPresetLink: hasPresetLink(window.location.search),
  }))
  const end = useCallback((): void => setIsOver(true), [])
  return isOver ? null : <NudgeOffer onOver={end} />
}
