import type { QualityTier } from '../config/quality.config'
import type { TrackEvent } from './trackEvent'

/** Minutes of music that are reported as they are reached. */
export const LISTENED_MINUTES = [1, 5, 15, 30] as const
/** How long after the sound has started the visit is described: long enough for Auto quality to settle. */
export const REPORT_AFTER_MS = 60_000
/** Music goes on through a gap in the beats this long, such as a short breakdown. */
const BEAT_HOLD_MS = 8000

const MINUTE_MS = 60_000

type VisitReportDeps = {
  track: TrackEvent
  /** When the whole look was first on screen, in ms since the page started loading, or null if it never was. */
  lookAt: () => number | null
  quality: () => { tier: QualityTier; isAuto: boolean }
  device: 'phone' | 'desktop'
}

export type VisitFrame = {
  deltaMs: number
  /** The microphone has been asked for, or turned down. Nothing counts before it, so the time on the landing doesn't either. */
  isSoundStarted: boolean
  hasHeardSound: boolean
  /** When the newest beat was, on any clock: only a change counts. */
  lastBeatAt: number | null
}

/** In steps, since the analytics count each value rather than average them. */
export const lookTime = (ms: number | null): string => {
  if (ms === null) return 'never'
  if (ms < 2000) return 'under 2 s'
  if (ms < 4000) return '2 to 4 s'
  if (ms < 8000) return '4 to 8 s'
  return 'over 8 s'
}

/**
 * Reports how long a visit listens to music, and once how it runs: how fast the look was there, the quality and what the microphone hears.
 * Fed each drawn frame, and sent as the visit goes, since a page that is being closed may not get to send anything.
 */
export class VisitReport {
  private runMs = 0
  private listenedMs = 0
  private reached = 0
  private sinceBeatMs = Infinity
  private lastBeatAt: number | null = null
  private isReported = false

  constructor(private readonly deps: VisitReportDeps) {}

  frame = ({ deltaMs, isSoundStarted, hasHeardSound, lastBeatAt }: VisitFrame): void => {
    if (!isSoundStarted) return
    this.runMs += deltaMs
    this.sinceBeatMs = lastBeatAt !== this.lastBeatAt ? 0 : this.sinceBeatMs + deltaMs
    this.lastBeatAt = lastBeatAt
    if (this.sinceBeatMs < BEAT_HOLD_MS) this.listenedMs += deltaMs
    this.reportListened()
    if (!this.isReported && this.runMs >= REPORT_AFTER_MS) this.reportVisit(hasHeardSound)
  }

  private reportListened = (): void => {
    const minutes = LISTENED_MINUTES[this.reached]
    if (minutes === undefined || this.listenedMs < minutes * MINUTE_MS) return
    this.reached++
    this.deps.track({ name: 'Listened', minutes })
  }

  private reportVisit = (hasHeardSound: boolean): void => {
    this.isReported = true
    const { track, lookAt, quality, device } = this.deps
    const { tier, isAuto } = quality()
    const heard = hasHeardSound ? 'sound' : 'nothing'
    track({ name: 'Visit', look: lookTime(lookAt()), tier, quality: isAuto ? 'auto' : 'fixed', device, heard: this.lastBeatAt === null ? heard : 'beats' })
  }
}
