import React, { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { audioAnalysis } from '../../audio'
import { micRequest } from '../../audioanalysis/mic-request'
import { bootLoader } from '../../loader'
import { resumeTour, tour, type TourSnapshot } from '../../tour'
import { stepAdvance } from '../../tour/stepAdvance'
import { countOf, isTaskDone, type PartOffer } from '../../tour/tourPlaces'
import { tourEvents } from '../../tour/tourEvents'
import type { EyeGuideHandle } from './EyeGuide'
import { EyeGuide, loadEyeGuide } from './lazyEyeGuide'
import type { SpeechBubbleProps } from './SpeechBubble'
import { Spotlight } from './Spotlight'
import { closeMenu } from '../mobile/menuBus'
import { closeSidebar } from '../sidebar/sidebarBus'
import { useBowOut } from './useBowOut'
import { useClosing } from './useClosing'
import { useEffectNote } from './useEffectNote'
import { useSaveStep } from './useSaveStep'
import { useSetupStep } from './useSetupStep'
import { useSoundStep } from './useSoundStep'
import { useStepPart } from './useStepPart'
import { useStepPlace } from './useStepPlace'
import { useTourCamera } from './useTourCamera'
import { useTourLayers } from './useTourLayers'
import { useVisualUp } from './useVisualUp'
import './TourGuide.css'

const { handOff } = bootLoader

const FAREWELL = 'As you wish. The visual is yours to wander. Come find me whenever you want a guide.'
/** Once a step's task is done, on those that wait for Next. */
const PRAISE = 'Nice. Keep playing, or press Next.'

/** Ends the tour, on the visual. Skipped before the microphone was asked for, this click asks, so there is sound to wander with. */
const skip = (): void => {
  const { step, mic } = tour.getSnapshot()
  if (step.id === 'sound' && mic === null) micRequest.request('tour')
  tour.skip()
  closeMenu()
  closeSidebar()
}

const bubbleOf = (snapshot: TourSnapshot, offer: PartOffer, said: Pick<SpeechBubbleProps, 'line' | 'hint' | 'note'>): SpeechBubbleProps => {
  const { status, stepIndex, step, beat, isStepDone } = snapshot
  if (status === 'skipped') return { line: FAREWELL, primary: { label: 'Got it', onClick: tour.dismiss } }
  const isLastPart = beat === step.parts.length - 1
  return {
    name: step.name,
    step: { number: stepIndex + 1, total: tour.stepCount },
    beat: countOf(snapshot, offer),
    primary: step.waitsForTask && !isStepDone ? undefined : { label: (isLastPart ? step.lastLabel : undefined) ?? 'Next', onClick: () => stepAdvance.press(tour.next) },
    onSkip: skip,
    ...said,
  }
}

/** The tour as the visitor sees it: the eye with the step it is on, its parting line, the end of it, or its bow out. */
export const TourGuide = (): React.ReactElement | null => {
  const snapshot = useSyncExternalStore(tour.subscribe, tour.getSnapshot)
  // The welcome's eye goes first.
  const welcome = useSyncExternalStore(handOff.subscribe, handOff.getPhase)
  const [isLoaded, setIsLoaded] = useState(false)
  const guideRef = useRef<EyeGuideHandle>(null)
  useTourLayers()
  // After the layers follow the tour, so they see it go on.
  useEffect(resumeTour, [])

  const { status, step, beat, isStepDone, run, progress: { picks } } = snapshot
  const isActive = status === 'active'
  const isBowOut = status === 'bowOut'
  const isClosing = status === 'closing'
  const isShown = isActive || status === 'skipped' || isClosing || isBowOut
  // After a sign-up that left the page, the save can be done before the visual is there to go back into.
  const isVisualUp = useVisualUp()
  const isUp = isShown && isLoaded && welcome === 'off' && (!(isClosing || isBowOut) || isVisualUp)
  const isLeaving = useBowOut(isBowOut && isUp, guideRef)

  // Nothing is heard or moves on before the visitor can see the eye.
  const isOnScreen = isActive && isLoaded && welcome === 'off'
  const offer = useStepPart(snapshot, isOnScreen)
  const closing = useClosing(snapshot, isUp)
  const { spot, beside, line, hint, note } = useStepPlace(closing.place ?? snapshot)
  const effectNote = useEffectNote(snapshot)
  const setup = useSetupStep(snapshot)
  const sound = useSoundStep(snapshot)
  const save = useSaveStep(snapshot)
  const cameraProblem = useTourCamera(isActive && step.id === 'video')
  const isDone = isTaskDone(snapshot)
  // With the task done there is nothing left to find. Not while the step is about to ask for something more by itself: "or press Next"
  // followed by a new prompt reads as the tour going on without them.
  const said = isDone && !offer.isMovingOn && step.movesOnAfterMs === undefined ? { line: PRAISE } : { line, hint, note }
  const endBubble: SpeechBubbleProps = isBowOut ? { line: closing.goodbye } : { line, hint, note, ...closing.bubble }
  // An effect's description gives way to what comes next once it was read.
  const isTelling = effectNote !== null && (effectNote.isFresh || (beat === 0 && !isDone))
  const stepBubble: SpeechBubbleProps = {
    ...bubbleOf(snapshot, offer, isTelling ? { ...said, line: effectNote.text } : said),
    ...(isActive && cameraProblem !== null && picks.has('camera') && { hint: `${cameraProblem}. Pick a clip, or try the camera again.` }),
    ...sound,
    ...setup,
    ...save?.bubble,
  }
  const bubble = isClosing || isBowOut ? endBubble : stepBubble

  useEffect(() => {
    if (!isShown || isLoaded) return
    loadEyeGuide().then(() => setIsLoaded(true), (error: unknown) => {
      // Nobody to lead it, or to offer the way out: the visitor is left with their layers at full strength.
      console.error('The eye guide could not load:', error)
      tour.giveUp()
    })
  }, [isShown, isLoaded])

  useEffect(() => (isActive ? stepAdvance.watch(window) : undefined), [isActive])

  const listensForBeat = isOnScreen && step.id === 'sound'
  useEffect(() => {
    if (!listensForBeat) return undefined
    return audioAnalysis.beatMonitor.subscribe(() => tourEvents.emit({ type: 'beat' }))
  }, [listensForBeat])

  useEffect(() => {
    if (isActive && isDone) guideRef.current?.blink()
  }, [isActive, isDone, step, run])
  useEffect(() => {
    if (!isOnScreen || !isStepDone || step.movesOnAfterMs === undefined) return undefined
    return stepAdvance.after(step.movesOnAfterMs, tour.next)
  }, [isOnScreen, isStepDone, step, run])

  if (!isUp) return null
  return (
    <>
      <div className={`tour-guide${isLeaving ? ' tour-guide--leaving' : ''}`}>
        {spot?.rect && <Spotlight key={spot.target} {...spot.rect} />}
        <Suspense fallback={null}>
          <EyeGuide ref={guideRef} beside={beside} bubble={bubble} />
        </Suspense>
      </div>
      {save?.sheet}
    </>
  )
}
