import { hasPresetLink } from '../config/bootPreset'

/** Set once a visitor has made their choice on the landing (or signed in), so it does not show again. Bench scripts seed it (scripts/bench/seed-onboarding.js). */
export const ONBOARDING_SEEN_KEY = 'onboardingSeen'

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

const hasSeenOnboarding = (storage: FirstVisitSources['storage']): boolean => {
  try {
    return (storage?.getItem(ONBOARDING_SEEN_KEY) ?? null) !== null
  } catch {
    return false
  }
}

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
}): boolean => !hasPresetLink(search) && !isSignedInCookie(cookie) && !hasSeenOnboarding(storage)

export const markOnboardingSeen = (storage: StorageLike | null = browserStorage()): void => {
  try {
    storage?.setItem(ONBOARDING_SEEN_KEY, '1')
  } catch {
    // Blocked storage: the next visit is a first visit again.
  }
}
