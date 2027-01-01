import { micRequest } from '../audioanalysis/mic-request'
import { closeMenu } from '../components/mobile/menuBus'
import { isFeatureEnabled } from '../config/featureFlags'
import { isTypeOn } from '../config/layerStack'
import { currentStart } from '../config/presetStart'
import { toStoredConfig } from '../config/storedConfig'
import { markOnboardingSeen } from '../utils/firstVisit'
import { resumeLogoStore } from '../utils/tourLogoStore'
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

/** The live look as presets store it. A logo uploaded on the tour only has an address on this page, so it is left out and its image is kept beside the look. */
const readLook = (): { config: Record<string, unknown>; hasLogo: boolean } => {
  const live = window.config
  const stored = toStoredConfig(live, currentStart(live))
  const hasLogo = stored.logo !== undefined && live.logo.sprite.value.some((logo) => tourLogo.getImage(logo) !== null)
  return { config: hasLogo ? { ...stored, logo: { ...stored.logo, sprite: [] } } : stored, hasLogo }
}

/** Keeps where the tour is and the look so far for a reload of this tab (tourResume.ts). */
const keepPlace = (): void => {
  const { status, step, isFirstTour } = tour.getSnapshot()
  if (status !== 'active') return
  try {
    tourResume.write({ step: step.id, isFirstTour, ...readLook() })
  } catch (error: unknown) {
    console.error('Could not keep the tour\'s place:', error)
  }
}

/** The address of the tour logo whose image is kept for a reload. */
let keptLogo: string | null = null

if (typeof window !== 'undefined') {
  let kept: string | null = null
  // As each step starts, and once the tour is over there is nothing to come back to.
  tour.subscribe(() => {
    const { status, run, stepIndex } = tour.getSnapshot()
    if (status === 'idle') return
    const key = status === 'active' ? `${run}-${stepIndex}` : null
    if (key === kept) return
    kept = key
    if (key === null) {
      tourResume.clear()
      void resumeLogoStore.clear().catch((error: unknown) => console.error('Could not clear the tour\'s logo:', error))
    } else {
      keepPlace()
    }
  })
  // The one logo uploaded on the tour, as soon as it is there: the look only names it.
  tourLogo.subscribe(() => {
    const url = tourLogo.getUrl()
    const image = tourLogo.getImage(url ?? undefined)
    if (url === keptLogo || !image) return
    keptLogo = url
    void resumeLogoStore.write(image).catch((error: unknown) => console.error('Could not keep the tour\'s logo:', error))
  })
  // And as the page goes, with what was made since. A phone may only say it was hidden.
  window.addEventListener('pagehide', keepPlace)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') keepPlace()
  })
}

/** Goes on with the tour a reload cut off, on a page that started on its look (main.ts). */
export const resumeTour = (): void => {
  const booted = tourResume.takeBooted()
  if (!booted) return
  const { place, logo } = booted
  // Before the tour goes on: its place is kept again as it does, and the look there has to know this logo as the tour's.
  if (logo) {
    // Already kept, so it is not written again.
    keptLogo = logo.url
    tourLogo.adopt(logo.url, logo.image, tour.getSnapshot().run + 1)
  }
  if (!tour.resume(place.step, place.isFirstTour)) tourResume.clear()
}

/** Starts the tour at step 1, from the welcome, the eye's offer or the account menu. */
export const startTour = (): void => {
  markOnboardingSeen('tour')
  closeMenu()
  tour.restart()
}
