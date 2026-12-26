import { peopleConfig } from '../../config/people.config'

// The numbers behind the people trails (person-trail.ts), kept apart from the GPU side so they can be tested without one.

/** The size past pictures of the person are kept at, about half a megabyte each. They are soft on purpose. */
export const TRAIL_SIZE = { width: 480, height: 270 } as const

export const ECHO_COUNT = 6

/** How far back the history goes, whatever Length says, so a longer Length has its pictures at once. */
export const HISTORY_MAX_MS = peopleConfig.trailLength_MAX * 1000

/** The oldest a picture can get at all, for the one kept past HISTORY_MAX_MS: the room a slow model's masks need. */
export const HISTORY_STALE_MS = HISTORY_MAX_MS + 1000

/**
 * The least time between two pictures kept. A little under the 33.3 ms of a model that makes 30 masks a second, so the jitter in when its
 * masks come never drops one, and a faster model has some of its masks skipped.
 */
export const CAPTURE_GAP_MS = 30

/** The most pictures the history can hold: HISTORY_MAX_MS of them, and the one kept past it (countExpired). About 35 MB. */
export const HISTORY_CAP = Math.ceil(HISTORY_MAX_MS / CAPTURE_GAP_MS) + 1

const ALPHA_LEVELS = 255

/** The Length to draw with, in ms. Loading keeps a preset's value as stored, out of range or not, so it is clamped here. */
export const trailLengthMs = (seconds: number): number => {
  const { trailLength_MIN: min, trailLength_MAX: max, trailLength_DEFAULT: fallback } = peopleConfig
  return Math.min(Math.max(Number.isFinite(seconds) ? seconds : fallback, min), max) * 1000
}

/** Whether a new mask's picture is kept: the first one, or one that comes long enough after the last for the history to stay under its cap. */
export const isCaptureDue = (lastAt: number | null, now: number): boolean => lastAt === null || now - lastAt >= CAPTURE_GAP_MS

/**
 * How many of the oldest pictures to let go. One is kept past HISTORY_MAX_MS, since the last echo shows the newest picture that is at least
 * Length old. Not one older than HISTORY_STALE_MS: after a stretch with nobody in the picture, or with the trail not drawn, it would come
 * back as a ghost. `times` is when each was taken, oldest first.
 */
export const countExpired = (times: readonly number[], now: number): number => {
  const firstKept = times.findIndex((at, i) => {
    const next = times[i + 1]
    return now - at < HISTORY_STALE_MS && (next === undefined || now - next < HISTORY_MAX_MS)
  })
  return firstKept === -1 ? times.length : firstKept
}

/**
 * Which picture each echo shows, nearest in time first: echo `k` of ECHO_COUNT is the newest picture at least `k / ECHO_COUNT` of Length
 * old. Null while the history does not reach that far back, and for an echo that would repeat the one before it (masks that come slowly),
 * which keeps the brighter of the two. `times` is when each picture was taken, oldest first.
 */
export const pickEchoes = (times: readonly number[], now: number, lengthMs: number): (number | null)[] => {
  let previous: number | null = null
  return Array.from({ length: ECHO_COUNT }, (_, i) => {
    const age = ((i + 1) * lengthMs) / ECHO_COUNT
    // The pictures are oldest first, so the newest that is old enough is the one before the first that is not.
    const tooNew = times.findIndex((at) => now - at < age)
    const index = (tooNew === -1 ? times.length : tooNew) - 1
    if (index === -1 || index === previous) return null
    previous = index
    return index
  })
}

/** How strongly echo `index` (0 is the nearest in time) is drawn: each one further back is fainter. */
export const echoAlpha = (index: number): number => 1 - (index + 1) / (ECHO_COUNT + 1)

/**
 * How much a smear loses now. It fades in a straight line, gone after Length, in whole steps of what its picture can store: `levels` of them
 * for the time that has built up, with the rest carried to the next frame. A share of a step per frame would round to nothing at a high
 * frame rate and the streak would never go.
 */
export const smearDrop = (pendingMs: number, lengthMs: number): { levels: number; restMs: number } => {
  const levelMs = lengthMs / ALPHA_LEVELS
  const levels = Math.min(Math.floor(pendingMs / levelMs), ALPHA_LEVELS)
  return { levels, restMs: levels === ALPHA_LEVELS ? 0 : pendingMs - levels * levelMs }
}

/** A smear's drop as the shader takes it, a share of full strength. */
export const smearDropShare = (levels: number): number => levels / ALPHA_LEVELS
