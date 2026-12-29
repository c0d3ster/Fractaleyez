import React, { Suspense, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { audioAnalysis } from '../../audio'
import { micRequest } from '../../audioanalysis/mic-request'
import { bootLoader } from '../../loader'
import { tour, type TourSnapshot } from '../../tour'
import { stepAdvance } from '../../tour/stepAdvance'
import { tourEvents } from '../../tour/tourEvents'
import type { EyeGuideHandle } from './EyeGuide'
import { EyeGuide, loadEyeGuide } from './lazyEyeGuide'
import type { SpeechBubbleProps } from './SpeechBubble'
import { Spotlight } from './Spotlight'
import { closeMenu } from '../mobile/menuBus'
import { closeSidebar } from '../sidebar/sidebarBus'
import { useMobileShell } from '../../utils/useMobileShell'
import { useBowOut } from './useBowOut'
import { useEffectNote } from './useEffectNote'
import { useSaveStep } from './useSaveStep'
import { useSetupStep } from './useSetupStep'
import { useSoundStep } from './useSoundStep'
import { READ_EFFECT_MS, useStepPlace } from './useStepPlace'
import { useTourCamera } from './useTourCamera'
import { useTourLayers } from './useTourLayers'
import { useVisualUp } from './useVisualUp'
import './TourGuide.css'

const { handOff } = bootLoader

const FAREWELL = 'As you wish. The visual is yours to wander. Come find me whenever you want a guide.'
const GOODBYE = 'Your third eye stays open. Come back anytime.'
/** How long a finished step stays, so what the visitor just did is seen before the next one. */
const DONE_MS = 1200
/** The first beat can be heard the moment the eye shows, so its line stays long enough to be read. */
const SOUND_LINE_MS = 3000

/** Ends the tour, on the visual. Skipped before the microphone was asked for, this click asks, so there is sound to wander with. */
const skip = (): void => {
  const { step, mic } = tour.getSnapshot()
  if (step.id === 'sound' && mic === null) micRequest.request()
  tour.skip()
  closeMenu()
  closeSidebar()
}

const bubbleOf = ({ status, stepIndex, step, beat, isStepDone, isFirstTour }: TourSnapshot, isPhone: boolean): SpeechBubbleProps => {
  if (status === 'skipped') return { line: FAREWELL, primary: { label: 'Got it', onClick: tour.dismiss } }
  if (status === 'bowOut') return { line: GOODBYE }
  const lines = (isFirstTour ? undefined : step.onReplay?.lines) ?? (isPhone ? step.onPhone?.lines : undefined) ?? step.lines
  const isLastBeat = beat === step.lines.length - 1
  return {
    name: step.name,
    step: { number: stepIndex + 1, total: tour.stepCount },
    beat: step.lines.length > 1 ? { number: beat + 1, total: step.lines.length } : undefined,
    line: lines[beat] ?? lines[0],
    primary: step.waitsForNext && !isStepDone ? undefined : { label: (isLastBeat ? step.lastLabel : undefined) ?? 'Next', onClick: () => stepAdvance.press(tour.next) },
    onSkip: skip,
  }
}

/** The tour as the visitor sees it: the eye with the step it is on, its parting line, or its bow out. */
export const TourGuide = (): React.ReactElement | null => {
  const snapshot = useSyncExternalStore(tour.subscribe, tour.getSnapshot)
  // The welcome's eye goes first.
  const welcome = useSyncExternalStore(handOff.subscribe, handOff.getPhase)
  const [isLoaded, setIsLoaded] = useState(false)
  const guideRef = useRef<EyeGuideHandle>(null)
  useTourLayers()

  const { status, step, isStepDone, run, picks, lastEffect } = snapshot
  const isActive = status === 'active'
  const isBowOut = status === 'bowOut'
  const isShown = isActive || status === 'skipped' || isBowOut
  // After a sign-up that left the page, the save can be done before the visual is there to go back into.
  const isVisualUp = useVisualUp()
  const isUp = isShown && isLoaded && welcome === 'off' && (!isBowOut || isVisualUp)
  const isLeaving = useBowOut(isBowOut && isUp, guideRef)

  const isPhone = useMobileShell()
  const { spot, hint, line: placeLine } = useStepPlace(snapshot)
  const effectNote = useEffectNote(snapshot)
  const setup = useSetupStep(snapshot)
  const sound = useSoundStep(snapshot)
  const save = useSaveStep(snapshot)
  const cameraProblem = useTourCamera(isActive && step.id === 'video')
  // A description gives way to the next place's line once it was read.
  const line = effectNote && (effectNote.isFresh || placeLine === undefined) ? effectNote.text : placeLine
  const bubble: SpeechBubbleProps = {
    ...bubbleOf(snapshot, isPhone),
    ...(line !== undefined && { line }),
    hint: isActive && cameraProblem !== null && picks.has('camera') ? `${cameraProblem}. Pick a clip, or try the camera again.` : hint,
    ...sound,
    ...setup,
    ...save?.bubble,
  }

  useEffect(() => {
    if (!isShown || isLoaded) return
    loadEyeGuide().then(() => setIsLoaded(true), (error: unknown) => {
      // Nobody to lead it, or to offer the way out: the visitor is left with their layers at full strength.
      console.error('The eye guide could not load:', error)
      tour.skip()
      tour.dismiss()
      tour.finishBowOut()
    })
  }, [isShown, isLoaded])

  // Nothing is heard or moves on before the visitor can see the eye.
  const isOnScreen = isActive && isLoaded && welcome === 'off'
  useEffect(() => (isActive ? stepAdvance.watch(window) : undefined), [isActive])

  const listensForBeat = isOnScreen && step.id === 'sound'
  useEffect(() => {
    if (!listensForBeat) return undefined
    return audioAnalysis.beatMonitor.subscribe(() => tourEvents.emit({ type: 'beat' }))
  }, [listensForBeat])

  const hasNote = effectNote !== null
  const waits = step.waitsForNext === true || step.waitsAfter?.some((pick) => picks.has(pick)) === true
  useEffect(() => {
    if (isActive && isStepDone) guideRef.current?.blink()
  }, [isActive, isStepDone, step, run])
  useEffect(() => {
    if (!isOnScreen || !isStepDone || waits) return undefined
    const delayMs = step.id === 'sound' ? SOUND_LINE_MS : hasNote ? READ_EFFECT_MS : DONE_MS
    return stepAdvance.after(delayMs, tour.next)
  }, [isOnScreen, isStepDone, waits, step, run, hasNote, lastEffect])

  if (!isUp) return null
  return (
    <>
      <div className={`tour-guide${isLeaving ? ' tour-guide--leaving' : ''}`}>
        {spot && <Spotlight key={spot.target} {...spot.rect} />}
        <Suspense fallback={null}>
          <EyeGuide ref={guideRef} target={spot?.target} bubble={bubble} />
        </Suspense>
      </div>
      {save?.sheet}
    </>
  )
}
