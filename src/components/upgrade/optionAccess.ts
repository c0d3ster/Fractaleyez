import { isFreeOption, type OptionGroup } from '../../config/freeOptions.config'
import type { Entitlements } from '../../config/plans.config'

/** locked: previews, then prompts. marked: open for now, during the first tour. open: free, or in the plan. */
export type OptionAccess = 'locked' | 'marked' | 'open'

/** Who is asking: their plan (null for a guest, or until it has loaded), whether they are signed in and whether their first tour is on. */
export type OptionAccessInput = {
  entitlements: { features: Pick<Entitlements['features'], 'allOptions'> } | null
  tourUnlocked: boolean
  isSignedIn: boolean
}

/** What the first tour opens. A new group stays locked during it unless it is added here. */
const TOUR_GROUPS: readonly OptionGroup[] = ['fractalType', 'orbitType', 'logoType']

/** The one rule for whether an option can be used. The server has its own for saves, which the tour doesn't change. */
export const optionAccess = (group: OptionGroup, option: number | string, { entitlements, tourUnlocked, isSignedIn }: OptionAccessInput): OptionAccess => {
  // A signed-in viewer's plan may still be loading, or `/api/me` failing: it could include everything, and the server refuses a save if not.
  const isPlanUnknown = isSignedIn && entitlements === null
  if (isPlanUnknown || entitlements?.features.allOptions === true || isFreeOption(group, option)) return 'open'
  return tourUnlocked && TOUR_GROUPS.includes(group) ? 'marked' : 'locked'
}
