import { hasPresetLink } from '../config/bootPreset'

/** Holds a visitor's OnboardingAnswer once they have one, so the landing does not show again. Bench scripts seed it (scripts/bench/seed-onboarding.js). */
export const ONBOARDING_SEEN_KEY = 'onboardingSeen'

const ONBOARDING_ANSWERS = ['explore', 'tour', 'declined', 'account'] as const
/** explore: chose Explore on the landing, so the eye offers the tour on later visits. tour: chose the tour. declined: ticked "Don't show again" on that offer. account: signed in. */
export type OnboardingAnswer = typeof ONBOARDING_ANSWERS[number]

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>

export type FirstVisitSources = {
  search: string
  cookie: string
  /** Null where the browser blocks it. */
  storage: Pick<Storage, 'getItem'> | null
}

// Storage and cookies can throw on access (blocked site data, private mode).
const browserStorage = (): StorageLike | null => {
  try {
    return window.localStorage
  } catch {
    return null
  }
}

const browserCookie = (): string => {
  try {
    return document.cookie
  } catch {
    return ''
  }
}

const readSeen = (storage: FirstVisitSources['storage']): string | null => {
  try {
    return storage?.getItem(ONBOARDING_SEEN_KEY) ?? null
  } catch {
    return null
  }
}

/** The visitor's last answer. Null without one, with localStorage blocked, or for a flag that doesn't say (the bench scripts'). */
export const readOnboardingAnswer = (storage: FirstVisitSources['storage'] = browserStorage()): OnboardingAnswer | null => {
  const seen = readSeen(storage)
  return ONBOARDING_ANSWERS.find((answer) => answer === seen) ?? null
}

/** The answer from an earlier visit: read as the page loads, before this visit's landing can write one. */
export const answerAtLoad = readOnboardingAnswer()

// Clerk's `__client_uat` cookie holds when the browser last signed in, in seconds, and 0 once signed out. Newer versions write it with a
// suffix made from the publishable key too (`__client_uat_<suffix>`).
const CLIENT_UAT_NAME = /^__client_uat(_.+)?$/

/** Whether Clerk's cookies say somebody is signed in, readable before Clerk loads. */
export const isSignedInCookie = (cookie: string): boolean => cookie.split(';').some((pair) => {
  const [name = '', value = ''] = pair.trim().split('=')
  return CLIENT_UAT_NAME.test(name) && Number(value) > 0
})

/** Whether this is somebody's first visit: no onboarding flag, nobody signed in and not a preset link. With localStorage blocked every visit is. */
export const isFirstVisit = ({ search, cookie, storage }: FirstVisitSources = {
  search: window.location.search,
  cookie: browserCookie(),
  storage: browserStorage(),
}): boolean => !hasPresetLink(search) && !isSignedInCookie(cookie) && readSeen(storage) === null

export const markOnboardingSeen = (answer: OnboardingAnswer, storage: StorageLike | null = browserStorage()): void => {
  try {
    storage?.setItem(ONBOARDING_SEEN_KEY, answer)
  } catch {
    // Blocked storage: the next visit is a first visit again.
  }
}
