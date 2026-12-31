import { micRequest } from '../audioanalysis/mic-request'
import { closeMenu } from '../components/mobile/menuBus'
import { isFeatureEnabled } from '../config/featureFlags'
import { isTypeOn } from '../config/layerStack'
import { markOnboardingSeen } from '../utils/firstVisit'
import { trackEvent } from './analytics'
import { TourController } from './tourController'
import { TOUR_STEPS, withFlags } from './tourSteps'
import { tourEvents } from './tourEvents'
import { TourLogo } from './tourLogo'
import { tourUnlock } from './tourUnlock'

const browserStorage = (): Storage | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

/** The page's tour. A reload ends it. */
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

/** Starts the tour at step 1, from the welcome, the eye's offer or the account menu. */
export const startTour = (): void => {
  markOnboardingSeen('tour')
  closeMenu()
  tour.restart()
}
