import React, { Suspense, useEffect, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'

import { micRequest } from '../../audioanalysis/mic-request'
import { bootLoader } from '../../loader'
import { startTour, tour } from '../../tour'
import { EyeGuide, loadEyeGuide } from './lazyEyeGuide'
import './TourWelcome.css'

const { handOff } = bootLoader

const WELCOME_EYE_WIDTH = 140

// Both answers ask for the microphone in their click: a visitor who skips still gets sound, and step 1 listens for it. Once step 1 has a
// button of its own to ask with (M3.2 in docs/prd/onboarding.md), Continue leaves it to that.
const answer = (lead: () => void): void => {
  if (handOff.getPhase() !== 'up') return
  micRequest.request()
  bootLoader.endWelcome()
  lead()
}

const WELCOME = {
  line: 'I\'ve opened your third eye. Let me guide you through.',
  primary: { label: 'Continue', onClick: () => answer(startTour), takesFocus: true },
  onSkip: () => answer(tour.skip),
}

/**
 * The guide's welcome after "Show me the way". The loading screen's eye turns into this one (loader/hand-off.ts), so while they change
 * places it is drawn over the loader. On the body, since the app is inert until the welcome is answered.
 */
export const TourWelcome = (): React.ReactElement | null => {
  const phase = useSyncExternalStore(handOff.subscribe, handOff.getPhase)
  const [isLoaded, setIsLoaded] = useState(false)
  const isWanted = phase !== 'off'

  // Fetched while the landing is up, so the choice doesn't wait for it, and asked for again on the choice if that failed.
  useEffect(() => {
    if (isLoaded || !(isWanted || bootLoader.isLanding())) return
    loadEyeGuide().then(() => setIsLoaded(true), (error: unknown) => {
      console.error('The eye guide could not load:', error)
      if (isWanted) handOff.fail()
    })
  }, [isLoaded, isWanted])

  if (!isWanted || !isLoaded) return null
  return createPortal(
    <div className={`tour-welcome tour-welcome--${phase}`} role='dialog' aria-modal='true' aria-label='Welcome'>
      <div className='tour-welcome__scrim' />
      <div className='tour-welcome__guide'>
        <Suspense fallback={null}>
          <EyeGuide ref={handOff.connect} centered size={WELCOME_EYE_WIDTH} bubble={WELCOME} hushed={phase === 'waiting' || phase === 'moving'} />
        </Suspense>
      </div>
    </div>,
    document.body,
  )
}
