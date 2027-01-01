import type { TourStepId } from './tourSteps'

// Where a tour is and the look made on it so far, kept for this tab so a reload picks it back up: the page boots on the look (main.ts) and
// the tour goes on from the start of that step (tour.ts). Free of the tour itself, since the visuals read it before the UI chunk loads.

export const TOUR_RESUME_KEY = 'tourResume'

/** How long after it was kept a reload still goes back into the tour: a tab left open overnight, or one a phone put away. */
export const RESUME_WINDOW_MS = 24 * 60 * 60 * 1000

export type TourPlace = {
  /** The step it was on. A reload starts that step over. */
  step: TourStepId
  /** Whether it is this browser's first tour, which a reload doesn't change. */
  isFirstTour: boolean
  keptAt: number
  /** The look, as presets store it (config/storedConfig.ts). */
  config: Record<string, unknown>
  /** Its logo was uploaded on the tour: the config has none, and the image is kept beside it (utils/tourLogoStore.ts). */
  hasLogo: boolean
}

/** The tour's own logo as the page shows it after a reload: an address that only lasts for this page, and the image behind it. */
export type BootedLogo = { url: string; image: Blob }

export type BootedTour = { place: TourPlace; logo: BootedLogo | null }

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** Null for anything that isn't a tour's place, or for one kept too long ago. Whether the tour still has the step is the tour's to say. */
export const parseTourPlace = (raw: string | null, now: number): TourPlace | null => {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    const { step, isFirstTour, keptAt, config, hasLogo } = parsed
    if (typeof step !== 'string' || !step || typeof keptAt !== 'number' || !isRecord(config)) return null
    if (now - keptAt < 0 || now - keptAt >= RESUME_WINDOW_MS) return null
    return { step: step as TourStepId, isFirstTour: isFirstTour === true, keptAt, config, hasLogo: hasLogo === true }
  } catch {
    return null
  }
}

/** The one place kept. Where storage is blocked nothing is, and a reload ends the tour. */
export class TourResumeStore {
  private booted: BootedTour | null = null

  constructor(private readonly storage: StorageLike | null, private readonly now: () => number = Date.now) {}

  read = (): TourPlace | null => {
    try {
      return parseTourPlace(this.storage?.getItem(TOUR_RESUME_KEY) ?? null, this.now())
    } catch {
      return null
    }
  }

  write = (place: Omit<TourPlace, 'keptAt'>): void => {
    try {
      this.storage?.setItem(TOUR_RESUME_KEY, JSON.stringify({ ...place, keptAt: this.now() }))
    } catch {
      // Blocked or full: a reload ends the tour, as it did before.
    }
  }

  clear = (): void => {
    this.booted = null
    try {
      this.storage?.removeItem(TOUR_RESUME_KEY)
    } catch {
      // Blocked storage never held it.
    }
  }

  /** The page started on this place's look, with the tour's own logo when it had one, so the tour is to go on from it. */
  markBooted = (place: TourPlace, logo: BootedLogo | null = null): void => {
    this.booted = { place, logo }
  }

  /** What the page started on, once: null on a page that started any other way. */
  takeBooted = (): BootedTour | null => {
    const { booted } = this
    this.booted = null
    return booted
  }
}

// Storage can be missing or throw (private mode, blocked site data).
const tabStorage = (): StorageLike | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage
  } catch {
    return null
  }
}

export const tourResume = new TourResumeStore(tabStorage())
