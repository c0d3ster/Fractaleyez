import { type AnalyticsEvent, type MicAnswer, type MicSource, trackEvent } from '../tour/analytics'
import type { MicOutcome } from '../tour/tourEvents'

/** The parts of the AudioLifecycle that ask for the microphone. */
export type MicRequester = {
  request: () => boolean
  start: () => boolean
  standBy: () => void
}

// The microphone request for code outside main.ts (the plain-DOM loader, the UI chunk). On a first visit the microphone waits for it.
// One made from the landing or the tour names itself, and its answer is reported.
export const createMicRequest = (track?: (event: AnalyticsEvent) => void) => {
  let requester: MicRequester | null = null
  let outcome: MicOutcome | null = null
  /** Who made the request that is waiting for its answer. */
  let askedFrom: MicSource | null = null
  const noteAsked = (hasAsked: boolean, source: MicSource | undefined): boolean => {
    if (hasAsked) askedFrom = source ?? null
    return hasAsked
  }
  return {
    /** Set by main.ts once the lifecycle exists. */
    setRequester: (next: MicRequester | null): void => {
      requester = next
    },
    /** Asks for the microphone from a click. Call it inside the click's handler, before any await. Returns true when it asked. */
    request: (source?: MicSource): boolean => noteAsked(requester?.request() ?? false, source),
    /** Asks for it without a click, as at load, if nothing has asked yet. */
    startIfWaiting: (source?: MicSource): void => {
      noteAsked(requester?.start() ?? false, source)
    },
    /** Offers the microphone without asking for it, if nothing has asked yet. */
    standBy: (): void => {
      requester?.standBy()
    },
    /** Set by main.ts as each request ends. Returns the outcome: a dismissed prompt is a denial too, for everything but the report. */
    setAnswer: (answer: MicAnswer): MicOutcome => {
      if (askedFrom) track?.({ name: 'Microphone asked', source: askedFrom, outcome: answer })
      askedFrom = null
      const next = answer === 'dismissed' ? 'denied' : answer
      outcome = next
      return next
    },
    /** How the last request ended, or null before the first answer. */
    getOutcome: (): MicOutcome | null => outcome,
  }
}

export const micRequest = createMicRequest(trackEvent)
