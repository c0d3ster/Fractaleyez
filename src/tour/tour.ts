import { micRequest } from '../audioanalysis/mic-request'
import { closeMenu } from '../components/mobile/menuBus'
import { isTypeOn } from '../config/layerStack'
import { markOnboardingSeen } from '../utils/firstVisit'
import { tourLogoStore } from '../utils/tourLogoStore'
import { TourController } from './tourController'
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
})
tourEvents.subscribe(tour.handle)

export const tourLogo = new TourLogo({ getTour: tour.getSnapshot, write: tourLogoStore.write, createUrl: (logo) => URL.createObjectURL(logo) })

/** Starts the tour at step 1, from the welcome, the eye's offer or the account menu. */
export const startTour = (): void => {
  markOnboardingSeen('tour')
  closeMenu()
  tour.restart()
}
