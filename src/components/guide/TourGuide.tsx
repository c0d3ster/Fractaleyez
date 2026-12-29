import React, { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { audioAnalysis } from '../../audio'
import { bootLoader } from '../../loader'
import { tour, type TourSnapshot } from '../../tour'
import { tourEvents } from '../../tour/tourEvents'
import type { EyeGuideHandle } from './EyeGuide'
import { EyeGuide, loadEyeGuide } from './lazyEyeGuide'
import type { SpeechBubbleProps } from './SpeechBubble'
import { useTourLayers } from './useTourLayers'
import './TourGuide.css'

const { handOff } = bootLoader

const FAREWELL = 'As you wish. The visual is yours to wander. Come find me whenever you want a guide.'
/** How long a finished step stays, so what the visitor just did is seen before the next one. */
const DONE_MS = 1200

const bubbleOf = ({ status, stepIndex, step, beat }: TourSnapshot): SpeechBubbleProps => {
  if (status === 'skipped') return { line: FAREWELL, primary: { label: 'Got it', onClick: tour.dismiss } }
  return {
    name: step.name,
    step: { number: stepIndex + 1, total: tour.stepCount },
    beat: step.lines.length > 1 ? { number: beat + 1, total: step.lines.length } : undefined,
    line: step.lines[beat] ?? step.lines[0],
    primary: { label: 'Next', onClick: tour.next },
    onSkip: tour.skip,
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

  const { status, step, isStepDone, run } = snapshot
  const isActive = status === 'active'
  const isShown = isActive || status === 'skipped'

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

  useEffect(() => {
    if (!isActive || !isStepDone) return undefined
    guideRef.current?.blink()
    if (step.waitsForNext) return undefined
    const timer = window.setTimeout(tour.next, DONE_MS)
    return () => window.clearTimeout(timer)
  }, [isActive, isStepDone, step, run])

  if (!isShown || !isLoaded || welcome !== 'off') return null
  return (
    <div className='tour-guide'>
      <Suspense fallback={null}>
        <EyeGuide ref={guideRef} bubble={bubbleOf(snapshot)} />
      </Suspense>
    </div>
  )
}
