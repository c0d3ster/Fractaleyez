import { micRequest } from '../audioanalysis/mic-request'
import { closeMenu } from '../components/mobile/menuBus'
import { isFeatureEnabled } from '../config/featureFlags'
import { isTypeOn } from '../config/layerStack'
import { currentStart } from '../config/presetStart'
import { toStoredConfig } from '../config/storedConfig'
import { markOnboardingSeen } from '../utils/firstVisit'
import { trackEvent } from './analytics'
import { TourController } from './tourController'
import { TOUR_STEPS, withFlags } from './tourSteps'
import { tourEvents } from './tourEvents'
import { TourLogo } from './tourLogo'
import { tourResume } from './tourResume'
import { tourUnlock } from './tourUnlock'

const browserStorage = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** The page's tour. A reload goes on with it from the step it was on (`resumeTour`). */
export const tour = new TourController({
  storage: browserStorage(),
  isLayerOn: (layer) => isTypeOn(window.config.layers, layer),
  readMic: micRequest.getOutcome,
  unlock: tourUnlock,
  events: tourEvents,
  track: trackEvent,
  steps: withFlags(TOUR_STEPS, isFeatureEnabled),
})

export const tourLogo = new TourLogo({ getTour: tour.getSnapshot, createUrl: (logo) => URL.createObjectURL(logo) })

/** The live look as presets store it. A logo uploaded on the tour only has an address on this page, so it is left out. */
const readLook = (): Record<string, unknown> => {
  const live = window.config
  const stored = toStoredConfig(live, currentStart(live))
  const isTourLogo = live.logo.sprite.value.some((logo) => tourLogo.getImage(logo) !== null)
  return isTourLogo && stored.logo ? { ...stored, logo: { ...stored.logo, sprite: [] } } : stored
}

/** Keeps where the tour is and the look so far for a reload of this tab (tourResume.ts). */
const keepPlace = (): void => {
  const { status, step, isFirstTour } = tour.getSnapshot()
  if (status !== 'active') return
  try {
    tourResume.write({ step: step.id, isFirstTour, config: readLook() })
  } catch (error: unknown) {
    console.error('Could not keep the tour\'s place:', error)
  }
}

if (typeof window !== 'undefined') {
  let kept: string | null = null
  // As each step starts, and once the tour is over there is nothing to come back to.
  tour.subscribe(() => {
    const { status, run, stepIndex } = tour.getSnapshot()
    if (status === 'idle') return
    const key = status === 'active' ? `${run}-${stepIndex}` : null
    if (key === kept) return
    kept = key
    if (key === null) tourResume.clear()
    else keepPlace()
  })
  // And as the page goes, with what was made since. A phone may only say it was hidden.
  window.addEventListener('pagehide', keepPlace)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') keepPlace()
  })
}

/** Goes on with the tour a reload cut off, on a page that started on its look (main.ts). */
export const resumeTour = (): void => {
  const place = tourResume.takeBooted()
  if (place && !tour.resume(place.step, place.isFirstTour)) tourResume.clear()
}

/** Starts the tour at step 1, from the welcome, the eye's offer or the account menu. */
export const startTour = (): void => {
  markOnboardingSeen('tour')
  closeMenu()
  tour.restart()
}
