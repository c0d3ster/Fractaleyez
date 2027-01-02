import { type BeforeSend, track } from '@vercel/analytics'

import type { PaidPlanId } from '../config/plans.config'
import type { QualityTier } from '../config/quality.config'
import type { TourStepId } from '../tour/tourSteps'

// What the app reports to Vercel Analytics (custom events). Only what is listed here: never a preset's name, which option or look was picked,
// or anything about who the visitor is. Each event is billed, so nothing that repeats (a slider, a hotkey) gets one. The privacy page
// (public/privacy) says what is sent, so a new event goes there too.

export type MicSource = 'landing' | 'tour'
/** dismissed: the prompt was closed without an answer. Only Chromium says so; elsewhere that reads as denied. */
export type MicAnswer = 'granted' | 'denied' | 'dismissed' | 'unavailable'
/** first: this browser's first tour. */
type TourRun = 'first' | 'replay'

/**
 * What opened the upgrade prompt. premium option: one that is locked, or was previewed today already. preview lock: something locked while
 * a preview runs. preview end: Subscribe, once its time was up. sign in: an upload that needs an account.
 * tour: See plans at the save step or after it.
 */
export type UpgradeSource = 'premium option' | 'premium pack' | 'preview lock' | 'preview end' | 'quota' | 'sign in' | 'tour'

/** graphics lost: the browser took the WebGL context away, so the visual stops. */
export type Problem = 'visuals did not start' | 'graphics lost' | 'people model failed' | 'preset not saved'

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
  /** Its 15 seconds have started. */
  | { name: 'Premium preview started'; of: 'option' | 'preset' }
  /** A guest sees a sign-in there instead of the plans. */
  | { name: 'Upgrade prompt shown'; from: UpgradeSource; viewer: 'guest' | 'signed in' }
  /** change: from one paid plan to another. */
  | { name: 'Checkout started'; plan: PaidPlanId; kind: 'new' | 'change' }
  /** Back from Stripe. paid: Stripe says the plan is on. unconfirmed: it was completed, but the plan could not be read or isn't on yet. */
  | { name: 'Checkout ended'; outcome: 'paid'; plan: PaidPlanId }
  | { name: 'Checkout ended'; outcome: 'unconfirmed' | 'left' }
  /** Minutes with music playing, as each is reached (visitReport.ts). */
  | { name: 'Listened'; minutes: number }
  /** Once per visit that lasts a minute (visitReport.ts). `look` is how long the whole look took to show. */
  | { name: 'Visit'; look: string; tier: QualityTier; quality: 'auto' | 'fixed'; device: 'phone' | 'desktop'; heard: 'beats' | 'sound' | 'nothing' }
  /** Each once per visit. */
  | { name: 'Problem'; what: Problem }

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

const reported = new Set<Problem>()

/** Reports that something went wrong, the first time it does. */
export const reportProblem = (what: Problem): void => {
  if (reported.has(what)) return
  reported.add(what)
  trackEvent({ name: 'Problem', what })
}
