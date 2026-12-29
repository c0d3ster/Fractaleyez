import React, { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { audioAnalysis } from '../../audio'
import { micRequest } from '../../audioanalysis/mic-request'
import { bootLoader } from '../../loader'
import { tour, type TourSnapshot } from '../../tour'
import { tourEvents } from '../../tour/tourEvents'
import type { EyeGuideHandle } from './EyeGuide'
import { EyeGuide, loadEyeGuide } from './lazyEyeGuide'
import type { SpeechBubbleProps } from './SpeechBubble'
import { Spotlight } from './Spotlight'
import { closeMenu } from '../mobile/menuBus'
import { closeSidebar } from '../sidebar/sidebarBus'
import { useSoundStep } from './useSoundStep'
import { useStepPlace } from './useStepPlace'
import { useTourCamera } from './useTourCamera'
import { useTourLayers } from './useTourLayers'
import './TourGuide.css'

const { handOff } = bootLoader

const FAREWELL = 'As you wish. The visual is yours to wander. Come find me whenever you want a guide.'
/** How long a finished step stays, so what the visitor just did is seen before the next one. */
const DONE_MS = 1200

/** Ends the tour, on the visual. Skipped before the microphone was asked for, this click asks, so there is sound to wander with. */
const skip = (): void => {
  const { step, mic } = tour.getSnapshot()
  if (step.id === 'sound' && mic === null) micRequest.request()
  tour.skip()
  closeMenu()
  closeSidebar()
}

const bubbleOf = ({ status, stepIndex, step, beat }: TourSnapshot): SpeechBubbleProps => {
  if (status === 'skipped') return { line: FAREWELL, primary: { label: 'Got it', onClick: tour.dismiss } }
  return {
    name: step.name,
    step: { number: stepIndex + 1, total: tour.stepCount },
    beat: step.lines.length > 1 ? { number: beat + 1, total: step.lines.length } : undefined,
    line: step.lines[beat] ?? step.lines[0],
    primary: { label: 'Next', onClick: tour.next },
    onSkip: skip,
  }
}

/** The tour as the visitor sees it: the eye with the step it is on, or its parting line. */
export const TourGuide = (): React.ReactElement | null => {
  const snapshot = useSyncExternalStore(tour.subscribe, tour.getSnapshot)
  // The welcome's eye goes first.
  const welcome = useSyncExternalStore(handOff.subscribe, handOff.getPhase)
  const [isLoaded, setIsLoaded] = useState(false)
  const guideRef = useRef<EyeGuideHandle>(null)
  useTourLayers()

  const { status, step, isStepDone, run, picks } = snapshot
  const isActive = status === 'active'
  const isShown = isActive || status === 'skipped'

  const { spot, hint } = useStepPlace(snapshot)
  const sound = useSoundStep(snapshot)
  const cameraProblem = useTourCamera(isActive && step.id === 'video')
  const bubble: SpeechBubbleProps = {
    ...bubbleOf(snapshot),
    hint: isActive && cameraProblem !== null && picks.has('camera') ? `${cameraProblem}. Pick a clip, or try the camera again.` : hint,
    ...sound,
  }

  useEffect(() => {
    if (!isShown || isLoaded) return
    loadEyeGuide().then(() => setIsLoaded(true), (error: unknown) => {
      // Nobody to lead it, or to offer the way out: the visitor is left with their layers at full strength.
      console.error('The eye guide could not load:', error)
      tour.skip()
      tour.dismiss()
    })
  }, [isShown, isLoaded])

  const listensForBeat = isActive && step.id === 'sound'
  useEffect(() => {
    if (!listensForBeat) return undefined
    return audioAnalysis.beatMonitor.subscribe(() => tourEvents.emit({ type: 'beat' }))
  }, [listensForBeat])

  const waits = step.waitsForNext === true || step.waitsAfter?.some((pick) => picks.has(pick)) === true
  useEffect(() => {
    if (isActive && isStepDone) guideRef.current?.blink()
  }, [isActive, isStepDone, step, run])
  useEffect(() => {
    if (!isActive || !isStepDone || waits) return undefined
    const timer = window.setTimeout(tour.next, DONE_MS)
    return () => window.clearTimeout(timer)
  }, [isActive, isStepDone, waits, step, run])

  if (!isShown || !isLoaded || welcome !== 'off') return null
  return (
    <div className='tour-guide'>
      {spot && <Spotlight key={spot.target} {...spot.rect} />}
      <Suspense fallback={null}>
        <EyeGuide ref={guideRef} target={spot?.target} bubble={bubble} />
      </Suspense>
    </div>
  )
}
