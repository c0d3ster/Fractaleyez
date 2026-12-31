import { type BeforeSend, track } from '@vercel/analytics'

import type { TourStepId } from './tourSteps'

// What the landing and the tour report to Vercel Analytics (custom events). Only what is listed here: never a preset's name, what was
// picked, or anything about who the visitor is.

export type MicSource = 'landing' | 'tour'
/** dismissed: the prompt was closed without an answer. Only Chromium says so; elsewhere that reads as denied. */
export type MicAnswer = 'granted' | 'denied' | 'dismissed' | 'unavailable'
/** first: this browser's first tour. */
type TourRun = 'first' | 'replay'

/** Flat, since a custom event takes no nested properties. */
export type AnalyticsEvent =
  | { name: 'Landing shown' }
  | { name: 'Landing choice'; choice: 'tour' | 'explore' }
  | { name: 'Tour started'; run: TourRun }
  | { name: 'Tour step reached'; step: TourStepId; run: TourRun }
  /** Its task was done, or it has none and was read to the end. No `run` when a sign-up left the page and came back to end the save step. */
  | { name: 'Tour step completed'; step: TourStepId; run?: TourRun }
  /**
   * next: went on without finishing it. skip tour: ended the tour there, also on a step already completed. not now: left the save step
   * without saving. The welcome comes before the first step, so it has no `run`.
   */
  | { name: 'Tour step skipped'; step: TourStepId | 'welcome'; how: 'next' | 'skip tour' | 'not now'; run?: TourRun }
  /** Once it is answered. */
  | { name: 'Microphone asked'; source: MicSource; outcome: MicAnswer }
  | { name: 'Account created from tour' }

export type TrackEvent = (event: AnalyticsEvent) => void

/** The page's address can name a preset (`?preset=<pack slug>/<preset name>`), so no query string is ever sent. */
export const withoutQuery: BeforeSend = (event) => ({ ...event, url: event.url.replace(/\?[^#]*/, '') })

/**
 * `track` drops what comes before <Analytics /> has mounted, and the landing comes long before it. This is the queue the package makes
 * itself then, and its script sends what is in it.
 */
const ensureQueue = (): void => {
  if (window.va) return
  window.va = (...params): void => {
    window.vaq ??= []
    window.vaq.push(params)
  }
  // First in the queue: the script applies it only to what comes after.
  window.va('beforeSend', withoutQuery)
}

/** Reports an event. One that fails or is blocked is lost without a word: the visitor's click matters more. */
export const trackEvent: TrackEvent = ({ name, ...properties }) => {
  try {
    ensureQueue()
    track(name, properties)
  } catch {
    // Nothing to do about it.
  }
}
