import { closeMenu } from '../components/mobile/menuBus'
import { isTypeOn } from '../config/layerStack'
import { markOnboardingSeen } from '../utils/firstVisit'
import { TourController } from './tourController'
import { tourEvents } from './tourEvents'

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
})
tourEvents.subscribe(tour.handle)

/** Starts the tour at step 1, from the welcome, the eye's offer or the account menu. */
export const startTour = (): void => {
  markOnboardingSeen('tour')
  closeMenu()
  tour.restart()
}
